// The two cards' shared look and their phone & dark states: an option row of the ask card and of the next-steps card
// carry the same class (one option row in `ui.tsx`), and on a phone (touch, dark scheme) the rows are at least a
// 44 px touch target and still answer.

import assert from "node:assert/strict";
import { it } from "node:test";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { AskForm } from "../ask-form.tsx";
import type { AskAnswer, AskInput, NextStepsAnswer, NextStepsInput } from "../contract.ts";
import { NextStepsForm } from "../steps-form.tsx";

type AskProps = RequestFormProps<AskInput, AskAnswer>;
type StepsProps = RequestFormProps<NextStepsInput, NextStepsAnswer>;

const base = {
	request: "r1",
	workspace: "w1",
	place: "Root",
	openSheet: () => undefined,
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
};

const askInput: AskInput = {
	handoff: false,
	prompts: [
		{
			title: "Deploy?",
			body: "",
			multiple: false,
			choices: [
				{ label: "Now", description: "" },
				{ label: "Later", description: "" },
			],
		},
	],
};

const stepsInput: NextStepsInput = {
	title: "Ship it?",
	options: [
		{ label: "Push the branch", subtitle: "", recommended: true, risky: false, tag: "", excludes: [] },
		{ label: "Write the release note", subtitle: "", recommended: false, risky: false, tag: "", excludes: [] },
	],
	multi: true,
	other: false,
};

const askProps = (over: Partial<AskProps> = {}): AskProps => ({ ...base, input: askInput, ...over }) as AskProps;
const stepsProps = (over: Partial<StepsProps> = {}): StepsProps =>
	({ ...base, input: stepsInput, ...over }) as StepsProps;

it("draws one option row in both cards", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(
		<div>
			<AskForm {...askProps()} />
			<NextStepsForm {...stepsProps()} />
		</div>,
	);
	await waitFor(() => assert.ok(document.querySelector("[data-ask-choice]") !== null));
	const ask = document.querySelector<HTMLElement>("[data-ask-choice]");
	const steps = document.querySelector<HTMLElement>("[data-next-steps-option]");
	assert.ok(ask !== null && steps !== null);
	assert.equal(ask.className, steps.className, "one option row, one class");
	assert.equal(ask.getAttribute("role"), "radio");
	assert.equal(steps.getAttribute("role"), "checkbox");
	assert.equal(ask.getAttribute("aria-checked"), "false");
	assert.equal(steps.getAttribute("aria-checked"), "true", "the recommended option starts picked");
});

it("keeps 44 px touch targets on a phone in the dark scheme, and both cards still answer", async () => {
	const page = await componentPage({ as: "editor", viewport: PHONE, colorScheme: "dark" });
	const sentSteps: NextStepsAnswer[] = [];
	const sentAsk: AskAnswer[] = [];
	page.render(
		<div>
			<NextStepsForm {...stepsProps({ answer: async (value) => void sentSteps.push(value) })} />
			<AskForm {...askProps({ answer: async (value) => void sentAsk.push(value) })} />
		</div>,
	);
	await waitFor(() => assert.ok(document.querySelector("[data-next-steps-option]") !== null));
	assert.equal(window.matchMedia("(prefers-color-scheme: dark)").matches, true);
	const steps = document.querySelector<HTMLElement>('[data-next-steps-option="1"]');
	const ask = document.querySelector<HTMLElement>('[data-ask-choice="Later"]');
	assert.ok(steps !== null && ask !== null);
	const stepBox = steps.getBoundingClientRect();
	const askBox = ask.getBoundingClientRect();
	assert.ok(stepBox.height >= 44, `steps option is ${stepBox.height}px tall on a phone (44 px least)`);
	assert.ok(askBox.height >= 44, `ask choice is ${askBox.height}px tall on a phone (44 px least)`);
	assert.ok(askBox.width > 0 && stepBox.width > 0, "both cards are laid out at the phone width");
	const fieldset = document.querySelector<HTMLElement>("[data-next-steps-form]");
	assert.ok(fieldset !== null);
	assert.equal(getComputedStyle(fieldset).borderTopWidth, "0px", "no browser-default frame around the options");
	assert.equal(getComputedStyle(fieldset).paddingTop, "0px");

	await page.user.click(steps);
	await waitFor(() => assert.equal(steps.getAttribute("aria-checked"), "true"));
	await page.user.click(document.querySelector("[data-next-steps-send]") ?? document.body);
	await waitFor(() => assert.equal(sentSteps.length, 1));
	assert.deepEqual(sentSteps[0], { text: "Ship it?\n- Push the branch\n- Write the release note" });

	await page.user.click(ask);
	await waitFor(() => assert.equal(ask.getAttribute("aria-checked"), "true"));
	await page.user.click(document.querySelector("[data-ask-submit]") ?? document.body);
	await waitFor(() => assert.equal(sentAsk.length, 1));
	assert.deepEqual(sentAsk[0], { text: "Deploy?: Later" });
});
