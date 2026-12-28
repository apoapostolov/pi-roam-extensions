// The Ask card's Next button moves to the next question without answering it, and a failed Send answers marks
// unanswered question numbers in amber until they are answered.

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
		{ title: "First?", body: "", multiple: false, choices: [{ label: "A", description: "" }] },
		{ title: "Second?", body: "", multiple: false, choices: [{ label: "B", description: "" }] },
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

const tabSelected = (tab: string): boolean =>
	document.querySelector(`[data-ask-tab="${tab}"]`)?.getAttribute("aria-selected") === "true";

it("moves with Next without answering, then marks missing question numbers amber until answered", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(<AskForm {...makeProps()} />);
	await waitFor(() => assert.equal(tabSelected("0"), true));
	// Next goes to the second question without answering the first.
	await page.user.click(document.querySelector("[data-ask-next]") ?? document.body);
	await waitFor(() => assert.equal(tabSelected("1"), true));
	// Go back and answer the first; leave the second unanswered.
	await page.user.click(document.querySelector('[data-ask-tab="0"]') ?? document.body);
	await waitFor(() => assert.equal(tabSelected("0"), true));
	await page.user.click(document.querySelector('[data-ask-choice="A"]') ?? document.body);
	await waitFor(() =>
		assert.equal(document.querySelector('[data-ask-choice="A"]')?.getAttribute("aria-checked"), "true"),
	);
	await page.user.click(document.querySelector("[data-ask-submit]") ?? document.body);
	await waitFor(() => assert.equal(document.querySelector('[data-ask-tab="1"] [data-missing]') !== null, true));
	assert.equal(document.querySelector('[data-ask-tab="0"] [data-missing]'), null);
	// Moving to question 2 and answering clears its amber number.
	await page.user.click(document.querySelector('[data-ask-tab="1"]') ?? document.body);
	await waitFor(() => assert.equal(tabSelected("1"), true));
	await page.user.click(document.querySelector('[data-ask-choice="B"]') ?? document.body);
	await waitFor(() => assert.equal(document.querySelector('[data-ask-tab="1"] [data-missing]'), null));
});
