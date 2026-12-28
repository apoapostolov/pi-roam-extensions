// The proceed card in a browser: the action and detail, unfilled rounded Proceed and Propose alternative buttons,
// the check glyph, each click sending its choice, the disabled states, and the settled reply.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { ProceedAnswer, ProceedInput } from "../contract.ts";
import { ProceedActions, type ProceedChoice, ProceedForm } from "../proceed-form.tsx";

type Props = RequestFormProps<ProceedInput, ProceedAnswer>;

const INPUT: ProceedInput = {
	action: "Restore all six branches",
	detail: "Each branch gets its own worktree.",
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

it("draws unfilled rounded Proceed and Propose alternative buttons and shows the chosen state", async () => {
	const page = await componentPage({ as: "editor" });
	const chosen: ProceedChoice[] = [];
	const onChoose = (choice: ProceedChoice) => {
		chosen.push(choice);
	};
	page.render(<ProceedActions choice={null} onChoose={onChoose} />);
	await waitFor(() => assert.ok(document.querySelector("[data-proceed-button]") !== null));
	const proceed = document.querySelector<HTMLButtonElement>("[data-proceed-button]");
	const alternative = document.querySelector<HTMLButtonElement>("[data-propose-alternative]");
	assert.ok(proceed !== null);
	assert.ok(alternative !== null, "the Propose alternative button is beside Proceed");
	assert.equal(proceed.textContent, "Proceed");
	assert.equal(proceed.getAttribute("aria-label"), "Approve the proposed next step");
	assert.ok(proceed.querySelector("svg") !== null, "the check glyph is drawn");
	assert.equal(proceed.dataset.hierarchy, "secondary", "Proceed is the unfilled hierarchy");
	assert.equal(getComputedStyle(proceed).borderRadius, "12px", "Proceed has rounded corners");
	assert.equal(alternative.textContent, "Propose alternative");
	assert.equal(alternative.getAttribute("aria-label"), "Propose an alternative solution");
	assert.equal(alternative.dataset.hierarchy, "tertiary", "Propose alternative is the quieter monochrome hierarchy");
	assert.equal(getComputedStyle(alternative).borderRadius, "12px");
	const proceedStyle = getComputedStyle(proceed);
	const alternativeStyle = getComputedStyle(alternative);
	assert.ok(
		parseFloat(alternativeStyle.fontSize) < parseFloat(proceedStyle.fontSize),
		"Propose alternative uses a smaller font than Proceed",
	);
	assert.ok(
		parseFloat(alternativeStyle.paddingTop) < parseFloat(proceedStyle.paddingTop),
		"Propose alternative is smaller than Proceed",
	);
	assert.equal(alternativeStyle.boxShadow, "none", "Propose alternative is monochrome with no outline");
	await page.user.click(proceed);
	await page.user.click(alternative);
	assert.deepEqual(chosen, ["proceed", "alternative"]);

	page.render(<ProceedActions choice="proceed" onChoose={onChoose} />);
	await waitFor(() => assert.equal(document.querySelector("[data-proceed-button]")?.textContent, "Approved"));
	const approved = document.querySelector<HTMLButtonElement>("[data-proceed-button]");
	assert.equal(approved?.disabled, true);
	assert.equal(approved?.dataset.proceedChoice, "proceed");
	assert.ok(approved?.querySelector("svg") !== null, "the Approved state keeps the check glyph");
	assert.equal(document.querySelector("[data-propose-alternative]"), null);

	page.render(<ProceedActions choice="alternative" onChoose={onChoose} />);
	await waitFor(() =>
		assert.equal(document.querySelector("[data-proceed-button]")?.textContent, "Alternative proposed"),
	);
	const proposed = document.querySelector<HTMLButtonElement>("[data-proceed-button]");
	assert.equal(proposed?.disabled, true);
	assert.equal(proposed?.dataset.proceedChoice, "alternative");
	assert.equal(document.querySelector("[data-propose-alternative]"), null);
});

it("shows the action and detail and sends Proceed or Propose alternative", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: ProceedAnswer[] = [];
	page.render(<ProceedForm {...makeProps({ answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.ok(document.querySelector("[data-proceed-form]") !== null));
	assert.equal(document.querySelector("[data-proceed-form]")?.getAttribute("aria-label"), "Restore all six branches");
	assert.equal(document.body.textContent?.includes("Each branch gets its own worktree"), false);
	assert.equal(document.querySelector("[data-proceed-form] legend"), null);
	await page.user.click(document.querySelector("[data-proceed-button]") ?? document.body);
	await waitFor(() => assert.equal(sent.length, 1));
	assert.deepEqual(sent[0], { choice: "proceed" });
	assert.equal(document.querySelector("[data-proceed-button]")?.textContent, "Approved");

	page.render(null);
	await waitFor(() => assert.equal(document.querySelector("[data-proceed-form]"), null));
	page.render(<ProceedForm {...makeProps({ answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.ok(document.querySelector("[data-propose-alternative]") !== null));
	await page.user.click(document.querySelector("[data-propose-alternative]") ?? document.body);
	await waitFor(() => assert.equal(sent.length, 2));
	assert.deepEqual(sent[1], { choice: "alternative" });
	assert.equal(document.querySelector("[data-proceed-button]")?.textContent, "Alternative proposed");
});

it("shows only the disabled chosen button once settled", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(<ProceedForm {...makeProps({ status: "resolved", mine: { choice: "proceed" } })} />);
	await waitFor(() => assert.ok(document.querySelector("[data-proceed-settled]") !== null));
	assert.equal(document.querySelector("[data-proceed-button]")?.textContent, "Approved");
	assert.equal(document.body.textContent?.includes("Decision sent"), false);
	assert.equal(document.querySelector("[data-propose-alternative]"), null);
});
