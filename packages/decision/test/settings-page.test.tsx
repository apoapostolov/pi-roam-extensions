// The Decision API Settings part in a page: the Provider and Classifier model dropdowns, the provider list with key
// state and model count, the timeout setting, the Add provider button, and read-only mode without write controls.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import type { ReactNode } from "react";
import type { ProviderSummary } from "../contract.ts";
import { DecisionSettings } from "../settings.tsx";

function watchable<T>(get: () => T) {
	return {
		get value() {
			return get();
		},
		watch: async () => ({ start: () => undefined, stop: () => undefined }),
	};
}

type Call =
	| { readonly method: "select"; readonly provider: string; readonly model: string }
	| { readonly method: "clearSelection" }
	| { readonly method: "setTimeoutMs"; readonly ms: number };

const READY: ProviderSummary = {
	provider: "p1",
	name: "TypeSafe",
	preset: "typesafe",
	protocol: "system-one",
	baseUrl: "https://api.typesafe.ai/v1/",
	accountId: "",
	keySet: true,
	keyHint: "1234",
	models: [
		{
			id: "jev-1.16.0",
			name: "Jev 1.16",
			input: ["text", "image"],
			contextWindow: 64000,
			maxQuestions: 0,
			maxChoices: 255,
			maxLevels: 10,
			pricePerMTok: 0.021,
			free: false,
			source: "discovered",
		},
	],
	modelsAt: 0 as EpochMs,
	lastError: "",
};

const UNKEYED: ProviderSummary = {
	...READY,
	provider: "p2",
	name: "OpenRouter",
	preset: "openrouter",
	keySet: false,
	keyHint: "",
	models: [{ ...READY.models[0]!, id: "typesafe/jev-1.16", name: "Jev 1.16" }],
};

function fakeHeld(state: { provider: string; model: string; timeoutMs: number; providers: ProviderSummary[] }) {
	const calls: Call[] = [];
	const held = {
		data: {},
		can: {
			read: {
				provider: watchable(() => state.provider),
				model: watchable(() => state.model),
				timeoutMs: watchable(() => state.timeoutMs),
				providers: watchable(() => state.providers),
			},
			edit: {
				select: async (args: { provider: string; model: string }) => {
					calls.push({ method: "select", provider: args.provider, model: args.model });
					return null;
				},
				clearSelection: async () => {
					calls.push({ method: "clearSelection" });
					return null;
				},
				setTimeoutMs: async (args: { ms: number }) => {
					calls.push({ method: "setTimeoutMs", ms: args.ms });
					return null;
				},
			},
		},
	};
	return { held, calls };
}

function Part({ held, readOnly }: { readonly held: unknown; readonly readOnly: boolean }): ReactNode {
	const Settings = DecisionSettings as unknown as (props: {
		readonly held: unknown;
		readonly readOnly: boolean;
		readonly workspace: string;
	}) => ReactNode;
	return <Settings held={held} readOnly={readOnly} workspace="pi" />;
}

it("draws the Provider and Classifier model dropdowns, the provider list with Edit and the Add provider button", async () => {
	const page = await componentPage({ as: "editor" });
	const { held } = fakeHeld({ provider: "", model: "", timeoutMs: 10000, providers: [READY, UNKEYED] });
	page.render(<Part held={held} readOnly={false} />);
	await waitFor(() => assert.ok(document.querySelector("[data-decision-provider-pick]") !== null));
	assert.ok(document.querySelector("[data-decision-model-pick]") !== null, "the classifier model dropdown is drawn");
	const text = document.body.textContent ?? "";
	assert.match(text, /Provider/);
	assert.match(text, /Classifier model/);
	assert.match(text, /TypeSafe/);
	assert.match(text, /Key saved, ending in 1234/);
	assert.match(text, /1 model/);
	assert.match(text, /No key set/);
	assert.match(text, /Only classifier models/);
	assert.match(text, /Jev answers in well under a second/);
	assert.ok(document.querySelector('[aria-label="Edit"]') !== null, "the provider row's Edit action is drawn");
	assert.ok(
		[...document.querySelectorAll("button")].some((button) => button.textContent === "Add provider"),
		"Add provider is drawn",
	);
});

it("saves the timeout through the Save button", async () => {
	const page = await componentPage({ as: "editor" });
	const { held, calls } = fakeHeld({ provider: "", model: "", timeoutMs: 10000, providers: [READY] });
	page.render(<Part held={held} readOnly={false} />);
	await waitFor(() => assert.ok(document.querySelector("[data-decision-timeout]") !== null));
	const input = document.querySelector<HTMLInputElement>("[data-decision-timeout]");
	assert.ok(input !== null, "the timeout input is drawn");
	const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
	setter?.call(input, "20000");
	input.dispatchEvent(new Event("input", { bubbles: true }));
	const save = [...document.querySelectorAll("button")].find((button) => button.textContent === "Save");
	assert.ok(save !== undefined, "Save is drawn");
	await page.user.click(save);
	await waitFor(() => assert.ok(calls.some((call) => call.method === "setTimeoutMs" && call.ms === 20000)));
});

it("shows the selected model in the classifier dropdown and no separate current-selection row", async () => {
	const page = await componentPage({ as: "editor" });
	const { held } = fakeHeld({
		provider: "p1",
		model: "jev-1.16.0",
		timeoutMs: 10000,
		providers: [READY],
	});
	page.render(<Part held={held} readOnly={false} />);
	await waitFor(() => assert.ok(document.querySelector("[data-decision-model-pick]") !== null));
	assert.equal(document.querySelector("[data-decision-selection]"), null);
	assert.equal(document.querySelector('[aria-label="Clear"]'), null);
	assert.doesNotMatch(document.body.textContent ?? "", /Current selection/);
	// The classifier model dropdown shows the chosen model's name.
	assert.match(document.body.textContent ?? "", /Jev 1.16/);
});

it("draws no write controls read only", async () => {
	const page = await componentPage({ as: "editor" });
	const { held } = fakeHeld({ provider: "p1", model: "jev-1.16.0", timeoutMs: 10000, providers: [READY] });
	page.render(<Part held={held} readOnly />);
	await waitFor(() => assert.ok(document.querySelector("[data-decision-settings]") !== null));
	assert.equal(document.querySelector('[aria-label="Edit"]'), null);
	assert.equal(
		[...document.querySelectorAll("button")].some((button) => button.textContent === "Add provider"),
		false,
	);
	const save = [...document.querySelectorAll("button")].find((button) => button.textContent === "Save");
	assert.equal(save?.hasAttribute("disabled"), true);
});

it("opens the Add provider sheet from Add provider", async () => {
	const page = await componentPage({ as: "editor" });
	const { held } = fakeHeld({ provider: "", model: "", timeoutMs: 10000, providers: [READY] });
	page.render(<Part held={held} readOnly={false} />);
	await waitFor(() => assert.ok(document.querySelector("[data-decision-add-provider]") !== null));
	await page.user.click(document.querySelector<HTMLElement>("[data-decision-add-provider]")!);
	await waitFor(() => assert.ok(document.querySelector('[data-decision-provider-sheet="add"]') !== null));
	assert.ok(
		[...document.querySelectorAll("button")].some((button) => button.textContent === "Add"),
		"the Add button is drawn in the sheet",
	);
});

it("opens the Edit provider sheet from a provider row's Edit action", async () => {
	const page = await componentPage({ as: "editor" });
	const { held } = fakeHeld({ provider: "", model: "", timeoutMs: 10000, providers: [READY] });
	page.render(<Part held={held} readOnly={false} />);
	await waitFor(() => assert.ok(document.querySelector('[aria-label="Edit"]') !== null));
	await page.user.click(document.querySelector<HTMLElement>('[aria-label="Edit"]')!);
	await waitFor(() => assert.ok(document.querySelector('[data-decision-provider-sheet="edit"]') !== null));
	assert.ok(
		[...document.querySelectorAll("button")].some((button) => button.textContent === "Edit"),
		"the Edit button is drawn in the sheet",
	);
});

it("hides the Manage heading and delete hint on a settings face with our stylesheet", async () => {
	const page = await componentPage({ as: "editor" });
	const { held } = fakeHeld({ provider: "", model: "", timeoutMs: 10000, providers: [READY] });
	page.render(
		<div data-things-thing-settings="here">
			<Part held={held} readOnly={false} />
			<h3 id="manage-heading">Manage</h3>
			<ul data-things-manage="">
				<li>
					<button id="rename-row" type="button">
						Rename
					</button>
				</li>
			</ul>
			<div data-things-manage-note="delete" id="manage-note">
				Delete removes it for everyone, everywhere.
			</div>
		</div>,
	);
	await waitFor(() => assert.ok(document.querySelector("[data-decision-settings]") !== null));
	assert.equal(getComputedStyle(document.querySelector<HTMLElement>("#manage-heading")!).display, "none");
	assert.equal(getComputedStyle(document.querySelector<HTMLElement>("#manage-note")!).display, "none");
	assert.notEqual(getComputedStyle(document.querySelector<HTMLElement>("#rename-row")!).display, "none");
});
