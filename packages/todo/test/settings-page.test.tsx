// The Todo tools kind's Settings page in a page of a real browser on a real Pi: the ten tool switches, the manage row
// and the note above them; switching one off saves it, and it stays off after the page draws again.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { TODO_SWITCHES, TodoToolsKind } from "../contract.ts";

it("draws the tools kind's Settings page and saves a switched-off tool", async () => {
	const page = await componentPage({ as: "owner" });
	const places = await page.things.placesIn(page.pi);
	const seeded = places.find((place) => place.kind === TodoToolsKind.name);
	assert.ok(seeded !== undefined, "the plugin seeds one thing of the tools kind in Pi");
	const draw = () => page.render(<ThingPart part="Settings" thing={seeded.thing} workspace={page.pi} />);
	draw();
	await waitFor(() => assert.ok(document.querySelector('[data-switch="create"]') !== null));
	for (const name of TODO_SWITCHES) {
		assert.ok(document.querySelector(`[data-switch="${name}"]`) !== null, `the ${name} switch is drawn`);
	}
	assert.ok(document.querySelector('[data-switch="manage"]') !== null, "the manage row is drawn");
	const text = document.body.textContent ?? "";
	for (const words of ["Todo gives the agents a task list", "Tools", "Create tasks", "Clear the list"]) {
		assert.ok(text.includes(words), `the page says "${words}"`);
	}
	const create = () => document.querySelector<HTMLElement>('[data-switch="create"]');
	assert.equal(create()?.getAttribute("aria-checked"), "true", "every tool starts switched on");
	await page.user.click(create() ?? document.body);
	await waitFor(() => assert.equal(create()?.getAttribute("aria-checked"), "false"));
	// Drawn again from the server: the change was saved, not only shown.
	page.render(null);
	draw();
	await waitFor(() =>
		assert.equal(document.querySelector('[data-switch="create"]')?.getAttribute("aria-checked"), "false"),
	);
});
