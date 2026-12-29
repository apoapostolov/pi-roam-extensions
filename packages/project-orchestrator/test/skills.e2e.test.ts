// The Skills tab in the real app: between Context and Files, add by name with a mode, search and mode filters,
// per-row mode changes, remove from project, validation refusals kept in the form, live updates, reload persistence,
// narrow layout, and a viewer who only reads.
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

const setField = (selector: string, value: string) =>
	page!.browser.evaluate(`(() => {
		const el = document.querySelector(${JSON.stringify(selector)});
		const proto = HTMLInputElement.prototype;
		Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(value)});
		el.dispatchEvent(new Event("input", { bubbles: true }));
	})()`);
const setSelect = (selector: string, value: string) =>
	page!.browser.evaluate(`(() => {
		const el = document.querySelector(${JSON.stringify(selector)});
		Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(el, ${JSON.stringify(value)});
		el.dispatchEvent(new Event("change", { bubbles: true }));
	})()`);

const rowOf = (name: string) => `[data-projects-skill-row][data-projects-skill-name=${JSON.stringify(name)}]`;
const rowExpr = (name: string) => `document.querySelector(${JSON.stringify(rowOf(name))})`;

it("Skills tab: add by name, modes, filters, remove, refusal, live update and narrow layout", async () => {
	const opened = page!;
	const { browser, server } = opened;
	const session = await newProject("Skills films");
	// Tabs order: Skills sits between Context and Files.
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
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-instructions]') === null"), true);
	assert.match(await browser.text("[data-projects-skills]"), /Skills · 0/);
	assert.match(await browser.text("[data-projects-skills]"), /Pi still decides what each thread can see/);
	assert.match(await browser.text("[data-projects-skills]"), /Settings → Skills/);
	assert.match(await browser.text("[data-projects-skills-slots]"), /0 of 6 read-first slots used/);
	assert.match(await browser.text('[data-projects-skills-empty="none"]'), /No project skills selected/);
	await shot("skills-1-empty");

	// Reload keeps the direct /skills route.
	await browser.reload();
	await browser.settled("[data-projects-skills]");
	assert.equal(
		await browser.evaluate("document.querySelector('[data-projects-tab=\"skills\"]').getAttribute('aria-pressed')"),
		"true",
	);

	// Add by name: Suggest is the default mode.
	const add = async (name: string, delivery?: string) => {
		await browser.click("[data-projects-skills-add]");
		await browser.settled("[data-projects-skill-form]");
		assert.match(await browser.text("[data-projects-skill-form]"), /Copy the exact name from Pi’s Skills settings/);
		assert.equal(
			await browser.evaluate('document.querySelector("[data-projects-skill-delivery-input]").value'),
			"suggested",
			"Suggest is the default mode",
		);
		await browser.type("[data-projects-skill-input]", name);
		if (delivery !== undefined) await setSelect("[data-projects-skill-delivery-input]", delivery);
		await browser.click("[data-projects-skill-save]");
		await browser.wait('document.querySelector("[data-projects-skill-form]") === null');
	};
	await add("architecture-diagram");
	await browser.wait('document.querySelectorAll("[data-projects-skill-row]").length === 1');
	assert.match(await browser.text(rowOf("architecture-diagram")), /architecture-diagram/);
	assert.match(await browser.text(rowOf("architecture-diagram")), /Exact Pi skill name/);
	assert.match(await browser.text(rowOf("architecture-diagram")), /Suggest/);
	await add("requesting-code-review", "worker-start");
	await browser.wait('document.querySelectorAll("[data-projects-skill-row]").length === 2');
	assert.match(await browser.text("[data-projects-skills]"), /Skills · 2/);
	assert.match(await browser.text("[data-projects-skills-slots]"), /1 of 6 read-first slots used/);
	assert.match(await browser.text(rowOf("requesting-code-review")), /Read first for workers/);
	assert.match(await browser.text(rowOf("requesting-code-review")), /not sent automatically/);
	// Rows show in deterministic name order.
	assert.equal(
		await browser.evaluate(
			'[...document.querySelectorAll("[data-projects-skill-row]")].map((e) => e.dataset.projectsSkillName).join(",")',
		),
		"architecture-diagram,requesting-code-review",
	);
	// Refresh the direct address after additions.
	await browser.reload();
	await browser.settled("[data-projects-skill-row]");
	assert.equal(await browser.evaluate('document.querySelectorAll("[data-projects-skill-row]").length'), 2);
	await shot("skills-2-rows");

	// A duplicate exact name changes its mode rather than adding a row.
	await add("architecture-diagram", "worker-start");
	await browser.wait(`${rowExpr("architecture-diagram")}?.dataset.projectsSkillDelivery === "worker-start"`);
	assert.equal(await browser.evaluate('document.querySelectorAll("[data-projects-skill-row]").length'), 2);
	assert.match(await browser.text("[data-projects-skills-slots]"), /2 of 6 read-first slots used/);

	// An invalid name is refused visibly in the form, keeping the draft.
	await browser.click("[data-projects-skills-add]");
	await browser.settled("[data-projects-skill-form]");
	await browser.type("[data-projects-skill-input]", "folder/name");
	await browser.click("[data-projects-skill-save]");
	await browser.wait('document.querySelector("[data-projects-skill-form]")?.textContent.includes("cannot be a path")');
	assert.equal(
		await browser.evaluate('document.querySelector("[data-projects-skill-input]").value'),
		"folder/name",
		"the draft stays after a refusal",
	);
	await browser.click("[data-projects-skill-cancel]");
	await browser.wait('document.querySelector("[data-projects-skill-form]") === null');

	// Search matches the exact name case-insensitively; a miss has its own state with Clear search.
	await browser.type('input[placeholder="Search skills by name"]', "CODE");
	await browser.wait('document.querySelectorAll("[data-projects-skill-row]").length === 1');
	await setField('input[placeholder="Search skills by name"]', "zzzz");
	await browser.wait("document.querySelector('[data-projects-skills-empty=\"match\"]') !== null");
	await browser.click("[data-projects-skills-clear]");
	await browser.wait('document.querySelectorAll("[data-projects-skill-row]").length === 2');

	// A mode filter with no matches is distinct from no search match.
	await browser.click('[data-projects-skills-filter="suggested"]');
	await browser.wait("document.querySelector('[data-projects-skills-empty=\"suggested\"]') !== null");
	await browser.click("[data-projects-skills-clear]");
	await browser.wait('document.querySelectorAll("[data-projects-skill-row]").length === 2');

	// Per-row mode dropdown: back to Suggest, then remove another from the project.
	await browser.click(`${rowOf("architecture-diagram")} [data-projects-skill-mode-trigger]`);
	await browser.settled('[role="menu"]');
	await browser.click('[data-projects-skill-option="suggested"]');
	await browser.wait(`${rowExpr("architecture-diagram")}?.dataset.projectsSkillDelivery === "suggested"`);
	await browser.wait(`document.querySelector("[data-projects-skills-slots]").textContent.includes("1 of 6")`);
	await browser.click(`${rowOf("requesting-code-review")} [data-projects-skill-mode-trigger]`);
	await browser.settled('[role="menu"]');
	await browser.click('[data-projects-skill-option="remove"]');
	await browser.wait('document.querySelectorAll("[data-projects-skill-row]").length === 1');
	await browser.wait(`${rowExpr("requesting-code-review")} === null`);
	assert.match(await browser.text("[data-projects-skills-slots]"), /0 of 6 read-first slots used/);

	// A live change from the server (another editor) shows without a reload.
	const project = await projectIdOf(session);
	await server.host.root(
		async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: session, thing: project as never });
			try {
				await withTicks(ref, "edit")!.setProjectSkill!({ name: "review-checklist", delivery: "worker-start" }, ctx);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: opened.as },
	);
	await browser.wait(`${rowExpr("review-checklist")} !== null`);
	assert.match(await browser.text("[data-projects-skills-slots]"), /1 of 6 read-first slots used/);

	// Phone layout: no horizontal overflow, controls and rows still reachable.
	await browser.size(PHONE);
	await browser.wait(
		"document.documentElement.scrollWidth <= innerWidth && document.querySelector('[data-projects-skills]').scrollWidth <= document.querySelector('[data-projects-skills]').clientWidth + 1",
	);
	await shot("skills-3-phone");
	await browser.size(DESKTOP);
	await shot("skills-4-desktop");
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(server.errors, []);
});

it("Skills tab: a viewer reads the curated skills without edit controls", async () => {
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
	assert.match(await browser.text("[data-projects-readonly]"), /Only project editors can change these settings/);
	assert.match(await browser.text("[data-projects-skills]"), /Skills · 2/);
	assert.match(await browser.text(rowOf("requesting-code-review")), /Read first for workers/);
	assert.match(await browser.text(rowOf("architecture-diagram")), /Suggest/);
	assert.equal(await browser.evaluate('document.querySelector("[data-projects-skills-add]") === null'), true);
	assert.equal(
		await browser.evaluate('document.querySelector("[data-projects-skill-mode-trigger]") === null'),
		true,
		"a viewer has no mode controls",
	);
	// Viewers keep the read-only search and filters.
	await browser.click('[data-projects-skills-filter="read-first"]');
	await browser.wait('document.querySelectorAll("[data-projects-skill-row]").length === 1');
	assert.match(await browser.text(rowOf("requesting-code-review")), /requesting-code-review/);
	assert.equal(viewerProject === "", false);
	await shot("skills-5-viewer");
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(server.errors, []);
});
