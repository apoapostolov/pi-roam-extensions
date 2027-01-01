// The coding rail's drag to move in the real app: dragging a session row onto a project, out to the top level, over
// what would not follow, spring-loading a closed project, and keeping the row's mention drag for the composer.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { homePath, PageView, ThingPart, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { DragToMoveSettingsKind, MOVE_DRAG_TYPE } from "../contract.ts";

/** What a server-side make of a workspace is by. */
const BY = { kind: "manual" } as const;

/** The coding app's page for the address. */
function App() {
	return <PageView current page={usePageView()} />;
}

/** A row's link (its anchor) for a workspace in the rail. */
function rowLink(workspace: WorkspaceId | string): HTMLAnchorElement | null {
	return document.querySelector<HTMLAnchorElement>(`a[data-coding-row="${CSS.escape(workspace)}"]`);
}

/** A workspace row's line (the link's parent). */
function rowLine(workspace: WorkspaceId | string): HTMLElement | null {
	const link = rowLink(workspace);
	return link === null ? null : link.parentElement;
}

/** A drag's data, with the page's own type handler needing a DataTransfer. */
function transfer(): DataTransfer {
	return new DataTransfer();
}

/** Starts a drag on a row's link and waits for the plugin's engine to be listening. */
async function startDrag(workspace: WorkspaceId | string, data: DataTransfer): Promise<HTMLAnchorElement> {
	const link = rowLink(workspace);
	assert.ok(link !== null, "the dragged row is in the rail");
	link.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: data }));
	await waitFor(() => assert.ok(document.documentElement.hasAttribute("data-drag-move")));
	return link;
}

/** Sends a dragover at an element's middle (or a point). */
function dragOver(element: Element, data: DataTransfer, at?: { x: number; y: number }): DragEvent {
	const box = element.getBoundingClientRect();
	const event = new DragEvent("dragover", {
		bubbles: true,
		cancelable: true,
		clientX: at?.x ?? box.left + box.width / 2,
		clientY: at?.y ?? box.top + box.height / 2,
		dataTransfer: data,
	});
	element.dispatchEvent(event);
	return event;
}

/** Drops on an element at a point. */
function dropOn(element: Element, data: DataTransfer, at?: { x: number; y: number }): DragEvent {
	const box = element.getBoundingClientRect();
	const event = new DragEvent("drop", {
		bubbles: true,
		cancelable: true,
		clientX: at?.x ?? box.left + box.width / 2,
		clientY: at?.y ?? box.top + box.height / 2,
		dataTransfer: data,
	});
	element.dispatchEvent(event);
	return event;
}

/** A parent read from the test store, with the session's row when it changed. */
async function parentOf(
	page: Awaited<ReturnType<typeof componentPage>>,
	workspace: WorkspaceId,
): Promise<WorkspaceId | undefined> {
	const row = await page.things.workspace(workspace);
	return row?.parent;
}

it("drags a session from no project into a project, with the badge and target highlight", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	const alpha = await page.things.makeWorkspace({
		kind: Project.name,
		workspace: page.pi,
		name: "Alpha",
		input: { folder: "/tmp" },
		by: BY,
	});
	const session = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: page.pi,
		name: "Loose thread",
		input: {},
		by: BY,
	});
	page.render(<App />);
	await waitFor(() => assert.ok(rowLink(session) !== null));
	await waitFor(() => assert.ok(rowLink(alpha) !== null));

	const data = transfer();
	await startDrag(session, data);
	// The drag carries our type beside the row's own mention data.
	assert.equal(data.getData(MOVE_DRAG_TYPE), session);
	assert.ok(data.types.includes(MOVE_DRAG_TYPE));
	assert.match(data.getData("application/x-pi-mentions+json"), /"mentions"/, "the mention drag still rides along");

	const target = rowLine(alpha);
	assert.ok(target !== null);
	const over = dragOver(target, data);
	assert.equal(over.defaultPrevented, true);
	await waitFor(() => assert.ok(document.querySelector('[data-drag-move-target="valid"]') !== null));
	const highlight = document.querySelector<HTMLElement>("[data-drag-move-target]");
	assert.ok(highlight !== null);
	const look = getComputedStyle(highlight);
	assert.equal(look.backgroundColor, "rgba(0, 0, 0, 0)", "the drop target is an unfilled border, not a filled square");
	assert.notEqual(look.borderTopStyle, "none");
	assert.ok(Number.parseFloat(look.borderTopWidth) > 0);
	const badge = document.querySelector<HTMLElement>('[data-drag-move-badge="valid"]');
	assert.ok(badge !== null);
	assert.equal(badge.textContent, "Move to Alpha");
	assert.equal(
		document.querySelector<HTMLElement>("[data-drag-move-target]")?.getAttribute("data-drag-move-target"),
		"valid",
	);

	dropOn(target, data);
	await waitFor(async () => assert.equal(await parentOf(page, session), alpha));
	await waitFor(() => assert.ok(document.querySelector('[data-drag-move-status="positive"]') !== null));
	assert.match(document.querySelector("[data-drag-move-status]")?.textContent ?? "", /Moved Loose thread to Alpha/);
	// The row is now inside Alpha's level.
	await waitFor(() => {
		const level = document.querySelector(`[data-coding-level="${CSS.escape(alpha)}"]`);
		assert.ok(level?.querySelector(`li[data-coding-item="${CSS.escape(session)}"]`) !== null);
	});
});

it("drags a session from one project to another, and refuses dropping it where it already is", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	const alpha = await page.things.makeWorkspace({
		kind: Project.name,
		workspace: page.pi,
		name: "Alpha",
		input: { folder: "/tmp" },
		by: BY,
	});
	const beta = await page.things.makeWorkspace({
		kind: Project.name,
		workspace: page.pi,
		name: "Beta",
		input: { folder: "/tmp" },
		by: BY,
	});
	const session = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: alpha,
		name: "Move me",
		input: {},
		by: BY,
	});
	page.render(<App />);
	// Alpha's level opens here by folding it in the test (the address would open it in the app).
	await waitFor(() => assert.ok(rowLink(alpha) !== null));
	// Open Alpha through its fold button if the session is not drawn yet.
	if (rowLink(session) === null) {
		const fold = rowLink(alpha)?.parentElement?.querySelector<HTMLElement>("[data-coding-fold]");
		assert.ok(fold !== null && fold !== undefined);
		fold.click();
	}
	await waitFor(() => assert.ok(rowLink(session) !== null));

	const data = transfer();
	await startDrag(session, data);
	// Over Alpha's own row: already there; no drop taken, no request.
	const alphaLine = rowLine(alpha);
	assert.ok(alphaLine !== null);
	const overAlpha = dragOver(alphaLine, data);
	await waitFor(() => assert.ok(document.querySelector('[data-drag-move-badge="invalid"]') !== null));
	assert.match(document.querySelector("[data-drag-move-badge]")?.textContent ?? "", /Already in Alpha/);
	assert.equal(overAlpha.defaultPrevented, false, "a drop where it already is is not taken");

	// Over Beta: valid, moved.
	const betaLine = rowLine(beta);
	assert.ok(betaLine !== null);
	dragOver(betaLine, data);
	await waitFor(() => assert.ok(document.querySelector('[data-drag-move-badge="valid"]') !== null));
	dropOn(betaLine, data);
	await waitFor(async () => assert.equal(await parentOf(page, session), beta));
});

it("drags a session out of its project onto the top level", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	const alpha = await page.things.makeWorkspace({
		kind: Project.name,
		workspace: page.pi,
		name: "Alpha",
		input: { folder: "/tmp" },
		by: BY,
	});
	const session = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: alpha,
		name: "Outbound",
		input: {},
		by: BY,
	});
	page.render(<App />);
	await waitFor(() => assert.ok(rowLink(alpha) !== null));
	if (rowLink(session) === null) {
		const fold = rowLink(alpha)?.parentElement?.querySelector<HTMLElement>("[data-coding-fold]");
		assert.ok(fold !== null && fold !== undefined);
		fold.click();
	}
	await waitFor(() => assert.ok(rowLink(session) !== null));
	const data = transfer();
	await startDrag(session, data);
	const places = document.querySelector<HTMLElement>("[data-coding-places]");
	assert.ok(places !== null);
	dragOver(places, data);
	await waitFor(() => assert.ok(document.querySelector('[data-drag-move-badge="valid"]') !== null));
	assert.match(document.querySelector("[data-drag-move-badge]")?.textContent ?? "", /Move out of project/);
	dropOn(places, data);
	// Moving out may lose inherited things: if the preview asks, confirm it.
	await waitFor(() => {
		const confirm = document.querySelector("[data-drag-move-confirm]");
		const moved = document.querySelector('[data-drag-move-status="positive"]');
		assert.ok(confirm !== null || moved !== null);
	});
	const confirm = document.querySelector<HTMLElement>("[data-drag-move-confirm-move]");
	if (confirm !== null) confirm.click();
	await waitFor(async () => assert.equal(await parentOf(page, session), page.pi));
});

it("spring-loads a closed project after dwelling on it", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	const alpha = await page.things.makeWorkspace({
		kind: Project.name,
		workspace: page.pi,
		name: "Alpha",
		input: { folder: "/tmp" },
		by: BY,
	});
	const session = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: page.pi,
		name: "Spring",
		input: {},
		by: BY,
	});
	page.render(<App />);
	await waitFor(() => assert.ok(rowLink(alpha) !== null));
	await waitFor(() => assert.ok(rowLink(session) !== null));
	const fold = rowLink(alpha)?.parentElement?.querySelector<HTMLElement>("[data-coding-fold]");
	if (fold?.getAttribute("aria-expanded") === "true") {
		// Start closed.
		fold.click();
		await waitFor(() => assert.equal(fold?.getAttribute("aria-expanded"), "false"));
	}
	const data = transfer();
	await startDrag(session, data);
	const alphaLine = rowLine(alpha);
	assert.ok(alphaLine !== null);
	dragOver(alphaLine, data);
	await waitFor(() => assert.equal(fold?.getAttribute("aria-expanded"), "true"), { timeout: 2500 });
	// Let the drag end.
	document.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: data }));
});

it("refuses dropping a session into another session's own things (a leaf)", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	const alpha = await page.things.makeWorkspace({
		kind: Project.name,
		workspace: page.pi,
		name: "Alpha",
		input: { folder: "/tmp" },
		by: BY,
	});
	const host = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: alpha,
		name: "Host session",
		input: {},
		by: BY,
	});
	const loose = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: page.pi,
		name: "Loose",
		input: {},
		by: BY,
	});
	page.render(<App />);
	await waitFor(() => assert.ok(rowLink(alpha) !== null));
	if (rowLink(host) === null) {
		const fold = rowLink(alpha)?.parentElement?.querySelector<HTMLElement>("[data-coding-fold]");
		assert.ok(fold !== null && fold !== undefined);
		fold.click();
	}
	await waitFor(() => assert.ok(rowLink(host) !== null));
	await waitFor(() => assert.ok(rowLink(loose) !== null));
	const data = transfer();
	await startDrag(loose, data);
	// Open Host session's things level if it has one; otherwise dropping on its row means Alpha (its parent).
	// Dropping on the session row must therefore mean the parent project, never the session itself.
	const hostLine = rowLine(host);
	assert.ok(hostLine !== null);
	dragOver(hostLine, data);
	await waitFor(() => assert.ok(document.querySelector('[data-drag-move-badge="valid"]') !== null));
	assert.equal(document.querySelector("[data-drag-move-badge]")?.textContent, "Move to Alpha");
	document.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: data }));
});

it("reviews a move that leaves things behind before moving, and cancels it on Escape", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	const alpha = await page.things.makeWorkspace({
		kind: Project.name,
		workspace: page.pi,
		name: "Alpha",
		input: { folder: "/tmp" },
		by: BY,
	});
	await page.things.make({
		by: BY,
		input: {},
		kind: ThisDevice.name,
		name: "Project device",
		workspace: alpha,
	});
	const session = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: alpha,
		name: "Heavy",
		input: {},
		by: BY,
	});
	page.render(<App />);
	await waitFor(() => assert.ok(rowLink(alpha) !== null));
	if (rowLink(session) === null) {
		const fold = rowLink(alpha)?.parentElement?.querySelector<HTMLElement>("[data-coding-fold]");
		assert.ok(fold !== null && fold !== undefined);
		fold.click();
	}
	await waitFor(() => assert.ok(rowLink(session) !== null));
	const data = transfer();
	await startDrag(session, data);
	const places = document.querySelector<HTMLElement>("[data-coding-places]");
	assert.ok(places !== null);
	dragOver(places, data);
	await waitFor(() => assert.ok(document.querySelector('[data-drag-move-badge="warning"]') !== null), {
		timeout: 3000,
	});
	assert.match(document.querySelector("[data-drag-move-badge]")?.textContent ?? "", /Some things won't move with it/);
	dropOn(places, data);
	await waitFor(() => assert.ok(document.querySelector("[data-drag-move-confirm]") !== null), { timeout: 3000 });
	const dialog = document.querySelector("[data-drag-move-confirm]");
	assert.match(dialog?.textContent ?? "", /Move Heavy to the top level\?/);
	assert.ok(dialog?.querySelector("[data-drag-move-cancel]") !== null);
	// Escape cancels: the session stays in Alpha, nothing moves.
	await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
	window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
	await waitFor(() => assert.equal(document.querySelector("[data-drag-move-confirm]"), null));
	assert.equal(await parentOf(page, session), alpha);

	// Dropping again and pressing Move commits it, with the warning tone on the result.
	const again = transfer();
	await startDrag(session, again);
	dragOver(places, again);
	await waitFor(() => assert.ok(document.querySelector('[data-drag-move-badge="warning"]') !== null), {
		timeout: 3000,
	});
	dropOn(places, again);
	await waitFor(() => assert.ok(document.querySelector("[data-drag-move-confirm-move]") !== null), { timeout: 3000 });
	await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
	(document.querySelector<HTMLElement>("[data-drag-move-confirm-move]") as HTMLElement).click();
	await waitFor(async () => assert.equal(await parentOf(page, session), page.pi));
	await waitFor(() => assert.ok(document.querySelector('[data-drag-move-status="warning"]') !== null));
	assert.match(
		document.querySelector("[data-drag-move-status]")?.textContent ?? "",
		/Moved Heavy out of its project\. Some things stayed behind\./,
	);
});

it("takes a fast drop before the preview answers, and moves once it does", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	const alpha = await page.things.makeWorkspace({
		kind: Project.name,
		workspace: page.pi,
		name: "Alpha",
		input: { folder: "/tmp" },
		by: BY,
	});
	const session = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: page.pi,
		name: "Fast",
		input: {},
		by: BY,
	});
	page.render(<App />);
	await waitFor(() => assert.ok(rowLink(alpha) !== null));
	await waitFor(() => assert.ok(rowLink(session) !== null));
	const data = transfer();
	await startDrag(session, data);
	const target = rowLine(alpha);
	assert.ok(target !== null);
	// One dragover and the drop right after, without waiting for the move preview to answer.
	dragOver(target, data);
	dropOn(target, data);
	await waitFor(async () => assert.equal(await parentOf(page, session), alpha), { timeout: 4000 });
});

it("takes Caretaker's Sessions heading as a top-level target", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	const alpha = await page.things.makeWorkspace({
		kind: Project.name,
		workspace: page.pi,
		name: "Alpha",
		input: { folder: "/tmp" },
		by: BY,
	});
	const inner = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: alpha,
		name: "In project",
		input: {},
		by: BY,
	});
	page.render(<App />);
	await waitFor(() => assert.ok(rowLink(alpha) !== null));
	if (rowLink(inner) === null) {
		const fold = rowLink(alpha)?.parentElement?.querySelector<HTMLElement>("[data-coding-fold]");
		assert.ok(fold !== null && fold !== undefined);
		fold.click();
	}
	await waitFor(() => assert.ok(rowLink(inner) !== null));
	// The heading Caretaker draws for the root's sessions: a section above Places, marked with data-caretaker-sessions.
	const browse = document.querySelector<HTMLElement>("[data-coding-browse]");
	assert.ok(browse !== null);
	const section = document.createElement("section");
	section.setAttribute("data-coding-section", "apo.caretaker.sessions");
	const heading = document.createElement("div");
	heading.setAttribute("data-caretaker-sessions", page.pi);
	heading.textContent = "Sessions";
	heading.style.padding = "8px";
	section.append(heading);
	browse.prepend(section);
	const data = transfer();
	await startDrag(inner, data);
	dragOver(section, data);
	await waitFor(() => assert.ok(document.querySelector('[data-drag-move-badge="valid"]') !== null), { timeout: 3000 });
	assert.match(document.querySelector("[data-drag-move-badge]")?.textContent ?? "", /Move out of project/);
	dropOn(section, data);
	await waitFor(async () => assert.equal(await parentOf(page, inner), page.pi), { timeout: 4000 });
});

it("draws the border at the folder row when hovering an item inside the folder", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	const alpha = await page.things.makeWorkspace({
		kind: Project.name,
		workspace: page.pi,
		name: "Alpha",
		input: { folder: "/tmp" },
		by: BY,
	});
	const child = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: alpha,
		name: "Inside Alpha",
		input: {},
		by: BY,
	});
	const mover = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: page.pi,
		name: "Mover",
		input: {},
		by: BY,
	});
	page.render(<App />);
	await waitFor(() => assert.ok(rowLink(alpha) !== null));
	if (rowLink(child) === null) {
		const fold = rowLink(alpha)?.parentElement?.querySelector<HTMLElement>("[data-coding-fold]");
		assert.ok(fold !== null && fold !== undefined);
		fold.click();
	}
	await waitFor(() => assert.ok(rowLink(child) !== null));
	await waitFor(() => assert.ok(rowLink(mover) !== null));
	const data = transfer();
	await startDrag(mover, data);
	const childLine = rowLine(child);
	assert.ok(childLine !== null);
	dragOver(childLine, data);
	await waitFor(() => assert.ok(document.querySelector('[data-drag-move-badge="valid"]') !== null), { timeout: 3000 });
	const alphaBox = rowLine(alpha)?.getBoundingClientRect();
	const highlight = document.querySelector<HTMLElement>("[data-drag-move-target]")?.getBoundingClientRect();
	assert.ok(alphaBox !== undefined && highlight !== undefined);
	assert.ok(Math.abs(highlight.top - alphaBox.top) <= 1, "border sits on Alpha's row, not the hovered child row");
	assert.ok(Math.abs(highlight.height - alphaBox.height) <= 1);
	document.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: data }));
});

it("does not outline the whole sidebar over a project-less session, and uses the caretaker heading as its group when present", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	const alpha = await page.things.makeWorkspace({
		kind: Project.name,
		workspace: page.pi,
		name: "Alpha",
		input: { folder: "/tmp" },
		by: BY,
	});
	const inner = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: alpha,
		name: "In Alpha",
		input: {},
		by: BY,
	});
	const loose = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: page.pi,
		name: "Loose",
		input: {},
		by: BY,
	});
	page.render(<App />);
	await waitFor(() => assert.ok(rowLink(alpha) !== null));
	if (rowLink(inner) === null) {
		const fold = rowLink(alpha)?.parentElement?.querySelector<HTMLElement>("[data-coding-fold]");
		assert.ok(fold !== null && fold !== undefined);
		fold.click();
	}
	await waitFor(() => assert.ok(rowLink(inner) !== null));
	await waitFor(() => assert.ok(rowLink(loose) !== null));
	const data = transfer();
	await startDrag(inner, data);
	const looseLine = rowLine(loose);
	assert.ok(looseLine !== null);
	const dividerBefore =
		document.querySelector<HTMLElement>("[data-coding-rail-scroll]")?.getBoundingClientRect().height ?? 0;
	dragOver(looseLine, data);
	await waitFor(() => assert.ok(document.querySelector('[data-drag-move-badge="valid"]') !== null), { timeout: 3000 });
	const looseBox = looseLine.getBoundingClientRect();
	const highlight = document.querySelector<HTMLElement>("[data-drag-move-target]")?.getBoundingClientRect();
	assert.ok(highlight !== undefined);
	assert.ok(Math.abs(highlight.top - looseBox.top) <= 1, "the border is on the project-less session's row");
	assert.ok(Math.abs(highlight.height - looseBox.height) <= 1);
	assert.ok(highlight.height < dividerBefore, "the border is not the whole sidebar");

	// With Caretaker's Sessions heading present, the root group's heading is the border for its rows.
	const browse = document.querySelector<HTMLElement>("[data-coding-browse]");
	assert.ok(browse !== null);
	const section = document.createElement("section");
	section.setAttribute("data-coding-section", "apo.caretaker.sessions");
	const heading = document.createElement("div");
	heading.setAttribute("data-caretaker-sessions", page.pi);
	heading.textContent = "Sessions";
	heading.style.padding = "8px";
	section.append(heading);
	browse.prepend(section);
	dragOver(looseLine, data);
	const headingBox = heading.getBoundingClientRect();
	await waitFor(() => {
		const groupHighlight = document.querySelector<HTMLElement>("[data-drag-move-target]")?.getBoundingClientRect();
		assert.ok(groupHighlight !== undefined);
		assert.ok(Math.abs(groupHighlight.top - headingBox.top) <= 1, "the border is on Caretaker's Sessions heading");
		assert.ok(Math.abs(groupHighlight.height - headingBox.height) <= 1);
	});
	document.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: data }));
});

it("moves without the confirmation dialog when Move without confirmation is on", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	const places = await page.things.placesIn(page.pi);
	const settings = places.find((place) => place.kind === DragToMoveSettingsKind.name);
	assert.ok(settings !== undefined);
	const alpha = await page.things.makeWorkspace({
		kind: Project.name,
		workspace: page.pi,
		name: "Alpha",
		input: { folder: "/tmp" },
		by: BY,
	});
	await page.things.make({
		by: BY,
		input: {},
		kind: ThisDevice.name,
		name: "Project device",
		workspace: alpha,
	});
	const session = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: alpha,
		name: "Heavy",
		input: {},
		by: BY,
	});
	// Turn the setting on through its own Settings switch.
	page.render(<ThingPart part="Settings" thing={settings.thing} workspace={page.pi} />);
	await waitFor(() => assert.ok(document.querySelector("[data-drag-to-move-skip-confirm]") !== null));
	await page.user.click(document.querySelector("[data-drag-to-move-skip-confirm]") ?? document.body);
	await waitFor(() =>
		assert.equal(document.querySelector("[data-drag-to-move-skip-confirm]")?.getAttribute("aria-checked"), "true"),
	);
	// Drag Heavy out to the top level: it is a lossy move, but no confirmation shows.
	page.render(<App />);
	await waitFor(() => assert.ok(rowLink(alpha) !== null));
	if (rowLink(session) === null) {
		const fold = rowLink(alpha)?.parentElement?.querySelector<HTMLElement>("[data-coding-fold]");
		assert.ok(fold !== null && fold !== undefined);
		fold.click();
	}
	await waitFor(() => assert.ok(rowLink(session) !== null));
	const data = transfer();
	await startDrag(session, data);
	const target = document.querySelector<HTMLElement>("[data-coding-places]");
	assert.ok(target !== null);
	dragOver(target, data);
	await waitFor(() => assert.ok(document.querySelector('[data-drag-move-badge="warning"]') !== null), {
		timeout: 3000,
	});
	const note = document.querySelector<HTMLElement>("[data-drag-move-badge]")?.textContent ?? "";
	assert.match(note, /Some things won't move with it/);
	assert.doesNotMatch(note, /drop to review/);
	dropOn(target, data);
	await waitFor(async () => assert.equal(await parentOf(page, session), page.pi), { timeout: 4000 });
	assert.equal(document.querySelector("[data-drag-move-confirm]"), null, "no confirmation dialog");
	await waitFor(() => assert.ok(document.querySelector('[data-drag-move-status="warning"]') !== null));
});
