// Evidence controls in the ask card: the evidence zone appears only for flagged prompts and lists uploaded files.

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
	prompts: [{ title: "Show the error", body: "", multiple: false, choices: [], evidence: true }],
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

it("shows the evidence zone for a flagged prompt", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(<AskForm {...makeProps()} />);
	await waitFor(() => assert.ok(document.querySelector("[data-ask-evidence]") !== null));
	assert.ok(document.querySelector("[data-ask-evidence-add]") !== null);
	assert.ok(document.querySelector("[data-ask-evidence-input]") !== null);
});
