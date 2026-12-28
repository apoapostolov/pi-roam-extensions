// The target card in a browser: a branch suggestion is picked and the chosen target text is sent.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { TargetAnswer, TargetInput } from "../contract.ts";
import { TargetForm } from "../target-form.tsx";

type Props = RequestFormProps<TargetInput, TargetAnswer>;

const INPUT: TargetInput = { title: "Pick branch", body: "", parts: ["branch"], branches: ["main", "dev"] };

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

it("picks a suggested branch and sends the target text", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: TargetAnswer[] = [];
	page.render(<TargetForm {...makeProps({ answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.ok(document.querySelector("[data-target-branch-option='dev']") !== null));
	await page.user.click(document.querySelector("[data-target-branch-option='dev']") ?? document.body);
	await waitFor(() =>
		assert.equal(document.querySelector<HTMLButtonElement>("[data-target-submit]")?.disabled, false),
	);
	await page.user.click(document.querySelector("[data-target-submit]") ?? document.body);
	await waitFor(() => assert.equal(sent.length, 1));
	assert.equal(sent[0]!.text, "Target: Pick branch\nbranch: dev");
});

it("lists the current session and lets the target be submitted", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: TargetAnswer[] = [];
	const input: TargetInput = { title: "Hand off", body: "", parts: ["session"], branches: [] };
	page.render(<TargetForm {...makeProps({ input, answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.ok(document.querySelector("[data-target-session-option]") !== null));
	const option = document.querySelector<HTMLButtonElement>("[data-target-session-option]");
	assert.ok(option !== null);
	await page.user.click(option);
	await waitFor(() =>
		assert.equal(document.querySelector<HTMLButtonElement>("[data-target-submit]")?.disabled, false),
	);
	await page.user.click(document.querySelector("[data-target-submit]") ?? document.body);
	await waitFor(() => assert.equal(sent.length, 1));
	assert.match(sent[0]!.text, /session: /);
});
