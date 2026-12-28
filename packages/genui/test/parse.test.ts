// The show tool's pure rules: its arguments to the request's input (and the refusal text), and the response a board's
// state composes into the person's message.

import assert from "node:assert/strict";
import { it } from "node:test";
import { readBoard } from "../blocks.ts";
import {
	answerOf,
	type BoardState,
	composeAnswer,
	EMPTY_STATE,
	fieldKey,
	missingRequired,
	readState,
	tickKey,
	toShowInput,
} from "../parse.ts";

it("answers the usage text when called without blocks", () => {
	const parsed = toShowInput({});
	assert.equal(parsed.kind, "usage");
	assert.equal(toShowInput({ blocks: [] }).kind, "usage");
});

it("takes blocks, a title and follow-ups as the request's input", () => {
	const parsed = toShowInput({
		title: " Trip ",
		blocks: [{ type: "heading", text: "Hi" }],
		follow_ups: [{ label: "More", run: "Tell me more" }],
	});
	assert.equal(parsed.kind, "ok");
	if (parsed.kind !== "ok") return;
	assert.equal(parsed.input.title, "Trip");
	assert.equal(parsed.input.blocks.length, 1);
	assert.deepEqual(parsed.input.follow_ups, [{ label: "More", run: "Tell me more" }]);
});

it("refuses a wrong board with the problems and how to write the block", () => {
	const parsed = toShowInput({ blocks: [{ type: "chart", kind: "bar", x: ["A"] }] });
	assert.equal(parsed.kind, "refused");
	if (parsed.kind !== "refused") return;
	assert.match(parsed.problem, /^Not drawn\. Fix these and call show again:/);
	assert.match(parsed.problem, /0: chart needs series/);
	assert.match(parsed.problem, /How to write it:\nchart: write/);
});

it("refuses a follow-up whose run acts before the model", () => {
	const parsed = toShowInput({
		blocks: [{ type: "heading", text: "Hi" }],
		follow_ups: [{ label: "Reset", run: "/reset" }],
	});
	assert.equal(parsed.kind, "refused");
	if (parsed.kind === "refused") assert.match(parsed.problem, /follow_ups\.0: a button's message can't start/);
});

it("composes a checklist's ticked items and a form's filled fields in block order", () => {
	const read = readBoard([
		{ type: "checklist", title: "Pack", items: ["Passport", "Jacket", "Adapter"] },
		{
			type: "form",
			title: "Trip",
			fields: [
				{ id: "where", kind: "radio", label: "Where", options: ["Hills", "Beach"] },
				{ id: "days", kind: "slider", label: "Days", min: 1, max: 14, value: 5 },
				{
					id: "seen",
					kind: "checkbox",
					label: "Seen",
					options: [
						{ value: "a", label: "Aquarium" },
						{ value: "b", label: "Beach" },
					],
				},
				{ id: "notes", kind: "text", label: "Notes" },
			],
		},
	]);
	assert.deepEqual(read.problems, []);
	const state: BoardState = {
		ticks: { [tickKey("0", 0)]: true, [tickKey("0", 2)]: true },
		fields: {
			[fieldKey("1", "where")]: "Beach",
			[fieldKey("1", "days")]: 7,
			[fieldKey("1", "seen")]: ["a", "b"],
			[fieldKey("1", "notes")]: "Early check-in",
		},
		sliders: {},
		tabs: {},
	};
	assert.equal(
		composeAnswer(read.blocks, state),
		"Pack:\n- Passport\n- Adapter\n\nTrip:\n- Where: Beach\n- Days: 7\n- Seen: Aquarium, Beach\n- Notes: Early check-in",
	);
	assert.deepEqual(answerOf(read.blocks, state), { text: composeAnswer(read.blocks, state), state });
});

it("asks for nothing when a collector has nothing filled", () => {
	const read = readBoard([
		{ type: "checklist", title: "Pack", items: ["Passport"] },
		{ type: "form", fields: [{ id: "notes", kind: "text", label: "Notes" }] },
	]);
	assert.equal(composeAnswer(read.blocks, EMPTY_STATE), "");
});

it("names the required fields still empty", () => {
	const read = readBoard([
		{
			type: "form",
			fields: [
				{ id: "where", kind: "radio", label: "Where", options: ["Hills", "Beach"], required: true },
				{ id: "notes", kind: "text", label: "Notes" },
			],
		},
	]);
	assert.deepEqual(missingRequired(read.blocks, EMPTY_STATE), ["Where"]);
	const filled: BoardState = { ticks: {}, fields: { [fieldKey("0", "where")]: "Beach" }, sliders: {}, tabs: {} };
	assert.deepEqual(missingRequired(read.blocks, filled), []);
});

it("reads a draft's state back, ignoring what it does not know", () => {
	assert.deepEqual(readState(undefined), EMPTY_STATE);
	const state = readState({
		ticks: { a: true, b: 1 },
		fields: { f: "x", g: ["a"], h: 3 },
		sliders: { s: 5, t: "no" },
		tabs: { "0#tab": 2, bad: -1, frac: 1.5, word: "no" },
	});
	assert.deepEqual(state, {
		ticks: { a: true },
		fields: { f: "x", g: ["a"], h: 3 },
		sliders: { s: 5 },
		tabs: { "0#tab": 2 },
	});
	assert.deepEqual(readState(state), state);
});
