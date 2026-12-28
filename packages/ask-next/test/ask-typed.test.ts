// Typed ask questions: number, range, date, datetime, time, window and availability grid input rules, validation and
// answer text.

import assert from "node:assert/strict";
import { it } from "node:test";
import { toAskInput } from "../ask-input.ts";
import { answerLine, isAnswered, typedAnswerDisplay, typedAnswerValid } from "../ask-rules.ts";
import type { AskPrompt } from "../contract.ts";

const base = { title: "Q", body: "", multiple: false, choices: [] };

it("normalizes typed prompt arguments and keeps plain prompts unchanged", () => {
	const plain = toAskInput({ prompts: [{ title: "Name?" }] });
	assert.deepEqual(plain, {
		kind: "ok",
		input: { handoff: false, prompts: [{ title: "Name?", body: "", multiple: false, choices: [] }] },
	});
	const typed = toAskInput({
		prompts: [
			{ title: "Budget", kind: "number", min: 0, max: 10000, step: 50, unit: " EUR " },
			{ title: "Percent", kind: "range" },
			{ title: "When", kind: "date" },
			{ title: "Slot", kind: "window", from: "09:00", to: "17:00" },
			{ title: "Free", kind: "availability", days: ["Mon", "Tue"], slots: ["AM", "PM"] },
		],
	});
	assert.equal(typed.kind, "ok");
	if (typed.kind !== "ok") return;
	assert.deepEqual(typed.input.prompts[0], {
		...base,
		title: "Budget",
		kind: "number",
		min: 0,
		max: 10000,
		step: 50,
		unit: "EUR",
	});
	assert.equal(typed.input.prompts[1]?.min, 0);
	assert.equal(typed.input.prompts[1]?.max, 100);
	assert.equal(typed.input.prompts[1]?.step, 1);
	assert.deepEqual(typed.input.prompts[4]?.days, ["Mon", "Tue"]);
	assert.equal(
		toAskInput({ prompts: [{ title: "Bad", kind: "window", from: "17:00", to: "09:00" }] }).kind,
		"refused",
	);
	assert.equal(toAskInput({ prompts: [{ title: "Bad", kind: "range", min: 5, max: 5 }] }).kind, "refused");
	assert.equal(toAskInput({ prompts: [{ title: "Bad", kind: "number", choices: [{ label: "A" }] }] }).kind, "refused");
});

it("validates and displays each typed answer kind", () => {
	const number: AskPrompt = { ...base, title: "Budget", kind: "number", min: 0, max: 100, step: 5, unit: "EUR" };
	assert.equal(typedAnswerValid(number, "42"), true);
	assert.equal(typedAnswerValid(number, "101"), false);
	assert.equal(typedAnswerValid(number, ""), false);
	assert.equal(typedAnswerValid(number, "abc"), false);
	assert.equal(typedAnswerDisplay(number, "42"), "42 EUR");
	assert.equal(isAnswered(number, { selections: [], other: "42", comment: "", rephrase: false }), true);
	assert.equal(
		answerLine(number, { selections: [], other: "42", comment: "weekly", rephrase: false }),
		"Budget: 42 EUR\n  Comment: weekly",
	);

	const date: AskPrompt = { ...base, title: "Date", kind: "date" };
	assert.equal(typedAnswerValid(date, "2026-02-28"), true);
	assert.equal(typedAnswerValid(date, "2026-02-30"), false);
	const datetime: AskPrompt = { ...base, title: "At", kind: "datetime" };
	assert.equal(typedAnswerValid(datetime, "2026-03-01T14:30"), true);
	assert.equal(typedAnswerDisplay(datetime, "2026-03-01T14:30"), "2026-03-01 14:30");
	const time: AskPrompt = { ...base, title: "Time", kind: "time" };
	assert.equal(typedAnswerValid(time, "09:15"), true);
	assert.equal(typedAnswerValid(time, "24:00"), false);
	const window: AskPrompt = { ...base, title: "Window", kind: "window", from: "09:00", to: "17:00" };
	assert.equal(typedAnswerValid(window, "09:00–17:00"), true);
	assert.equal(typedAnswerValid(window, "17:00–09:00"), false);
	const availability: AskPrompt = {
		...base,
		title: "Free",
		kind: "availability",
		days: ["Mon", "Tue"],
		slots: ["AM", "PM"],
	};
	assert.equal(typedAnswerValid(availability, "Mon: AM, PM; Tue: PM"), true);
	assert.equal(typedAnswerValid(availability, "Mon: "), false);
	assert.equal(isAnswered(availability, { selections: [], other: "", comment: "hi", rephrase: false }), false);
});
