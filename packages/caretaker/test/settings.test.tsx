// Caretaker's Settings part in a real page on a real Pi: the seeded Caretaker thing draws the automatic cleanup switch
// (off by default) and the age dropdown (30 days by default); turning the switch and picking an age write the thing
// and stay written after the page draws again.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { CaretakerSettingsKind } from "../contract.ts";

it("draws the cleanup switch and the age dropdown and saves both", async () => {
	const page = await componentPage({ as: "owner" });
	const places = await page.things.placesIn(page.pi);
	const seeded = places.find((place) => place.kind === CaretakerSettingsKind.name);
	assert.ok(seeded !== undefined, "the plugin seeds one settings thing in Pi");
	const draw = () => page.render(<ThingPart part="Settings" thing={seeded.thing} workspace={page.pi} />);
	draw();
	await waitFor(() => assert.ok(document.querySelector("[data-caretaker-cleanup]") !== null));
	assert.ok(document.querySelector("[data-caretaker-days]") !== null, "the age dropdown is drawn");
	const text = document.body.textContent ?? "";
	assert.match(text, /Automatically Clean Archived Threads/);
	assert.match(text, /Delete archived sessions older than/);
	assert.match(text, /30 days/);
	const cleanup = () => document.querySelector<HTMLElement>("[data-caretaker-cleanup]");
	assert.equal(cleanup()?.getAttribute("aria-checked"), "false", "automatic cleanup starts off");
	await page.user.click(cleanup() ?? document.body);
	await waitFor(() => assert.equal(cleanup()?.getAttribute("aria-checked"), "true"));
	// The age dropdown opens and offers the six ages, picked at 60 days.
	await page.user.click(
		document.querySelector<HTMLElement>('[data-caretaker-days] [role="combobox"]') ?? document.body,
	);
	await waitFor(() => assert.ok(document.querySelector('[data-pick-option="60"]') !== null));
	assert.deepEqual(
		[...document.querySelectorAll<HTMLElement>("[data-pick-option]")].map((option) => option.textContent),
		["3 days", "7 days", "14 days", "30 days", "60 days", "90 days"],
	);
	await page.user.click(document.querySelector<HTMLElement>('[data-pick-option="60"]') ?? document.body);
	await waitFor(() =>
		assert.equal(document.querySelector("[data-caretaker-days]")?.getAttribute("data-caretaker-days"), "60"),
	);
	// Drawn again from the server: both changes were saved, not only shown.
	page.render(null);
	draw();
	await waitFor(() => assert.equal(cleanup()?.getAttribute("aria-checked"), "true"));
	assert.equal(document.querySelector("[data-caretaker-days]")?.getAttribute("data-caretaker-days"), "60");
});
