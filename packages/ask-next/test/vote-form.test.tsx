// The vote card in a browser: choices drawn, one pick toggled, the ballot sent, and a settled tally shown.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { VoteAnswer, VoteInput } from "../contract.ts";
import { VoteForm } from "../vote-form.tsx";

type Props = RequestFormProps<VoteInput, VoteAnswer>;

const INPUT: VoteInput = {
	title: "Which feature next?",
	body: "Pick one.",
	choices: [
		{ label: "Photos", description: "Photo search for boards" },
		{ label: "Redline", description: "Document review" },
		{ label: "Dashboard", description: "Usage board" },
	],
	multiple: false,
	voters: [],
	quorum: 0,
	showVoters: false,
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

it("draws the vote choices, picks one and sends the ballot", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: VoteAnswer[] = [];
	page.render(<VoteForm {...makeProps({ answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-vote-option]").length, 3));
	const option = (label: string) => {
		const found = document.querySelector<HTMLButtonElement>(`[data-vote-option="${label}"]`);
		assert.ok(found !== null, `option ${label} drawn`);
		return found;
	};
	assert.equal(option("Photos").getAttribute("aria-checked"), "false");
	await page.user.click(option("Redline"));
	await waitFor(() => assert.equal(option("Redline").getAttribute("aria-checked"), "true"));
	assert.equal(option("Photos").getAttribute("aria-checked"), "false");
	const submit = document.querySelector<HTMLButtonElement>("[data-vote-submit]");
	assert.ok(submit !== null);
	assert.equal(submit.disabled, false);
	await page.user.click(submit);
	await waitFor(() => assert.equal(sent.length, 1));
	assert.deepEqual(sent[0], { picks: ["Redline"] });
});

it("shows the final tally once settled", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(
		<VoteForm
			{...makeProps({
				status: "resolved",
				mine: { picks: ["Photos"] },
			})}
		/>,
	);
	await waitFor(() => assert.ok(document.querySelector("[data-vote-settled]") !== null));
});
