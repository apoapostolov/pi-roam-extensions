// Caretaker's Settings part in a real page on a real Pi: the seeded Caretaker thing draws the automatic cleanup switch
// (off by default), the age dropdown (30 days by default) and the send keys dropdown (Enter steers, Option+Enter
// queues by default); turning the switch and picking values write the thing and stay written after the page draws
// again.

import assert from "node:assert/strict";
import { it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { CaretakerSettingsKind } from "../contract.ts";

/** The list of the open dropdown of `combobox` (its `aria-controls`), or nothing while it is closed. */
function listOf(combobox: HTMLElement): HTMLElement | null {
	const id = combobox.getAttribute("aria-controls");
	return id === null ? null : document.getElementById(id);
}

/** Opens the dropdown of row `row` and answers its list. */
async function openList(page: ComponentPage, row: string): Promise<HTMLElement> {
	const combobox = document.querySelector<HTMLElement>(`[${row}] [role="combobox"]`);
	assert.ok(combobox !== null, `the ${row} dropdown is drawn`);
	await page.user.click(combobox);
	let list: HTMLElement | null = null;
	await waitFor(() => {
		list = listOf(combobox);
		assert.ok(list !== null, "the dropdown's list is open");
	});
	return list!;
}

/** The options of `list`, in their order. */
function optionsOf(list: HTMLElement): readonly HTMLElement[] {
	return [...list.querySelectorAll<HTMLElement>("[data-pick-option]")];
}

/** Picks option `value` of open list `list`. */
async function pick(page: ComponentPage, list: HTMLElement, value: string): Promise<void> {
	const option = optionsOf(list).find((each) => each.getAttribute("data-pick-option") === value);
	assert.ok(option !== undefined, `the list offers ${value}`);
	await page.user.click(option);
}

it("draws the cleanup switch and the two dropdowns and saves them", async () => {
	const page = await componentPage({ as: "owner" });
	const places = await page.things.placesIn(page.pi);
	const seeded = places.find((place) => place.kind === CaretakerSettingsKind.name);
	assert.ok(seeded !== undefined, "the plugin seeds one settings thing in Pi");
	const draw = () => page.render(<ThingPart part="Settings" thing={seeded.thing} workspace={page.pi} />);
	draw();
	await waitFor(() => assert.ok(document.querySelector("[data-caretaker-cleanup]") !== null));
	assert.ok(document.querySelector("[data-caretaker-days]") !== null, "the age dropdown is drawn");
	assert.ok(document.querySelector("[data-caretaker-send-keys]") !== null, "the send keys dropdown is drawn");
	const text = document.body.textContent ?? "";
	assert.match(text, /Automatically Clean Archived Threads/);
	assert.match(text, /Delete archived sessions older than/);
	assert.match(text, /Enter and Option\+Enter/);
	assert.match(text, /30 days/);
	assert.match(text, /Enter steers · Option\+Enter queues \(default\)/);
	const cleanup = () => document.querySelector<HTMLElement>("[data-caretaker-cleanup]");
	assert.equal(cleanup()?.getAttribute("aria-checked"), "false", "automatic cleanup starts off");
	await page.user.click(cleanup() ?? document.body);
	await waitFor(() => assert.equal(cleanup()?.getAttribute("aria-checked"), "true"));
	// The age dropdown offers the six ages, picked at 60 days.
	const dayList = await openList(page, "data-caretaker-days");
	assert.deepEqual(
		optionsOf(dayList).map((option) => option.textContent),
		["3 days", "7 days", "14 days", "30 days", "60 days", "90 days"],
	);
	await pick(page, dayList, "60");
	await waitFor(() =>
		assert.equal(document.querySelector("[data-caretaker-days]")?.getAttribute("data-caretaker-days"), "60"),
	);
	// The send keys dropdown offers Pi Roam's own roles and their reversal, picked at swapped.
	const keyList = await openList(page, "data-caretaker-send-keys");
	assert.deepEqual(
		optionsOf(keyList).map((option) => option.textContent),
		["Enter steers · Option+Enter queues (default)", "Enter queues · Option+Enter steers"],
	);
	await pick(page, keyList, "swapped");
	await waitFor(() =>
		assert.equal(
			document.querySelector("[data-caretaker-send-keys]")?.getAttribute("data-caretaker-send-keys"),
			"swapped",
		),
	);
	// Drawn again from the server: all changes were saved, not only shown.
	page.render(null);
	draw();
	await waitFor(() => assert.equal(cleanup()?.getAttribute("aria-checked"), "true"));
	assert.equal(document.querySelector("[data-caretaker-days]")?.getAttribute("data-caretaker-days"), "60");
	assert.equal(
		document.querySelector("[data-caretaker-send-keys]")?.getAttribute("data-caretaker-send-keys"),
		"swapped",
	);
	// And back to Pi Roam's own send keys.
	const again = await openList(page, "data-caretaker-send-keys");
	await pick(page, again, "default");
	await waitFor(() =>
		assert.equal(
			document.querySelector("[data-caretaker-send-keys]")?.getAttribute("data-caretaker-send-keys"),
			"default",
		),
	);
});
