// The tools kind's one Settings page in a page of a real browser on a real Pi: the three tool switches, the next-steps
// card's settings and the ask card's settings under their headings, each a switch row; toggling one saves it, and it
// stays saved after the page draws again.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { ASK_NEXT_SWITCHES, AskNextToolsKind } from "../contract.ts";

const SETTING_NAMES = ["recommended", "risky", "proceed", "askOther", "askComments", "askRephrase"] as const;

it("draws the tools kind's one settings page and saves a changed setting", async () => {
	const page = await componentPage({ as: "owner" });
	const places = await page.things.placesIn(page.pi);
	const seeded = places.find((place) => place.kind === AskNextToolsKind.name);
	assert.ok(seeded !== undefined, "the plugin seeds one thing of the tools kind in Pi");
	const draw = () => page.render(<ThingPart part="Settings" thing={seeded.thing} workspace={page.pi} />);
	draw();
	await waitFor(() => assert.ok(document.querySelector('[data-switch="ask"]') !== null));
	for (const name of ASK_NEXT_SWITCHES) {
		assert.ok(document.querySelector(`[data-switch="${name}"]`) !== null, `the ${name} switch is drawn`);
	}
	for (const name of SETTING_NAMES) {
		assert.ok(document.querySelector(`[data-ask-next-setting="${name}"]`) !== null, `the ${name} setting is drawn`);
	}
	const text = document.body.textContent ?? "";
	for (const heading of ["Tools", "Next steps", "Ask"]) {
		assert.ok(text.includes(heading), `the ${heading} heading is drawn`);
	}
	const risky = () => document.querySelector<HTMLElement>('[data-ask-next-setting="risky"]');
	const recommended = () => document.querySelector<HTMLElement>('[data-ask-next-setting="recommended"]');
	assert.equal(recommended()?.getAttribute("aria-checked"), "true", "recommended marks start on");
	assert.equal(risky()?.getAttribute("aria-checked"), "false", "risky marks start off");
	assert.equal(
		document.querySelector('[data-ask-next-setting="proceed"]')?.getAttribute("aria-checked"),
		"true",
		"the Proceed button starts on",
	);
	await page.user.click(risky() ?? document.body);
	await waitFor(() => assert.equal(risky()?.getAttribute("aria-checked"), "true"));
	// Drawn again from the server: the change was saved, not only shown.
	page.render(null);
	draw();
	await waitFor(() =>
		assert.equal(document.querySelector('[data-ask-next-setting="risky"]')?.getAttribute("aria-checked"), "true"),
	);
});
