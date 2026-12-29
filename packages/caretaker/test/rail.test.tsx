// The coding rail in the real app: the sessions without a project sit under a clickable "Sessions" heading with a
// glyph and a + at its end, and indent one level in, as the sessions inside a project are indented. Pressing the
// heading folds the sessions closed and open again; the + opens the rail's add sheet at the root. Without such a
// session no heading shows at all.

import assert from "node:assert/strict";
import { it } from "node:test";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { homePath, PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { caretakerPlugin } from "../plugin.ts";

/** What a server-side make of a session workspace is by. */
const BY = { kind: "manual" } as const;

/** The coding app's page for the address. */
function App() {
	return <PageView current page={usePageView()} />;
}

const section = () => document.querySelector<HTMLElement>(`[data-coding-section="${caretakerPlugin.id("sessions")}"]`);
const toggle = () => document.querySelector<HTMLElement>("[data-caretaker-sessions-toggle]");

/** The row of the first item of `itemOf` at the rail's root level (a workspace right below the rail's root). */
const rootRow = (itemOf: "session" | "place") =>
	document.querySelector<HTMLElement>(
		`[data-coding-places] > [data-coding-level] > ul > li[data-coding-item-of="${itemOf}"] [data-coding-row]`,
	);

/** The item of the first session at the rail's root level. */
const rootSession = () => rootRow("session")?.closest<HTMLElement>('li[data-coding-item-of="session"]') ?? null;

/** The padding a row's line starts at (its indentation: the row's own padding, not its block's). */
function indent(row: HTMLElement): number {
	assert.ok(row.parentElement !== null);
	return Number.parseFloat(getComputedStyle(row.parentElement).paddingInlineStart);
}

/** The width of `value` inside the rail (a custom property's length, in pixels). */
function widthInRail(rail: HTMLElement, value: string): number {
	const probe = document.createElement("div");
	probe.style.cssText = `width: ${value}; height: 0;`;
	rail.append(probe);
	const width = probe.getBoundingClientRect().width;
	probe.remove();
	return width;
}

it("heads the sessions without a project with Sessions and indents them one level", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	page.render(<App />);
	await waitFor(() => assert.ok(document.querySelector("[data-coding-places]") !== null));
	await waitFor(() => assert.ok(section() !== null));
	// Only the test world's workspace sits below Pi so far: no session of the rail's root, no heading.
	assert.equal(getComputedStyle(section()!).display, "none", "no Sessions heading without a session at the root");
	// A session right below Pi, with no project: the heading shows above it.
	await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: page.pi,
		name: "Loose thread",
		input: {},
		by: BY,
	});
	await waitFor(() => assert.ok(rootRow("session") !== null));
	await waitFor(() => assert.notEqual(getComputedStyle(section()!).display, "none"));
	const button = toggle();
	assert.ok(button !== null, "the heading is a button");
	assert.equal(button.textContent, "Sessions");
	assert.equal(button.getAttribute("aria-expanded"), "true", "the sessions show at first");
	// The heading carries its glyph, drawn in the lead column: its one icon (no fold chevron).
	const glyph = button.querySelector<SVGElement>("svg");
	assert.ok(glyph !== null && glyph.getBoundingClientRect().width > 0, "the heading carries its glyph");
	assert.equal(button.querySelectorAll("svg").length, 1, "the heading has its glyph alone");
	// Indented one level in: one step (an icon and its gap) deeper than a row at the rail's root.
	const session = rootRow("session");
	const place = rootRow("place");
	assert.ok(session !== null && place !== null);
	const rail = document.querySelector<HTMLElement>("[data-coding-rail]");
	assert.ok(rail !== null);
	const step = widthInRail(rail, "var(--rail-step)");
	assert.ok(step > 0, "the rail's step is a length");
	assert.equal(indent(session) - indent(place), step);
	// The heading's text starts where the indented session's name starts.
	const sessionName = session.querySelector<HTMLElement>("[data-coding-row-name]");
	const headingText = document.querySelector<HTMLElement>("[data-caretaker-sessions-label]");
	assert.ok(sessionName !== null && headingText !== null);
	assert.ok(
		Math.abs(headingText.getBoundingClientRect().left - sessionName.getBoundingClientRect().left) < 1,
		"the Sessions text lines up with the indented session's name",
	);
});

it("shows no heading while another plugin hides the root's sessions in the tree (as Project Orchestrator does)", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	page.render(<App />);
	await waitFor(() => assert.ok(document.querySelector("[data-coding-places]") !== null));
	const session = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: page.pi,
		name: "Project thread",
		input: {},
		by: BY,
	});
	await waitFor(() => assert.ok(rootRow("session") !== null));
	await waitFor(() => assert.notEqual(getComputedStyle(section()!).display, "none"));
	// Another plugin's list hides that session's row in the tree with its own stylesheet (Project Orchestrator's does
	// for the sessions it lists): nothing is drawn under a Sessions heading, so the heading goes.
	const sheet = new CSSStyleSheet();
	sheet.replaceSync(`[data-coding-places] [data-coding-item="${session}"] { display: none; }`);
	document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
	await waitFor(() => assert.equal(toggle(), null, "no Sessions heading over a hidden session"));
	assert.equal(section()?.childElementCount ?? 0, 0, "the section is empty, so the rail draws nothing of it");
	// Shown there again: the heading returns.
	document.adoptedStyleSheets = document.adoptedStyleSheets.filter((each) => each !== sheet);
	await waitFor(() => assert.ok(toggle() !== null));
});

it("folds the sessions closed and open again from the heading, and makes a new thing at the root from its +", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	page.render(<App />);
	await waitFor(() => assert.ok(document.querySelector("[data-coding-places]") !== null));
	await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: page.pi,
		name: "Loose thread",
		input: {},
		by: BY,
	});
	await waitFor(() => assert.ok(rootSession() !== null));
	await waitFor(() => assert.ok(toggle() !== null));
	// A press on the heading folds its sessions closed: the rows' content leaves the paint, and aria-expanded says so.
	const shownRow = () => rootSession()?.firstElementChild;
	assert.ok(shownRow() !== null && shownRow() !== undefined);
	assert.notEqual(getComputedStyle(shownRow()!).display, "none");
	await page.user.click(toggle() ?? document.body);
	await waitFor(() => assert.equal(toggle()?.getAttribute("aria-expanded"), "false"));
	await waitFor(() => assert.equal(getComputedStyle(shownRow()!).display, "none"));
	assert.notEqual(getComputedStyle(section()!).display, "none", "the heading stays to open them again");
	// A second press reveals them.
	await page.user.click(toggle() ?? document.body);
	await waitFor(() => assert.equal(toggle()?.getAttribute("aria-expanded"), "true"));
	await waitFor(() => assert.notEqual(getComputedStyle(shownRow()!).display, "none"));
	// The + opens the rail's own add sheet at the root: a session opens the start screen, a document its make form.
	const add = document.querySelector<HTMLElement>("[data-caretaker-sessions-add]");
	assert.ok(add !== null, "the heading carries its +");
	await page.user.click(add);
	await waitFor(() => assert.ok(document.querySelector(`[data-things-add-thing="${page.pi}"]`) !== null));
});
