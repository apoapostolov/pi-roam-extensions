// The secret card in a browser: a masked field posts the value to the vault route, sends only the reference as the
// answer, and never keeps the secret in the card's value after storing.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { SECRET_STORE_PATH, type SecretAnswer, type SecretInput } from "../contract.ts";
import { SecretForm } from "../secret-form.tsx";

type Props = RequestFormProps<SecretInput, SecretAnswer>;

const INPUT: SecretInput = { name: "Deploy key", description: "Used for deploys", replace: false };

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

it("stores a secret through the route and answers only the reference", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: SecretAnswer[] = [];
	let posted: { url: string; body: Record<string, unknown> } | undefined;
	const original = globalThis.fetch;
	globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
		posted = { url: String(url), body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown> };
		return {
			ok: true,
			status: 200,
			json: async () => ({ ref: "secret_abc123", name: "Deploy key", hint: "9876" }),
		} as Response;
	}) as typeof fetch;
	try {
		page.render(<SecretForm {...makeProps({ answer: async (value) => void sent.push(value) })} />);
		await waitFor(() => assert.ok(document.querySelector("[data-secret-input]") !== null));
		const field = document.querySelector<HTMLInputElement>("[data-secret-input]");
		assert.ok(field !== null);
		assert.equal(field.type, "password");
		await page.user.type(field, "deploy-secret-9876");
		const submit = document.querySelector<HTMLButtonElement>("[data-secret-submit]");
		assert.ok(submit !== null);
		await waitFor(() => assert.equal(submit.disabled, false));
		await page.user.click(submit);
		await waitFor(() => assert.equal(sent.length, 1));
		assert.equal(posted?.url, SECRET_STORE_PATH);
		assert.equal(posted?.body.value, "deploy-secret-9876");
		assert.equal(posted?.body.replace, false);
		assert.match(sent[0]!.text, /secret_abc123/);
		assert.equal(JSON.stringify(sent[0]).includes("deploy-secret-9876"), false);
		await waitFor(() => assert.equal(document.querySelector<HTMLInputElement>("[data-secret-input]")?.value, ""));
	} finally {
		globalThis.fetch = original;
	}
});

it("shows the exists message when the route refuses a second store", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: SecretAnswer[] = [];
	const original = globalThis.fetch;
	globalThis.fetch = (async () => ({
		ok: false,
		status: 409,
		json: async () => ({ error: "exists", hint: "9876" }),
	})) as unknown as typeof fetch;
	try {
		page.render(<SecretForm {...makeProps({ answer: async (value) => void sent.push(value) })} />);
		await waitFor(() => assert.ok(document.querySelector("[data-secret-input]") !== null));
		const field = document.querySelector<HTMLInputElement>("[data-secret-input]");
		assert.ok(field !== null);
		await page.user.type(field, "another-secret");
		const submit = document.querySelector<HTMLButtonElement>("[data-secret-submit]");
		assert.ok(submit !== null);
		await waitFor(() => assert.equal(submit.disabled, false));
		await page.user.click(submit);
		await waitFor(() => assert.match(document.body.textContent ?? "", /replace: true/));
		assert.equal(sent.length, 0);
	} finally {
		globalThis.fetch = original;
	}
});
