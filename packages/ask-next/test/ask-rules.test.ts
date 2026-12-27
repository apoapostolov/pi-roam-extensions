// The ask pure rules: the tool's arguments to the request's input (prompt shape, choices, bounds, handoff, usage) and
// the answer written from the person's states.

import assert from "node:assert/strict";
import { it } from "node:test";
import { ASK_USAGE, type AskArgsInput, toAskInput } from "../ask-input.ts";
import {
	allAnswered,
	answerLine,
	answerOf,
	composeAskText,
	EMPTY_PROMPT_STATE,
	handoffAnswer,
	isAnswered,
	statesFromDraft,
	statesFromText,
} from "../ask-rules.ts";
import type { AskPrompt } from "../contract.ts";

function input(args: Parameters<typeof toAskInput>[0]): Extract<AskArgsInput, { kind: "ok" }>["input"] {
	const made = toAskInput(args);
	if (made.kind !== "ok") throw new Error(made.kind === "refused" ? made.problem : "usage");
	return made.input;
}

const CHOICE_PROMPT: AskPrompt = {
	title: "Deploy?",
	body: "",
	multiple: false,
	choices: [
		{ label: "Now", description: "" },
		{ label: "Later", description: "" },
	],
};
const OPEN_PROMPT: AskPrompt = { title: "Anything else?", body: "", multiple: false, choices: [] };

it("answers the usage text when called without prompts and without handoff", () => {
	assert.deepEqual(toAskInput({}), { kind: "usage" });
	assert.deepEqual(toAskInput({ prompts: [] }), { kind: "usage" });
	assert.match(ASK_USAGE, /prompts:/);
	assert.match(ASK_USAGE, /handoff: true/);
});

it("opens a handoff with a default step when none is given", () => {
	assert.deepEqual(input({ handoff: true }), {
		handoff: true,
		prompts: [{ title: "Human action needed", body: "", multiple: false, choices: [] }],
	});
});

it("normalizes prompts: trimmed fields, choices with descriptions, multiple only with choices", () => {
	assert.deepEqual(
		input({
			prompts: [
				{
					title: "  Deploy?  ",
					body: " Pick a window. ",
					multiple: true,
					choices: [{ label: " Now ", description: " Right away " }, { label: "Later" }],
				},
				{ title: "Anything else?", multiple: true },
			],
		}),
		{
			handoff: false,
			prompts: [
				{
					title: "Deploy?",
					body: "Pick a window.",
					multiple: true,
					choices: [
						{ label: "Now", description: "Right away" },
						{ label: "Later", description: "" },
					],
				},
				{ title: "Anything else?", body: "", multiple: false, choices: [] },
			],
		},
	);
});

it("refuses too many prompts, a blank title, a blank or repeated choice label and too many choices", () => {
	const eleven = Array.from({ length: 11 }, (_, index) => ({ title: `Q${index + 1}` }));
	assert.equal(toAskInput({ prompts: eleven }).kind, "refused");
	assert.equal(toAskInput({ prompts: [{ title: "   " }] }).kind, "refused");
	assert.equal(toAskInput({ prompts: [{ title: "Q", choices: [{ label: " " }] }] }).kind, "refused");
	const twice = toAskInput({ prompts: [{ title: "Q", choices: [{ label: "A" }, { label: "A" }] }] });
	assert.equal(twice.kind, "refused");
	if (twice.kind === "refused") assert.match(twice.problem, /listed twice/);
	const many = Array.from({ length: 13 }, (_, index) => ({ label: `C${index + 1}` }));
	assert.equal(toAskInput({ prompts: [{ title: "Q", choices: many }] }).kind, "refused");
});

it("counts a choice, their own words, a comment or (with choices) a rephrase as an answer", () => {
	assert.equal(isAnswered(CHOICE_PROMPT, EMPTY_PROMPT_STATE), false);
	assert.equal(isAnswered(CHOICE_PROMPT, { ...EMPTY_PROMPT_STATE, selections: ["Now"] }), true);
	assert.equal(isAnswered(OPEN_PROMPT, { ...EMPTY_PROMPT_STATE, other: "Yes" }), true);
	assert.equal(isAnswered(OPEN_PROMPT, { ...EMPTY_PROMPT_STATE, comment: "No idea" }), true);
	assert.equal(isAnswered(CHOICE_PROMPT, { ...EMPTY_PROMPT_STATE, rephrase: true }), true);
	assert.equal(isAnswered(OPEN_PROMPT, { ...EMPTY_PROMPT_STATE, rephrase: true }), false);
});

it("writes one line per prompt with choices, other words and a comment; rephrase as its own line", () => {
	assert.equal(answerLine(CHOICE_PROMPT, { ...EMPTY_PROMPT_STATE, selections: ["Now"] }), "Deploy?: Now");
	assert.equal(
		answerLine(CHOICE_PROMPT, {
			...EMPTY_PROMPT_STATE,
			selections: ["Now", "Later"],
			other: "Tonight",
			comment: "After standup",
		}),
		"Deploy?: Now, Later; Other: Tonight\n  Comment: After standup",
	);
	assert.equal(answerLine(OPEN_PROMPT, { ...EMPTY_PROMPT_STATE, other: "Ship it" }), "Anything else?: Ship it");
	assert.equal(
		answerLine(CHOICE_PROMPT, { ...EMPTY_PROMPT_STATE, rephrase: true }),
		"Deploy?: Rephrase the question.",
	);
	const states = [
		{ ...EMPTY_PROMPT_STATE, selections: ["Now"] },
		{ ...EMPTY_PROMPT_STATE, other: "Nothing else" },
	];
	assert.equal(composeAskText([CHOICE_PROMPT, OPEN_PROMPT], states), "Deploy?: Now\nAnything else?: Nothing else");
	assert.equal(allAnswered([CHOICE_PROMPT, OPEN_PROMPT], states), true);
	assert.equal(allAnswered([CHOICE_PROMPT, OPEN_PROMPT], [states[0]!, EMPTY_PROMPT_STATE]), false);
	assert.deepEqual(answerOf([CHOICE_PROMPT, OPEN_PROMPT], states), {
		text: "Deploy?: Now\nAnything else?: Nothing else",
	});
});

it("reads a draft's answer text back into each prompt's state, and starts blank without one", () => {
	const again: AskPrompt = {
		title: "Again?",
		body: "",
		multiple: false,
		choices: [{ label: "Yes", description: "" }],
	};
	const prompts = [CHOICE_PROMPT, OPEN_PROMPT, again];
	const states = [
		{ selections: ["Now"], other: "", comment: "After standup", rephrase: false },
		{ selections: [], other: "Nothing else", comment: "", rephrase: false },
		{ selections: [], other: "", comment: "", rephrase: true },
	];
	const text = composeAskText(prompts, states);
	assert.deepEqual(statesFromText(prompts, text), states);
	assert.deepEqual(
		statesFromDraft(prompts, undefined),
		prompts.map(() => EMPTY_PROMPT_STATE),
	);
	assert.deepEqual(statesFromDraft(prompts, { text }), states);
});

it("writes the handoff's outcome with its step and the note when one was left", () => {
	assert.deepEqual(handoffAnswer(true, ""), { text: "Handoff: done." });
	assert.equal(handoffAnswer(true, "  Signed in ").text, "Handoff: done.\nNote: Signed in");
	assert.equal(handoffAnswer(false, "").text, "Handoff: unable to complete.");
	assert.equal(handoffAnswer(true, "", "Sign in to the portal").text, "Handoff done: Sign in to the portal");
	assert.equal(
		handoffAnswer(false, "No access", "Sign in to the portal").text,
		"Unable to complete: Sign in to the portal\nNote: No access",
	);
});
