// The Humanizer Settings page in a real browser: the seeded settings thing starts at auto with prose em dashes left
// alone, no words of its own, nothing switched off and no exceptions; picking a register, turning the em dash rule
// on, saving two words, a family and an exception each write their own field and are kept when the page draws again.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { HumanizerSettingsKind } from "../contract.ts";
import { exceptionsText, parseBannedWords, parseExceptions, parseFamilies } from "../settings.tsx";

it("splits the words on commas and newlines, trimmed and without blanks", () => {
	assert.deepEqual(parseBannedWords("leverage, seamless"), ["leverage", "seamless"]);
	assert.deepEqual(parseBannedWords(" delve \n\n tapestry,,"), ["delve", "tapestry"]);
	assert.deepEqual(parseBannedWords("   "), []);
});

it("reads the families to skip and the exception rows, and writes the rows back as text", () => {
	assert.deepEqual(parseFamilies(" Tier1a, hedges, , tier1a "), ["tier1a", "hedges"]);
	assert.deepEqual(parseExceptions("bold_lead_bullets: CHANGELOG.md; em_dashes: docs/**, docs/*.md"), [
		{ rule: "bold_lead_bullets", globs: ["changelog.md"] },
		{ rule: "em_dashes", globs: ["docs/**", "docs/*.md"] },
	]);
	assert.deepEqual(parseExceptions("no rule here; tier1a:"), [], "a row with no colon or no glob is ignored");
	assert.equal(
		exceptionsText([{ rule: "tier1a", globs: ["README.md", "docs/**"] }]),
		"tier1a: README.md, docs/**",
		"the rows read back without their semicolon separators",
	);
	assert.deepEqual(parseExceptions(exceptionsText([{ rule: "tier1a", globs: ["README.md"] }])), [
		{ rule: "tier1a", globs: ["readme.md"] },
	]);
});

/** Sets an input's value as a person typing does, and tells React about it. */
function type(input: HTMLInputElement, value: string): void {
	const proto = Object.getPrototypeOf(input) as { value?: unknown };
	const desc = Object.getOwnPropertyDescriptor(proto, "value");
	desc?.set?.call(input, value);
	input.dispatchEvent(new Event("input", { bubbles: true }));
	input.dispatchEvent(new Event("change", { bubbles: true }));
}

it("shows the defaults, saves every field, and keeps them after drawing again", async () => {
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
		"Families to skip",
		"File exceptions",
	]) {
		assert.ok(text.includes(words), `the page says "${words}"`);
	}
	const choice = (value: string) => document.querySelector(`[data-humanizer-context="${value}"]`);
	const field = (name: string) =>
		document.querySelector<HTMLInputElement>(`input[data-humanizer-${name}]`) as HTMLInputElement;
	const save = (name: string) => document.querySelector<HTMLButtonElement>(`button[data-humanizer-save-${name}]`);
	const emDash = () => document.querySelector("[data-humanizer-em-dash]");
	const checked = () => emDash()?.getAttribute("aria-checked") === "true";
	const picked = (value: string) => choice(value)?.querySelector("svg") !== null;

	assert.equal(checked(), false, "prose em dashes are left alone by default");
	assert.equal(picked("auto"), true, "the auto register is picked by default");
	assert.equal(field("banned-words").value, "", "no words of its own by default");
	assert.equal(field("off").value, "", "nothing switched off by default");
	assert.equal(field("exceptions").value, "", "no exceptions by default");
	assert.equal(save("words"), null, "nothing to save before something changed");

	await page.user.click(choice("docs") as Element);
	await waitFor(() => assert.equal(picked("docs"), true, "the docs register is picked"));
	await page.user.click(emDash() as Element);
	await waitFor(() => assert.equal(checked(), true, "the em dash rule is turned on"));

	type(field("banned-words"), "leverage, seamless");
	await waitFor(() => assert.ok(save("words") !== null, "a changed list shows Save"));
	await page.user.click(save("words") as HTMLButtonElement);
	await waitFor(() => assert.equal(save("words"), null, "the saved list needs no Save button"));

	type(field("off"), "tier1a, hedges");
	await waitFor(() => assert.ok(save("off") !== null));
	await page.user.click(save("off") as HTMLButtonElement);
	await waitFor(() => assert.equal(save("off"), null));

	type(field("exceptions"), "bold_lead_bullets: CHANGELOG.md; em_dashes: docs/**");
	await waitFor(() => assert.ok(save("exceptions") !== null));
	await page.user.click(save("exceptions") as HTMLButtonElement);
	await waitFor(() => assert.equal(save("exceptions"), null));

	// Drawing the page again reads the saved values from the server.
	page.render(null);
	draw();
	await waitFor(() =>
		assert.equal(
			field("exceptions").value,
			"bold_lead_bullets: changelog.md; em_dashes: docs/**",
			"the saved exceptions come back as the server kept them, globs in lower case",
		),
	);
	assert.equal(field("banned-words").value, "leverage, seamless");
	assert.equal(field("off").value, "tier1a, hedges");
	assert.equal(checked(), true);
	assert.equal(picked("docs"), true, "the docs register stays picked");
});
