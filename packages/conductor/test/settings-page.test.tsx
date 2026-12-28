// The Conductor tools kind's one Settings page in a real Chromium page on a real Pi: the eighteen tool switches in
// their groups, Basic/Advanced/Expert views of the place policy, saving a model reference and a guardrail switch,
// resetting the policy behind its confirmation, and the expert raw JSON editor.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { CONDUCTOR_SWITCHES, ConductorToolsKind } from "../contract.ts";

it("draws the Conductor Settings page: switches, policy views, saving, clamping note and reset confirmation", async () => {
	const page = await componentPage({ as: "owner" });
	const places = await page.things.placesIn(page.pi);
	const seeded = places.find((place) => place.kind === ConductorToolsKind.name);
	assert.ok(seeded !== undefined, "the plugin seeds one Conductor tools thing in Pi");
	const draw = () => page.render(<ThingPart part="Settings" thing={seeded.thing} workspace={page.pi} />);
	draw();
	await waitFor(() => assert.ok(document.querySelector('[data-switch="init"]') !== null));
	for (const name of CONDUCTOR_SWITCHES) {
		assert.ok(document.querySelector(`[data-switch="${name}"]`) !== null, `the ${name} switch is drawn`);
	}
	const text = document.body.textContent ?? "";
	for (const words of [
		"Conductor",
		"Plan & track",
		"Defaults for new orchestrations",
		"Profile for new objectives",
		"222,000 tokens",
	]) {
		assert.ok(text.includes(words), `the page says "${words}"`);
	}
	// Basic view hides the guardrails; Advanced draws them.
	assert.ok(document.querySelector('[data-policy-group="guardrails"]') === null, "guardrails are advanced");
	await page.user.click(document.querySelector('[data-policy-mode="advanced"]') ?? document.body);
	await waitFor(() => assert.ok(document.querySelector('[data-policy-group="guardrails"]') !== null));
	const advancedText = document.body.textContent ?? "";
	for (const words of ["Highest concurrency allowed", "Forbidden subagent tools", "Allow delegating to subagents"]) {
		assert.ok(advancedText.includes(words), `the advanced page says "${words}"`);
	}
	// Expert draws the raw JSON editor.
	await page.user.click(document.querySelector('[data-policy-mode="expert"]') ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-policy-raw]") !== null));
	assert.ok((document.body.textContent ?? "").includes("Raw policy JSON"));

	// Edit a model reference row and save it; it stays saved after the page draws again.
	const lightInput = document.querySelector<HTMLInputElement>("[data-policy-model-light]");
	assert.ok(lightInput !== null, "the light model input is drawn");
	await page.user.type(lightInput, "faux/faux-1");
	await waitFor(() => assert.ok(document.querySelector('[data-policy-save="light"]') !== null));
	await page.user.click(document.querySelector('[data-policy-save="light"]') ?? document.body);
	await waitFor(() =>
		assert.equal(document.querySelector<HTMLInputElement>("[data-policy-model-light]")?.value, "faux/faux-1"),
	);
	page.render(null);
	draw();
	await waitFor(() =>
		assert.equal(
			document.querySelector<HTMLInputElement>("[data-policy-model-light]")?.value,
			"faux/faux-1",
			"the saved model reference survived a redraw from the server",
		),
	);

	// Flip the delegation guardrail switch off; it saves and survives a redraw.
	await page.user.click(document.querySelector('[data-policy-mode="advanced"]') ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-policy-allow-delegation]") !== null));
	const delegation = () => document.querySelector<HTMLElement>("[data-policy-allow-delegation]");
	assert.equal(delegation()?.getAttribute("aria-checked"), "true", "delegation starts allowed");
	await page.user.click(delegation() ?? document.body);
	await waitFor(() => assert.equal(delegation()?.getAttribute("aria-checked"), "false"));
	page.render(null);
	draw();
	await page.user.click(document.querySelector('[data-policy-mode="advanced"]') ?? document.body);
	await waitFor(() =>
		assert.equal(
			document.querySelector("[data-policy-allow-delegation]")?.getAttribute("aria-checked"),
			"false",
			"the guardrail switch survived a redraw",
		),
	);

	// Reset the policy behind its confirmation: the guardrail returns to its default, the model reference clears.
	await page.user.click(document.querySelector("[data-policy-reset-button]") ?? document.body);
	await waitFor(() => assert.ok(document.querySelector("[data-policy-reset-confirm]") !== null));
	await page.user.click(document.querySelector("[data-policy-reset-confirm]") ?? document.body);
	await waitFor(() =>
		assert.equal(
			document.querySelector("[data-policy-allow-delegation]")?.getAttribute("aria-checked"),
			"true",
			"reset restored delegation",
		),
	);
	await waitFor(() =>
		assert.equal(
			document.querySelector<HTMLInputElement>("[data-policy-model-light]")?.value,
			"",
			"reset restored the empty model reference",
		),
	);
});
