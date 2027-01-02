// The GenUI settings part in a page: the key state lines, a secret input whose Save is off until the key is long
// enough, saving through setUnsplashKey (trimmed), the Remove action when a key is set, the optional Openverse app
// credentials (client ID and secret) saved through setOpenverseKey, and read only without the controls.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import type { ReactNode } from "react";
import { GenuiPhotosSettings } from "../photos-settings.tsx";

/** A stand-in for a held value's member: reads `get()` once and never changes on its own. */
function watchable<T>(get: () => T) {
	return {
		get value() {
			return get();
		},
		watch: async () => ({ start: () => undefined, stop: () => undefined }),
	};
}

type Call =
	| { readonly method: "setUnsplashKey"; readonly key: string }
	| { readonly method: "removeUnsplashKey" }
	| { readonly method: "setOpenverseKey"; readonly id: string; readonly secret: string }
	| { readonly method: "removeOpenverseKey" };

type SettingsState = { set: boolean; hint: string; ovSet?: boolean; ovHint?: string };

/** A `held` of the settings part, recording each write it is asked to make. */
function fakeHeld(state: SettingsState) {
	const calls: Call[] = [];
	const held = {
		data: {},
		can: {
			read: {
				unsplashKeySet: watchable(() => state.set),
				unsplashKeyHint: watchable(() => state.hint),
				openverseKeySet: watchable(() => state.ovSet ?? false),
				openverseKeyHint: watchable(() => state.ovHint ?? ""),
			},
			edit: {
				setUnsplashKey: async (args: { key: string }) => {
					calls.push({ method: "setUnsplashKey", key: args.key });
					return null;
				},
				removeUnsplashKey: async () => {
					calls.push({ method: "removeUnsplashKey" });
					return null;
				},
				setOpenverseKey: async (args: { id: string; secret: string }) => {
					calls.push({ method: "setOpenverseKey", id: args.id, secret: args.secret });
					return null;
				},
				removeOpenverseKey: async () => {
					calls.push({ method: "removeOpenverseKey" });
					return null;
				},
			},
		},
	};
	return { held, calls };
}

/** Renders the settings part with a stand-in `held` (the part reads only `held.can`). */
function Part({ held, readOnly }: { readonly held: unknown; readonly readOnly: boolean }): ReactNode {
	const Settings = GenuiPhotosSettings as unknown as (props: {
		readonly held: unknown;
		readonly readOnly: boolean;
	}) => ReactNode;
	return <Settings held={held} readOnly={readOnly} />;
}

const find = (selector: string): HTMLElement => {
	const found = document.querySelector<HTMLElement>(selector);
	assert.ok(found !== null, `${selector} is drawn`);
	return found;
};

it("shows the note, the key state and a secret input whose Save waits for a key long enough", async () => {
	const page = await componentPage({ as: "editor" });
	const { held, calls } = fakeHeld({ set: false, hint: "" });
	page.render(<Part held={held} readOnly={false} />);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-unsplash-key]") !== null));
	const text = document.body.textContent ?? "";
	assert.match(text, /Unsplash when its connection and Access Key are set/);
	assert.match(text, /configured Wikimedia and Openverse connections/);
	assert.match(text, /No key set/);
	assert.equal(find("[data-genui-unsplash-key]").getAttribute("type"), "password");
	assert.equal(find("[data-genui-unsplash-save]").hasAttribute("disabled"), true);
	await page.user.type(find("[data-genui-unsplash-key]"), "  my-unsplash-key-1234  ");
	await waitFor(() => assert.equal(find("[data-genui-unsplash-save]").hasAttribute("disabled"), false));
	await page.user.click(find("[data-genui-unsplash-save]"));
	await waitFor(() => assert.equal(calls.length, 1));
	assert.deepEqual(calls[0], { method: "setUnsplashKey", key: "my-unsplash-key-1234" });
	// The field clears once the save went through.
	await waitFor(() => assert.equal((find("[data-genui-unsplash-key]") as HTMLInputElement).value, ""));
});

it("shows the key's ending when one is set and removes it through the row's action", async () => {
	const page = await componentPage({ as: "editor" });
	const { held, calls } = fakeHeld({ set: true, hint: "1234" });
	page.render(<Part held={held} readOnly={false} />);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-unsplash-state]") !== null));
	assert.match(document.body.textContent ?? "", /Key saved, ending in 1234/);
	await page.user.click(find('[aria-label="Remove key"]'));
	await waitFor(() => assert.equal(calls.length, 1));
	assert.deepEqual(calls[0], { method: "removeUnsplashKey" });
});

it("offers the optional Openverse app credentials: Client ID and secret, Save gated, and Remove when set", async () => {
	const page = await componentPage({ as: "editor" });
	const { held, calls } = fakeHeld({ set: false, hint: "", ovSet: false, ovHint: "" });
	page.render(<Part held={held} readOnly={false} />);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-openverse-id]") !== null));
	const text = document.body.textContent ?? "";
	assert.match(text, /Openverse \(optional\)/);
	assert.match(text, /No app credentials\. Openverse uses anonymous search when a search connection is configured\./);
	assert.match(text, /saved credentials require a token connection/i);
	assert.equal(find("[data-genui-openverse-secret]").getAttribute("type"), "password");
	assert.equal(find("[data-genui-openverse-save]").hasAttribute("disabled"), true);
	await page.user.type(find("[data-genui-openverse-id]"), "  app-id  ");
	await page.user.type(find("[data-genui-openverse-secret]"), "  app-secret-1  ");
	await waitFor(() => assert.equal(find("[data-genui-openverse-save]").hasAttribute("disabled"), false));
	await page.user.click(find("[data-genui-openverse-save]"));
	await waitFor(() => assert.equal(calls.length, 1));
	assert.deepEqual(calls[0], { method: "setOpenverseKey", id: "app-id", secret: "app-secret-1" });
	await waitFor(() => assert.equal((find("[data-genui-openverse-id]") as HTMLInputElement).value, ""));
});

it("shows Openverse credentials when set and removes them", async () => {
	const page2 = await componentPage({ as: "editor" });
	const second = fakeHeld({ set: false, hint: "", ovSet: true, ovHint: "1234" });
	page2.render(<Part held={second.held} readOnly={false} />);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-openverse-state]") !== null));
	assert.match(document.body.textContent ?? "", /Credentials saved, Client ID ending in 1234/);
	await page2.user.click(find('[aria-label="Remove credentials"]'));
	await waitFor(() => assert.equal(second.calls.length, 1));
	assert.deepEqual(second.calls[0], { method: "removeOpenverseKey" });
});

it("draws no controls read only", async () => {
	const page = await componentPage({ as: "editor" });
	const { held } = fakeHeld({ set: true, hint: "abcd" });
	page.render(<Part held={held} readOnly />);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-unsplash-state]") !== null));
	assert.equal(document.querySelector("[data-genui-unsplash-key]"), null);
	assert.equal(document.querySelector("[data-genui-unsplash-save]"), null);
	assert.equal(document.querySelector("[data-genui-openverse-id]"), null);
	assert.equal(document.querySelector("[data-genui-openverse-save]"), null);
	assert.equal(document.querySelector('[aria-label="Remove key"]'), null);
	assert.match(document.body.textContent ?? "", /Key saved, ending in abcd/);
});
