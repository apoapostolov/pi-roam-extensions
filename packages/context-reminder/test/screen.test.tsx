// The settings and the chat's line in a real browser on a real Pi: the seeded reminder in Pi, what it says and sends
// as a person moves a handle, picks a ready set, switches it off or chooses the handoff, who may change the handoff,
// what a Viewer is shown, and the quiet line a reminder leaves in the chat.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { ReminderKind } from "../contract.ts";
import { ReminderEntry } from "../entry.ts";
import { ReminderLine } from "../settings.tsx";
import { reminderText } from "../text.ts";

/** The seeded reminder thing in Pi, which the plugin's own kind put there. */
async function seeded(page: ComponentPage): Promise<ThingId> {
	const places = await page.things.placesIn(page.pi);
	const found = places.find((place) => place.kind === ReminderKind.name);
	assert.ok(found !== undefined, "the plugin seeds one Context Reminder thing in Pi");
	return found.thing;
}

const draw = (page: ComponentPage, thing: ThingId) =>
	page.render(<ThingPart part="Settings" thing={thing} workspace={page.pi} />);

/** Gives the page's person \`role\` in Pi, which is not the owner: who may change what there. */
async function give(page: ComponentPage, role: "editor" | "viewer"): Promise<void> {
	await page.things.setRole({
		workspace: page.pi,
		party: { kind: "person", person: page.person },
		role,
		source: { kind: "manual" },
		by: { kind: "manual" },
	});
}

/** Every change the page sent to the reminder, its arguments alone. */
const sets = (page: ComponentPage) =>
	page.calls.log
		.filter((call) => call.contract === ReminderKind.name && call.method === "set")
		.map((call) => call.args[0]);

const there = <E extends HTMLElement>(selector: string) =>
	waitFor(() => {
		const found = document.querySelector<E>(selector);
		assert.ok(found, selector);
		return found;
	});
const ON = "[data-reminder-on]";
const handle = (bar: string, name: string) => `[data-reminder-bar=${bar}] [data-reminder-handle=${name}]`;
const said = (bar: string) => document.querySelector(`[data-reminder-bar=${bar}] [data-reminder-say]`)?.textContent;
const input = (selector: string) => document.querySelector<HTMLInputElement>(selector)!;
/** Moves a slider as the browser does when a person drags it or presses an arrow. */
function slide(selector: string, value: string): void {
	const slider = input(selector);
	Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(slider, value);
	slider.dispatchEvent(new Event("input", { bubbles: true }));
	slider.dispatchEvent(new Event("change", { bubbles: true }));
}

it("says when agents are reminded, in English on a Russian page, and switches the reminder off", async () => {
	const page = await componentPage({ as: "owner", language: "ru" });
	const thing = await seeded(page);
	draw(page, thing);
	await there(ON);
	assert.equal(said("large"), "First at 250K, then every 50K. 15 reminders before Pi compacts.");
	assert.equal(said("small"), "First at 190K, then every 15K. One reminder before Pi compacts.");
	const [first, step] = [input(handle("large", "first")), input(handle("large", "step"))];
	assert.deepEqual(
		[first, step].map((each) => [each.getAttribute("aria-label"), each.getAttribute("aria-valuetext")]),
		[
			["Large models: first reminder", "250K tokens"],
			["Large models: step to the next reminders", "then every 50K tokens"],
		],
	);
	assert.equal(document.querySelector("[data-reminder-message]")!.textContent, reminderText(250_000, true, "ask"));
	assert.doesNotMatch(document.querySelector("[data-reminder-settings]")!.textContent!, /\p{Script=Cyrillic}/u);
	await page.user.click(await there(ON));
	await waitFor(() => assert.deepEqual(sets(page), [{ on: false }]));
	await waitFor(() => assert.ok(input(handle("large", "first")).disabled));
	// Drawing the settings again reads the switch that was kept.
	draw(page, thing);
	await waitFor(() => assert.equal(document.querySelector(ON)?.getAttribute("aria-checked"), "false"));
});

it("moves one handle and sends that mark alone, once the keys rest", async () => {
	const page = await componentPage({ as: "owner" });
	draw(page, await seeded(page));
	await there(ON);
	slide(handle("small", "first"), "185000");
	slide(handle("small", "first"), "170000");
	await waitFor(() => assert.equal(said("small"), "First at 170K, then every 15K. 3 reminders before Pi compacts."));
	// One change went out: the mark it last stood at, and no other.
	await waitFor(() => assert.deepEqual(sets(page), [{ smallFirst: 170_000 }]));
	// The second handle stands at the next reminder: what is kept is the step.
	slide(handle("large", "step"), "350000");
	await waitFor(() => assert.deepEqual(sets(page).slice(1), [{ largeStep: 100_000 }]));
	await waitFor(() => assert.equal(said("large"), "First at 250K, then every 100K. 8 reminders before Pi compacts."));
});

it("sets both windows by a ready set, and knows the one that holds", async () => {
	const page = await componentPage({ as: "owner" });
	draw(page, await seeded(page));
	const pressed = () =>
		[...document.querySelectorAll("[data-reminder-preset][aria-pressed=true]")].map((each) => each.textContent);
	const early = await there("[data-reminder-preset=early]");
	assert.deepEqual(pressed(), ["Balanced"]);
	await page.user.click(early);
	await waitFor(() => assert.deepEqual(sets(page), [{ largeFirst: 150_000, smallFirst: 100_000, smallStep: 30_000 }]));
	await waitFor(() => assert.deepEqual(pressed(), ["Early"]));
	slide(handle("small", "first"), "110000");
	await waitFor(() => assert.deepEqual(pressed(), []));
});

it("shows the kept marks again when a change is refused", async () => {
	const page = await componentPage({ as: "owner" });
	draw(page, await seeded(page));
	await there(ON);
	page.calls.refuse(ReminderKind, "set", new Error("no"));
	slide(handle("small", "first"), "100000");
	await waitFor(() => assert.match(said("small")!, /^First at 100K/));
	await there("[role=alert]");
	await waitFor(() => assert.match(said("small")!, /^First at 190K/));
});

it("lets the person choose whether the agent hands off by itself", async () => {
	const page = await componentPage({ as: "owner" });
	draw(page, await seeded(page));
	const row = await there("[data-reminder-handoff]");
	await waitFor(() => assert.equal(row.textContent, "Asks me first"));
	assert.equal(row.getAttribute("aria-label"), "Main agent: Asks me first");
	await page.user.click(row);
	const option = await waitFor(() => {
		const all = [...document.querySelectorAll<HTMLElement>("[role=option]")];
		assert.deepEqual(
			all.map((each) => each.textContent),
			["Hands off by itself", "Asks me first"],
		);
		return all[0]!;
	});
	await page.user.click(option);
	await waitFor(() => assert.deepEqual(sets(page), [{ handoff: "self" }]));
	await waitFor(() =>
		assert.equal(document.querySelector("[data-reminder-handoff]")?.textContent, "Hands off by itself"),
	);
});

it("shows the choice to an Editor who is no owner, without changing it", async () => {
	const page = await componentPage({ as: "editor" });
	await give(page, "editor");
	draw(page, await seeded(page));
	const row = await there<HTMLButtonElement>("[data-reminder-handoff]");
	await waitFor(() => assert.equal(row.textContent, "Asks me first"));
	assert.ok(row.disabled);
	assert.match(document.body.textContent!, /Only an owner of this Pi can change this\./);
	assert.ok(!input(handle("large", "step")).disabled);
});

it("only shows them without Edit", async () => {
	const page = await componentPage({ as: "viewer" });
	await give(page, "viewer");
	draw(page, await seeded(page));
	const on = await there(ON);
	assert.ok(on.hasAttribute("data-disabled") || (on as HTMLButtonElement).disabled);
	assert.ok(input(handle("large", "step")).disabled && input("[data-reminder-preset=late]").disabled);
	assert.ok(document.querySelector<HTMLButtonElement>("[data-reminder-handoff]")!.disabled);
});

it("leaves one quiet line in the chat", async () => {
	const page = await componentPage({ as: "owner" });
	const data = { mark: 250_000, tokens: 251_300, by: "a/b", model: "a/b" };
	page.render(<ReminderLine entry={{ kind: ReminderEntry.kind, data }} />);
	await waitFor(async () =>
		assert.equal(
			(await there("[data-reminder-said]")).textContent,
			"Reminded the agent: its context holds 251K tokens",
		),
	);
});
