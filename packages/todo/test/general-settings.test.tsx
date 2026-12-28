// The Todo general Settings page in a real browser: the seeded settings thing, Markdown management off by default,
// and a switch that saves its change and stays on after the page draws again.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { TodoSettingsKind } from "../contract.ts";

it("shows Markdown management off by default and saves turning it on", async () => {
	const page = await componentPage({ as: "owner" });
	const places = await page.things.placesIn(page.pi);
	const seeded = places.find((place) => place.kind === TodoSettingsKind.name);
	assert.ok(seeded !== undefined, "the plugin seeds one thing of the general settings kind in Pi");
	const draw = () => page.render(<ThingPart part="Settings" thing={seeded.thing} workspace={page.pi} />);
	draw();
	await waitFor(() => assert.ok(document.querySelector("[data-todo-markdown]") !== null));
	const text = document.body.textContent ?? "";
	for (const words of ["General settings for Todo", "Markdown management", "TODO.md"]) {
		assert.ok(text.includes(words), `the page says "${words}"`);
	}
	const markdown = () => document.querySelector<HTMLElement>("[data-todo-markdown]");
	assert.equal(markdown()?.getAttribute("aria-checked"), "false", "Markdown management starts off");
	await page.user.click(markdown() ?? document.body);
	await waitFor(() => assert.equal(markdown()?.getAttribute("aria-checked"), "true"));
	// Drawn again from the server: the change was saved, not only shown.
	page.render(null);
	draw();
	await waitFor(() =>
		assert.equal(document.querySelector("[data-todo-markdown]")?.getAttribute("aria-checked"), "true"),
	);
});
