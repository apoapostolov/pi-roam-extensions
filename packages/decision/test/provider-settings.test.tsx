// The provider Settings part in a page: the endpoint save, the write-only key field and its Remove action, the
// classifier model list, refreshing and testing a model (the test button turns positive with its speed on success).

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import type { ReactNode } from "react";
import type { ModelEntry, TestResult } from "../contract.ts";
import { DecisionProviderSettings } from "../provider-settings.tsx";

function watchable<T>(get: () => T) {
	return {
		get value() {
			return get();
		},
		watch: async () => ({ start: () => undefined, stop: () => undefined }),
	};
}

const JEVA: ModelEntry = {
	id: "jev-1.16.0",
	name: "Jev 1.16",
	input: ["text", "image"],
	contextWindow: 64000,
	maxQuestions: 0,
	maxChoices: 255,
	maxLevels: 10,
	pricePerMTok: 0.021,
	free: false,
	source: "bundled",
};

type Call =
	| { readonly method: "setKey"; readonly key: string }
	| { readonly method: "removeKey" }
	| { readonly method: "setEndpoint"; readonly baseUrl: string; readonly accountId: string }
	| { readonly method: "refreshModels" }
	| { readonly method: "test"; readonly model: string | undefined };

function fakeHeld(state: {
	keySet: boolean;
	keyHint: string;
	baseUrl?: string;
	models: ModelEntry[];
	lastError?: string;
}) {
	const calls: Call[] = [];
	const testResult: TestResult = {
		ok: true,
		model: "jev-1.16.0",
		latencyMs: 42,
		stopReason: "stop",
		probability: 0.9,
	};
	const held = {
		data: {},
		can: {
			read: {
				label: watchable(() => "TypeSafe"),
				preset: watchable(() => "typesafe"),
				protocol: watchable(() => "system-one"),
				baseUrl: watchable(() => state.baseUrl ?? "https://api.typesafe.ai/v1/"),
				accountId: watchable(() => ""),
				keySet: watchable(() => state.keySet),
				keyHint: watchable(() => state.keyHint),
				models: watchable(() => state.models),
				modelsAt: watchable(() => 0),
				lastError: watchable(() => state.lastError ?? ""),
			},
			connect: {
				setKey: async (args: { key: string }) => {
					calls.push({ method: "setKey", key: args.key });
					return null;
				},
				removeKey: async () => {
					calls.push({ method: "removeKey" });
					return null;
				},
				setEndpoint: async (args: { baseUrl: string; accountId: string }) => {
					calls.push({ method: "setEndpoint", baseUrl: args.baseUrl, accountId: args.accountId });
					return null;
				},
			},
			manage: {
				refreshModels: async () => {
					calls.push({ method: "refreshModels" });
					return state.models;
				},
				test: async (args: { model?: string }) => {
					calls.push({ method: "test", model: args.model });
					return testResult;
				},
			},
		},
	};
	return { held, calls };
}

function Part({ held, readOnly }: { readonly held: unknown; readonly readOnly: boolean }): ReactNode {
	const Settings = DecisionProviderSettings as unknown as (props: {
		readonly held: unknown;
		readonly readOnly: boolean;
	}) => ReactNode;
	return <Settings held={held} readOnly={readOnly} />;
}

const buttonNamed = (name: string): HTMLElement | undefined =>
	[...document.querySelectorAll<HTMLElement>("button")].find((button) => button.textContent === name);

it("saves a trimmed key into the write-only field and shows only its ending", async () => {
	const page = await componentPage({ as: "editor" });
	const { held, calls } = fakeHeld({ keySet: false, keyHint: "", models: [JEVA] });
	page.render(<Part held={held} readOnly={false} />);
	await waitFor(() => assert.ok(document.querySelector("[data-decision-provider-key]") !== null));
	assert.match(document.body.textContent ?? "", /No key set/);
	const field = document.querySelector<HTMLElement>("[data-decision-provider-key]");
	assert.equal(field?.getAttribute("type"), "password");
	assert.ok(field !== null, "the key input is drawn");
	await page.user.type(field, "  ts-test-key-1234  ");
	await waitFor(() => assert.equal(buttonNamed("Save key")?.hasAttribute("disabled"), false));
	await page.user.click(buttonNamed("Save key")!);
	await waitFor(() => assert.ok(calls.some((call) => call.method === "setKey" && call.key === "ts-test-key-1234")));
});

it("removes a saved key, saves the endpoint, refreshes and tests a model with a positive test button", async () => {
	const page = await componentPage({ as: "editor" });
	const { held, calls } = fakeHeld({ keySet: true, keyHint: "1234", models: [JEVA] });
	page.render(<Part held={held} readOnly={false} />);
	await waitFor(() => assert.ok(document.querySelector("[data-decision-provider-model]") !== null));
	assert.match(document.body.textContent ?? "", /Key saved, ending in 1234/);
	assert.match(document.body.textContent ?? "", /Jev 1.16/);
	// The endpoint is edited in one row; Save endpoint sits below it, not beside the input; no duplicate Connection line.
	assert.equal(document.querySelector("[data-decision-provider-endpoint-save]"), null);
	const endpoint = document.querySelector<HTMLElement>("[data-decision-provider-address]");
	const saveEndpoint = buttonNamed("Save endpoint");
	assert.ok(endpoint !== null && saveEndpoint !== undefined, "the endpoint and its Save endpoint button are drawn");
	assert.ok(
		(endpoint.compareDocumentPosition(saveEndpoint) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
		"Save endpoint comes after the endpoint field",
	);
	assert.equal(endpoint.closest("li")?.contains(saveEndpoint), false, "Save endpoint is below the endpoint row");
	assert.match(getComputedStyle(saveEndpoint.parentElement!).justifyContent, /end$/);
	const modelsHead = document.querySelector<HTMLElement>("[data-decision-models-head]");
	assert.ok(modelsHead !== null, "the classifier models heading row is drawn");
	assert.equal(getComputedStyle(modelsHead).display, "flex");
	assert.equal(getComputedStyle(modelsHead).alignItems, "center");
	assert.equal(getComputedStyle(modelsHead.firstElementChild!).flexGrow, "1");
	assert.ok(modelsHead.contains(buttonNamed("Refresh models") ?? null), "Refresh models sits on the heading row");
	assert.equal(modelsHead.lastElementChild, buttonNamed("Refresh models"));
	assert.equal(document.querySelector("[data-decision-provider-add-model]"), null);
	assert.equal(document.querySelector('[aria-label="Remove"]'), null);
	assert.doesNotMatch(document.body.textContent ?? "", /1 classifier models/);
	await page.user.click(document.querySelector<HTMLElement>('[aria-label="Remove key"]')!);
	await waitFor(() => assert.ok(calls.some((call) => call.method === "removeKey")));
	await page.user.click(saveEndpoint);
	await waitFor(() => assert.ok(calls.some((call) => call.method === "setEndpoint")));
	await page.user.click(buttonNamed("Refresh models")!);
	await waitFor(() => assert.ok(calls.some((call) => call.method === "refreshModels")));
	await page.user.click(buttonNamed("Test")!);
	await waitFor(() => assert.ok(calls.some((call) => call.method === "test" && call.model === "jev-1.16.0")));
	await waitFor(() => assert.ok(buttonNamed("Test (Success ● 42 ms)") !== undefined));
	assert.equal(buttonNamed("Test (Success ● 42 ms)")?.getAttribute("data-semantic"), "positive");
});

it("draws no write controls read only and shows the last error", async () => {
	const page = await componentPage({ as: "editor" });
	const { held } = fakeHeld({ keySet: false, keyHint: "", models: [], lastError: "unauthorized" });
	page.render(<Part held={held} readOnly />);
	await waitFor(() => assert.ok(document.querySelector("[data-decision-provider-settings]") !== null));
	assert.equal(document.querySelector("[data-decision-provider-key]"), null);
	assert.equal(document.querySelector("[data-decision-provider-add-model]"), null);
	assert.equal(buttonNamed("Test"), undefined);
	assert.equal(buttonNamed("Refresh models"), undefined);
	assert.match(document.body.textContent ?? "", /Last error: unauthorized/);
	assert.match(document.body.textContent ?? "", /No classifier models yet/);
});
