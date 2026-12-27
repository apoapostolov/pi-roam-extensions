// The ask card in a page: one tab per question and a review tab, choices and the person's own words with a comment,
// rephrase as an answer, and one message with every answer; the handoff's done and unable to complete.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { AskForm } from "../ask-form.tsx";
import type { AskAnswer, AskInput, AskNextSettings } from "../contract.ts";
import { ASK_NEXT_SETTINGS_DEFAULTS } from "../contract.ts";

type Props = RequestFormProps<AskInput, AskAnswer> & { readonly settings?: AskNextSettings };

const PROMPT = (title: string, extra: Partial<AskInput["prompts"][number]> = {}): AskInput["prompts"][number] => ({
	title,
	body: "",
	multiple: false,
	choices: [],
	...extra,
});

const CHOICES = (...labels: string[]): AskInput["prompts"][number]["choices"] =>
	labels.map((label) => ({ label, description: "" }));

function makeInput(prompts: AskInput["prompts"], extra: Partial<AskInput> = {}): AskInput {
	return { handoff: false, prompts, ...extra };
}

function makeProps(input: AskInput, over: Partial<Props> = {}): Props {
	return {
		request: "r1",
		workspace: "w1",
		place: "Root",
		openSheet: () => undefined,
		input,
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

const el = <T extends HTMLElement>(selector: string): T => {
	const found = document.querySelector<T>(selector);
	assert.ok(found !== null, `${selector} is drawn`);
	return found;
};
const tabSelected = (tab: string): boolean => el(`[data-ask-tab="${tab}"]`).getAttribute("aria-selected") === "true";

it("answers each question and sends every answer as one message", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: AskAnswer[] = [];
	const input = makeInput([PROMPT("Deploy?", { choices: CHOICES("Now", "Later") }), PROMPT("Anything else?")]);
	page.render(<AskForm {...makeProps(input, { answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.equal(tabSelected("0"), true));
	await page.user.click(el('[data-ask-choice="Now"]'));
	await waitFor(() => assert.equal(el('[data-ask-choice="Now"]').getAttribute("aria-checked"), "true"));
	// Review shows the first answer and the unanswered second; a submit there jumps to it.
	await page.user.click(el('[data-ask-tab="review"]'));
	await waitFor(() => assert.equal(el('[data-ask-review-row="0"]').textContent?.includes("Now"), true));
	assert.equal(el('[data-ask-review-row="1"]').hasAttribute("data-unanswered"), true);
	await page.user.click(el("[data-ask-submit]"));
	await waitFor(() => assert.equal(tabSelected("1"), true));
	assert.ok(el("[data-ask-unanswered]").textContent?.includes("every question"));
	await page.user.type(el("[data-ask-other]"), "Nothing else");
	await waitFor(() => assert.equal(document.querySelector("[data-ask-form]") !== null, true));
	await page.user.click(el("[data-ask-submit]"));
	await waitFor(() => assert.equal(sent.length, 1));
	assert.deepEqual(sent[0], {
		text: "Deploy?: Now\nAnything else?: Nothing else",
	});
});

it("picks several choices, their own other words and a comment on one question", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: AskAnswer[] = [];
	const input = makeInput([PROMPT("Pick one", { multiple: true, choices: CHOICES("A", "B") })]);
	page.render(<AskForm {...makeProps(input, { answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.equal(el('[data-ask-choice="A"]') !== null, true));
	await page.user.click(el('[data-ask-choice="A"]'));
	await page.user.click(el('[data-ask-choice="B"]'));
	await waitFor(() => assert.equal(el('[data-ask-choice="B"]').getAttribute("aria-checked"), "true"));
	await page.user.type(el("[data-ask-other]"), "C too");
	await page.user.type(el("[data-ask-comment]"), "After lunch");
	await page.user.click(el("[data-ask-submit]"));
	await waitFor(() => assert.equal(sent.length, 1));
	assert.deepEqual(sent[0], {
		text: "Pick one: A, B; Other: C too\n  Comment: After lunch",
	});
});

it("asks the agent to rephrase a question when rephrase is toggled", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: AskAnswer[] = [];
	const input = makeInput([PROMPT("Deploy?", { choices: CHOICES("Now", "Later") })]);
	page.render(<AskForm {...makeProps(input, { answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.equal(el("[data-ask-rephrase]") !== null, true));
	await page.user.click(el("[data-ask-rephrase]"));
	await waitFor(() => assert.equal(el("[data-ask-rephrase]").getAttribute("aria-pressed"), "true"));
	await page.user.click(el("[data-ask-submit]"));
	await waitFor(() => assert.equal(sent.length, 1));
	assert.equal(sent[0]?.text, "Deploy?: Rephrase the question.");
	assert.deepEqual(sent[0], { text: "Deploy?: Rephrase the question." });
});

it("marks a handoff done or unable to complete, with the note when one was left", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: AskAnswer[] = [];
	const input = makeInput([PROMPT("Sign in to the portal", { body: "Open the link and sign in." })], {
		handoff: true,
	});
	page.render(<AskForm {...makeProps(input, { answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.equal(document.querySelector("[data-ask-handoff]") !== null, true));
	assert.equal(document.body.textContent?.includes("Open the link and sign in."), true);
	await page.user.click(el("[data-ask-done]"));
	await waitFor(() => assert.equal(sent.length, 1));
	assert.deepEqual(sent[0], { text: "Handoff done: Sign in to the portal" });
	page.render(<AskForm {...makeProps(input, { answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.equal(document.querySelector("[data-ask-note]") !== null, true));
	await page.user.type(el("[data-ask-note]"), "No access");
	await page.user.click(el("[data-ask-unable]"));
	await waitFor(() => assert.equal(sent.length, 2));
	assert.deepEqual(sent[1], {
		text: "Unable to complete: Sign in to the portal\nNote: No access",
	});
});

it("shows the person's answers once settled and draws no controls", async () => {
	const page = await componentPage({ as: "editor" });
	const input = makeInput([PROMPT("Deploy?", { choices: CHOICES("Now", "Later") })]);
	const mine: AskAnswer = { text: "Deploy?: Now" };
	page.render(<AskForm {...makeProps(input, { status: "resolved", canAnswer: false, mine })} />);
	await page.loaded();
	assert.equal(document.querySelector("[data-ask-settled]")?.textContent?.includes("Deploy?: Now"), true);
	assert.equal(document.querySelector("[data-ask-submit]"), null);
	assert.equal(document.querySelector("[data-ask-tab]"), null);
});

it("declines the request with Not now", async () => {
	const page = await componentPage({ as: "editor" });
	let declined = 0;
	const input = makeInput([PROMPT("Deploy?", { choices: CHOICES("Now", "Later") })]);
	page.render(
		<AskForm
			{...makeProps(input, {
				decline: async () => {
					declined += 1;
				},
			})}
		/>,
	);
	await waitFor(() => assert.equal(el("[data-ask-dismiss]") !== null, true));
	await page.user.click(el("[data-ask-dismiss]"));
	await waitFor(() => assert.equal(declined, 1));
});

it("moves between question tabs with the arrow keys", async () => {
	const page = await componentPage({ as: "editor" });
	const input = makeInput([PROMPT("Deploy?", { choices: CHOICES("Now", "Later") }), PROMPT("Anything else?")]);
	page.render(<AskForm {...makeProps(input)} />);
	await waitFor(() => assert.equal(tabSelected("0"), true));
	await page.user.click(el('[data-ask-tab="0"]'));
	await waitFor(() => assert.equal(tabSelected("0"), true));
	await page.user.keyboard("{ArrowRight}");
	await waitFor(() => assert.equal(tabSelected("1"), true));
	await page.user.keyboard("{ArrowRight}");
	await waitFor(() => assert.equal(tabSelected("review"), true));
});

it("hides other, comment and rephrase where the settings turn them off, keeping an open question answerable", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: AskAnswer[] = [];
	const input = makeInput([PROMPT("Deploy?", { choices: CHOICES("Now", "Later") }), PROMPT("Anything else?")]);
	const settings: AskNextSettings = {
		...ASK_NEXT_SETTINGS_DEFAULTS,
		askOther: false,
		askComments: false,
		askRephrase: false,
	};
	page.render(<AskForm {...makeProps(input, { settings, answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.equal(el("[data-ask-choice=Now]") !== null, true));
	assert.equal(document.querySelector("[data-ask-other]"), null, "no own words for a choice question");
	assert.equal(document.querySelector("[data-ask-comment]"), null, "no comment");
	assert.equal(document.querySelector("[data-ask-rephrase]"), null, "no rephrase");
	await page.user.click(el('[data-ask-choice="Now"]'));
	await page.user.click(el('[data-ask-tab="1"]'));
	await waitFor(() => assert.equal(tabSelected("1"), true));
	await page.user.type(el("[data-ask-other]"), "Nothing else");
	await page.user.click(el("[data-ask-submit]"));
	await waitFor(() => assert.equal(sent.length, 1));
	assert.deepEqual(sent[0], { text: "Deploy?: Now\nAnything else?: Nothing else" });
});
