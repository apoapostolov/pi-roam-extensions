// The Routines Settings page in a real browser: the seeded Routines settings thing in Pi starts at 48 hours, keeps a
// saved whole number of hours (1 to 720), and refuses a value outside that range.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { DEFAULT_RUNS_HOURS, RoutinesSettingsKind } from "../contract.ts";
import { parseRunsHours } from "../settings.tsx";

it("parses whole hours within the range and nothing else", () => {
	assert.equal(DEFAULT_RUNS_HOURS, 48);
	assert.equal(parseRunsHours("48"), 48);
	assert.equal(parseRunsHours(" 1 "), 1);
	assert.equal(parseRunsHours("720"), 720);
	assert.equal(parseRunsHours("0"), undefined);
	assert.equal(parseRunsHours("721"), undefined);
	assert.equal(parseRunsHours("4.5"), undefined);
	assert.equal(parseRunsHours(""), undefined);
	assert.equal(parseRunsHours("x"), undefined);
});

/** Sets an input's value as a person typing does, and tells React about it. */
function type(input: HTMLInputElement, value: string): void {
	const proto = Object.getPrototypeOf(input) as { value?: unknown };
	const desc = Object.getOwnPropertyDescriptor(proto, "value");
	desc?.set?.call(input, value);
	input.dispatchEvent(new Event("input", { bubbles: true }));
	input.dispatchEvent(new Event("change", { bubbles: true }));
}

it("shows 48 hours by default, saves a new value, refuses an invalid one and keeps it after drawing again", async () => {
	const page = await componentPage({ as: "owner" });
	const places = await page.things.placesIn(page.pi);
	const seeded = places.find((place) => place.kind === RoutinesSettingsKind.name);
	assert.ok(seeded !== undefined, "the plugin seeds one Routines settings thing in Pi");
	const draw = () => page.render(<ThingPart part="Settings" thing={seeded.thing} workspace={page.pi} />);
	draw();
	await waitFor(() => assert.ok(document.querySelector("input[data-routines-runs-hours]") !== null));
	const text = document.body.textContent ?? "";
	for (const words of ["Runs shown (hours)", "A whole number from 1 to 720; the default is 48."])
		assert.ok(text.includes(words), `the page says "${words}"`);
	const field = () => document.querySelector<HTMLInputElement>("input[data-routines-runs-hours]") as HTMLInputElement;
	const save = () => document.querySelector<HTMLButtonElement>("button[data-routines-save]");
	assert.equal(field().value, "48", "the default is 48 hours");
	// An invalid value shows the words and keeps Save off.
	type(field(), "0");
	await waitFor(() => assert.ok((document.body.textContent ?? "").includes("Enter a whole number from 1 to 720.")));
	assert.equal(save()?.disabled, true, "an invalid value cannot be saved");
	type(field(), "72");
	await waitFor(() => assert.ok(save() !== null && save()?.disabled === false));
	await page.user.click(save() as HTMLButtonElement);
	await waitFor(() => assert.equal(save(), null, "the saved value needs no Save button"));
	assert.equal(field().value, "72");
	// Drawing the page again reads the saved value from the server.
	page.render(null);
	draw();
	await waitFor(() => assert.equal(field().value, "72"));
});
