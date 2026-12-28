// The preference card in a browser: one pair at a time, A/B/Tie/Neither buttons and keys, comment, submit.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { PreferAnswer, PreferInput } from "../contract.ts";
import { PreferForm } from "../prefer-form.tsx";

type Props = RequestFormProps<PreferInput, PreferAnswer>;

const INPUT: PreferInput = {
	title: "Pick a style",
	intro: "",
	pairs: [
		{
			a: { path: "", label: "Bold", description: "High contrast" },
			b: { path: "", label: "Calm", description: "" },
		},
		{
			a: { path: "", label: "Dense", description: "" },
			b: { path: "", label: "Airy", description: "" },
		},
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

it("walks both pairs, records choices and comments and sends the preference profile", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: PreferAnswer[] = [];
	page.render(<PreferForm {...makeProps({ answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.ok(document.querySelector("[data-prefer-pair='0']") !== null));
	assert.equal(document.querySelector<HTMLButtonElement>("[data-prefer-next]")?.disabled, true);
	await page.user.click(document.querySelector("[data-prefer-choice='a']") ?? document.body);
	await waitFor(() => assert.equal(document.querySelector<HTMLButtonElement>("[data-prefer-next]")?.disabled, false));
	const comment = document.querySelector("[data-prefer-comment]");
	assert.ok(comment !== null);
	await page.user.type(comment, "Stronger");
	await page.user.click(document.querySelector("[data-prefer-next]") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-prefer-pair='1']") !== null));
	await page.user.click(document.querySelector("[data-prefer-choice='tie']") ?? document.body);
	await waitFor(() =>
		assert.equal(document.querySelector<HTMLButtonElement>("[data-prefer-submit]")?.disabled, false),
	);
	await page.user.click(document.querySelector("[data-prefer-submit]") ?? document.body);
	await waitFor(() => assert.equal(sent.length, 1));
	assert.deepEqual(sent[0]!.picks, [
		{ index: 0, choice: "a", comment: "Stronger" },
		{ index: 1, choice: "tie", comment: "" },
	]);
});
