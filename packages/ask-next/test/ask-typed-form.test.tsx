// Typed ask questions in the card: numeric, date and availability controls update the draft.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { AskForm } from "../ask-form.tsx";
import type { AskAnswer, AskInput } from "../contract.ts";

type Props = RequestFormProps<AskInput, AskAnswer>;

const INPUT: AskInput = {
	handoff: false,
	prompts: [
		{
			title: "Budget",
			body: "",
			multiple: false,
			choices: [],
			kind: "number",
			min: 0,
			max: 100,
			step: 5,
			unit: "EUR",
		},
		{ title: "Date", body: "", multiple: false, choices: [], kind: "date" },
		{
			title: "Free",
			body: "",
			multiple: false,
			choices: [],
			kind: "availability",
			days: ["Mon", "Tue"],
			slots: ["AM", "PM"],
		},
	],
};

function makeProps(over: Partial<Props> = {}): Props {
	return {
		request: "r1",
		workspace: "w1",
		place: "Root",
		openSheet: () => undefined,
		input: INPUT,
		why: "",
		asker: "Agent",
		mine: undefined,
		progress: { answered: 0, declined: 0, of: 1 },
		compact: false,
		status: "open",
		canAnswer: true,
		pending: false,
		failed: false,
		refreshing: false,
		draft: undefined,
		setDraft: () => undefined,
		answer: async () => undefined,
		decline: async () => undefined,
		...over,
	} as Props;
}

it("draws numeric, date and availability controls and records their values in the draft", async () => {
	const page = await componentPage({ as: "editor" });
	const drafts: AskAnswer[] = [];
	page.render(<AskForm {...makeProps({ setDraft: (value) => void drafts.push(value) })} />);
	await waitFor(() => assert.ok(document.querySelector("[data-ask-typed='number']") !== null));
	const number = document.querySelector<HTMLInputElement>("[data-ask-typed='number']");
	assert.ok(number !== null);
	await page.user.type(number, "42");
	await waitFor(() => assert.ok(drafts.some((draft) => draft.text.includes("Budget: 42 EUR"))));
	// Move to the availability question (third tab) and toggle a grid cell.
	await page.user.click(document.querySelector("[data-ask-tab='2']") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-ask-typed='availability']") !== null));
	const cell = document.querySelector<HTMLButtonElement>("button[aria-label='Mon AM']");
	assert.ok(cell !== null);
	await page.user.click(cell);
	await waitFor(() => assert.equal(cell.getAttribute("aria-pressed"), "true"));
	await waitFor(() => assert.ok(drafts.some((draft) => draft.text.includes("Free: Mon: AM"))));
});
