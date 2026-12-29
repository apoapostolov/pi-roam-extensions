// The highlight dialog in the real coding app: right-clicking a session's name opens it from the row menu, and its
// color, glyph, bold toggle, Clear highlight and auto rule all apply to the rail live.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { homePath, PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { openHighlight as openDialog } from "../store.ts";
import { adaptColor, lightDarkColor } from "../themes.ts";

/** What a server-side make of a workspace is by. */
const BY = { kind: "manual" } as const;

/** The coding app's page for the address. */
function App() {
	return <PageView current page={usePageView()} />;
}

/** Makes a session at Pi so its row shows in the rail. */
async function makeSession(page: ComponentPage, name: string): Promise<WorkspaceId> {
	return page.things.makeWorkspace({ kind: SessionWorkspace.name, workspace: page.pi, name, input: {}, by: BY });
}

/** The link of a session's row in the rail (carries the plugin's glyph and is the row's data-coding-row). */
function rowLink(session: WorkspaceId): HTMLElement {
	const link = document.querySelector<HTMLElement>(`a[data-coding-row="${CSS.escape(session)}"]`);
	assert.ok(link !== null, "the session's row link is in the rail");
	return link;
}

/** The icon mask the row link's ::before paints, if any (standard or webkit prefix). */
function pseudoMask(session: WorkspaceId): string {
	const style = getComputedStyle(rowLink(session), "::before");
	return `${style.getPropertyValue("mask-image")} ${style.getPropertyValue("-webkit-mask-image")}`;
}

/** The name span of a session's row in the rail. */
function rowName(session: WorkspaceId): HTMLElement {
	const name = document.querySelector<HTMLElement>(
		`a[data-coding-row="${CSS.escape(session)}"] [data-coding-row-name]`,
	);
	assert.ok(name !== null, "the session's row is in the rail");
	return name;
}

/** Every adopted stylesheet's CSS text, joined: the plugin adopts its rules instead of a style element (the page's policy). */
function adoptedCss(): string {
	return document.adoptedStyleSheets
		.map((sheet) => [...sheet.cssRules].map((rule) => rule.cssText).join("\n"))
		.join("\n");
}

/** The dialog popup while it is open. */
function dialog(): HTMLElement | null {
	return document.querySelector<HTMLElement>("[data-session-highlight-dialog]");
}

/** What the browser computes for a CSS color in the page's scheme. */
function resolveColor(value: string): string {
	const probe = document.createElement("span");
	probe.style.color = value;
	document.body.append(probe);
	const color = getComputedStyle(probe).color;
	probe.remove();
	return color;
}

/** Searches the icon grid for `id` and clicks its button. */
async function pickIcon(page: ComponentPage, box: HTMLElement, id: string): Promise<void> {
	const search = box.querySelector<HTMLInputElement>("[data-session-highlight-glyph-search]");
	assert.ok(search !== null, "the icon search is drawn");
	await page.user.clear(search);
	await page.user.type(search, id);
	const button = await waitFor(() => {
		const found = box.querySelector<HTMLElement>(`[data-session-highlight-glyph="${id}"]`);
		assert.ok(found !== null, `the search offers ${id}`);
		return found;
	});
	await page.user.click(button);
}

/** Opens the highlight dialog for a session through the rail row's right-click menu. */
async function openHighlight(page: ComponentPage, session: WorkspaceId): Promise<HTMLElement> {
	let item: HTMLElement | undefined;
	for (let attempt = 0; attempt < 4 && item === undefined; attempt += 1) {
		const link = document.querySelector<HTMLElement>(`a[data-coding-row="${CSS.escape(session)}"]`);
		assert.ok(link !== null, "the row is in the rail");
		await page.user.click(link, "right");
		const found = await waitFor(() => {
			const el = document.querySelector<HTMLElement>('[data-coding-action="apo.session-highlight.open"]');
			assert.ok(el !== null, "the Highlight… item is in the row menu");
			return el;
		});
		try {
			await page.user.click(found);
			item = found;
		} catch (error) {
			// The menu can redraw its item while opening: close it and open it again.
			if (attempt === 3) throw error;
			await page.user.keyboard("{Escape}");
		}
	}
	return waitFor(() => {
		const open = dialog();
		assert.ok(open !== null, "the dialog is open");
		return open;
	});
}

/** Closes the dialog with its Done button. */
async function closeDialog(page: ComponentPage): Promise<void> {
	const done = document.querySelector<HTMLElement>("[data-session-highlight-done]");
	assert.ok(done !== null, "the Done button is drawn");
	const errorEl = document.querySelector<HTMLElement>("[data-error-line]");
	assert.equal(errorEl?.textContent ?? "", "", `the dialog shows no error: ${errorEl?.textContent ?? ""}`);
	await page.user.click(done);
	await waitFor(() => assert.equal(dialog(), null, "the dialog closed"));
}

it("opens from the session's right-click menu and applies color, glyph and bold live", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	const session = await makeSession(page, "Fix login");
	const plain = await makeSession(page, "Plain session");
	page.render(<App />);
	await waitFor(() => assert.ok(document.querySelector(`a[data-coding-row="${CSS.escape(session)}"]`) !== null));
	await waitFor(() => assert.ok(document.querySelector(`a[data-coding-row="${CSS.escape(plain)}"]`) !== null));

	const box = await openHighlight(page, session);
	assert.match(box.textContent ?? "", /Session Highlight/);
	assert.match(box.textContent ?? "", /Fix login/);
	assert.match(box.textContent ?? "", /Office/, "the Office theme is the default");

	// Pick the first Office color, a star glyph, and bold while not selected.
	await page.user.click(box.querySelector('[data-session-highlight-color="#4472C4"]') ?? box);
	await pickIcon(page, box, "star");
	const bold = box.querySelector<HTMLElement>("[data-session-highlight-bold]");
	assert.ok(bold !== null, "the bold switch is drawn");
	await page.user.click(bold);
	await waitFor(() => assert.equal(bold.getAttribute("aria-checked"), "true"));
	await closeDialog(page);

	await waitFor(() => {
		assert.match(adoptedCss(), new RegExp(`data-coding-row="${session}"`), "the session's rules are adopted");
	});
	const name = rowName(session);
	await waitFor(() =>
		assert.equal(
			getComputedStyle(name).color,
			resolveColor(lightDarkColor("#4472C4")),
			"the name wears the adapted color",
		),
	);
	assert.ok(pseudoMask(session).includes("data:image/svg+xml"), "the star icon mask stands before the name");
	assert.equal(
		getComputedStyle(rowLink(session), "::before").backgroundColor,
		resolveColor(lightDarkColor("#4472C4")),
		"the icon takes the session's color",
	);
	assert.ok(
		Math.abs(rowName(session).getBoundingClientRect().left - rowName(plain).getBoundingClientRect().left) < 0.5,
		"the glyph bleeds left and the label stays aligned with other session names",
	);
	assert.equal(getComputedStyle(name).fontWeight, "600", "the name is bold while not selected");

	// Opening it again shows what the session wears.
	const again = await openHighlight(page, session);
	assert.equal(again.querySelector('[data-session-highlight-color="#4472C4"]')?.getAttribute("aria-pressed"), "true");
	assert.equal(again.querySelector('[data-session-highlight-glyph="star"]')?.getAttribute("aria-pressed"), "true");
	assert.equal(again.querySelector("[data-session-highlight-bold]")?.getAttribute("aria-checked"), "true");
	await closeDialog(page);
});

it("searches the glyphs, clears a color, glyph and bold, and clears the whole highlight", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	const session = await makeSession(page, "Review API");
	page.render(<App />);
	await waitFor(() => assert.ok(document.querySelector(`a[data-coding-row="${CSS.escape(session)}"]`) !== null));
	const box = await openHighlight(page, session);

	// The grid lazy-loads more icons as it scrolls; no Show more label.
	const iconCount = () => box.querySelectorAll("[data-session-highlight-glyph]").length;
	assert.equal(iconCount(), 120, "the picker shows the first 120 icons");
	assert.equal(box.querySelector("[data-session-highlight-more-glyphs]"), null, "no Show more label");
	const grid = box.querySelector<HTMLElement>("[data-session-highlight-glyph-grid]");
	assert.ok(grid !== null, "the icon grid scrolls");
	grid.scrollTop = grid.scrollHeight;
	await waitFor(() => assert.ok(iconCount() > 120, "scrolling the grid lazy-loads more icons"), { timeout: 3000 });

	// The icon search narrows the catalog.
	const search = box.querySelector<HTMLInputElement>("[data-session-highlight-glyph-search]");
	assert.ok(search !== null, "the icon search is drawn");
	await page.user.type(search, "check");
	await waitFor(() => {
		const icons = [...box.querySelectorAll("[data-session-highlight-glyph]")];
		assert.ok(icons.length > 0 && icons.length < 50, "the search narrows the grid");
		assert.ok(icons.some((icon) => icon.getAttribute("data-session-highlight-glyph") === "check"));
	});
	await box.querySelector<HTMLElement>('[data-session-highlight-glyph="check"]')?.click();
	await page.user.click(box.querySelector('[data-session-highlight-color="#70AD47"]') ?? box);
	await page.user.click(box.querySelector("[data-session-highlight-bold]") ?? box);
	await closeDialog(page);
	await waitFor(() =>
		assert.equal(
			getComputedStyle(rowName(session)).color,
			resolveColor(lightDarkColor("#70AD47")),
			"the color applied",
		),
	);
	assert.ok(pseudoMask(session).includes("data:image/svg+xml"), "the check icon mask is painted");

	// Clearing the color, glyph and bold leaves the session unpainted.
	const second = await openHighlight(page, session);
	await page.user.click(second.querySelector("[data-session-highlight-no-color]") ?? second);
	await page.user.click(second.querySelector("[data-session-highlight-no-glyph]") ?? second);
	const bold = second.querySelector<HTMLElement>("[data-session-highlight-bold]");
	await page.user.click(bold ?? second);
	await waitFor(() => assert.equal(bold?.getAttribute("aria-checked"), "false"));
	await closeDialog(page);
	assert.ok(!adoptedCss().includes(`data-coding-row="${session}"`), "no rule is left for the session");
	assert.equal(getComputedStyle(rowLink(session), "::before").content, "none", "no glyph before the name");

	// Clear highlight on a styled session removes its rule too.
	const third = await openHighlight(page, session);
	await page.user.click(third.querySelector('[data-session-highlight-color="#4472C4"]') ?? third);
	await waitFor(() => assert.ok(adoptedCss().includes(session)));
	await page.user.click(third.querySelector("[data-session-highlight-clear]") ?? third);
	await waitFor(() => {
		assert.ok(!adoptedCss().includes(session));
	});
	assert.equal(third.querySelector("[data-session-highlight-color]")?.getAttribute("aria-pressed"), "false");
	await closeDialog(page);
});

it("lays the look switches in aligned rows of thirds and draws the pill and chip looks", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	const session = await makeSession(page, "Polish");
	page.render(<App />);
	await waitFor(() => assert.ok(document.querySelector(`a[data-coding-row="${CSS.escape(session)}"]`) !== null));
	const box = await openHighlight(page, session);
	const rows = [
		...(box.querySelector<HTMLElement>("[data-session-highlight-switches]") as HTMLElement).children,
	] as HTMLElement[];
	assert.equal(rows.length, 3, "three switch rows are drawn");
	const cellLabels = rows.map((row) => [...row.children].map((cell) => cell.querySelector("span")?.textContent));
	assert.deepEqual(cellLabels, [
		["Bold", "Pill", "Chip"],
		["Icon Inside", "Underline", "Glow"],
		["Frame", "Beam", "Dot"],
	]);
	const centers: number[][] = [];
	for (const row of rows) {
		const rowWidth = row.getBoundingClientRect().width;
		const rowCenters: number[] = [];
		for (const cell of [...row.children] as HTMLElement[]) {
			assert.ok(Math.abs(cell.getBoundingClientRect().width - rowWidth / 3) < 3, "each cell takes a third");
			const control = cell.querySelector<HTMLElement>("[role='switch']") as HTMLElement;
			rowCenters.push(control.getBoundingClientRect().left + control.getBoundingClientRect().width / 2);
		}
		centers.push(rowCenters);
	}
	// Switches in each column line up vertically across rows, regardless of label length or free room.
	for (let column = 0; column < 3; column++) {
		const columnCenters = centers.flatMap((row) => (row[column] === undefined ? [] : [row[column] as number]));
		for (const center of columnCenters) {
			assert.ok(
				Math.abs(center - (columnCenters[0] as number)) < 2,
				`column ${column + 1} switches are vertically aligned across rows`,
			);
		}
	}
	// Icon Inside is disabled until a bordered style (Pill, Chip or Frame) is on.
	const iconInside = box.querySelector<HTMLElement>("[data-session-highlight-icon-inside]");
	assert.ok(iconInside !== null, "Icon Inside is first on the second row");
	const isDisabled = (element: HTMLElement | null) =>
		element === null || element.getAttribute("aria-disabled") === "true" || element.hasAttribute("disabled");
	assert.equal(isDisabled(iconInside), true, "disabled without a bordered style");
	await page.user.click(box.querySelector("[data-session-highlight-pill]") ?? box);
	await waitFor(() => assert.equal(isDisabled(iconInside), false, "enabled once Pill is on"));
	await page.user.click(box.querySelector("[data-session-highlight-pill]") ?? box);
	await waitFor(() => assert.equal(isDisabled(iconInside), true, "disabled again when Pill is off"));
	await page.user.click(box.querySelector("[data-session-highlight-frame]") ?? box);
	await waitFor(() => assert.equal(isDisabled(iconInside), false, "Frame also enables Icon Inside"));
	await page.user.click(box.querySelector("[data-session-highlight-frame]") ?? box);
	await waitFor(() => assert.equal(isDisabled(iconInside), true, "disabled again when Frame is off"));

	// Chip with a bright color: solid chip, black text.
	await page.user.click(box.querySelector('[data-session-highlight-color="#FFC000"]') ?? box);
	await page.user.click(box.querySelector("[data-session-highlight-chip]") ?? box);
	await closeDialog(page);
	await waitFor(() => assert.equal(getComputedStyle(rowName(session)).backgroundColor, resolveColor("#FFC000")));
	assert.equal(getComputedStyle(rowName(session)).color, "rgb(0, 0, 0)", "bright chip text is black");
	// On a dark color the chip text turns white.
	const second = await openHighlight(page, session);
	await page.user.click(second.querySelector('[data-session-highlight-color="#264478"]') ?? second);
	await closeDialog(page);
	await waitFor(() => assert.equal(getComputedStyle(rowName(session)).backgroundColor, resolveColor("#264478")));
	assert.equal(getComputedStyle(rowName(session)).color, "rgb(255, 255, 255)", "dark chip text is white");

	// Pill alone: rounded border, no fill, text keeps the session color.
	const third = await openHighlight(page, session);
	await page.user.click(third.querySelector("[data-session-highlight-chip]") ?? third);
	await page.user.click(third.querySelector("[data-session-highlight-pill]") ?? third);
	await closeDialog(page);
	await waitFor(() => assert.equal(getComputedStyle(rowName(session)).borderRadius, "999px"));
	assert.equal(getComputedStyle(rowName(session)).backgroundColor, "rgba(0, 0, 0, 0)", "a pill has no fill");
	assert.equal(getComputedStyle(rowName(session)).borderTopWidth, "1px");
	const computed = getComputedStyle(rowName(session));
	assert.equal(computed.marginLeft, "0px", "the pill is part of the label box, not pulled outside it");
	assert.ok(parseFloat(computed.paddingLeft) > 5, "the label has room on its left");
	assert.ok(parseFloat(computed.paddingRight) > 5, "the label has room on its right");
	const adopted = adoptedCss();
	assert.ok(adopted.includes("padding-inline: 0.7em"), "pill and chip carry roomy side padding");
});

it("applies Underline, Glow and Icon Inside from the second switch row", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	const session = await makeSession(page, "Glow row");
	page.render(<App />);
	await waitFor(() => assert.ok(document.querySelector(`a[data-coding-row="${CSS.escape(session)}"]`) !== null));
	const box = await openHighlight(page, session);
	await page.user.click(box.querySelector('[data-session-highlight-color="#4472C4"]') ?? box);
	const search = box.querySelector<HTMLInputElement>("[data-session-highlight-glyph-search]");
	assert.ok(search !== null, "the icon search is drawn");
	await page.user.type(search, "star");
	const star = await waitFor(() => {
		const found = box.querySelector<HTMLElement>('[data-session-highlight-glyph="star"]');
		assert.ok(found !== null, "the star icon is offered");
		return found;
	});
	await page.user.click(star);
	await page.user.click(box.querySelector("[data-session-highlight-pill]") ?? box);
	const inside = box.querySelector<HTMLElement>("[data-session-highlight-icon-inside]");
	assert.ok(inside !== null, "Icon Inside is drawn");
	await waitFor(() => assert.equal(inside.getAttribute("aria-disabled"), null, "Icon Inside is enabled by Pill"));
	await page.user.click(inside);
	await page.user.click(box.querySelector("[data-session-highlight-underline]") ?? box);
	await page.user.click(box.querySelector("[data-session-highlight-glow]") ?? box);
	await closeDialog(page);
	await waitFor(() => assert.ok(adoptedCss().includes("display: inline-block;")));
	const css = adoptedCss();
	const prefix = `[data-coding-row="${session}"]`;
	assert.ok(css.includes(`${prefix} [data-coding-row-name]::before`), "the glyph is drawn inside the name");
	assert.ok(css.includes("margin-inline-end: 0.35em;"), "the inner glyph leaves a gap before the label");
	assert.ok(!css.includes(`${prefix}::before {`), "no gutter glyph is drawn beside it");
	assert.ok(css.includes("text-decoration-line: underline"), "the name is underlined");
	// Glow inside a boxed pill glows the text (text-shadow) and the inner glyph (filter), never the pill's own box.
	const name = rowName(session);
	assert.ok(getComputedStyle(name).textDecorationLine.includes("underline"));
	assert.notEqual(getComputedStyle(name).textShadow, "none");
	assert.equal(
		getComputedStyle(name).filter,
		"none",
		"the boxed label is never filtered, so the pill cannot bloom or overflow",
	);
	assert.ok(
		getComputedStyle(name, "::before").filter.includes("drop-shadow"),
		"the glyph inside the pill carries the glow itself",
	);
});

it("applies Frame and Beam from the third switch row", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	const session = await makeSession(page, "Framed row");
	page.render(<App />);
	await waitFor(() => assert.ok(document.querySelector(`a[data-coding-row="${CSS.escape(session)}"]`) !== null));
	const box = await openHighlight(page, session);
	await page.user.click(box.querySelector('[data-session-highlight-color="#4472C4"]') ?? box);
	await page.user.click(box.querySelector("[data-session-highlight-frame]") ?? box);
	await page.user.click(box.querySelector("[data-session-highlight-beam]") ?? box);
	await closeDialog(page);
	await waitFor(() => assert.ok(adoptedCss().includes("background-image: radial-gradient(130% 180% at 0% 50%")));
	const css = adoptedCss();
	assert.ok(css.includes(`:has(> [data-coding-row="${session}"])`), "the Frame and Beam rules target the row line");
	assert.ok(css.includes("box-shadow:"), "a frame rule is adopted");
	const link = rowName(session).closest<HTMLElement>("[data-coding-row]");
	const line = link?.parentElement ?? null;
	assert.ok(line !== null, "the session row line exists");
	assert.ok(getComputedStyle(line).boxShadow.includes("inset"), "the frame outline is drawn on the row");
	assert.ok(
		getComputedStyle(line).backgroundImage.includes("radial-gradient"),
		"the beam gradient is drawn on the row",
	);
});

it("applies Dot from the third switch row as a colored bead before the name", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	const session = await makeSession(page, "Dotted row");
	page.render(<App />);
	await waitFor(() => assert.ok(document.querySelector(`a[data-coding-row="${CSS.escape(session)}"]`) !== null));
	const box = await openHighlight(page, session);
	await page.user.click(box.querySelector('[data-session-highlight-color="#4472C4"]') ?? box);
	await page.user.click(box.querySelector("[data-session-highlight-dot]") ?? box);
	await closeDialog(page);
	await waitFor(() => assert.ok(getComputedStyle(rowName(session)).backgroundImage.includes("radial-gradient")));
	const name = rowName(session);
	assert.ok(parseFloat(getComputedStyle(name).paddingLeft) >= 10, "the bead gets its own room left of the name");
	assert.ok(getComputedStyle(name).backgroundImage.includes("radial-gradient"));
	assert.ok(adoptedCss().includes("background-size: 0.72em 0.72em;"));
});

it("keeps a chip's height and box unbounded when Glow is combined with it", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	const session = await makeSession(page, "Glow chip");
	page.render(<App />);
	await waitFor(() => assert.ok(document.querySelector(`a[data-coding-row="${CSS.escape(session)}"]`) !== null));
	const first = await openHighlight(page, session);
	await page.user.click(first.querySelector('[data-session-highlight-color="#FFC000"]') ?? first);
	await page.user.click(first.querySelector("[data-session-highlight-chip]") ?? first);
	await closeDialog(page);
	await waitFor(() => assert.equal(getComputedStyle(rowName(session)).backgroundColor, resolveColor("#FFC000")));
	const before = rowName(session).getBoundingClientRect();
	const second = await openHighlight(page, session);
	await page.user.click(second.querySelector("[data-session-highlight-glow]") ?? second);
	await closeDialog(page);
	await waitFor(() => assert.notEqual(getComputedStyle(rowName(session)).textShadow, "none"));
	const name = rowName(session);
	const after = name.getBoundingClientRect();
	assert.equal(getComputedStyle(name).filter, "none", "the chip box itself never gets a bloom filter");
	assert.equal(Math.round(after.height), Math.round(before.height), "the chip keeps its height with Glow on");
	assert.equal(Math.round(after.width), Math.round(before.width), "the chip keeps its width with Glow on");
	const line = name.closest<HTMLElement>("[data-coding-row]")?.parentElement;
	assert.ok(line !== null && line !== undefined, "the row line exists");
	assert.ok(after.bottom <= line.getBoundingClientRect().bottom + 0.5, "the chip does not overflow the row bottom");
});

it("saves an auto rule from the dialog and applies it to another session by its name", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	const first = await makeSession(page, "Fix login");
	const second = await makeSession(page, "Review the API");
	page.render(<App />);
	await waitFor(() => assert.ok(document.querySelector(`a[data-coding-row="${CSS.escape(first)}"]`) !== null));
	await waitFor(() => assert.ok(document.querySelector(`a[data-coding-row="${CSS.escape(second)}"]`) !== null));

	const box = await openHighlight(page, first);
	await page.user.click(box.querySelector('[data-session-highlight-color="#4472C4"]') ?? box);
	await pickIcon(page, box, "star");
	const keywords = box.querySelector<HTMLInputElement>("[data-session-highlight-rule-keywords]");
	assert.ok(keywords !== null, "the rule keywords field is drawn");
	const save = box.querySelector<HTMLButtonElement>("[data-session-highlight-save-rule]");
	assert.ok(save !== null);
	assert.equal(save.disabled, true, "Save rule waits for keywords");
	await page.user.type(keywords, "review api");
	await waitFor(() => assert.equal(save.disabled, false));
	await page.user.click(save);
	await waitFor(() => assert.match(box.textContent ?? "", /Rule saved\./));
	await closeDialog(page);

	// The second session matches the rule by its name and wears the template.
	await waitFor(() =>
		assert.equal(
			getComputedStyle(rowName(second)).color,
			resolveColor(lightDarkColor("#4472C4")),
			"the rule colors the matching session",
		),
	);
	assert.ok(pseudoMask(second).includes("data:image/svg+xml"), "the rule draws its icon");
	assert.ok(adoptedCss().includes(`data-coding-row="${first}"`), "the first session keeps its own highlight");
});

it("shows a matching rule, overrides it with the session's own look, and Use rule returns to it", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	const first = await makeSession(page, "Fix login");
	page.render(<App />);
	await waitFor(() => assert.ok(document.querySelector(`a[data-coding-row="${CSS.escape(first)}"]`) !== null));

	// The session's own color first, then a rule for "fix": the own highlight overrides the rule.
	const box = await openHighlight(page, first);
	await page.user.click(box.querySelector('[data-session-highlight-color="#4472C4"]') ?? box);
	const keywords = box.querySelector<HTMLInputElement>("[data-session-highlight-rule-keywords]");
	assert.ok(keywords !== null, "the rule keywords field is drawn");
	await page.user.click(keywords);
	await page.user.keyboard("fix");
	const save = box.querySelector<HTMLButtonElement>("[data-session-highlight-save-rule]");
	assert.ok(save !== null);
	await waitFor(() => assert.equal(save.disabled, false));
	await page.user.click(save);
	await waitFor(() =>
		assert.match(box.textContent ?? "", /Rule “fix” is overridden by this session’s own highlight\./),
	);
	const useRule = box.querySelector<HTMLElement>("[data-session-highlight-use-rule]");
	assert.ok(useRule !== null, "Use rule is offered while the session overrides the rule");
	await page.user.click(useRule);
	await waitFor(() => assert.match(box.textContent ?? "", /Rule “fix” applies to this session\./));
	await waitFor(() =>
		assert.equal(box.querySelector('[data-session-highlight-color="#4472C4"]')?.getAttribute("aria-pressed"), "true"),
	);

	// A manual change overrides the rule again; Use rule returns to the rule's template.
	await page.user.click(box.querySelector('[data-session-highlight-color="#ED7D31"]') ?? box);
	await waitFor(() =>
		assert.match(box.textContent ?? "", /Rule “fix” is overridden by this session’s own highlight\./),
	);
	await page.user.click(box.querySelector("[data-session-highlight-use-rule]") ?? box);
	await waitFor(() => assert.match(box.textContent ?? "", /Rule “fix” applies to this session\./));
	await waitFor(() =>
		assert.equal(box.querySelector('[data-session-highlight-color="#4472C4"]')?.getAttribute("aria-pressed"), "true"),
	);
	await closeDialog(page);
	await waitFor(() =>
		assert.equal(
			getComputedStyle(rowName(first)).color,
			resolveColor(lightDarkColor("#4472C4")),
			"the rule's color is back",
		),
	);
});

it("has 12 color circles (10 theme colors, New color and No color) and applies a custom color", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	const session = await makeSession(page, "Custom color");
	page.render(<App />);
	await waitFor(() => assert.ok(document.querySelector(`a[data-coding-row="${CSS.escape(session)}"]`) !== null));
	const box = await openHighlight(page, session);
	const circles = box.querySelectorAll(
		"[data-session-highlight-color], [data-session-highlight-new-color-circle], [data-session-highlight-no-color]",
	);
	assert.equal(circles.length, 12, "12 circles: 10 theme colors, New color and No color at the end");
	const tops = new Set([...circles].map((circle) => Math.round(circle.getBoundingClientRect().top)));
	assert.equal(tops.size, 2, "the circles stand on two rows");
	const firstCircle = circles[0]?.getBoundingClientRect();
	const sixthCircle = circles[5]?.getBoundingClientRect();
	const seventhCircle = circles[6]?.getBoundingClientRect();
	assert.ok(firstCircle !== undefined && sixthCircle !== undefined && seventhCircle !== undefined);
	assert.ok((firstCircle.width ?? 0) >= 40, "the circles are larger (about 48px)");
	assert.ok(Math.abs((firstCircle.top ?? 0) - (sixthCircle.top ?? 0)) < 1, "the first six share a row");
	assert.ok((seventhCircle.top ?? 0) > (sixthCircle.top ?? 0), "the rest are on the second row");
	const newColor = box.querySelector<HTMLInputElement>("[data-session-highlight-new-color]");
	assert.ok(newColor !== null, "the New color circle is drawn");
	assert.equal(newColor.type, "color");
	const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
	setter?.call(newColor, "#123456");
	newColor.dispatchEvent(new Event("input", { bubbles: true }));
	newColor.dispatchEvent(new Event("change", { bubbles: true }));
	await waitFor(() => assert.equal(newColor.value, "#123456"));
	// The circle at the end, after the colors, is the No color circle.
	const last = circles[circles.length - 1];
	assert.ok(last?.hasAttribute("data-session-highlight-no-color"));
	await closeDialog(page);
	await waitFor(() =>
		assert.equal(
			getComputedStyle(rowName(session)).color,
			resolveColor(lightDarkColor("#123456")),
			"the custom color applies to the row",
		),
	);
});

it("switches templates from the dropdown in the dialog and shows the chosen theme's colors", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp) });
	const session = await makeSession(page, "Template test");
	page.render(<App />);
	await waitFor(() => assert.ok(document.querySelector(`a[data-coding-row="${CSS.escape(session)}"]`) !== null));
	const box = await openHighlight(page, session);
	const trigger = box.querySelector<HTMLElement>("[data-session-highlight-template]");
	assert.ok(trigger !== null, "the template dropdown is drawn");
	assert.match(trigger.textContent ?? "", /Office/, "the Office template is the default");
	await page.user.click(trigger);
	const option = await waitFor(() => {
		const found = document.querySelector<HTMLElement>('[data-session-highlight-template-option="trello"]');
		assert.ok(found !== null, "every template is offered, Trello included");
		return found;
	});
	await page.user.click(option);
	await waitFor(() => assert.match(trigger.textContent ?? "", /Trello/));
	await waitFor(() =>
		assert.ok(
			box.querySelector('[data-session-highlight-color="#61BD4F"]') !== null,
			"Trello's colors replace the Office ones",
		),
	);
	assert.equal(box.querySelectorAll("[data-session-highlight-color]").length, 10, "ten colors of the chosen template");
	await closeDialog(page);
});

it("draws as a bottom drawer on a phone and still applies a color", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp), viewport: PHONE });
	const session = await makeSession(page, "Mobile session");
	page.render(<App />);
	await page.loaded();
	// On a phone the rail lives behind ☰: open the dialog through its store to prove the drawer frame and its pickers.
	openDialog({ session, name: "Mobile session" });
	const box = await waitFor(() => {
		const open = dialog();
		assert.ok(open !== null, "the dialog is open");
		return open;
	});
	await page.user.click(box.querySelector('[data-session-highlight-color="#4472C4"]') ?? box);
	await waitFor(() => assert.ok(adoptedCss().includes(session)));
	const done = box.querySelector<HTMLElement>("[data-session-highlight-done]");
	await page.user.click(done ?? box);
	await waitFor(() => assert.equal(dialog(), null));
});

it("keeps the dialog's stylesheet colors adapted for a dark page", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp), colorScheme: "dark" });
	const session = await makeSession(page, "Night shift");
	page.render(<App />);
	await waitFor(() => assert.ok(document.querySelector(`a[data-coding-row="${CSS.escape(session)}"]`) !== null));
	const box = await openHighlight(page, session);
	await page.user.click(box.querySelector('[data-session-highlight-color="#4472C4"]') ?? box);
	await closeDialog(page);
	await waitFor(() =>
		assert.equal(
			getComputedStyle(rowName(session)).color,
			resolveColor(`light-dark(${adaptColor("#4472C4", false)}, ${adaptColor("#4472C4", true)})`),
			"the dark adaptation applies in the dark scheme",
		),
	);
});
