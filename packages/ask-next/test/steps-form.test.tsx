// The next-steps form in a page: recommended options start picked, several picks send as one list, single choice
// replaces the pick, alternates block one another, the other row sends on its own, and a settled request shows the
// person's answer.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { AskNextSettings, NextStepsAnswer, NextStepsInput } from "../contract.ts";
import { ASK_NEXT_SETTINGS_DEFAULTS } from "../contract.ts";
import { NextStepsForm } from "../steps-form.tsx";

type Props = RequestFormProps<NextStepsInput, NextStepsAnswer> & { readonly settings?: AskNextSettings };

const OPTION = (label: string, extra: Partial<NextStepsInput["options"][number]> = {}) => ({
	label,
	subtitle: "",
	recommended: false,
	risky: false,
	tag: "",
	excludes: [],
	...extra,
});

function makeInput(options: NextStepsInput["options"], extra: Partial<NextStepsInput> = {}): NextStepsInput {
	return { title: "", options, multi: true, other: false, ...extra };
}

function makeProps(input: NextStepsInput, over: Partial<Props> = {}): Props {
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

const option = (index: number): HTMLElement => {
	const found = document.querySelector<HTMLElement>(`[data-next-steps-option="${index}"]`);
	assert.ok(found !== null, `option ${index} is drawn`);
	return found;
};

const pressed = (index: number): boolean => option(index).getAttribute("aria-checked") === "true";

it("starts recommended options picked, picks several, and sends them as one list", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: NextStepsAnswer[] = [];
	const input = makeInput([OPTION("A", { recommended: true }), OPTION("B"), OPTION("C")], { title: "Ship it?" });
	page.render(<NextStepsForm {...makeProps(input, { answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.equal(pressed(0), true));
	assert.equal(pressed(1), false);
	await page.user.click(option(1));
	await waitFor(() => assert.equal(pressed(1), true));
	assert.equal(pressed(0), true, "the recommended option stays picked");
	const send = document.querySelector<HTMLElement>("[data-next-steps-send]");
	assert.equal(send?.textContent, "Send 2");
	await page.user.click(send ?? document.body);
	await waitFor(() => assert.equal(sent.length, 1));
	assert.deepEqual(sent[0], { text: "Ship it?\n- A\n- B" });
});

it("replaces the pick on a single choice and confirms it", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: NextStepsAnswer[] = [];
	const input = makeInput([OPTION("A", { recommended: true }), OPTION("B")], { multi: false });
	page.render(<NextStepsForm {...makeProps(input, { answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.equal(pressed(0), true));
	await page.user.click(option(1));
	await waitFor(() => assert.equal(pressed(1), true));
	assert.equal(pressed(0), false);
	const send = document.querySelector<HTMLElement>("[data-next-steps-send]");
	assert.equal(send?.textContent, "Confirm");
	await page.user.click(send ?? document.body);
	await waitFor(() => assert.equal(sent.length, 1));
	assert.deepEqual(sent[0], { text: "B" });
});

it("blocks an option its picked alternate excludes, either way round", async () => {
	const page = await componentPage({ as: "editor" });
	const input = makeInput([OPTION("A", { excludes: [1] }), OPTION("B"), OPTION("C")]);
	page.render(<NextStepsForm {...makeProps(input)} />);
	await waitFor(() => assert.ok(option(0) !== null));
	await page.user.click(option(0));
	await waitFor(() => assert.equal(pressed(0), true));
	assert.equal(option(1).hasAttribute("data-blocked"), true);
	// The blocked press is ignored: C picked after it still leaves B unpicked.
	await page.user.click(option(1));
	await page.user.click(option(2));
	await waitFor(() => assert.equal(pressed(2), true));
	assert.equal(pressed(1), false, "a blocked option is not picked");
	// Unpicking A frees B: picking B then leaves A unpicked.
	await page.user.click(option(0));
	await waitFor(() => assert.equal(pressed(0), false));
	assert.equal(option(1).hasAttribute("data-blocked"), false);
	await page.user.click(option(1));
	await waitFor(() => assert.equal(pressed(1), true));
	assert.equal(pressed(0), false, "A stays unpicked");
	assert.equal(pressed(2), true, "C stays picked");
});

it("sends the other row's text on its own, or after the picks", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: NextStepsAnswer[] = [];
	const input = makeInput([OPTION("A"), OPTION("B")], { other: true });
	page.render(<NextStepsForm {...makeProps(input, { answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.ok(document.querySelector("[data-next-steps-other]") !== null, "the other row is drawn"));
	const field = document.querySelector<HTMLInputElement>("[data-next-steps-other]");
	assert.ok(field !== null);
	await page.user.type(field, "Something custom");
	await waitFor(() => assert.equal(document.querySelector("[data-next-steps-send]")?.textContent, "Send"));
	await page.user.click(document.querySelector("[data-next-steps-send]") ?? document.body);
	await waitFor(() => assert.equal(sent.length, 1));
	assert.deepEqual(sent[0], { text: "Something custom" });
});

it("toggles options with their number keys", async () => {
	const page = await componentPage({ as: "editor" });
	const input = makeInput([OPTION("A", { recommended: true }), OPTION("B"), OPTION("C")], { title: "Ship it?" });
	page.render(<NextStepsForm {...makeProps(input)} />);
	await waitFor(() => assert.equal(pressed(0), true));
	await page.user.click(option(0)); // focus inside the form; the pick goes off
	await waitFor(() => assert.equal(pressed(0), false));
	await page.user.keyboard("2");
	await waitFor(() => assert.equal(pressed(1), true));
	assert.equal(pressed(2), false);
});

it("shows the person's answer once the request settled and draws no controls", async () => {
	const page = await componentPage({ as: "editor" });
	const input = makeInput([OPTION("A"), OPTION("B")]);
	const mine: NextStepsAnswer = { text: "- A\n- B" };
	page.render(<NextStepsForm {...makeProps(input, { status: "resolved", canAnswer: false, mine })} />);
	await page.loaded();
	assert.equal(document.querySelector("[data-next-steps-settled]")?.textContent?.includes("- A\n- B"), true);
	assert.equal(document.querySelector("[data-next-steps-option]"), null);
	assert.equal(document.querySelector("[data-next-steps-send]"), null);
});

it("hides the recommended marks and shows the risky ones when the settings say so", async () => {
	const page = await componentPage({ as: "editor" });
	const input = makeInput([
		OPTION("Push the branch", { recommended: true }),
		OPTION("Force-push main", { risky: true }),
	]);
	page.render(
		<NextStepsForm
			{...makeProps(input, { settings: { ...ASK_NEXT_SETTINGS_DEFAULTS, recommended: false, risky: true } })}
		/>,
	);
	await waitFor(() => assert.equal(option(0) !== null, true));
	assert.equal(pressed(0), false, "recommended options start unpicked while their marks are off");
	assert.equal(option(0).textContent?.includes("Recommended"), false);
	assert.equal(option(1).textContent?.includes("Risky"), true);
	assert.equal(option(1).getAttribute("aria-label")?.includes("(risky)"), true);
});

it("sends an explanation request from Explain options, and the pills carry their glyphs", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: NextStepsAnswer[] = [];
	const input = makeInput(
		[
			OPTION("Push the branch", { recommended: true, subtitle: "Keeps history" }),
			OPTION("Force-push", { risky: true }),
		],
		{ title: "Ship it?", other: true },
	);
	page.render(
		<NextStepsForm
			{...makeProps(input, {
				answer: async (value) => void sent.push(value),
				settings: { ...ASK_NEXT_SETTINGS_DEFAULTS, risky: true },
			})}
		/>,
	);
	await waitFor(() => assert.equal(option(0) !== null, true));
	assert.ok(option(0).querySelectorAll("svg").length >= 2, "the check and the recommended pill carry glyphs");
	assert.ok(option(1).querySelectorAll("svg").length >= 1, "the risky pill carries a glyph");
	await page.user.click(document.querySelector<HTMLElement>("[data-next-steps-explain]") ?? document.body);
	await waitFor(() => assert.equal(sent.length, 1));
	const text = sent[0]?.text ?? "";
	assert.match(text, /Explain the options/);
	assert.ok(text.includes("Push the branch") && text.includes("Force-push"), text);
	assert.ok(text.includes("[recommended]") && text.includes("[risky]"), text);
	assert.ok(text.includes("next_steps"), text);
});
