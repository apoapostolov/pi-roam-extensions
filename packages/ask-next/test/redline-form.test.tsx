// The redline review card in a browser: blocks, accept/reject/edit decisions, comments, verdict inference and submit.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { RedlineAnswer, RedlineInput } from "../contract.ts";
import { RedlineForm } from "../redline-form.tsx";

type Props = RequestFormProps<RedlineInput, RedlineAnswer>;

const INPUT: RedlineInput = {
	title: "Release notes",
	intro: "",
	mode: "sections",
	blocks: [
		{ title: "Intro", body: "Welcome." },
		{ title: "Details", body: "Details here." },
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

it("requires every block decided and sends accept/reject/edit with inferred verdict", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: RedlineAnswer[] = [];
	page.render(<RedlineForm {...makeProps({ answer: async (value) => void sent.push(value) })} />);
	await waitFor(() => assert.ok(document.querySelector("[data-redline-block='0']") !== null));
	const submit = () => document.querySelector<HTMLButtonElement>("[data-redline-submit]");
	assert.equal(submit()?.disabled, true);
	await page.user.click(document.querySelector("[data-redline-accept='0']") ?? document.body);
	await waitFor(() =>
		assert.equal(document.querySelector("[data-redline-block='0']")?.getAttribute("data-redline-decision"), "accept"),
	);
	assert.equal(submit()?.disabled, true);
	await page.user.click(document.querySelector("[data-redline-edit-button='1']") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-redline-edit='1']") !== null));
	const edit = document.querySelector<HTMLTextAreaElement>("[data-redline-edit='1']");
	assert.ok(edit !== null);
	const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
	setter?.call(edit, "More detailed.");
	edit.dispatchEvent(new Event("input", { bubbles: true }));
	const comment = document.querySelector<HTMLTextAreaElement>("[data-redline-comment='1']");
	assert.ok(comment !== null);
	await page.user.type(comment, "Needs specifics");
	await waitFor(() => assert.equal(submit()?.disabled, false));
	await waitFor(() =>
		assert.equal(document.querySelector("[data-redline-verdict='changes']")?.getAttribute("aria-checked"), "true"),
	);
	await page.user.click(submit() ?? document.body);
	await waitFor(() => assert.equal(sent.length, 1));
	assert.equal(sent[0]!.verdict, "changes");
	assert.equal(sent[0]!.blocks[0]?.decision, "accept");
	assert.equal(sent[0]!.blocks[1]?.decision, "edit");
	assert.match(sent[0]!.blocks[1]?.edited ?? "", /More detailed\./);
	assert.equal(sent[0]!.blocks[1]?.comment, "Needs specifics");
});
