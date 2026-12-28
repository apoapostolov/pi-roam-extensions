// What the Add and Edit provider sheets accept: keyed presets need a key, a typed key must be long enough, an
// endpoint is needed when a custom one has no preset default, and Cloudflare needs its account id.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import {
	DecisionProviderAddSheet,
	MIN_PROVIDER_KEY,
	providerAddProblem,
	providerEditProblem,
} from "../provider-sheet.tsx";

it("needs a long-enough key for a keyed preset and accepts a keyless custom endpoint", () => {
	assert.equal(MIN_PROVIDER_KEY, 8);
	assert.equal(providerAddProblem("typesafe", "", "", ""), "makeKeyRequired");
	assert.equal(providerAddProblem("typesafe", "short", "", ""), "keyTooShort");
	assert.equal(providerAddProblem("typesafe", "ts-test-key-1234", "", ""), undefined);
	assert.equal(providerAddProblem("custom", "", "", ""), "makeAddressRequired");
	assert.equal(providerAddProblem("custom", "", "http://localhost:8000/v1", ""), undefined);
	assert.equal(providerAddProblem("cloudflare", "cf-test-key-1234", "", ""), "makeAccountRequired");
	assert.equal(providerAddProblem("cloudflare", "cf-test-key-1234", "", "acct123"), undefined);
	assert.equal(providerAddProblem("nope", "", "", ""), "makeAddressRequired");
});

it("needs an endpoint and a long-enough replacement key when editing a saved provider", () => {
	assert.equal(providerEditProblem("typesafe", "", "https://api.typesafe.ai/v1/", ""), undefined);
	assert.equal(providerEditProblem("typesafe", "short", "https://api.typesafe.ai/v1/", ""), "keyTooShort");
	assert.equal(providerEditProblem("typesafe", "", "   ", ""), "makeAddressRequired");
	assert.equal(
		providerEditProblem("cloudflare", "cf-test-key-1234", "https://api.cloudflare.com/client/v4", ""),
		"makeAccountRequired",
	);
	assert.equal(
		providerEditProblem("cloudflare", "", "https://api.cloudflare.com/client/v4/accounts/acct123", "acct123"),
		undefined,
	);
});

it("draws the Add sheet titled by the preset's name with an Add button and no name field", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(
		<DecisionProviderAddSheet workspace={"pi" as WorkspaceId} onAdded={() => undefined} onClose={() => undefined} />,
	);
	await waitFor(() => assert.ok(document.querySelector("[data-decision-provider-sheet]") !== null));
	const text = document.body.textContent ?? "";
	assert.match(text, /TypeSafe Jev/);
	assert.ok(document.querySelector("[data-decision-sheet-key]") !== null, "the key field is drawn");
	assert.equal(document.querySelector("[data-decision-sheet-name]"), null);
	assert.ok(
		[...document.querySelectorAll("button")].some((button) => button.textContent === "Add"),
		"the Add button is drawn",
	);
});
