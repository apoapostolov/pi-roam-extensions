// The Humanizer Settings page in a real browser: the seeded settings thing starts at auto with prose em dashes
// flagged and no words of its own; picking the docs register, turning the em dash rule off and saving two words each
// write their own field and are kept when the page draws again.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { HumanizerSettingsKind } from "../contract.ts";
import { parseBannedWords } from "../settings.tsx";

it("splits the words on commas and newlines, trimmed and without blanks", () => {
	assert.deepEqual(parseBannedWords("leverage, seamless"), ["leverage", "seamless"]);
	assert.deepEqual(parseBannedWords(" delve \n\n tapestry,,"), ["delve", "tapestry"]);
	assert.deepEqual(parseBannedWords("   "), []);
});

/** Sets an input's value as a person typing does, and tells React about it. */
function type(input: HTMLInputElement, value: string): void {
	const proto = Object.getPrototypeOf(input) as { value?: unknown };
	const desc = Object.getOwnPropertyDescriptor(proto, "value");
	desc?.set?.call(input, value);
	input.dispatchEvent(new Event("input", { bubbles: true }));
	input.dispatchEvent(new Event("change", { bubbles: true }));
}

it("shows the defaults, saves a register, an em dash rule and two words, and keeps them", async () => {
	const page = await componentPage({ as: "owner" });
	const places = await page.things.placesIn(page.pi);
	const seeded = places.find((place) => place.kind === HumanizerSettingsKind.name);
	assert.ok(seeded !== undefined, "the plugin seeds one Humanizer settings thing in Pi");
	const draw = () => page.render(<ThingPart part="Settings" thing={seeded.thing} workspace={page.pi} />);
	draw();
	await waitFor(() => assert.ok(document.querySelector("input[data-humanizer-banned-words]") !== null));

	const text = document.body.textContent ?? "";
	for (const words of [
		"Register",
		"Auto (from the file name)",
		"Docs: READMEs, CHANGELOGs, guides",
		"Flag every prose em dash",
		"Words to flag",
	]) {
		assert.ok(text.includes(words), `the page says "${words}"`);
	}
	const choice = (value: string) => document.querySelector(`[data-humanizer-context="${value}"]`);
	const emDash = () => document.querySelector("[data-humanizer-em-dash]");
	const field = () =>
		document.querySelector<HTMLInputElement>("input[data-humanizer-banned-words]") as HTMLInputElement;
	const save = () => document.querySelector<HTMLButtonElement>("button[data-humanizer-save]");
	const checked = () => emDash()?.getAttribute("aria-checked") === "true";
	const picked = (value: string) => choice(value)?.querySelector("svg") !== null;
	assert.equal(checked(), true, "prose em dashes are flagged by default");
	assert.equal(picked("auto"), true, "the auto register is picked by default");
	assert.equal(field().value, "", "no words of its own by default");
	assert.equal(save(), null, "nothing to save before something changed");

	await page.user.click(choice("docs") as Element);
	await waitFor(() => assert.equal(picked("docs"), true, "the docs register is picked"));
	await page.user.click(emDash() as Element);
	await waitFor(() => assert.equal(checked(), false, "the em dash rule is turned off"));
	type(field(), "leverage, seamless");
	await waitFor(() => assert.ok(save() !== null, "a changed list shows Save"));
	await page.user.click(save() as HTMLButtonElement);
	await waitFor(() => assert.equal(save(), null, "the saved list needs no Save button"));

	// Drawing the page again reads the saved values from the server.
	page.render(null);
	draw();
	await waitFor(() => assert.equal(field().value, "leverage, seamless"));
	assert.equal(checked(), false);
	assert.equal(picked("docs"), true, "the docs register stays picked");
});
