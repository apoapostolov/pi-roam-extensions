// The automatic cleanup in a real page on a real Pi: with the setting on, an archived session older than the chosen
// age is deleted when the cleanup runs (through its parent's Move, as the person the page is signed in as); off, or
// younger than the age, it stays.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { DAY_MS } from "../cleanup.ts";
import { ArchivedCleanup } from "../cleanup.tsx";
import { CaretakerSettingsKind } from "../contract.ts";

/** What a server-side make of a session workspace is by. */
const BY = { kind: "manual" } as const;

/** The seeded Caretaker settings thing in Pi. */
async function settingsThing(page: ComponentPage): Promise<ThingId> {
	const places = await page.things.placesIn(page.pi);
	const seeded = places.find((place) => place.kind === CaretakerSettingsKind.name);
	assert.ok(seeded !== undefined, "the plugin seeds one settings thing in Pi");
	return seeded.thing;
}

/** A session right below Pi, archived: answers its id. */
async function archivedSession(page: ComponentPage, name: string): Promise<WorkspaceId> {
	const session = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: page.pi,
		name,
		input: {},
		by: BY,
	});
	await page.things.setArchived({ parent: page.pi, workspace: session, archived: true });
	return session;
}

/** Turns the cleanup on and picks `value` days through the Settings part's own controls. */
async function turnOn(page: ComponentPage, thing: ThingId, value: string): Promise<void> {
	page.render(<ThingPart part="Settings" thing={thing} workspace={page.pi} />);
	await waitFor(() => assert.ok(document.querySelector("[data-caretaker-cleanup]") !== null));
	await page.user.click(document.querySelector("[data-caretaker-cleanup]") ?? document.body);
	await waitFor(() =>
		assert.equal(
			document.querySelector("[data-caretaker-cleanup]")?.getAttribute("aria-checked"),
			"true",
			"automatic cleanup is on",
		),
	);
	await page.user.click(
		document.querySelector<HTMLElement>('[data-caretaker-days] [role="combobox"]') ?? document.body,
	);
	await waitFor(() => assert.ok(document.querySelector(`[data-pick-option="${value}"]`) !== null));
	await page.user.click(document.querySelector<HTMLElement>(`[data-pick-option="${value}"]`) ?? document.body);
	await waitFor(() =>
		assert.equal(document.querySelector("[data-caretaker-days]")?.getAttribute("data-caretaker-days"), value),
	);
}

it("deletes an archived session older than the chosen age when the setting is on", async () => {
	const page = await componentPage({ as: "owner" });
	const thing = await settingsThing(page);
	const session = await archivedSession(page, "Old thread");
	assert.ok(((await page.things.workspace(session))?.archivedAt ?? 0) > 0, "the session is archived");
	await turnOn(page, thing, "3");
	// Four days after the archive with a 3-day age: due.
	page.render(<ArchivedCleanup now={Date.now() + 4 * DAY_MS} />);
	await waitFor(async () => assert.equal(await page.things.workspace(session), undefined));
});

it("deletes nothing while the setting is off, nor an archive younger than the age", async () => {
	const page = await componentPage({ as: "owner" });
	const thing = await settingsThing(page);
	const session = await archivedSession(page, "Recent thread");
	// The switch is off: even a far-future check deletes nothing.
	page.render(<ArchivedCleanup now={Date.now() + 400 * DAY_MS} />);
	await new Promise((resolve) => setTimeout(resolve, 500));
	assert.ok((await page.things.workspace(session)) !== undefined, "nothing is deleted while the setting is off");
	// On with the default 30-day age: ten days old is not due yet.
	await turnOn(page, thing, "30");
	page.render(<ArchivedCleanup now={Date.now() + 10 * DAY_MS} />);
	await new Promise((resolve) => setTimeout(resolve, 500));
	assert.ok((await page.things.workspace(session)) !== undefined, "a young archive is kept");
});
