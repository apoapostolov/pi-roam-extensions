// Grill 2.0 card: all-question rail, progress, click-to-jump, recommendation pinned button, missing amber marks,
// kept hidden answers, map and review synthesis.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { GrillAnswer, GrillInput } from "../contract.ts";
import { GrillForm } from "../grill-form.tsx";

type Props = RequestFormProps<GrillInput, GrillAnswer>;

const INPUT: GrillInput = {
	title: "Deploy setup",
	intro: "",
	rounds: "auto",
	questions: [
		{
			id: "stage",
			title: "Stage?",
			body: "",
			section: "Setup",
			choices: [
				{ label: "Yes", description: "", recommended: false },
				{ label: "No", description: "", recommended: false },
			],
		},
		{
			id: "instances",
			title: "How many instances?",
			body: "",
			kind: "number",
			min: 1,
			max: 10,
			unit: "instances",
			choices: [],
			showIf: { id: "stage", equals: "Yes" },
			recommendation: { value: "3", why: "One spare instance." },
			section: "Technical",
			coverage: ["Technical"],
			critical: true,
		},
		{ id: "notes", title: "Anything else?", body: "", choices: [], section: "Launch", coverage: ["Rollback"] },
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

const tab = (id: string) => document.querySelector<HTMLButtonElement>(`[data-grill-rail="${id}"]`);

it("shows the rail, moves with Next, unlocks branches, uses the recommendation and marks missing amber", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: GrillAnswer[] = [];
	page.render(<GrillForm {...makeProps({ answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.ok(tab("stage") !== null));
	assert.equal(document.querySelectorAll("[data-grill-rail]").length, 3);
	assert.equal(tab("instances")?.getAttribute("data-state"), "locked");
	// Next moves on without answering and skips the locked branch.
	await page.user.click(document.querySelector("[data-grill-next]") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-question='notes']") !== null));
	// Back to the first question; pick Yes to unlock the typed follow-up.
	await page.user.click(document.querySelector("[data-grill-back]") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-question='stage']") !== null));
	await page.user.click(document.querySelector("[data-grill-choice='Yes']") ?? document.body);
	await waitFor(() => assert.equal(tab("instances")?.getAttribute("data-state"), "unanswered"));
	await page.user.click(tab("instances") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-question='instances']") !== null));
	assert.match(document.body.textContent ?? "", /Recommended answer: 3/);
	await page.user.click(document.querySelector("[data-grill-use-rec]") ?? document.body);
	// The recommendation shows briefly, then automatically moves to the next question.
	await waitFor(() => assert.equal(document.querySelector<HTMLInputElement>("[data-ask-typed='number']")?.value, "3"));
	await waitFor(() => assert.ok(document.querySelector("[data-grill-question='notes']") !== null));
	// Submit with missing jumps back and marks the rail amber.
	await page.user.click(document.querySelector("[data-grill-next]") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-review]") !== null));
	assert.match(document.body.textContent ?? "", /Coverage/);
	assert.match(document.body.textContent ?? "", /Do these answers look right\?/);
	assert.match(document.body.textContent ?? "", /Yes — these look right/);
	await page.user.click(document.querySelector("[data-grill-submit]") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-question='notes']") !== null));
	assert.equal(tab("notes")?.getAttribute("data-state"), "current-missing");
	const text = document.querySelector("[data-grill-text]");
	assert.ok(text !== null);
	await page.user.type(text, "None");
	await waitFor(() => assert.notEqual(tab("notes")?.getAttribute("data-state"), "missing"));
	await page.user.click(document.querySelector("[data-grill-next]") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-review]") !== null));
	await page.user.click(document.querySelector("[data-grill-submit]") ?? document.body);
	await waitFor(() => assert.equal(sent.length, 1));
	assert.equal(sent[0]!.aligned, true);
	assert.deepEqual(
		sent[0]!.answers.map((item) => [item.id, item.kind, item.text || item.values.join(",")]),
		[
			["stage", "choice", "Yes"],
			["instances", "number", "3"],
			["notes", "text", "None"],
		],
	);
});

it("keeps hidden-branch answers, restores them when switching back, and lists them on review", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: GrillAnswer[] = [];
	page.render(<GrillForm {...makeProps({ answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-choice='Yes']") !== null));
	await page.user.click(document.querySelector("[data-grill-choice='Yes']") ?? document.body);
	await page.user.click(document.querySelector("[data-grill-next]") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-question='instances']") !== null));
	await page.user.click(document.querySelector("[data-grill-use-rec]") ?? document.body);
	await waitFor(() => assert.equal(tab("instances")?.getAttribute("data-state"), "current-answered"));
	// Back to the first question and change to No: instances becomes hidden but kept.
	await page.user.click(document.querySelector("[data-grill-back]") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-question='stage']") !== null));
	await page.user.click(document.querySelector("[data-grill-choice='No']") ?? document.body);
	await waitFor(() => assert.equal(tab("instances")?.getAttribute("data-state"), "kept"));
	// Switching back restores the answer without retyping.
	await page.user.click(document.querySelector("[data-grill-choice='Yes']") ?? document.body);
	await waitFor(() => assert.equal(tab("instances")?.getAttribute("data-state"), "answered"));
	await page.user.click(document.querySelector("[data-grill-choice='No']") ?? document.body);
	await waitFor(() => assert.equal(tab("instances")?.getAttribute("data-state"), "kept"));
	// Review shows the kept answer and submit includes it flagged kept.
	await page.user.click(document.querySelector("[data-grill-next]") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-question='notes']") !== null));
	await page.user.click(document.querySelector("[data-grill-next]") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-review]") !== null));
	assert.ok(document.querySelector("[data-grill-kept]") !== null);
	await page.user.click(document.querySelector("[data-grill-edit='notes']") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-question='notes']") !== null));
	await page.user.click(document.querySelector("[data-grill-unsure]") ?? document.body);
	await page.user.click(document.querySelector("[data-grill-next]") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-review]") !== null));
	await page.user.click(document.querySelector("[data-grill-submit]") ?? document.body);
	await waitFor(() => assert.equal(sent.length, 1));
	const kept = sent[0]!.answers.find((item) => item.id === "instances");
	assert.equal(kept?.kept, true);
	assert.equal(kept?.kind, "number");
	assert.equal(kept?.text, "3");
});

it("opens the map, filters and searches questions, and jumps to one", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(<GrillForm {...makeProps()} />);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-map-toggle]") !== null));
	await page.user.click(document.querySelector("[data-grill-map-toggle]") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-map]") !== null));
	await page.user.click(document.querySelector("[data-grill-filter='unanswered']") ?? document.body);
	assert.equal(document.querySelectorAll("[data-grill-map-row]").length, 2);
	const search = document.querySelector("[data-grill-search]");
	assert.ok(search !== null);
	await page.user.type(search, "Anything");
	await waitFor(() => assert.equal(document.querySelectorAll("[data-grill-map-row]").length, 1));
	await page.user.click(document.querySelector("[data-grill-map-row='notes']") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-question='notes']") !== null));
});

it("moves with J/K and collapses an answered section in the map", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(<GrillForm {...makeProps()} />);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-question='stage']") !== null));
	// J moves to the next visible question, skipping the locked branch; K moves back.
	await page.user.keyboard("j");
	await waitFor(() => assert.ok(document.querySelector("[data-grill-question='notes']") !== null));
	await page.user.keyboard("k");
	await waitFor(() => assert.ok(document.querySelector("[data-grill-question='stage']") !== null));
	// Answer the only visible Setup question, open the map and collapse that answered section.
	await page.user.click(document.querySelector("[data-grill-choice='Yes']") ?? document.body);
	await waitFor(() => assert.equal(tab("instances")?.getAttribute("data-state"), "unanswered"));
	await page.user.click(document.querySelector("[data-grill-map-toggle]") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-map]") !== null));
	await waitFor(() => assert.ok(document.querySelector("[data-grill-collapse='Setup']") !== null));
	assert.ok(document.querySelector("[data-grill-map-row='stage']") !== null);
	await page.user.click(document.querySelector("[data-grill-collapse='Setup']") ?? document.body);
	await waitFor(() => assert.equal(document.querySelector("[data-grill-map-row='stage']"), null));
	await page.user.click(document.querySelector("[data-grill-collapse='Setup']") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-grill-map-row='stage']") !== null));
});
