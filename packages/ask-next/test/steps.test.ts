// The next-steps pure rules: the tool's arguments to the request's input (bounds, marks, alternates), picking under
// alternates and single choice, and the message a pick sends.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { NextStepsInput } from "../contract.ts";
import {
	answerOf,
	composeAnswerText,
	EXPLAIN_MAX,
	exclusionsOf,
	explainPrompt,
	type OfferArgs,
	parseAlternates,
	parseIndexes,
	pickIndex,
	selectionFromText,
	toNextStepsInput,
} from "../steps.ts";

it("writes an explanation request for the options within the answer's limit", () => {
	const input = offered(["Push the branch", "Force-push main"], {
		title: "Ship it?",
		rec: "1",
		risky: "2",
		subtitles: ["Keeps history", "Rewrites origin"],
		tags: ["safe", "danger"],
		other: true,
	});
	const prompt = explainPrompt(input);
	assert.match(prompt, /Explain the options below/);
	assert.match(prompt, /simple, low-technical language/);
	assert.ok(prompt.includes("Title: Ship it?"), prompt);
	assert.ok(prompt.includes("1. Push the branch — Keeps history [recommended] [safe]"), prompt);
	assert.ok(prompt.includes("2. Force-push main — Rewrites origin [risky] [danger]"), prompt);
	assert.ok(prompt.includes("next_steps"), prompt);
	assert.ok(prompt.includes("free-text"), prompt);
	assert.ok(prompt.length <= 4000);
	const big = toNextStepsInput({
		options: Array.from({ length: 8 }, (_, index) => `Option ${index} ${"x".repeat(380)}`),
		subtitles: Array.from({ length: 8 }, () => "s".repeat(600)),
		title: "T".repeat(120),
		other: true,
	});
	assert.equal(big.kind, "ok");
	if (big.kind === "ok") assert.ok(explainPrompt(big.input).length <= EXPLAIN_MAX);
});

function offered(options: readonly string[], extra: Partial<OfferArgs> = {}): NextStepsInput {
	const parsed = toNextStepsInput({ options, ...extra });
	if (parsed.kind === "refused") throw new Error(parsed.problem);
	return parsed.input;
}

it("reads 1-based lists in range, once, in order", () => {
	assert.deepEqual(parseIndexes("3, 1,3, 9, 0, x", 4), [1, 3]);
	assert.deepEqual(parseIndexes(undefined, 4), []);
});

it("reads an alternates string into 0-based groups of two or more", () => {
	assert.deepEqual(parseAlternates("1,3|2|4,5,6,9", 6), [
		[0, 2],
		[3, 4, 5],
	]);
	assert.deepEqual(exclusionsOf([[0, 2]], 3), [[2], [], [0]]);
});

it("turns the tool's arguments into the request's input with each option's marks and exclusions", () => {
	const input = offered(["Push the branch", "Force-push", "Write the release note"], {
		title: "  Ship it  ",
		rec: "1",
		risky: "2",
		subtitles: ["", "Rewrites origin", ""],
		tags: ["~1 min", "", "slow"],
		alternates: "1,2",
		other: true,
	});
	assert.deepEqual(input, {
		title: "Ship it",
		options: [
			{
				label: "Push the branch",
				subtitle: "",
				recommended: true,
				risky: false,
				tag: "~1 min",
				excludes: [1],
			},
			{
				label: "Force-push",
				subtitle: "Rewrites origin",
				recommended: false,
				risky: true,
				tag: "",
				excludes: [0],
			},
			{ label: "Write the release note", subtitle: "", recommended: false, risky: false, tag: "slow", excludes: [] },
		],
		multi: true,
		other: true,
	});
});

it("refuses fewer than two, more than eight, or blank options", () => {
	assert.equal(toNextStepsInput({ options: ["One"] }).kind, "refused");
	assert.equal(toNextStepsInput({ options: ["1", "2", "3", "4", "5", "6", "7", "8", "9"] }).kind, "refused");
	const blank = toNextStepsInput({ options: ["One", "  "] });
	assert.equal(blank.kind, "refused");
	if (blank.kind === "refused") assert.match(blank.problem, /option 2 is empty/);
});

it("picks several, drops the ones an option excludes, and keeps single choice to one", () => {
	const input = offered(["A", "B", "C"], { alternates: "1,2" });
	assert.deepEqual(pickIndex(input, [], 0), [0]);
	assert.deepEqual(pickIndex(input, [0], 1), [0], "B is excluded by picked A");
	assert.deepEqual(pickIndex(input, [0], 2), [0, 2]);
	assert.deepEqual(pickIndex(input, [0, 2], 1), [0, 2], "a blocked pick changes nothing");
	assert.deepEqual(pickIndex(input, [0, 2], 0), [2]);
	assert.deepEqual(pickIndex(input, [], 1), [1], "unpicked A leaves B free");
	const single = offered(["A", "B"], { multi: false });
	assert.deepEqual(pickIndex(single, [0], 1), [1]);
});

it("sends one label alone, several as a list, and the other text as its own line", () => {
	const input = offered(["A", "B", "C"]);
	assert.equal(composeAnswerText(input, [], ""), "");
	assert.equal(composeAnswerText(input, [1], ""), "B");
	assert.equal(composeAnswerText(input, [0, 2], ""), "- A\n- C");
	assert.equal(composeAnswerText(input, [], "  Try something else  "), "Try something else");
	assert.equal(composeAnswerText(input, [0], "Also this"), "- A\n- Also this");
	assert.equal(composeAnswerText(input, [0, 1], "And this"), "- A\n- B\n- And this");
	assert.deepEqual(answerOf(input, [0, 2], ""), { text: "- A\n- C" });
});

it("puts the offer's title on its own line first, as the question the answers belong to", () => {
	const input = offered(["A", "B", "C"], { title: "Ship it?" });
	assert.equal(composeAnswerText(input, [1], ""), "Ship it?\nB");
	assert.equal(composeAnswerText(input, [0, 2], ""), "Ship it?\n- A\n- C");
	assert.equal(composeAnswerText(input, [], "Later"), "Ship it?\nLater");
	assert.deepEqual(answerOf(input, [1], ""), { text: "Ship it?\nB" });
});

it("reads a draft's answer text back into its picks and other text", () => {
	const input = offered(["A", "B", "C"], { title: "Ship it?" });
	assert.deepEqual(selectionFromText(input, "Ship it?\n- A\n- C"), { picked: [0, 2], other: "" });
	assert.deepEqual(selectionFromText(input, "Ship it?\nB"), { picked: [1], other: "" });
	assert.deepEqual(selectionFromText(input, "Ship it?\n- A\n- Something else"), {
		picked: [0],
		other: "Something else",
	});
	assert.deepEqual(selectionFromText(offered(["A", "B"]), "- B"), { picked: [1], other: "" });
});
