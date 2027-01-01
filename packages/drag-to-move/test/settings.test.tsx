// Drag to Move's Settings part in the real page: the switch is off by default and a person with Edit turns it on.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { DragToMoveSettingsKind } from "../contract.ts";

/** The seeded Drag to Move settings thing in Pi. */
async function settingsThing(page: ComponentPage): Promise<ThingId> {
	const places = await page.things.placesIn(page.pi);
	const seeded = places.find((place) => place.kind === DragToMoveSettingsKind.name);
	assert.ok(seeded !== undefined, "the plugin seeds one settings thing in Pi");
	return seeded.thing;
}

const toggle = () => document.querySelector<HTMLElement>("[data-drag-to-move-skip-confirm]");

it("shows Move without confirmation off by default, and turns it on", async () => {
	const page = await componentPage({ as: "owner" });
	const thing = await settingsThing(page);
	page.render(<ThingPart part="Settings" thing={thing} workspace={page.pi} />);
	await waitFor(() => assert.ok(toggle() !== null));
	assert.equal(toggle()?.getAttribute("aria-checked"), "false", "off by default");
	assert.match(document.body.textContent ?? "", /Move without confirmation/);
	await page.user.click(toggle() ?? document.body);
	await waitFor(() => assert.equal(toggle()?.getAttribute("aria-checked"), "true"));
});
