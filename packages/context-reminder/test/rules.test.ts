// Which marks a window gets, and what the agent reads.

import assert from "node:assert/strict";
import { it } from "node:test";
import { COMPACTS_BELOW, markAt, marksBefore, PRESETS, RULES, ruleFor } from "../rules.ts";
import { reminderText } from "../text.ts";

const K = 1000;

it("chooses the rule by the window's size", () => {
	for (const window of [800 * K, 1_000 * K, 1_048_576, 2_000 * K])
		assert.deepEqual(ruleFor(window, RULES), RULES.large);
	for (const window of [250 * K, 256 * K, 272 * K]) assert.deepEqual(ruleFor(window, RULES), RULES.small);
	for (const window of [0, 32 * K, 99 * K, Number.NaN]) assert.equal(ruleFor(window, RULES), undefined);
});

it("reminds of another size before Pi compacts it, never later than of a million", () => {
	assert.deepEqual(ruleFor(128 * K, RULES), { first: 70 * K, step: 7 * K });
	assert.deepEqual(ruleFor(200 * K, RULES), { first: 135 * K, step: 12 * K });
	assert.deepEqual(ruleFor(400 * K, RULES), { first: 250 * K, step: 24 * K });
	for (let window = 100 * K; window < 800 * K; window += 7 * K) {
		if (window >= 240 * K && window <= 320 * K) continue;
		assert.ok(ruleFor(window, RULES)!.first < window - COMPACTS_BELOW, `${window}`);
	}
});

it("finds the highest mark reached", () => {
	const marks = [189_999, 190 * K, 204_999, 205 * K, 236 * K].map((tokens) => markAt(tokens, RULES.small));
	assert.deepEqual(marks, [undefined, 190 * K, 190 * K, 205 * K, 235 * K]);
	assert.equal(markAt(Number.NaN, RULES.small), undefined);
});

const BEGIN = /: your context holds 251K tokens\. Finish the current step and wrap up; start nothing new\. /;
const WRITE = /save where you stopped \(decisions, open items, file paths\)/;
const COVERS_NOT = /not to (hand off, )?install, merge, publish, change access or spend/;

it("has every agent wrap up first, in few words, and keeps itself out of summaries", () => {
	for (const main of [true, false])
		for (const choice of ["self", "ask"] as const) {
			const text = reminderText(251_900, main, choice);
			for (const each of [BEGIN, WRITE, COVERS_NOT, /don't copy it into a summary or a handoff/])
				assert.match(text, each);
			assert.ok(text.length < 1000, `${text.length}`);
		}
});

it("passes the owner's standing request to hand off to the main agent, once its memory is saved", () => {
	const text = reminderText(251_900, true, "self");
	assert.match(text, /Answer what the person still waits for, or carry it over word for word/);
	assert.match(
		text,
		/Once it is saved, not before, call handoff yourself\. The owner of this Pi allowed it in advance/,
	);
	assert.match(text, /the person's request the tool asks for, and it covers this handoff alone/);
	assert.doesNotMatch(text, /not a person's words/);
});

it("has the main agent ask, and wait for the answer, without a permission", () => {
	const text = reminderText(251_900, true, "ask");
	assert.match(text, /, not a person's words: /);
	assert.match(text, /Answer what the person still waits for/);
	assert.match(text, /Ask the person in one line .*, and end your turn: don't go on until they answer/);
	assert.match(text, /This permits nothing: not to hand off/);
	assert.doesNotMatch(text, /allowed|call handoff/);
});

it("has a subagent report where the owner is asked first, and else hand off once its memory is saved", () => {
	const ask = reminderText(251_900, false, "ask");
	assert.match(
		ask,
		/Hand in your report to whoever gave you the task, with what is left to do, and end\. This permits/,
	);
	assert.doesNotMatch(ask, /allowed|call handoff|the person/);
	const self = reminderText(251_900, false, "self");
	assert.match(self, /If your task is done, hand in your report and end\. If not, save .*by your own memory rules/);
	assert.match(
		self,
		/Once it is saved, not before, call handoff yourself, with the task word for word and whom to report/,
	);
	assert.match(self, /allowed it in advance.*covers this handoff alone/);
	assert.doesNotMatch(self, /This permits nothing/);
});

it("lets no agent refuse the task that comes after a reminder", () => {
	for (const main of [true, false])
		for (const choice of ["self", "ask"] as const)
			assert.match(
				reminderText(251_900, main, choice),
				/start nothing new\. A new task given after this reminder is fine\./,
			);
});

it("counts the reminders before Pi compacts", () => {
	const large = marksBefore(1_000_000, RULES.large);
	assert.equal(large.length, 15);
	assert.deepEqual([large[0], large.at(-1)], [250 * K, 950 * K]);
	assert.deepEqual(marksBefore(250 * K, RULES.small), [190 * K]);
	assert.deepEqual(marksBefore(250 * K, { first: 210 * K, step: 5 * K }), []);
});

it("begins as Balanced, and every ready set reminds before Pi compacts", () => {
	assert.equal(PRESETS.balanced, RULES);
	for (const { large, small } of Object.values(PRESETS))
		assert.ok(marksBefore(1_000_000, large).length > 0 && marksBefore(250 * K, small).length > 0);
});
