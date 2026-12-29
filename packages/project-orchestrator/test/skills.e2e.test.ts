// The Skills tab in the real app: it lists every skill Pi finds where the project's session works (the real prompt
// plugin's skills list, read at the session's main conversation location) with a checkbox to include a skill and a pin
// to always include it, filters over name/description/source, keeps saved names Pi doesn't find here, persists across
// reload, has no add-by-name flow, shows a bounded window of a thousand-plus skills, and gives a viewer read-only
// controls.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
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
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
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
import { ProjectKind, type SkillDelivery } from "../contract.ts";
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
			ownServer: "each skills case builds its own copy",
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
	await browser.click('[data-projects-tab="skills"]');
	await browser.settled("[data-projects-skills]");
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

/** Where the session's main conversation works now (its agent thing's location). */
async function sessionLocation(session: WorkspaceId): Promise<{ readonly machine: string; readonly folder: string }> {
	return page!.server.host.root(
		async (ctx) => {
			const list = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
			const { rows } = await until(list.list, (now) => now.rows.length > 0, ctx);
			const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, rows[0]!)! });
			try {
				const location = await until(agent.location, (value) => value !== null && value !== undefined, ctx);
				return location as { readonly machine: string; readonly folder: string };
			} finally {
				agent.release();
			}
		},
		context,
		{ principal: page!.as },
	);
}

/** Writes a project skill `SKILL.md` into `folder`'s `.pi/skills`. */
async function writeSkill(folder: string, name: string, description: string, mentionOnly = false): Promise<void> {
	const dir = join(folder, ".pi", "skills", name);
	await mkdir(dir, { recursive: true });
	const front = [
		"---",
		`name: ${name}`,
		`description: ${description}`,
		...(mentionOnly ? ["disable-model-invocation: true"] : []),
		"---",
		`Body for ${name}.`,
		"",
	].join("\n");
	await writeFile(join(dir, "SKILL.md"), front);
}

/** Saves one project skill entry through the server, as another editor of the project would. */
async function seedProjectSkill(session: WorkspaceId, name: string, delivery: SkillDelivery | null): Promise<void> {
	const project = await projectIdOf(session);
	await page!.server.host.root(
		async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: session, thing: project as never });
			try {
				await withTicks(ref, "edit")!.setProjectSkill!({ name, delivery }, ctx);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: page!.as },
	);
}

const setField = (selector: string, value: string) =>
	page!.browser.evaluate(`(() => {
		const el = document.querySelector(${JSON.stringify(selector)});
		const proto = HTMLInputElement.prototype;
		Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(value)});
		el.dispatchEvent(new Event("input", { bubbles: true }));
	})()`);

const rowOf = (name: string) => `[data-projects-skill-row][data-projects-skill-name=${JSON.stringify(name)}]`;
const rowExpr = (name: string) => `document.querySelector(${JSON.stringify(rowOf(name))})`;
const deliveryOf = (name: string) =>
	`document.querySelector(${JSON.stringify(rowOf(name))})?.dataset.projectsSkillDelivery`;
const rowCount = 'document.querySelectorAll("[data-projects-skill-row]").length';
const SEARCH = 'input[placeholder="Search skills by name or description"]';

it("Skills tab: lists Pi's inventory, includes and pins, filters, keeps saved names, persists and refuses over the cap", async () => {
	const opened = page!;
	const { browser, server } = opened;
	const session = await newProject("Skills films");
	// Tabs order: Skills sits between Context and Files; the old add-by-name UI is gone.
	assert.equal(
		await browser.evaluate(
			"[...document.querySelectorAll('[data-projects-tabs] [data-projects-tab]')].map((e) => e.textContent).join('|')",
		),
		"Threads|Context|Skills|Files|Machines",
	);
	assert.equal(
		await browser.evaluate("document.querySelector('[data-projects-tab=\"skills\"]').getAttribute('aria-pressed')"),
		"true",
	);
	assert.equal(await browser.evaluate('document.querySelector("[data-projects-skills-add]") === null'), true);
	assert.equal(await browser.evaluate('document.querySelector("[data-projects-skill-form]") === null'), true);
	assert.match(await browser.text("[data-projects-skills]"), /Pi still decides what each thread can see/);
	assert.match(await browser.text("[data-projects-skills]"), /Settings → Skills/);
	await browser.wait("document.querySelector('[data-projects-skills-empty=\"none\"]') !== null");
	await shot("skills-1-empty");

	// Real skills in the session's scratch folder; Pi's prompt plugin finds them at the session's location.
	const { folder } = await sessionLocation(session);
	await writeSkill(folder, "architecture-diagram", "Diagram the architecture of a system as a helpful SVG");
	await writeSkill(folder, "requesting-code-review", "Review the code changes for quality and bugs");
	await writeSkill(folder, "quiet-notes", "Only available when mentioned with at sign", true);
	await browser.wait(`${rowCount} === 3`);
	assert.match(await browser.text("[data-projects-skills]"), /Skills · 3/);
	assert.match(await browser.text("[data-projects-skills-counts]"), /3 skills · 0 included · 0 pinned/);
	assert.match(await browser.text("[data-projects-skills-slots]"), /0 of 6 always-include slots used/);
	// Two lines per row: line one the name with its source, line two the description; sorted by name.
	assert.equal(
		await browser.evaluate(
			'[...document.querySelectorAll("[data-projects-skill-row]")].map((e) => e.dataset.projectsSkillName).join(",")',
		),
		"architecture-diagram,quiet-notes,requesting-code-review",
	);
	const architectureText = await browser.text(rowOf("architecture-diagram"));
	assert.match(architectureText, /architecture-diagram/);
	assert.match(architectureText, /Project/);
	assert.match(architectureText, /Diagram the architecture of a system/);
	assert.match(await browser.text(rowOf("quiet-notes")), /Mention only \(@\)/);
	assert.equal(
		await browser.evaluate(
			`${rowExpr("architecture-diagram")}.querySelector("[data-projects-skill-include]").getAttribute("aria-checked")`,
		),
		"false",
	);

	// Include architecture-diagram (suggested), then reload: saved state persists.
	await browser.click(`${rowOf("architecture-diagram")} [data-projects-skill-include]`);
	await browser.wait(`${deliveryOf("architecture-diagram")} === "suggested"`);
	await browser.wait(`document.querySelector("[data-projects-skills-counts]").textContent.includes("1 included")`);
	await browser.reload();
	await browser.settled("[data-projects-skills]");
	await browser.wait(`${rowCount} === 3`);
	await browser.wait(`${deliveryOf("architecture-diagram")} === "suggested"`);
	assert.match(await browser.text("[data-projects-skills-counts]"), /3 skills · 1 included · 0 pinned/);
	await shot("skills-2-inventory");

	// Pin an unchecked skill: it becomes included and pinned (worker-start).
	await browser.click(`${rowOf("requesting-code-review")} [data-projects-skill-pin]`);
	await browser.wait(`${deliveryOf("requesting-code-review")} === "worker-start"`);
	assert.match(await browser.text(rowOf("requesting-code-review")), /Always include/);
	await browser.wait(`document.querySelector("[data-projects-skills-counts]").textContent.includes("2 included")`);
	assert.match(await browser.text("[data-projects-skills-slots]"), /1 of 6 always-include slots used/);
	assert.equal(
		await browser.evaluate(
			`${rowExpr("requesting-code-review")}.querySelector("[data-projects-skill-pin]").getAttribute("aria-pressed")`,
		),
		"true",
	);
	// The pinned row visibly carries the "Always include" marker and the filter finds it by that marker.
	await browser.type(SEARCH, "Always include");
	await browser.wait(`${rowCount} === 1`);
	assert.equal(
		await browser.evaluate(`${rowExpr("requesting-code-review")} !== null`),
		true,
		"searching the Always include marker finds the pinned row",
	);
	await setField(SEARCH, "");
	await browser.wait(`${rowCount} === 3`);
	// Pin an included suggested skill, then unpin it back to suggested.
	await browser.click(`${rowOf("architecture-diagram")} [data-projects-skill-pin]`);
	await browser.wait(`${deliveryOf("architecture-diagram")} === "worker-start"`);
	await browser.click(`${rowOf("architecture-diagram")} [data-projects-skill-pin]`);
	await browser.wait(`${deliveryOf("architecture-diagram")} === "suggested"`);
	// Unchecking a pinned skill removes it from the project.
	await browser.click(`${rowOf("requesting-code-review")} [data-projects-skill-include]`);
	await browser.wait(`${deliveryOf("requesting-code-review")} === "none"`);
	await browser.wait(`document.querySelector("[data-projects-skills-counts]").textContent.includes("1 included")`);

	// Filter: case-insensitive over name and description, counts show shown of total, a miss has its own state.
	await browser.type(SEARCH, "BUGS");
	await browser.wait(`${rowCount} === 1`);
	assert.match(await browser.text(rowOf("requesting-code-review")), /requesting-code-review/);
	assert.match(await browser.text("[data-projects-skills-counts]"), /1 of 3 skills · 1 included · 0 pinned/);
	await setField(SEARCH, "diagram architecture");
	await browser.wait(`${rowCount} === 1`);
	assert.match(await browser.text(rowOf("architecture-diagram")), /architecture-diagram/);
	await setField(SEARCH, "mention only");
	await browser.wait(`${rowCount} === 1`);
	assert.match(await browser.text(rowOf("quiet-notes")), /quiet-notes/);
	await setField(SEARCH, "zzzz-not-there");
	await browser.wait("document.querySelector('[data-projects-skills-empty=\"match\"]') !== null");
	await browser.click("[data-projects-skills-clear]");
	await browser.wait(`${rowCount} === 3`);
	assert.equal(await browser.evaluate(`document.querySelector(${JSON.stringify(SEARCH)}).value`), "");

	// A saved name Pi doesn't find here stays listed (marked) and removable; a server live change shows without reload.
	await seedProjectSkill(session, "review-checklist", "worker-start");
	await browser.wait(`${rowExpr("review-checklist")} !== null`);
	assert.equal(
		await browser.evaluate(`${rowExpr("review-checklist")}.hasAttribute("data-projects-skill-offered")`),
		false,
		"a saved name not found here is marked not offered",
	);
	assert.match(await browser.text(rowOf("review-checklist")), /Not offered where this session works now/);
	const savedText = await browser.text(rowOf("review-checklist"));
	assert.match(savedText, /review-checklist/);
	assert.match(await browser.text("[data-projects-skills-counts]"), /4 skills · 2 included · 1 pinned/);
	// Unchecking it removes the saved name; the row leaves the list (nothing stored is left).
	await browser.click(`${rowOf("review-checklist")} [data-projects-skill-include]`);
	await browser.wait(`${rowExpr("review-checklist")} === null`);
	await browser.wait(`${rowCount} === 3`);
	assert.match(await browser.text("[data-projects-skills-counts]"), /3 skills · 1 included · 0 pinned/);

	// Cap refusal: six always-include slots are full; pinning a seventh shows the refusal and keeps the state.
	await seedProjectSkill(session, "pinned-a", "worker-start");
	await seedProjectSkill(session, "pinned-b", "worker-start");
	await seedProjectSkill(session, "pinned-c", "worker-start");
	await seedProjectSkill(session, "pinned-d", "worker-start");
	await seedProjectSkill(session, "pinned-e", "worker-start");
	await seedProjectSkill(session, "pinned-f", "worker-start");
	await browser.wait(`${rowCount} === 9`);
	await browser.click(`${rowOf("architecture-diagram")} [data-projects-skill-pin]`);
	await browser.wait('document.querySelector("[data-projects-skills-error]") !== null');
	assert.match(await browser.text("[data-projects-skills-error]"), /at most 6 skills first: unpin one first/);
	assert.equal(
		await browser.evaluate(deliveryOf("architecture-diagram")),
		"suggested",
		"refusal left the skill suggested",
	);
	await shot("skills-3-cap");

	// Phone layout: no horizontal overflow.
	await browser.size(PHONE);
	await browser.wait(
		"document.documentElement.scrollWidth <= innerWidth && document.querySelector('[data-projects-skills]').scrollWidth <= document.querySelector('[data-projects-skills]').clientWidth + 1",
	);
	await shot("skills-4-phone");
	await browser.size(DESKTOP);
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(server.errors, []);
});

it("Skills tab: a thousand skills render only a bounded window, scroll to the end, filter, include and persist", async () => {
	const opened = page!;
	const { browser, server } = opened;
	const session = await newProject("Huge skills");
	const { folder } = await sessionLocation(session);
	const names = Array.from({ length: 1005 }, (_, at) => `skill-${String(at + 1).padStart(4, "0")}`);
	// Write in parallel: the real prompt plugin scans and reads them all at the session's folder.
	for (let at = 0; at < names.length; at += 100) {
		await Promise.all(
			names
				.slice(at, at + 100)
				.map((name) => writeSkill(folder, name, `Synthetic description ${name.slice(-4)} for a virtualized list`)),
		);
	}
	await browser.wait(`document.querySelector("[data-projects-skills-counts]").textContent.includes("1005 skills")`);
	await browser.wait(`${rowCount} > 0`);
	const rendered = (await browser.evaluate(rowCount)) as number;
	assert.ok(rendered >= 10, `some rows render (${rendered})`);
	assert.ok(rendered < 60, `only a bounded window renders (${rendered})`);
	assert.match(await browser.text("[data-projects-skills]"), /Skills · 1005/);
	assert.equal(await browser.evaluate(`${rowExpr("skill-0001")} !== null`), true, "the first row shows");
	assert.equal(
		await browser.evaluate(`${rowExpr("skill-1005")} === null`),
		true,
		"the last row is outside the window",
	);
	await shot("skills-5-huge-top");

	// Scrolling to the end brings the last rows in and leaves the first out, still bounded.
	await browser.evaluate(`(() => {
		const el = document.querySelector("[data-projects-skills-scroll]");
		el.scrollTop = el.scrollHeight;
	})()`);
	await browser.wait(`${rowExpr("skill-1005")} !== null`);
	assert.equal(await browser.evaluate(`${rowExpr("skill-0001")} === null`), true);
	const atEnd = (await browser.evaluate(rowCount)) as number;
	assert.ok(atEnd >= 10 && atEnd < 60, `bounded at the end (${atEnd})`);

	// Filter over the full array: by name, by description, case-insensitively; counts show shown of total.
	await browser.type(SEARCH, "SKILL-0500");
	await browser.wait(`${rowCount} === 1`);
	assert.equal(await browser.evaluate(`${rowExpr("skill-0500")} !== null`), true);
	assert.match(await browser.text("[data-projects-skills-counts]"), /1 of 1005 skills · 0 included · 0 pinned/);
	await setField(SEARCH, "description 0777");
	await browser.wait(`${rowExpr("skill-0777")} !== null`);
	assert.equal((await browser.evaluate(rowCount)) as number, 1, "one description match");
	await setField(SEARCH, "");
	await browser.wait(`${rowCount} > 0 && ${rowExpr("skill-0001")} !== null`);
	assert.equal(((await browser.evaluate(rowCount)) as number) < 60, true, "back to the top window after clearing");

	// Include a skill, reload the page: selection persists and the list still renders bounded.
	await browser.click(`${rowOf("skill-0001")} [data-projects-skill-include]`);
	await browser.wait(`${deliveryOf("skill-0001")} === "suggested"`);
	await browser.wait(`document.querySelector("[data-projects-skills-counts]").textContent.includes("1 included")`);
	await browser.reload();
	await browser.settled("[data-projects-skills]");
	await browser.wait(`document.querySelector("[data-projects-skills-counts]").textContent.includes("1005 skills")`);
	await browser.wait(`${deliveryOf("skill-0001")} === "suggested"`);
	assert.match(await browser.text("[data-projects-skills-counts]"), /1005 skills · 1 included · 0 pinned/);
	assert.equal(((await browser.evaluate(rowCount)) as number) < 60, true, "bounded after reload");
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(server.errors, []);
});

it("Skills tab: a viewer reads the list, counts and disabled controls, with no add-by-name UI", async () => {
	await page?.close(context);
	page = undefined;
	let viewerSession = "" as WorkspaceId;
	let viewerPi = "" as WorkspaceId;
	let viewerProject = "";
	page = await openPage(
		{
			plugins: [copy.dir, TEST_MODEL_PROVIDER],
			as: async (srv, ctx) => {
				const own = await owner(srv, ctx);
				const things = await thingsStore(srv.host, ctx);
				viewerPi = things.pi;
				const made = await srv.host.root(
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
				const viewer = await person(srv, { name: "Vera Viewer", in: [viewerSession], role: "viewer" }, ctx);
				const project = await srv.host.root(
					async (c) => {
						const here = await c.get(Workspace, { workspace: viewerSession });
						return (await here.makeThing!({ kind: ProjectKind.name, name: "Viewer project", input: {} }, c))
							.thing;
					},
					ctx,
					{ principal: own },
				);
				viewerProject = project;
				await srv.host.root(
					async (c) => {
						const ref = await c.get(ProjectKind.contract, { workspace: viewerSession, thing: project as never });
						try {
							const edit = withTicks(ref, "edit")!;
							await edit.setProjectSkill!({ name: "requesting-code-review", delivery: "worker-start" }, c);
							await edit.setProjectSkill!({ name: "architecture-diagram", delivery: "suggested" }, c);
						} finally {
							ref.release();
						}
					},
					ctx,
					{ principal: own },
				);
				// A skill the viewer can discover at the session's own folder because of their Read access there.
				const here = await srv.host.root(
					async (c) => {
						const list = await c.get(ThingsList, { workspace: viewerSession, kind: AgentKind.name, from: "" });
						const { rows } = await until(list.list, (now) => now.rows.length > 0, c);
						const agent = await c.get(AgentKind.contract, {
							workspace: viewerSession,
							thing: idOf(AgentKind, rows[0]!)!,
						});
						try {
							return (await until(agent.location, (value) => value !== null && value !== undefined, c)) as {
								readonly machine: string;
								readonly folder: string;
							};
						} finally {
							agent.release();
						}
					},
					ctx,
					{ principal: own },
				);
				await writeSkill(here.folder, "viewer-extra", "A skill the viewer can find but hasn't included");
				return viewer;
			},
			viewport: DESKTOP,
			colorScheme: "dark",
			ownServer: "the viewer skills case builds its own copy",
		},
		context,
	);
	const opened = page!;
	const { browser, server } = opened;
	await knownConflicts(browser);
	await opened.open(
		`/w/${viewerPi}/${viewerSession}/-/~side/apo.project-orchestrator.threads/skills?app=pi.coding.app`,
	);
	await browser.settled("[data-projects-skills]");
	await browser.wait("document.querySelector('[data-projects-readonly]') !== null");
	await browser.wait(`${rowExpr("requesting-code-review")} !== null`);
	assert.match(await browser.text("[data-projects-readonly]"), /Only project editors can change these settings/);
	assert.match(await browser.text(rowOf("requesting-code-review")), /requesting-code-review/);
	assert.equal(await browser.evaluate(deliveryOf("requesting-code-review")), "worker-start");
	assert.equal(await browser.evaluate(deliveryOf("architecture-diagram")), "suggested");
	assert.match(await browser.text("[data-projects-skills-counts]"), /2 included · 1 pinned/);
	assert.match(await browser.text("[data-projects-skills-slots]"), /1 of 6 always-include slots used/);
	assert.equal(await browser.evaluate('document.querySelector("[data-projects-skills-add]") === null'), true);
	assert.equal(await browser.evaluate('document.querySelector("[data-projects-skill-form]") === null'), true);
	const includeDisabled = await browser.evaluate(`(() => {
		const control = ${rowExpr("requesting-code-review")}.querySelector("[data-projects-skill-include]");
		return control.disabled === true || control.getAttribute("aria-disabled") === "true";
	})()`);
	assert.equal(includeDisabled, true, "a viewer's include control is disabled");
	const pinDisabled = await browser.evaluate(`(() => {
		const control = ${rowExpr("requesting-code-review")}.querySelector("[data-projects-skill-pin]");
		return control.disabled === true || control.getAttribute("aria-disabled") === "true";
	})()`);
	assert.equal(pinDisabled, true, "a viewer's pin control is disabled");
	// A discoverable skill at the session's folder shows to the viewer too, unselected, with disabled controls.
	await browser.wait(`${rowExpr("viewer-extra")} !== null`);
	const extra = await browser.text(rowOf("viewer-extra"));
	assert.match(extra, /viewer-extra/);
	assert.match(extra, /A skill the viewer can find but hasn't included/);
	assert.match(extra, /Project/);
	assert.equal(await browser.evaluate(`${rowExpr("viewer-extra")}.dataset.projectsSkillPresence`), "offered");
	assert.equal(await browser.evaluate(deliveryOf("viewer-extra")), "none", "unselected by the project");
	const extraState = (await browser.evaluate(`(() => {
		const row = ${rowExpr("viewer-extra")};
		const include = row.querySelector("[data-projects-skill-include]");
		const pin = row.querySelector("[data-projects-skill-pin]");
		return {
			includeChecked: include.getAttribute("aria-checked"),
			includeDisabled: include.disabled === true || include.getAttribute("aria-disabled") === "true",
			pinPressed: pin.getAttribute("aria-pressed"),
			pinDisabled: pin.disabled === true || pin.getAttribute("aria-disabled") === "true",
		};
	})()`)) as {
		readonly includeChecked: string | null;
		readonly includeDisabled: boolean;
		readonly pinPressed: string | null;
		readonly pinDisabled: boolean;
	};
	assert.equal(extraState.includeChecked, "false", "the inventory row is unselected");
	assert.equal(extraState.includeDisabled, true, "the viewer's include control is disabled on the inventory row");
	assert.equal(extraState.pinPressed, "false");
	assert.equal(extraState.pinDisabled, true, "the viewer's pin control is disabled on the inventory row");
	assert.equal(viewerProject === "", false);
	await shot("skills-6-viewer");
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(server.errors, []);
});

it("Skills tab: saved names show a neutral state while Pi's skills list is unresolved or unavailable", async () => {
	await page?.close(context);
	page = undefined;
	let unavailablePi = "" as WorkspaceId;
	let unavailableSession = "" as WorkspaceId;
	let unavailableProject = "";
	page = await openPage(
		{
			plugins: [copy.dir, TEST_MODEL_PROVIDER],
			leaveOut: ["prompt"],
			as: async (srv, ctx) => {
				const own = await owner(srv, ctx);
				const things = await thingsStore(srv.host, ctx);
				unavailablePi = things.pi;
				const made = await srv.host.root(
					async (c) =>
						makeWorkspace(
							await c.get(Things, {}),
							SessionWorkspace,
							{
								workspace: unavailablePi,
								name: "No prompt session",
								input: {},
								by: { kind: "person", person: own.person },
							},
							c,
						),
					ctx,
				);
				unavailableSession = made.workspace;
				unavailableProject = await srv.host.root(
					async (c) => {
						const here = await c.get(Workspace, { workspace: unavailableSession });
						return (await here.makeThing!({ kind: ProjectKind.name, name: "No prompt project", input: {} }, c))
							.thing;
					},
					ctx,
					{ principal: own },
				);
				await srv.host.root(
					async (c) => {
						const ref = await c.get(ProjectKind.contract, {
							workspace: unavailableSession,
							thing: unavailableProject as never,
						});
						try {
							await withTicks(ref, "edit")!.setProjectSkill!(
								{ name: "saved-skill", delivery: "worker-start" },
								c,
							);
						} finally {
							ref.release();
						}
					},
					ctx,
					{ principal: own },
				);
				return own;
			},
			viewport: DESKTOP,
			colorScheme: "dark",
			ownServer: "the unavailable skills case builds its own copy",
		},
		context,
	);
	const opened = page!;
	const { browser, server } = opened;
	await knownConflicts(browser);
	await opened.open(
		`/w/${unavailablePi}/${unavailableSession}/-/~side/apo.project-orchestrator.threads/skills?app=pi.coding.app`,
	);
	await browser.settled("[data-projects-skills]");
	await browser.wait(`${rowExpr("saved-skill")} !== null`);
	// Pi Prompt is left out of this Pi: the list never resolves as found, so the saved row stays neutral.
	await browser.wait("document.querySelector('[data-projects-skills-state]') !== null");
	const state = await browser.evaluate(
		"document.querySelector('[data-projects-skills-state]').getAttribute('data-projects-skills-state')",
	);
	assert.ok(
		state === "reading" || state === "unavailable" || state === "failed",
		`honest unresolved state, never a resolved empty list (${String(state)})`,
	);
	assert.equal(
		await browser.evaluate("document.querySelector('[data-projects-skills-empty=\"none\"]') === null"),
		true,
		"unresolved inventory never claims there are no skills",
	);
	const row = await browser.text(rowOf("saved-skill"));
	assert.match(row, /saved-skill/);
	assert.match(row, /Saved in this project/);
	assert.doesNotMatch(row, /Not offered/);
	assert.equal(await browser.evaluate(`${rowExpr("saved-skill")}.dataset.projectsSkillPresence`), "unknown");
	assert.equal(await browser.evaluate(`${rowExpr("saved-skill")}.hasAttribute("data-projects-skill-offered")`), false);
	assert.match(await browser.text("[data-projects-skills-counts]"), /1 skills · 1 included · 1 pinned/);
	assert.equal(unavailableProject === "", false);
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(server.errors, []);
});
