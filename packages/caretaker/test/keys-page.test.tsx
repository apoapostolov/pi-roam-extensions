// Caretaker's "Enter and Option+Enter" option in a real page on a real Pi: with the setting swapped, the person's key
// preference puts Send on alt+enter and Queue on enter, and the keys in effect say so; with Pi Roam's own roles the
// entries Caretaker added go again and the defaults stand.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ThingPart, useHeld, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { appleDevice, bindingsOf, Commands, KeyRules } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { CaretakerSettingsKind } from "../contract.ts";
import { PERSON_KEYS_KEY, QUEUE_COMMAND, SEND_COMMAND } from "../send-keys.ts";

const CURRENT = ["current"] as const;

/** Shows the person's key changes and the keys in effect for the two composer commands. */
function Probe() {
	const hold = useHeld(MyPreferences, { key: PERSON_KEYS_KEY }, CURRENT);
	const commands = useRegistry(Commands);
	const rules = useRegistry(KeyRules);
	const value = hold.kind === "ready" ? hold.held.data.current.value : undefined;
	const bindings =
		commands === undefined || rules === undefined ? undefined : bindingsOf(commands, rules, appleDevice());
	const texts = (command: string) =>
		bindings === undefined ? undefined : (bindings.byCommand.get(command) ?? []).map((key) => key.text).join(",");
	return (
		<output data-probe-keys="" data-queue={texts(QUEUE_COMMAND)} data-send={texts(SEND_COMMAND)}>
			{JSON.stringify(value ?? null)}
		</output>
	);
}

/** Picks `value` in the send keys dropdown of the settings part. */
async function choose(page: ComponentPage, thing: ThingId, value: string): Promise<void> {
	page.render(<ThingPart part="Settings" thing={thing} workspace={page.pi} />);
	await waitFor(() => assert.ok(document.querySelector("[data-caretaker-send-keys]") !== null));
	await page.user.click(
		document.querySelector<HTMLElement>('[data-caretaker-send-keys] [role="combobox"]') ?? document.body,
	);
	await waitFor(() => assert.ok(document.querySelector(`[data-pick-option="${value}"]`) !== null));
	await page.user.click(document.querySelector<HTMLElement>(`[data-pick-option="${value}"]`) ?? document.body);
	await waitFor(() =>
		assert.equal(
			document.querySelector("[data-caretaker-send-keys]")?.getAttribute("data-caretaker-send-keys"),
			value,
		),
	);
}

const probe = () => {
	const element = document.querySelector<HTMLElement>("[data-probe-keys]");
	assert.ok(element !== null, "the probe is drawn");
	return element;
};

it("swaps Send and Queue in the person's keys while the setting asks, and puts Pi Roam's own back", async () => {
	const page = await componentPage({ as: "owner" });
	const places = await page.things.placesIn(page.pi);
	const seeded = places.find((place) => place.kind === CaretakerSettingsKind.name);
	assert.ok(seeded !== undefined, "the plugin seeds one settings thing in Pi");
	await choose(page, seeded.thing, "swapped");
	page.render(<Probe />);
	await waitFor(() => {
		assert.equal(probe().getAttribute("data-send"), "alt+enter", "Send is on alt+enter");
		assert.equal(probe().getAttribute("data-queue"), "enter", "Queue is on enter");
	});
	const stored = JSON.parse(probe().textContent ?? "null") as Record<string, unknown>;
	assert.deepEqual(Object.keys(stored).sort(), [QUEUE_COMMAND, SEND_COMMAND].sort());
	assert.deepEqual(stored[SEND_COMMAND], { add: ["alt+enter"], remove: ["enter"] });
	assert.deepEqual(stored[QUEUE_COMMAND], { add: ["enter"], remove: ["alt+enter"] });
	// Back to Pi Roam's own roles: the entries Caretaker added go, the defaults stand.
	await choose(page, seeded.thing, "default");
	page.render(<Probe />);
	await waitFor(() => {
		assert.equal(probe().getAttribute("data-send"), "enter", "Send is on enter again");
		assert.equal(probe().getAttribute("data-queue"), "alt+enter", "Queue is on alt+enter again");
	});
	assert.deepEqual(JSON.parse(probe().textContent ?? "null"), {});
});
