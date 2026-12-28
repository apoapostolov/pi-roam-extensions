// The prioritize card in a browser: rank reordering, pairwise picks, point allocation with live remaining, notes
// and submission.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { PrioritizeAnswer, PrioritizeInput } from "../contract.ts";
import { PrioritizeForm } from "../prioritize-form.tsx";

type Props = RequestFormProps<PrioritizeInput, PrioritizeAnswer>;

const ITEMS = [
	{ id: "a", label: "Alpha", description: "First", unit: "", min: undefined, max: undefined },
	{ id: "b", label: "Beta", description: "", unit: "", min: undefined, max: undefined },
	{ id: "c", label: "Gamma", description: "", unit: "", min: undefined, max: undefined },
];

function makeInput(over: Partial<PrioritizeInput>): PrioritizeInput {
	return {
		title: "Order the work",
		body: "",
		mode: "rank",
		items: ITEMS,
		total: 0,
		pairs: [],
		allowTies: true,
		...over,
	};
}

function makeProps(over: Partial<Props> = {}): Props {
	return {
		request: "r1",
		workspace: "w1",
		place: "Root",
		openSheet: () => undefined,
		input: makeInput({}),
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

const rows = () =>
	Array.from(document.querySelectorAll<HTMLElement>("[data-prioritize-row]")).map((row) => row.dataset.prioritizeRow);

it("reorders a ranking and sends the order with notes", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: PrioritizeAnswer[] = [];
	page.render(<PrioritizeForm {...makeProps({ answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.ok(document.querySelector("[data-prioritize-form]") !== null));
	assert.deepEqual(rows(), ["a", "b", "c"]);
	await page.user.click(document.querySelector("[data-prioritize-down='a']") ?? document.body);
	await waitFor(() => assert.deepEqual(rows(), ["b", "a", "c"]));
	await page.user.click(document.querySelector("[data-prioritize-up='c']") ?? document.body);
	await waitFor(() => assert.deepEqual(rows(), ["b", "c", "a"]));
	const notes = document.querySelector("[data-prioritize-notes]");
	assert.ok(notes !== null);
	await page.user.type(notes, "Ship sooner");
	await page.user.click(document.querySelector("[data-prioritize-submit]") ?? document.body);
	await waitFor(() => assert.equal(sent.length, 1));
	assert.deepEqual(sent[0]!.order, ["b", "c", "a"]);
	assert.equal(sent[0]!.notes, "Ship sooner");
});

it("picks pairs and ties in a pairwise tournament", async () => {
	const input = makeInput({
		title: "Compare",
		mode: "pairwise",
		pairs: [
			{ a: "a", b: "b" },
			{ a: "b", b: "c" },
		],
	});
	const page = await componentPage({ as: "editor" });
	const sent: PrioritizeAnswer[] = [];
	page.render(<PrioritizeForm {...makeProps({ input, answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.ok(document.querySelector("[data-prioritize-pair='0']") !== null));
	assert.equal(document.querySelector<HTMLButtonElement>("[data-prioritize-pair-next]")?.disabled, true);
	await page.user.click(document.querySelector("[data-prioritize-choice='a']") ?? document.body);
	await waitFor(() =>
		assert.equal(document.querySelector<HTMLButtonElement>("[data-prioritize-pair-next]")?.disabled, false),
	);
	await page.user.click(document.querySelector("[data-prioritize-pair-next]") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-prioritize-pair='1']") !== null));
	await page.user.click(document.querySelector("[data-prioritize-choice='tie']") ?? document.body);
	await waitFor(() =>
		assert.equal(document.querySelector<HTMLButtonElement>("[data-prioritize-submit]")?.disabled, false),
	);
	await page.user.click(document.querySelector("[data-prioritize-submit]") ?? document.body);
	await waitFor(() => assert.equal(sent.length, 1));
	assert.deepEqual(sent[0]!.picks, [
		{ index: 0, choice: "a" },
		{ index: 1, choice: "tie" },
	]);
});

it("allocates points with a live remaining counter and shares", async () => {
	const input = makeInput({
		title: "Split points",
		mode: "points",
		total: 100,
	});
	const page = await componentPage({ as: "editor" });
	const sent: PrioritizeAnswer[] = [];
	page.render(<PrioritizeForm {...makeProps({ input, answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.ok(document.querySelector("[data-prioritize-form]") !== null));
	assert.match(document.querySelector("[data-prioritize-status]")?.textContent ?? "", /Remaining: 100 of 100/);
	// Send stays clickable and explains what is missing instead of silently sitting disabled.
	assert.equal(document.querySelector<HTMLButtonElement>("[data-prioritize-submit]")?.disabled, false);
	await page.user.click(document.querySelector("[data-prioritize-submit]") ?? document.body);
	await waitFor(() =>
		assert.match(document.body.textContent ?? "", /Distribute the full 100 first — 100 still unallocated/),
	);
	const first = document.querySelector<HTMLInputElement>("[data-prioritize-value='a']");
	const second = document.querySelector<HTMLInputElement>("[data-prioritize-value='b']");
	assert.ok(first !== null && second !== null);
	await page.user.type(first, "60");
	await waitFor(() =>
		assert.match(document.querySelector("[data-prioritize-status]")?.textContent ?? "", /Remaining: 40 of 100/),
	);
	assert.equal(document.querySelector("[data-prioritize-share='a']")?.textContent, "100%");
	await page.user.type(second, "40");
	await waitFor(() =>
		assert.match(document.querySelector("[data-prioritize-status]")?.textContent ?? "", /Remaining: 0 of 100/),
	);
	assert.equal(document.querySelector("[data-prioritize-share='a']")?.textContent, "60%");
	assert.equal(document.querySelector("[data-prioritize-share='b']")?.textContent, "40%");
	// Pushing A to 80 moves B back automatically so the total stays capped at 100.
	await page.user.clear(first);
	await page.user.type(first, "80");
	await waitFor(() =>
		assert.equal(document.querySelector<HTMLInputElement>("[data-prioritize-value='b']")?.value, "20"),
	);
	assert.equal(first.value, "80");
	assert.match(document.querySelector("[data-prioritize-status]")?.textContent ?? "", /Remaining: 0 of 100/);
	// Pushing B to 60 moves A back to 40.
	await page.user.clear(second);
	await page.user.type(second, "60");
	await waitFor(() =>
		assert.equal(document.querySelector<HTMLInputElement>("[data-prioritize-value='a']")?.value, "40"),
	);
	await page.user.click(document.querySelector("[data-prioritize-submit]") ?? document.body);
	await waitFor(() => assert.equal(sent.length, 1));
	assert.deepEqual(sent[0]!.scores, [
		{ id: "a", value: 40 },
		{ id: "b", value: 60 },
		{ id: "c", value: 0 },
	]);
});
