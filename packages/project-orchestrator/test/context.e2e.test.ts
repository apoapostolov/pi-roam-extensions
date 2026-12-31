// The Context tab in the real app: empty states for a fresh project, adding, editing, conflict feedback, always
// included, archiving with undo and restore, search and kind filter, pinned files, unavailable pins and the
// files/artifacts filter — and a viewer who only reads. `PROJECTS_SHOTS=<folder>` keeps a screenshot of each step.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	PI_WORKSPACE,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	person,
	TEST_MODEL_PROVIDER,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { ProjectKind } from "../contract.ts";
import { knownConflicts } from "./card-conflicts.ts";
import { pluginCopy } from "./plugin-copy.ts";

let copy: Awaited<ReturnType<typeof pluginCopy>>;
let page: OpenedPage | undefined;

beforeEach(async () => {
	copy = await pluginCopy();
	page = await openPage(
		{
			plugins: [copy.dir, TEST_MODEL_PROVIDER],
			as: owner,
			viewport: DESKTOP,
			colorScheme: "dark",
			ownServer: "each context case builds its own copy",
		},
		context,
	);
	await knownConflicts(page.browser);
});
afterEach(async () => {
	try {
		await page?.close(context);
	} finally {
		page = undefined;
		await copy?.remove();
	}
});

const shot = async (name: string) => {
	const folder = process.env.PROJECTS_SHOTS;
	if (folder !== undefined && page !== undefined) await page.browser.screenshot(`${folder}/${name}.png`);
};

const piOf = async (opened: OpenedPage): Promise<WorkspaceId> =>
	opened.server.host.root(
		async (ctx) => (await ctx.get(Workspace, { workspace: PI_WORKSPACE })).info.value.workspace,
		context,
	);

/** Opens a fresh project from the rail's + New and its Context tab. */
async function newProject(name: string): Promise<WorkspaceId> {
	const opened = page!;
	const { browser } = opened;
	const pi = await piOf(opened);
	await opened.open(`/w/${pi}?app=pi.coding.app`);
	await browser.settled("[data-projects-new]");
	await browser.click("[data-projects-new]");
	await browser.settled('input[aria-label="Project name"]');
	await browser.type('input[aria-label="Project name"]', name);
	await browser.click('[data-sheet-frame] button[type="submit"]');
	await browser.settled("[data-projects-panel]");
	await browser.click('[data-projects-tab="context"]');
	await browser.settled("[data-projects-instructions]");
	return (await browser.evaluate("location.pathname.split('/')[3]")) as WorkspaceId;
}

async function projectIdOf(session: WorkspaceId): Promise<string> {
	return page!.server.host.root(
		async (ctx) => {
			const list = await ctx.get(ThingsList, { workspace: session, kind: ProjectKind.name, from: "" });
			const { rows } = await until(list.list, (now) => now.rows.length > 0, ctx);
			return idOf(ProjectKind, rows[0]!)!;
		},
		context,
		{ principal: page!.as },
	);
}

const listed = (name: string, section = "files") =>
	`[...document.querySelectorAll('[data-projects-${section}] [data-projects-item]')].some((e) => e.textContent.includes(${JSON.stringify(name)}))`;

const setSelect = (selector: string, value: string) =>
	page!.browser.evaluate(`(() => {
		const el = document.querySelector(${JSON.stringify(selector)});
		Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(el, ${JSON.stringify(value)});
		el.dispatchEvent(new Event("change", { bubbles: true }));
	})()`);
const setField = (selector: string, value: string) =>
	page!.browser.evaluate(`(() => {
		const el = document.querySelector(${JSON.stringify(selector)});
		const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
		Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(value)});
		el.dispatchEvent(new Event("input", { bubbles: true }));
	})()`);

it("Context tab: instructions card and modal, knowledge curation, and Files tab files/pins", async () => {
	const opened = page!;
	const { browser, server } = opened;
	const session = await newProject("Context films");
	// Distinct empty states: instructions offers + Instructions to an editor; no invented starter text.
	assert.equal(
		await browser.evaluate("document.querySelector('[data-projects-text=\"instructions\"]') === null"),
		true,
	);
	assert.match(await browser.text('[data-projects-instructions-empty="editor"]'), /\+ Instructions/);
	assert.equal(
		await browser.evaluate("document.querySelector('[data-projects-add-instructions]').textContent.trim()"),
		"+ Instructions",
	);
	assert.equal(
		await browser.evaluate("document.querySelector('[data-projects-knowledge-add]').textContent.trim()"),
		"+ Knowledge",
	);
	assert.match(await browser.text("[data-projects-instructions]"), /Leave blank for one-off work/);
	assert.match(await browser.text("[data-projects-knowledge]"), /Knowledge · 0/);
	assert.match(await browser.text('[data-projects-knowledge-empty="none"]'), /No knowledge yet/);
	// Files and pins moved to their own tab; Context no longer renders them.
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-pinned]') === null"), true);
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-files]') === null"), true);
	assert.equal(
		await browser.evaluate(
			"[...document.querySelectorAll('[data-projects-tabs] [data-projects-tab]')].map((e) => e.textContent).join('|')",
		),
		"Threads|Context|Skills|Files|Pulse|Machines",
	);
	assert.equal(
		await browser.evaluate("document.querySelector('[data-projects-legacy-toggle]').getAttribute('aria-expanded')"),
		"false",
	);
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-knowledge-add]') !== null"), true);
	await shot("context-1-empty");

	// Project instructions open a modal with the four structured fields, save to a readable card, and Edit reopens prefilled.
	await browser.click("[data-projects-add-instructions]");
	await browser.settled("[data-projects-instructions-form]");
	await setField('[data-projects-instruction-input="mainGoal"]', "Ship the regular cut");
	await setField('[data-projects-instruction-input="constraints"]', "No external assets");
	await setField('[data-projects-instruction-input="reviewGates"]', "Every cut is reviewed");
	await setField('[data-projects-instruction-input="completionGates"]', "All cuts exported");
	await browser.click("[data-projects-instructions-save]");
	await browser.wait("document.querySelector('[data-projects-instructions-form]') === null");
	await browser.wait("document.querySelector('[data-projects-instructions-card]') !== null");
	const card = await browser.text("[data-projects-instructions-card]");
	assert.match(card, /Main goal/);
	assert.match(card, /Ship the regular cut/);
	assert.match(card, /Constraints/);
	assert.match(card, /No external assets/);
	assert.match(card, /Review gates/);
	assert.match(card, /Every cut is reviewed/);
	assert.match(card, /Completion gates/);
	assert.match(card, /All cuts exported/);
	assert.equal(await browser.evaluate("document.querySelectorAll('[data-projects-instruction]').length === 4"), true);
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-add-instructions]') === null"), true);
	// Edit reopens the modal prefilled with the saved fields; a change saves back to the card.
	await browser.click("[data-projects-edit-instructions]");
	await browser.settled("[data-projects-instructions-form]");
	for (const [field, value] of [
		["mainGoal", "Ship the regular cut"],
		["constraints", "No external assets"],
		["reviewGates", "Every cut is reviewed"],
		["completionGates", "All cuts exported"],
	] as const) {
		assert.equal(
			await browser.evaluate(`document.querySelector('[data-projects-instruction-input="${field}"]').value`),
			value,
			`${field} is prefilled`,
		);
	}
	await setField('[data-projects-instruction-input="mainGoal"]', "Ship the final cut");
	await browser.click("[data-projects-instructions-save]");
	await browser.wait("document.querySelector('[data-projects-instructions-form]') === null");
	await browser.wait(
		"document.querySelector('[data-projects-instructions-card]')?.textContent.includes('Ship the final cut')",
	);
	assert.match(await browser.text("[data-projects-instructions-card]"), /No external assets/);

	// Cancel closes the modal without changing the card.
	await browser.click("[data-projects-edit-instructions]");
	await browser.settled("[data-projects-instructions-form]");
	await setField('[data-projects-instruction-input="mainGoal"]', "Never saved");
	await browser.click("[data-projects-instructions-cancel]");
	await browser.wait("document.querySelector('[data-projects-instructions-form]') === null");
	assert.equal(
		await browser.evaluate(
			"document.querySelector('[data-projects-instructions-card]').textContent.includes('Never saved')",
		),
		false,
	);

	// Add knowledge inline: kind, statement and optional evidence.
	const addKnowledge = async (kind: string, text: string, evidence?: string) => {
		await browser.click("[data-projects-knowledge-add]");
		await browser.settled('[data-projects-knowledge-form="add"]');
		await setSelect('[data-projects-knowledge-form="add"] select', kind);
		await browser.type('[data-projects-knowledge-form="add"] [data-projects-knowledge-input="text"]', text);
		if (evidence !== undefined)
			await browser.type(
				'[data-projects-knowledge-form="add"] [data-projects-knowledge-input="evidence"]',
				evidence,
			);
		await browser.click('[data-projects-knowledge-save="add"]');
		await browser.wait("document.querySelector('[data-projects-knowledge-form=\"add\"]') === null");
		await browser.wait(
			`document.querySelector('[data-projects-knowledge]')?.textContent.includes(${JSON.stringify(text)})`,
		);
	};
	await addKnowledge("fact", "Films are 4K", "Spec sheet");
	await addKnowledge("fact", "Cut at 24 fps");
	await addKnowledge("fact", "Mix in stereo");
	await addKnowledge("fact", "Colour is Rec. 709");
	await addKnowledge("decision", "Use bun, not npm");
	// Five facts/decision: the facts group previews three with Show all.
	assert.match(await browser.text('[data-projects-knowledge-group="fact"]'), /Facts · 4/);
	assert.match(await browser.text('[data-projects-knowledge-group="decision"]'), /Decisions · 1/);
	await browser.wait("document.querySelectorAll('[data-projects-knowledge-entry]').length === 4");
	assert.equal(
		await browser.evaluate(
			"document.querySelector('[data-projects-knowledge-more=\"fact\"]').getAttribute('aria-expanded')",
		),
		"false",
	);
	await browser.click('[data-projects-knowledge-more="fact"]');
	await browser.wait("document.querySelectorAll('[data-projects-knowledge-entry]').length === 5");
	assert.equal(
		await browser.evaluate(
			"document.querySelector('[data-projects-knowledge-more=\"fact\"]').getAttribute('aria-expanded')",
		),
		"true",
	);
	await browser.click('[data-projects-knowledge-more="fact"]');
	await browser.wait("document.querySelectorAll('[data-projects-knowledge-entry]').length === 4");
	assert.equal(
		await browser.evaluate(
			"document.querySelector('[data-projects-knowledge-more=\"fact\"]').getAttribute('aria-expanded')",
		),
		"false",
	);
	// Keep the group expanded while curating it so every fact stays in reach.
	await browser.click('[data-projects-knowledge-more="fact"]');
	await browser.wait("document.querySelectorAll('[data-projects-knowledge-entry]').length === 5");
	await shot("context-2-knowledge");

	// Details show author, date, evidence and id as plain text, never as links.
	const rowWith = (text: string) =>
		`[...document.querySelectorAll('[data-projects-knowledge-entry]')].find((e) => e.textContent.includes(${JSON.stringify(text)}))`;
	await browser.evaluate(`(${rowWith("Films are 4K")}).querySelector('[data-projects-knowledge-details]').click()`);
	await browser.wait("document.querySelector('[data-projects-knowledge-detail]') !== null");
	assert.match(await browser.text("[data-projects-knowledge-detail]"), /Spec sheet/);
	assert.match(await browser.text("[data-projects-knowledge-detail]"), /ID/);
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-knowledge-detail] a') === null"), true);

	// A stale draft: another writer changes the entry while its editor is open; Save reports the conflict and keeps
	// the form and typed text, and Cancel returns focus to the row's Edit button.
	await browser.evaluate(`(${rowWith("Films are 4K")}).querySelector('[data-projects-knowledge-edit]').click()`);
	await browser.settled('[data-projects-knowledge-form="edit"]');
	const project = await projectIdOf(session);
	await server.host.root(
		async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: session, thing: project as never });
			try {
				const read = withTicks(ref, "read");
				const edit = withTicks(ref, "edit");
				if (read === undefined || edit === undefined) throw new Error("no ticks");
				const all = await until(read.knowledge!, (entries) => entries.some((e) => e.text === "Films are 4K"), ctx);
				const entry = all.find((e) => e.text === "Films are 4K")!;
				await edit.correctKnowledge!({ id: entry.id, revision: entry.revision, text: "Films are 4K HDR" }, ctx);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: opened.as },
	);
	await setField(
		'[data-projects-knowledge-form="edit"] [data-projects-knowledge-input="text"]',
		"Films are 4K HDR 10",
	);
	await browser.click('[data-projects-knowledge-save="edit"]');
	await browser.wait(
		"document.querySelector('[data-projects-knowledge-form=\"edit\"]')?.textContent.includes('changed this knowledge entry')",
	);
	assert.equal(
		await browser.evaluate(
			'document.querySelector(\'[data-projects-knowledge-form="edit"] [data-projects-knowledge-input="text"]\').value',
		),
		"Films are 4K HDR 10",
		"the draft stays while the conflict is shown",
	);
	await browser.click("[data-projects-knowledge-cancel]");
	await browser.wait("document.querySelector('[data-projects-knowledge-form=\"edit\"]') === null");
	await browser.wait("document.activeElement?.hasAttribute('data-projects-knowledge-edit')");
	// The live entry shows the other writer's correction; editing again from the new revision saves.
	await browser.wait(`${rowWith("Films are 4K HDR")} !== undefined`);
	await browser.evaluate(`(${rowWith("Films are 4K HDR")}).querySelector('[data-projects-knowledge-edit]').click()`);
	await browser.settled('[data-projects-knowledge-form="edit"]');
	await setField(
		'[data-projects-knowledge-form="edit"] [data-projects-knowledge-input="text"]',
		"Films are 4K HDR 10",
	);
	await browser.click('[data-projects-knowledge-save="edit"]');
	await browser.wait("document.querySelector('[data-projects-knowledge-form=\"edit\"]') === null");
	await browser.wait(`${rowWith("Films are 4K HDR 10")} !== undefined`);

	// Always include is a pressed toggle with a visible chip, not a colour alone.
	await browser.evaluate(
		`(${rowWith("Films are 4K HDR 10")}).querySelector('[data-projects-knowledge-always]').click()`,
	);
	await browser.wait(
		`(${rowWith("Films are 4K HDR 10")})?.querySelector('[data-projects-knowledge-priority]') !== null`,
	);
	assert.equal(
		await browser.evaluate(
			`(() => { const p = (${rowWith("Films are 4K HDR 10")})?.querySelector('[data-projects-knowledge-text]'); const glyph = p?.querySelector('[data-projects-knowledge-kind-icon]'); const pill = p?.querySelector('[data-projects-knowledge-priority]'); return glyph !== null && glyph !== undefined && pill !== null && glyph.nextElementSibling === pill; })()`,
		),
		true,
		"the Always included pill is inline in the paragraph right after the kind glyph",
	);
	assert.equal(
		await browser.evaluate(
			`(${rowWith("Films are 4K HDR 10")}).querySelector('[data-projects-knowledge-always]').getAttribute('aria-pressed')`,
		),
		"true",
	);

	// Archive, undo, archive again, find it in Archive, restore it.
	await browser.evaluate(
		`(${rowWith("Films are 4K HDR 10")}).querySelector('[data-projects-knowledge-archive]').click()`,
	);
	await browser.wait(`${rowWith("Films are 4K HDR 10")} === undefined`);
	await browser.wait("document.querySelector('[data-projects-knowledge-undo]') !== null");
	await browser.click("[data-projects-knowledge-undo]");
	await browser.wait(`${rowWith("Films are 4K HDR 10")} !== undefined`);
	await browser.evaluate(
		`(${rowWith("Films are 4K HDR 10")}).querySelector('[data-projects-knowledge-archive]').click()`,
	);
	await browser.wait(`${rowWith("Films are 4K HDR 10")} === undefined`);
	await browser.click('[data-projects-knowledge-tab="archived"]');
	await browser.wait(
		`[...document.querySelectorAll('[data-projects-knowledge-entry][data-projects-archived]')].some((e) => e.textContent.includes('Films are 4K HDR 10'))`,
	);
	await browser.evaluate(
		"[...document.querySelectorAll('[data-projects-knowledge-entry][data-projects-archived]')].find((e) => e.textContent.includes('Films are 4K HDR 10')).querySelector('[data-projects-knowledge-restore]').click()",
	);
	await browser.wait("document.querySelector('[data-projects-knowledge-empty=\"archive\"]') !== null");
	await browser.click('[data-projects-knowledge-tab="active"]');
	await browser.wait(`${rowWith("Films are 4K HDR 10")} !== undefined`);

	// Search across text, evidence, author and id; kind filter; and the no-results state.
	await browser.type('input[placeholder="Search knowledge"]', "HDR 10");
	await browser.wait("document.querySelectorAll('[data-projects-knowledge-entry]').length === 1");
	await setField('input[placeholder="Search knowledge"]', "spec sheet");
	await browser.wait("document.querySelectorAll('[data-projects-knowledge-entry]').length === 1");
	await setField('input[placeholder="Search knowledge"]', "zzzz no such");
	await browser.wait("document.querySelector('[data-projects-knowledge-empty=\"match\"]') !== null");
	await setField('input[placeholder="Search knowledge"]', "");
	await setSelect("[data-projects-knowledge-kind]", "decision");
	await browser.wait("document.querySelector('[data-projects-knowledge-group=\"fact\"]') === null");
	assert.match(await browser.text('[data-projects-knowledge-group="decision"]'), /Use bun, not npm/);
	await setSelect("[data-projects-knowledge-kind]", "all");
	await browser.wait("document.querySelector('[data-projects-knowledge-group=\"fact\"]') !== null");

	// The Files tab holds the pinned files and the files & artifacts list, with the other two tabs untouched.
	await browser.click('[data-projects-tab="files"]');
	await browser.settled("[data-projects-files]");
	assert.equal(
		await browser.evaluate("document.querySelector('[data-projects-tab=\"files\"]').getAttribute('aria-pressed')"),
		"true",
	);
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-tab=\"files\"]').textContent"), "Files");
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-instructions]') === null"), true);
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-knowledge]') === null"), true);
	assert.match(await browser.text("[data-projects-pinned]"), /Pinned Files · 0/);
	assert.match(await browser.text("[data-projects-pinned-empty]"), /pin button/i);
	assert.match(await browser.text("[data-projects-files]"), /Files & artifacts/);
	assert.match(await browser.text('[data-projects-files-empty="empty"]'), /No files or artifacts yet/);
	assert.equal(
		await browser.evaluate("document.querySelector('[data-projects-add]')?.textContent.includes('Add files')"),
		true,
	);
	assert.equal(
		await browser.evaluate("getComputedStyle(document.querySelector('[data-projects-add]')).textTransform"),
		"uppercase",
		"Add files is an all-caps text button",
	);
	assert.equal(
		await browser.evaluate("getComputedStyle(document.querySelector('[data-projects-add]')).borderTopWidth"),
		"0px",
		"Add files is borderless",
	);
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-refresh]') !== null"), true);
	await shot("context-3-files-empty");

	// A file uploaded through the files input lists; pinning marks it in the lower list and shows it under Pinned Files.
	await browser.evaluate(`(() => {
		const data = new DataTransfer();
		data.items.add(new File(["one"], "notes.md", { type: "text/markdown" }));
		const input = document.querySelector("[data-projects-upload]");
		input.files = data.files;
		input.dispatchEvent(new Event("change", { bubbles: true }));
	})()`);
	await browser.wait(listed("notes.md"));
	// All / Files / Artifacts is a centered segmented switch with a full-width hairline below it, like Active / Archive.
	const fileTabs = await browser.evaluate<{ centered: boolean; fullWidth: boolean; hairline: boolean }>(`(() => {
		const row = document.querySelector('[data-projects-files-tabs]');
		const track = row.firstElementChild;
		const section = row.parentElement;
		const rr = row.getBoundingClientRect(), tr = track.getBoundingClientRect(), sr = section.getBoundingClientRect();
		const style = getComputedStyle(row);
		return {
			centered: Math.abs((tr.left + tr.right) / 2 - (rr.left + rr.right) / 2) < 1,
			fullWidth: Math.abs(rr.left - sr.left) < 1 && Math.abs(rr.right - sr.right) < 1,
			hairline: style.borderBottomStyle === 'solid' && parseFloat(style.borderBottomWidth) > 0,
		};
	})()`);
	assert.deepEqual(fileTabs, { centered: true, fullWidth: true, hairline: true });
	await browser.evaluate("document.querySelector('[aria-label=\"Pin notes.md\"]').click()");
	await browser.wait(listed("notes.md", "pinned"));
	await browser.wait("document.querySelector('[data-projects-pinned]').textContent.includes('Pinned Files · 1')");
	await browser.wait("document.querySelector('[data-projects-files] [data-projects-chip=\"pinned\"]') !== null");
	// The chips sit at the right end of the row, before the relative time.
	assert.equal(
		await browser.evaluate(
			`(() => { const end = document.querySelector('[data-projects-files] [data-projects-item-end]'); const chip = end?.querySelector('[data-projects-chip]'); const time = end?.querySelector('[data-projects-item-time]'); return chip != null && time != null && (chip.compareDocumentPosition(time) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0; })()`,
		),
		true,
		"row chips precede the relative time in the right-hand end of the row",
	);
	// Copy path replaces the old path drawer: a button that copies and shows a checkmark for a moment.
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-path-toggle]') === null"), true);
	await browser.evaluate(`(() => {
		window.__copied = "";
		Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text) => { window.__copied = text; } } });
	})()`);
	await browser.click('[data-projects-files] [data-projects-copy-path="notes.md"]');
	await browser.wait(
		`document.querySelector('[data-projects-files] [data-projects-copy-path="notes.md"]')?.getAttribute('data-copy-state') === 'copied'`,
	);
	assert.match(await browser.evaluate("window.__copied"), /notes\.md$/);
	// The file search finds basename and path, and a pinned match carries its Pinned chip rather than a duplicate list.
	await browser.type('input[placeholder="Search files and artifacts"]', "notes");
	await browser.wait(listed("notes.md"));
	assert.equal(
		await browser.evaluate(
			"document.querySelectorAll('[data-projects-files] [data-projects-item]').length === 1 && document.querySelector('[data-projects-files] [data-projects-chip=\"pinned\"]') !== null",
		),
		true,
		"one pinned match in the lower list, marked Pinned rather than duplicated",
	);
	await setField('input[placeholder="Search files and artifacts"]', "uploads/");
	await browser.wait(listed("notes.md"));
	await setField('input[placeholder="Search files and artifacts"]', "zzzz");
	await browser.wait("document.querySelector('[data-projects-files-empty=\"match\"]') !== null");
	await setField('input[placeholder="Search files and artifacts"]', "");
	// One list filters between Files, Artifacts and All, with distinct filtered-empty state.
	await browser.click('[data-projects-files-filter="artifacts"]');
	await browser.wait("document.querySelector('[data-projects-files-empty=\"filter\"]') !== null");
	assert.match(await browser.text('[data-projects-files-empty="filter"]'), /No artifacts yet/);
	await browser.click('[data-projects-files-filter="files"]');
	await browser.wait(listed("notes.md"));
	await browser.click('[data-projects-files-filter="all"]');
	await browser.wait(listed("notes.md"));

	// A pin whose thing is gone shows as unavailable with an Unpin action.
	await server.host.root(
		async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: session, thing: project as never });
			try {
				const edit = withTicks(ref, "edit")!;
				await edit.setPin!(
					{ pin: { kind: "thing", thing: project as never, name: "Gone artifact" }, pinned: true },
					ctx,
				);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: opened.as },
	);
	await browser.wait(listed("Gone artifact", "pinned"));
	await browser.wait("document.querySelector('[data-projects-pinned] [data-projects-chip=\"unavailable\"]') !== null");
	await browser.click('[aria-label="Unpin Gone artifact"]');
	await browser.wait(`!${listed("Gone artifact", "pinned")}`);
	await shot("context-4-files-pinned");

	// Back to Context: narrow widths wrap controls there without horizontal overflow too.
	await browser.click('[data-projects-tab="context"]');
	await browser.settled("[data-projects-instructions]");
	await browser.size(PHONE);
	await browser.wait(
		"document.documentElement.scrollWidth <= innerWidth && document.querySelector('[data-projects-knowledge]').scrollWidth <= document.querySelector('[data-projects-knowledge]').clientWidth + 1",
	);
	await shot("context-5-phone");
	await browser.size(DESKTOP);
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(server.errors, []);
});

it("Context polish: dim add actions, aligned controls, centered tabs, inline kind glyphs, clamped text and footers", async () => {
	const opened = page!;
	const { browser, server } = opened;
	const session = await newProject("Polish films");
	// + Instructions is dim neutral ink (the hint's text-secondary), not the link colour, and reads just + Instructions.
	const instructionColours = await browser.evaluate<{ button: string; hint: string }>(`(() => {
		const button = document.querySelector('[data-projects-add-instructions]');
		const hint = [...document.querySelectorAll('[data-projects-instructions] *')]
			.find((element) => element.childElementCount === 0 && element.textContent.includes('Leave blank'));
		return { button: getComputedStyle(button).color, hint: getComputedStyle(hint).color };
	})()`);
	assert.equal(
		instructionColours.button,
		instructionColours.hint,
		"the add-instructions action uses the dim neutral ink",
	);
	// Controls row: search, All kinds, then + Knowledge as the third and rightmost element, also dim.
	const controls = await browser.evaluate<{
		order: string[];
		rightmost: boolean;
		addColour: string;
		hintColour: string;
		addLabel: string;
	}>(`(() => {
		const row = document.querySelector('[data-projects-knowledge-controls]');
		const add = document.querySelector('[data-projects-knowledge-add]');
		const hint = [...document.querySelectorAll('[data-projects-knowledge] *')]
			.find((element) => element.childElementCount === 0 && element.textContent.includes('durable decisions'));
		return {
			order: [...row.children].map((child) => child.querySelector('input') ? 'search' : child.matches('select') ? 'select' : child.matches('button') ? 'add' : child.tagName),
			rightmost: row.lastElementChild === add,
			addColour: getComputedStyle(add).color,
			hintColour: getComputedStyle(hint).color,
			addLabel: add.textContent.trim(),
		};
	})()`);
	assert.deepEqual(controls.order, ["search", "select", "add"]);
	assert.equal(controls.rightmost, true);
	assert.equal(controls.addColour, controls.hintColour, "+ Knowledge uses the dim neutral ink");
	assert.equal(controls.addLabel, "+ Knowledge");
	// Add four facts (one long) and a decision.
	const project = await projectIdOf(session);
	const longText =
		"Films are graded on a calibrated display at 4K, every cut is reviewed by the editor, and each export is checked at 24 fps on every machine before release so no colour shift slips through.";
	await server.host.root(
		async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: session, thing: project as never });
			try {
				const edit = withTicks(ref, "edit");
				if (edit === undefined) throw new Error("no edit tick");
				await edit.addKnowledge!({ kind: "fact", text: "Short fact" }, ctx);
				await edit.addKnowledge!({ kind: "fact", text: longText }, ctx);
				await edit.addKnowledge!({ kind: "fact", text: "Third fact" }, ctx);
				await edit.addKnowledge!({ kind: "fact", text: "Fourth fact" }, ctx);
				await edit.addKnowledge!({ kind: "decision", text: "Use bun, not npm" }, ctx);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: opened.as },
	);
	const rowWith = (text: string) =>
		`[...document.querySelectorAll('[data-projects-knowledge-entry]')].find((e) => e.textContent.includes(${JSON.stringify(text)}))`;
	// Facts with the same activity time can land in a different preview order. Test the group control before expanding it.
	const moreFacts = '[data-projects-knowledge-more="fact"]';
	await browser.wait(`document.querySelector('${moreFacts}') !== null`);
	const showAll = await browser.evaluate<{
		transform: string;
		centered: boolean;
		fullWidth: boolean;
		hairline: boolean;
	}>(`(() => {
		const group = document.querySelector('[data-projects-knowledge-group="fact"]');
		const button = group.querySelector('${moreFacts}');
		const row = button.parentElement;
		const br = button.getBoundingClientRect(), rr = row.getBoundingClientRect(), gr = group.getBoundingClientRect();
		const style = getComputedStyle(row);
		return {
			transform: getComputedStyle(button).textTransform,
			centered: Math.abs((br.left + br.right) / 2 - (rr.left + rr.right) / 2) < 1,
			fullWidth: Math.abs(rr.width - gr.width) < 1,
			hairline: style.borderBottomStyle === 'solid' && parseFloat(style.borderBottomWidth) > 0,
		};
	})()`);
	assert.deepEqual(showAll, { transform: "uppercase", centered: true, fullWidth: true, hairline: true });
	await browser.click(moreFacts);
	await browser.wait(`${rowWith("graded on a calibrated")} !== undefined`);
	// The All kinds dropdown is exactly as tall as the knowledge search field.
	const heights = await browser.evaluate<{ search: number; select: number }>(`(() => {
		const search = document.querySelector('[data-projects-knowledge-controls] input');
		const select = document.querySelector('[data-projects-knowledge-kind]');
		return { search: search.getBoundingClientRect().height, select: select.getBoundingClientRect().height };
	})()`);
	assert.equal(heights.select, heights.search, "the All kinds trigger is the same height as the search field");
	// Active / Archive is centered with a full-width hairline merged into its bottom.
	const tabs = await browser.evaluate<{ centered: boolean; fullWidth: boolean; hairline: boolean }>(`(() => {
		const row = document.querySelector('[data-projects-knowledge-tabs]');
		const track = row.firstElementChild;
		const section = row.parentElement;
		const rr = row.getBoundingClientRect(), tr = track.getBoundingClientRect(), sr = section.getBoundingClientRect();
		const style = getComputedStyle(row);
		return {
			centered: Math.abs((tr.left + tr.right) / 2 - (rr.left + rr.right) / 2) < 1,
			fullWidth: Math.abs(rr.left - sr.left) < 1 && Math.abs(rr.right - sr.right) < 1,
			hairline: style.borderBottomStyle === 'solid' && parseFloat(style.borderBottomWidth) > 0,
		};
	})()`);
	assert.deepEqual(tabs, { centered: true, fullWidth: true, hairline: true });
	// A kind glyph is the first inline glyph of the statement paragraph; the kind chips are gone.
	await browser.wait(
		`${rowWith("graded on a calibrated")}.querySelector('[data-projects-knowledge-toggle]') !== null`,
	);
	const glyph = await browser.evaluate<{
		kind: string | null;
		label: string | null;
		title: string | null;
		first: boolean;
		svg: boolean;
		chipGone: boolean;
	}>(`(() => {
		const row = ${rowWith("graded on a calibrated")};
		const statement = row.querySelector('[data-projects-knowledge-text]');
		const icon = statement.querySelector('[data-projects-knowledge-kind-icon]');
		return {
			kind: icon?.getAttribute('data-projects-knowledge-kind-icon'),
			label: icon?.getAttribute('aria-label'),
			title: icon?.getAttribute('title'),
			first: statement.firstElementChild === icon,
			svg: icon?.querySelector('svg') !== null,
			chipGone: row.querySelector('[data-projects-knowledge-kind]') === null,
		};
	})()`);
	assert.deepEqual(glyph, {
		kind: "fact",
		label: "Fact",
		title: "Fact",
		first: true,
		svg: true,
		chipGone: true,
	});
	// A short statement has no toggle; the long one clamps to three lines with an ellipsis and expands/collapses.
	assert.equal(
		await browser.evaluate(`${rowWith("Fourth fact")}?.querySelector('[data-projects-knowledge-toggle]') === null`),
		true,
		"short statements show no expand toggle",
	);
	const clamped = await browser.evaluate<{ clamp: string; overflow: string; clipped: boolean }>(`(() => {
		const statement = ${rowWith("graded on a calibrated")}.querySelector('[data-projects-knowledge-text]');
		const style = getComputedStyle(statement);
		return { clamp: style.webkitLineClamp, overflow: style.overflow, clipped: statement.scrollHeight > statement.clientHeight + 1 };
	})()`);
	assert.equal(clamped.clamp, "3");
	assert.equal(clamped.overflow, "hidden");
	assert.equal(clamped.clipped, true);
	await browser.evaluate(
		`${rowWith("graded on a calibrated")}.querySelector('[data-projects-knowledge-toggle]').click()`,
	);
	await browser.wait(
		`${rowWith("graded on a calibrated")}.querySelector('[data-projects-knowledge-toggle]').getAttribute('aria-expanded') === 'true'`,
	);
	const openedText = await browser.evaluate<{ clamp: string; whole: boolean }>(`(() => {
		const statement = ${rowWith("graded on a calibrated")}.querySelector('[data-projects-knowledge-text]');
		return { clamp: getComputedStyle(statement).webkitLineClamp, whole: statement.textContent.includes(${JSON.stringify(longText)}) && statement.scrollHeight <= statement.clientHeight + 1 };
	})()`);
	assert.equal(openedText.clamp, "none");
	assert.equal(openedText.whole, true);
	await browser.evaluate(
		`${rowWith("graded on a calibrated")}.querySelector('[data-projects-knowledge-toggle]').click()`,
	);
	await browser.wait(
		`${rowWith("graded on a calibrated")}.querySelector('[data-projects-knowledge-toggle]').getAttribute('aria-expanded') === 'false'`,
	);
	// Action buttons left, quiet author/time meta right on the same footer row.
	const foot = await browser.evaluate<{
		sameRow: boolean;
		actionsLeft: boolean;
		metaRight: boolean;
		metaAfter: boolean;
		metaText: string;
	}>(`(() => {
		const row = ${rowWith("Fourth fact")};
		const footer = row.querySelector('[data-projects-knowledge-foot]');
		const actions = footer.children[0].getBoundingClientRect();
		const meta = footer.children[1].getBoundingClientRect();
		const box = footer.getBoundingClientRect();
		return {
			sameRow: actions.top < meta.bottom && meta.top < actions.bottom,
			actionsLeft: Math.abs(actions.left - box.left) < 1,
			metaRight: Math.abs(meta.right - box.right) < 1,
			metaAfter: meta.left > actions.right - 1,
			metaText: footer.children[1].textContent.trim(),
		};
	})()`);
	assert.equal(foot.sameRow, true);
	assert.equal(foot.actionsLeft, true);
	assert.equal(foot.metaRight, true);
	assert.equal(foot.metaAfter, true);
	assert.notEqual(foot.metaText, "");
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(server.errors, []);
});

it("Context tab: a viewer reads knowledge, instructions and pins without edit controls", async () => {
	await page?.close(context);
	page = undefined;
	let viewerSession = "" as WorkspaceId;
	let viewerPi = "" as WorkspaceId;
	let viewerProject = "";
	let ownerPrincipal: Awaited<ReturnType<typeof owner>>;
	page = await openPage(
		{
			plugins: [copy.dir, TEST_MODEL_PROVIDER],
			as: async (server, ctx) => {
				const own = await owner(server, ctx);
				ownerPrincipal = own;
				const things = await thingsStore(server.host, ctx);
				viewerPi = things.pi;
				const made = await server.host.root(
					async (c) =>
						makeWorkspace(
							await c.get(Things, {}),
							SessionWorkspace,
							{
								workspace: viewerPi,
								name: "Viewer session",
								input: {},
								by: { kind: "person", person: own.person },
							},
							c,
						),
					ctx,
				);
				viewerSession = made.workspace;
				const viewer = await person(server, { name: "Vera Viewer", in: [viewerSession], role: "viewer" }, ctx);
				const project = await server.host.root(
					async (c) => {
						const here = await c.get(Workspace, { workspace: viewerSession });
						return (await here.makeThing!({ kind: ProjectKind.name, name: "Viewer project", input: {} }, c))
							.thing;
					},
					ctx,
					{ principal: own },
				);
				viewerProject = project;
				await server.host.root(
					async (c) => {
						const ref = await c.get(ProjectKind.contract, { workspace: viewerSession, thing: project as never });
						try {
							const edit = withTicks(ref, "edit");
							if (edit === undefined) throw new Error("no edit tick");
							await edit.addKnowledge!({ kind: "decision", text: "Use bun", evidence: "README" }, c);
							await edit.setPin!(
								{ pin: { kind: "thing", thing: project as never, name: "Gone artifact" }, pinned: true },
								c,
							);
						} finally {
							ref.release();
						}
					},
					ctx,
					{ principal: own },
				);
				return viewer;
			},
			viewport: DESKTOP,
			colorScheme: "dark",
			ownServer: "the viewer context case builds its own copy",
		},
		context,
	);
	const opened = page!;
	const { browser, server } = opened;
	await knownConflicts(browser);
	await opened.open(
		`/w/${viewerPi}/${viewerSession}/-/~side/apo.project-orchestrator.threads/context?app=pi.coding.app`,
	);
	await browser.settled("[data-projects-instructions]");
	await browser.wait("document.querySelector('[data-projects-readonly]') !== null");
	assert.match(await browser.text('[data-projects-instructions-empty="viewer"]'), /Not set/);
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-add-instructions]') === null"), true);
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-knowledge-add]') === null"), true);
	assert.match(await browser.text("[data-projects-knowledge]"), /Use bun/);
	for (const control of ["knowledge-edit", "knowledge-always", "knowledge-archive", "knowledge-restore"])
		assert.equal(
			await browser.evaluate(`document.querySelector('[data-projects-${control}]') === null`),
			true,
			`a viewer has no ${control}`,
		);
	// Instructions set by an editor show to a viewer as a read-only card with no Edit action.
	await server.host.root(
		async (c) => {
			const ref = await c.get(ProjectKind.contract, { workspace: viewerSession, thing: viewerProject as never });
			try {
				const edit = withTicks(ref, "edit");
				if (edit === undefined) throw new Error("no edit tick");
				await edit.setInstructions!(
					{
						instructions: {
							mainGoal: "Ship the viewer cut",
							constraints: "No external assets",
							reviewGates: "Review each cut",
							completionGates: "Export all cuts",
						},
					},
					c,
				);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: ownerPrincipal! },
	);
	await browser.wait("document.querySelector('[data-projects-instructions-card]') !== null");
	const viewerCard = await browser.text("[data-projects-instructions-card]");
	assert.match(viewerCard, /Main goal/);
	assert.match(viewerCard, /Ship the viewer cut/);
	assert.match(viewerCard, /Constraints/);
	assert.match(viewerCard, /No external assets/);
	assert.match(viewerCard, /Review gates/);
	assert.match(viewerCard, /Completion gates/);
	assert.equal(
		await browser.evaluate("document.querySelector('[data-projects-edit-instructions]') === null"),
		true,
		"a viewer has no Edit instructions",
	);
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-add-instructions]') === null"), true);
	// The legacy memory stays reachable for a viewer, read-only.
	await browser.click("[data-projects-legacy-toggle]");
	await browser.wait("document.querySelector('[data-projects-text=\"memory\"]') !== null");
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-text=\"memory\"]').readOnly"), true);
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-save]') === null"), true);
	// The Files tab shows pins read-only: no Unpin, Add files or upload, but Refresh stays.
	await browser.click('[data-projects-tab="files"]');
	await browser.settled("[data-projects-pinned]");
	assert.match(await browser.text("[data-projects-pinned]"), /Pinned Files · 1/);
	await browser.wait(listed("Gone artifact", "pinned"));
	await browser.wait("document.querySelector('[data-projects-pinned] [data-projects-chip=\"unavailable\"]') !== null");
	assert.equal(
		await browser.evaluate("document.querySelector('[aria-label=\"Unpin Gone artifact\"]') === null"),
		true,
	);
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-add]') === null"), true);
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-upload]') === null"), true);
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-refresh]') !== null"), true);
	await shot("context-6-viewer");
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(server.errors, []);
});
