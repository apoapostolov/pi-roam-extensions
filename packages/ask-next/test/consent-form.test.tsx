// The consent card in a browser: exact action preview, impacts and risk, scope choice, typed phrase for high risk,
// and the decision posted to the server route.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { ConsentForm } from "../consent-form.tsx";
import { CONSENT_STORE_PATH, type ConsentAnswer, type ConsentInput } from "../contract.ts";

type Props = RequestFormProps<ConsentInput, ConsentAnswer>;

const INPUT: ConsentInput = {
	action: { kind: "command", summary: "Delete build directory", details: "rm -rf build" },
	impacts: ["Removes build artifacts", "Cannot be undone"],
	risk: "high",
	scopes: ["once", "session"],
	phrase: "DELETE BUILD",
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

it("shows the action, requires the typed phrase, picks a scope and posts the decision", async () => {
	const page = await componentPage({ as: "editor" });
	let posted: { url: string; body: Record<string, unknown> } | undefined;
	const original = globalThis.fetch;
	globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
		posted = { url: String(url), body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown> };
		return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response;
	}) as typeof fetch;
	try {
		page.render(<ConsentForm {...makeProps()} />);
		await waitFor(() => assert.ok(document.querySelector("[data-consent-form]") !== null));
		assert.match(document.body.textContent ?? "", /Delete build directory/);
		assert.match(document.body.textContent ?? "", /Removes build artifacts/);
		assert.match(document.body.textContent ?? "", /High risk/);
		assert.equal(document.querySelector("[data-consent-details]")?.textContent, "rm -rf build");
		const allow = document.querySelector<HTMLButtonElement>("[data-consent-allow]");
		assert.ok(allow !== null);
		assert.equal(allow.disabled, false);
		assert.match(document.body.textContent ?? "", /Type "DELETE BUILD" exactly, then click Allow/);
		// Without the typed phrase, Allow is clickable but refuses to send and shows the mismatch.
		await page.user.click(allow);
		await waitFor(() => assert.match(document.body.textContent ?? "", /The typed phrase does not match/));
		assert.equal(posted === undefined, true);
		await page.user.click(document.querySelector("[data-consent-scope='session']") ?? document.body);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-consent-scope='session']")?.getAttribute("aria-checked"), "true"),
		);
		const phrase = document.querySelector<HTMLInputElement>("[data-consent-phrase]");
		assert.ok(phrase !== null);
		await page.user.type(phrase, "DELETE BUILD");
		await waitFor(() => assert.match(document.body.textContent ?? "", /Phrase matches\./));
		await page.user.click(allow);
		await waitFor(() => assert.ok(posted !== undefined));
		assert.equal(posted?.url, CONSENT_STORE_PATH);
		assert.deepEqual(posted?.body, {
			request: "r1",
			decision: "allow",
			scope: "session",
			typed: "DELETE BUILD",
			reason: "",
		});
	} finally {
		globalThis.fetch = original;
	}
});

it("sends a denial with the reason", async () => {
	const page = await componentPage({ as: "editor" });
	let posted: Record<string, unknown> | undefined;
	const original = globalThis.fetch;
	globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
		posted = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
		return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response;
	}) as typeof fetch;
	try {
		page.render(<ConsentForm {...makeProps()} />);
		await waitFor(() => assert.ok(document.querySelector("[data-consent-reason]") !== null));
		const reason = document.querySelector<HTMLTextAreaElement>("[data-consent-reason]");
		assert.ok(reason !== null);
		await page.user.type(reason, "Too risky");
		const deny = document.querySelector<HTMLButtonElement>("[data-consent-deny]");
		assert.ok(deny !== null);
		await page.user.click(deny);
		await waitFor(() => assert.ok(posted !== undefined));
		assert.equal(posted?.decision, "deny");
		assert.equal(posted?.reason, "Too risky");
	} finally {
		globalThis.fetch = original;
	}
});
