// The Hemmingway settings face in a real browser: the seeded thing starts with rewriting off, no key and nothing
// spent; the owner turns rewriting on and types a key that is saved into Pi's vault (shown back only as its last four
// characters); a face opened with a key and no models listed yet fetches the list by itself (no press of Refresh
// models); choosing a model and a thinking level is saved; the remaining credit row links to the portal; removing the
// key turns rewriting off.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { HemmingwaySettingsKind } from "../contract.ts";
import { HEMMINGWAY_MODELS_URL, HEMMINGWAY_PORTAL_URL, HEMMINGWAY_URL } from "../hemmingway.ts";

const realFetch = globalThis.fetch;

/** How the stand-in answers the models list: ok, or a refusal while `failModels` is set. */
let failModels = true;

/** Stands in for the network: answers the models list (or refuses it) and the chat endpoint with one rewrite. */
function standIn(): void {
	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input);
		if (url === HEMMINGWAY_MODELS_URL) {
			if (failModels) return new Response(JSON.stringify({ error: "unavailable" }), { status: 500 });
			return new Response(
				JSON.stringify({
					object: "list",
					data: [{ id: "hemmingway-1.5" }, { id: "hemmingway-1" }, { id: "hemmingway-27b" }],
				}),
				{ status: 200 },
			);
		}
		if (url === HEMMINGWAY_URL) {
			return new Response(
				JSON.stringify({
					model: "hemmingway-1.5",
					choices: [{ message: { content: "Rewritten." } }],
					usage: { prompt_tokens: 10, completion_tokens: 4 },
				}),
				{ status: 200 },
			);
		}
		return realFetch(input, init);
	}) as typeof fetch;
}

afterEach(() => {
	globalThis.fetch = realFetch;
});

/** Sets an input's value as a person typing does, and tells React about it. */
function type(input: HTMLInputElement, value: string): void {
	const proto = Object.getPrototypeOf(input) as { value?: unknown };
	const desc = Object.getOwnPropertyDescriptor(proto, "value");
	desc?.set?.call(input, value);
	input.dispatchEvent(new Event("input", { bubbles: true }));
	input.dispatchEvent(new Event("change", { bubbles: true }));
}

it("turns rewriting on, saves a key into the vault, lists models without a press when a key has none, picks a model and a thinking level, and removes the key", async () => {
	failModels = true;
	standIn();
	const page = await componentPage({ as: "owner" });
	const places = await page.things.placesIn(page.pi);
	const seeded = places.find((place) => place.kind === HemmingwaySettingsKind.name);
	assert.ok(seeded !== undefined, "the plugin seeds one Hemmingway settings thing in Pi");
	const draw = () => page.render(<ThingPart part="Settings" thing={seeded.thing} workspace={page.pi} />);
	draw();
	await waitFor(() => assert.ok(document.querySelector("input[data-hemmingway-key]") !== null));

	const text = document.body.textContent ?? "";
	for (const words of [
		"Allow rewriting (billed per call)",
		"Hemmingway API key",
		"Model",
		"Thinking",
		"Off (thinking off)",
		"Extra high",
		"Spent in the last 24 hours",
		"Remaining credit",
		"Nothing yet",
		"Open portal",
	]) {
		assert.ok(text.includes(words), `the page says "${words}"`);
	}
	assert.ok(!text.includes("Another model"), "there is no separate model-id field");
	const portal = document.querySelector<HTMLAnchorElement>(`a[href="${HEMMINGWAY_PORTAL_URL}"]`);
	assert.ok(portal !== null, "the remaining credit row links to the portal");
	assert.equal(portal?.textContent, "Open portal");
	assert.equal(portal?.getAttribute("target"), "_blank");

	const enabled = () => document.querySelector("[data-hemmingway-enabled]");
	const checked = () => enabled()?.getAttribute("aria-checked") === "true";
	const keyField = () => document.querySelector<HTMLInputElement>("input[data-hemmingway-key]") as HTMLInputElement;
	const saveKey = () => document.querySelector<HTMLButtonElement>("button[data-hemmingway-save-key]");
	const removeKey = () => document.querySelector<HTMLElement>("[data-hemmingway-remove]");
	const model = (id: string) => document.querySelector(`[data-hemmingway-model="${id}"]`);
	const thinking = (level: string) => document.querySelector(`[data-hemmingway-thinking="${level}"]`);
	const picked = (element: Element | null) => element?.querySelector("svg") !== null;

	assert.equal(checked(), false, "rewriting is off by default");
	assert.equal(saveKey(), null, "nothing to save before a key is typed");
	assert.equal(model("hemmingway-1"), null, "no models listed before a key is saved");
	assert.equal(picked(thinking("off")), true, "thinking starts off");

	await page.user.click(enabled() as Element);
	await waitFor(() => assert.equal(checked(), true, "rewriting turned on"));

	// The key saves with the models list unavailable, so the key is set and no models are listed yet.
	type(keyField(), "sk-test-abcdef-1234");
	await waitFor(() => assert.ok(saveKey() !== null, "a typed key shows Save"));
	await page.user.click(saveKey() as HTMLButtonElement);
	await waitFor(() => assert.ok(removeKey() !== null, "the key is saved"));
	await waitFor(() => assert.ok((document.body.textContent ?? "").includes("No models listed yet")));
	assert.equal(model("hemmingway-1"), null, "no models listed while the fetch is refused");

	// Now the list answers: a face opened again fetches it by itself, with no press of Refresh models.
	failModels = false;
	page.render(null);
	draw();
	await waitFor(() => assert.ok(model("hemmingway-1") !== null, "the models listed by themselves"));
	assert.ok(picked(model("hemmingway-1")), "the preservation pass's model is picked by default");
	const afterKey = document.body.textContent ?? "";
	assert.ok(afterKey.includes("Key saved, ending in 1234"), "only the last four characters are shown");
	assert.ok(!afterKey.includes("sk-test-abcdef-1234"), "the key itself is never shown back");
	assert.ok(removeKey() !== null);

	await page.user.click(model("hemmingway-1.5") as Element);
	await waitFor(() => assert.equal(picked(model("hemmingway-1.5")), true, "the chosen model is picked"));
	await page.user.click(thinking("xhigh") as Element);
	await waitFor(() => assert.equal(picked(thinking("xhigh")), true, "the chosen thinking level is picked"));

	// Refresh models is still there for a list that changed on the account.
	await page.user.click(document.querySelector("[data-hemmingway-refresh]") as Element);
	await waitFor(() =>
		assert.notEqual(
			document.querySelector("[data-hemmingway-settings]")?.getAttribute("aria-busy"),
			"true",
			"the refreshed list is drawn",
		),
	);

	await page.user.click(removeKey() as HTMLElement);
	await waitFor(() =>
		assert.ok(document.querySelector("input[data-hemmingway-key]") !== null, "with no key the field is back"),
	);
	await waitFor(() => assert.equal(checked(), false, "removing the key turned rewriting off"));

	// Drawing the page again reads the saved state from the server.
	page.render(null);
	draw();
	await waitFor(() => assert.ok(document.querySelector("input[data-hemmingway-key]") !== null));
	assert.equal(checked(), false);
});
