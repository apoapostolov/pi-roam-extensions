// The grill interview card in a browser: one question at a time, Recommended pill, branching visibility, Back,
// text answers, review and submit.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { GrillAnswer, GrillInput } from "../contract.ts";
import { GrillForm } from "../grill-form.tsx";

type Props = RequestFormProps<GrillInput, GrillAnswer>;

const INPUT: GrillInput = {
	title: "Project setup",
	intro: "",
	questions: [
		{
			id: "deploy",
			title: "Deploy now?",
			body: "",
			choices: [
				{ label: "Yes", description: "", recommended: true },
				{ label: "No", description: "", recommended: false },
			],
		},
		{
			id: "target",
			title: "Where?",
			body: "",
			choices: [{ label: "Staging", description: "", recommended: false }],
			showIf: { id: "deploy", equals: "Yes" },
		},
		{ id: "notes", title: "Anything else?", body: "", choices: [] },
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

it("walks through branching questions with Recommended shown but not selected, then reviews and sends", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: GrillAnswer[] = [];
	page.render(<GrillForm {...makeProps({ answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-choice='Yes']") !== null));
	assert.match(document.body.textContent ?? "", /Recommended/);
	assert.equal(document.querySelector("[data-grill-choice='Yes']")?.getAttribute("aria-checked"), "false");
	await page.user.click(document.querySelector("[data-grill-choice='Yes']") ?? document.body);
	await waitFor(() => assert.equal(document.querySelector<HTMLButtonElement>("[data-grill-next]")?.disabled, false));
	await page.user.click(document.querySelector("[data-grill-next]") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-question='target']") !== null));
	await page.user.click(document.querySelector("[data-grill-choice='Staging']") ?? document.body);
	await page.user.click(document.querySelector("[data-grill-next]") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-question='notes']") !== null));
	const text = document.querySelector("[data-grill-text]");
	assert.ok(text !== null);
	await page.user.type(text, "Nothing else");
	await page.user.click(document.querySelector("[data-grill-next]") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-review]") !== null));
	await page.user.click(document.querySelector("[data-grill-submit]") ?? document.body);
	await waitFor(() => assert.equal(sent.length, 1));
	assert.deepEqual(
		sent[0]!.answers.map((item) => item.id),
		["deploy", "target", "notes"],
	);
	assert.deepEqual(sent[0]!.answers[0], { id: "deploy", kind: "choice", values: ["Yes"], text: "" });
	assert.equal(sent[0]!.answers[2]?.text, "Nothing else");
});

it("skips hidden follow-up questions when the condition is not met", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: GrillAnswer[] = [];
	page.render(<GrillForm {...makeProps({ answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-choice='No']") !== null));
	await page.user.click(document.querySelector("[data-grill-choice='No']") ?? document.body);
	await page.user.click(document.querySelector("[data-grill-next]") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-question='notes']") !== null));
	await page.user.click(document.querySelector("[data-grill-skip]") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-review]") !== null));
	await page.user.click(document.querySelector("[data-grill-submit]") ?? document.body);
	await waitFor(() => assert.equal(sent.length, 1));
	assert.deepEqual(
		sent[0]!.answers.map((item) => item.id),
		["deploy", "notes"],
	);
	assert.equal(sent[0]!.answers[1]?.kind, "skipped");
});
