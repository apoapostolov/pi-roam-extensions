// Pi's Project Orchestrator default model roles and a project's own roles in the real app: the Settings page of the
// seeded settings thing (without an open session) under a real new-session model offer, editing, saving and reloading;
// a project following Pi's defaults live, editing a project copy, keeping its override, resetting to Pi; and a phone
// layout with no sideways scroll.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	PI_WORKSPACE,
	type ThingId,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type ModelRole, ProjectKind, ProjectSettingsKind } from "../contract.ts";
import { knownConflicts } from "./card-conflicts.ts";
import { pluginCopy } from "./plugin-copy.ts";

let copy: Awaited<ReturnType<typeof pluginCopy>>;
let page: OpenedPage;

beforeEach(async () => {
	copy = await pluginCopy();
	page = await openPage(
		{
			plugins: [copy.dir, TEST_MODEL_PROVIDER],
			as: owner,
			viewport: DESKTOP,
			colorScheme: "dark",
			ownServer: "each roles case builds its own copy",
		},
		context,
	);
	await knownConflicts(page.browser);
});
afterEach(async () => {
	try {
		await page?.close(context);
	} finally {
		await copy?.remove();
	}
});

async function eventually<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
	const deadline = Date.now() + 10_000;
	for (;;) {
		const value = await read();
		if (done(value)) return value;
		if (Date.now() > deadline) throw new Error("timed out waiting for the server to hold what was expected");
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
}

async function piOf(): Promise<WorkspaceId> {
	return page.server.host.root(
		async (ctx) => (await ctx.get(Workspace, { workspace: PI_WORKSPACE })).info.value.workspace,
		context,
	);
}

/** Pi's seeded Project Orchestrator settings thing, waiting until the things layer seeded it. */
async function settingsThing(): Promise<ThingId> {
	return page.server.host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: ProjectSettingsKind.name });
		try {
			return (await until(one.thing, (id) => id !== "", within("the seeded settings thing", ctx))) as ThingId;
		} finally {
			one.release();
		}
	}, context);
}

/** Pi's default roles as stored, read as the page's person. */
async function piRoles(): Promise<readonly ModelRole[]> {
	return page.server.host.root(
		async (ctx) => {
			const one = await ctx.get(OneThing, { kind: ProjectSettingsKind.name });
			try {
				const id = await until(one.thing, (value) => value !== "", within("Pi's settings thing", ctx));
				const ref = await ctx.get(ProjectSettingsKind.contract, {
					workspace: PI_WORKSPACE,
					thing: id as never,
				});
				try {
					return [...ref.roles!.value];
				} finally {
					ref.release();
				}
			} finally {
				one.release();
			}
		},
		context,
		{ principal: page.as },
	);
}

/** Writes Pi's default roles as the page's person. */
async function setPiRoles(roles: readonly ModelRole[]): Promise<void> {
	await page.server.host.root(
		async (ctx) => {
			const one = await ctx.get(OneThing, { kind: ProjectSettingsKind.name });
			try {
				const id = await until(one.thing, (value) => value !== "", within("Pi's settings thing", ctx));
				const ref = await ctx.get(ProjectSettingsKind.contract, {
					workspace: PI_WORKSPACE,
					thing: id as never,
				});
				try {
					await ref.setRoles!({ roles: [...roles] }, ctx);
				} finally {
					ref.release();
				}
			} finally {
				one.release();
			}
		},
		context,
		{ principal: page.as },
	);
	await eventually(
		piRoles,
		(now) => now.length === roles.length && now.every((role, at) => role.name === roles[at]?.name),
	);
}

/** The first model the new-session offer at Pi lists. */
async function offeredChoice(pi: WorkspaceId): Promise<ModelChoice> {
	const held = await page.server.host.get(SessionModels, { workspace: pi, agents: "new" }, context);
	await until(held.complete, (now) => now === true, within("the offered models", context));
	const rows = held.list === undefined ? [] : await held.list({}, context);
	const row = rows[0];
	const info = row?.models[0];
	assert.ok(row !== undefined && info !== undefined, "the faux model provider offers a model at Pi");
	return {
		provider: row.provider,
		model: info.model,
		thinking: info.thinkingLevels[0] ?? "off",
	} as ModelChoice;
}

/** The project thing in session and its roles state, read as the page's person. */
async function projectRolesOf(session: WorkspaceId): Promise<{
	readonly roles: readonly ModelRole[];
	readonly source: string;
	readonly effective: readonly ModelRole[];
}> {
	return page.server.host.root(
		async (ctx) => {
			const list = await ctx.get(ThingsList, { workspace: session, kind: ProjectKind.name, from: "" });
			const rows = (await until(list.list, (now) => now.rows.length > 0, within("the project", ctx))).rows;
			const project = await ctx.get(ProjectKind.contract, {
				workspace: session,
				thing: idOf(ProjectKind, rows[0]!)!,
			});
			try {
				return {
					roles: [...project.roles!.value],
					source: project.rolesSource!.value,
					effective: [...project.effectiveRoles!.value],
				};
			} finally {
				project.release();
			}
		},
		context,
		{ principal: page.as },
	);
}

/** Opens the project's Settings gear if the panel isn't already on it, and waits for the settings contents. */
async function openProjectSettings(): Promise<void> {
	const pressed = await page.browser.evaluate(
		"document.querySelector('[data-projects-gear]')?.getAttribute('aria-pressed') === 'true'",
	);
	if (!pressed) await page.browser.click("[data-projects-gear]");
	await page.browser.wait("document.querySelector('[data-projects-settings]') !== null");
}

it("edits, saves and reloads Pi's default model roles from the Settings page under a real new-session offer", async () => {
	const { server, browser } = page;
	const pi = await piOf();
	await testModelProvider(server, { workspace: pi, by: page.as, script: [] }, context);
	const settings = await settingsThing();
	await page.open(`/w/${pi}/t/${settings}/settings`);
	await browser.settled("[data-projects-general-settings] [data-roles-editor]");
	const text = await browser.text("[data-projects-general-settings]");
	for (const words of [
		"Default model roles",
		"Projects that use Pi defaults follow changes here",
		"Projects with their own roles are unaffected",
		"Saving changes here affects every project that uses Pi defaults",
	]) {
		assert.ok(text.toLowerCase().includes(words.toLowerCase()), `the page says ${JSON.stringify(words)}`);
	}
	// The new-session offer at Pi has models, so a new role starts with a model from that offer and can be saved.
	assert.equal(
		await browser.evaluate("document.querySelector('[data-projects-roles-add]').disabled"),
		false,
		"Add role is enabled when models are offered",
	);
	await browser.click("[data-projects-roles-add]");
	await browser.wait("document.querySelectorAll('[data-projects-role]').length === 1");
	await browser.type('[data-projects-role] input[aria-label="Role name"]', "review");
	await browser.wait("document.querySelector('[data-projects-role=\"review\"]') !== null");
	await browser.type(
		'[data-projects-role="review"] input[aria-label="What the role is for"]',
		"Check another thread's work",
	);
	await browser.type(
		'[data-projects-role="review"] textarea[aria-label="Role playbook"]',
		"Read the change and cite the evidence.",
	);
	await browser.type('[data-projects-role="review"] input[aria-label="Role tools"]', "read, bash");
	await browser.type('[data-projects-role="review"] [data-projects-role-skill-entry]', "requesting-code-review");
	await browser.enter();
	await browser.wait("document.querySelector('[data-projects-role-skill=\"requesting-code-review\"]') !== null");
	await browser.type('[data-projects-role="review"] [data-projects-role-skill-entry]', "systematic-debugging");
	await browser.enter();
	await browser.wait("document.querySelector('[data-projects-role-skill=\"systematic-debugging\"]') !== null");
	await browser.click('[data-projects-role="review"] [role="checkbox"]');
	await browser.wait(
		'document.querySelector(\'[data-projects-role="review"] [role="checkbox"]\').getAttribute("aria-checked") === "true"',
	);
	const modelText = (await browser.text('[data-projects-role="review"] [data-providers-model-trigger]')).trim();
	assert.ok(modelText.length > 0 && !/no model/i.test(modelText), `a model from the offer is chosen: ${modelText}`);
	await browser.wait("document.querySelector('[data-projects-roles-save]').disabled === false");
	await browser.click("[data-projects-roles-save]");
	// Saved on the server: wording trimmed, skills in order, default set.
	const saved = await eventually(piRoles, (roles) => roles.length === 1);
	assert.equal(saved[0]?.name, "review");
	assert.equal(saved[0]?.description, "Check another thread's work");
	assert.equal(saved[0]?.prompt, "Read the change and cite the evidence.");
	assert.deepEqual(saved[0]?.tools, ["read", "bash"]);
	assert.deepEqual(saved[0]?.skills, ["requesting-code-review", "systematic-debugging"]);
	assert.equal(saved[0]?.default, true);
	// Drawn again from the server: every field and chip comes back from storage.
	await browser.reload();
	await browser.settled('[data-projects-role="review"]');
	const shown = await browser.evaluate<string>(
		"JSON.stringify((() => { const row = document.querySelector('[data-projects-role=\"review\"]'); return { name: row.querySelector('input[aria-label=\"Role name\"]').value, description: row.querySelector('input[aria-label=\"What the role is for\"]').value, playbook: row.querySelector('textarea[aria-label=\"Role playbook\"]').value, tools: row.querySelector('input[aria-label=\"Role tools\"]').value, default: row.querySelector('[role=\"checkbox\"]').getAttribute('aria-checked'), skills: [...row.querySelectorAll('[data-projects-role-skill]')].map((e) => e.getAttribute('data-projects-role-skill')) }; })())",
	);
	assert.deepEqual(JSON.parse(shown), {
		name: "review",
		description: "Check another thread's work",
		playbook: "Read the change and cite the evidence.",
		tools: "read, bash",
		default: "true",
		skills: ["requesting-code-review", "systematic-debugging"],
	});
	assert.deepEqual(browser.errors, []);
});

it("follows Pi defaults live, edits a project copy, keeps its own roles over later edits and resets to Pi", async () => {
	const { server, browser } = page;
	const pi = await piOf();
	await testModelProvider(server, { workspace: pi, by: page.as, script: [] }, context);
	const model = await offeredChoice(pi);
	const review: ModelRole = {
		name: "review",
		description: "Check another thread's work",
		model,
		default: true,
		prompt: "Read the change and cite the evidence.",
		tools: ["read"],
		skills: ["requesting-code-review"],
	};
	const writing: ModelRole = { name: "writing", description: "Docs and summaries", model };
	await setPiRoles([review, writing]);

	// Make a project from the sidebar and open its Settings gear.
	await page.open(`/w/${pi}?app=pi.coding.app`);
	await browser.settled("[data-projects-new]");
	await browser.click("[data-projects-new]");
	await browser.settled('input[aria-label="Project name"]');
	await browser.type('input[aria-label="Project name"]', "Films");
	await browser.click('[data-sheet-frame] button[type="submit"]');
	await browser.settled("[data-projects-panel]");
	const session = (await browser.evaluate("location.pathname.split('/')[3]")) as WorkspaceId;
	await browser.click("[data-projects-gear]");
	await browser.wait("document.querySelector('[data-projects-roles][data-projects-roles-source=\"pi\"]') !== null");
	// Using Pi defaults: the read-only effective preview shows Pi's roles, not an editable copy.
	const preview = () => browser.text("[data-projects-roles-preview]");
	assert.match(await preview(), /review — Check another thread's work \(\+1 skill\) — default/);
	assert.match(await preview(), /writing — Docs and summaries/);
	assert.equal(await browser.evaluate("document.querySelector('[data-roles-editor]')"), null);
	// Editing Pi's defaults changes what the inheriting project shows, live, without a reload or a project write.
	await setPiRoles([{ ...review, description: "Check a project's work" }, writing]);
	await browser.wait(
		'document.querySelector("[data-projects-roles-preview]").textContent.includes("Check a project\'s work")',
	);
	assert.equal((await projectRolesOf(session)).source, "pi", "the project still stores no own roles");

	// Edit a project copy: starts from the inherited preview, saved to the project only.
	await browser.click("[data-projects-roles-edit-copy]");
	await browser.wait("document.querySelector('[data-roles-editor]') !== null");
	const description = '[data-projects-role="review"] input[aria-label="What the role is for"]';
	const current = await browser.evaluate<string>(`document.querySelector('${description}').value`);
	assert.equal(current, "Check a project's work", "the copy starts from the effective roles");
	await browser.evaluate<string>(
		"(() => { const el = document.querySelector(" +
			JSON.stringify(description) +
			"); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, 'Project-only check'); el.dispatchEvent(new Event('input', { bubbles: true })); return 'set'; })()",
	);
	await browser.wait("document.querySelector('[data-projects-roles-save]').disabled === false");
	await browser.click("[data-projects-roles-save]");
	await browser.wait(
		"document.querySelector('[data-projects-roles][data-projects-roles-source=\"project\"]') !== null",
	);
	await eventually(
		() => projectRolesOf(session),
		(now) => now.source === "project" && now.roles[0]?.description === "Project-only check",
	);
	const stored = await projectRolesOf(session);
	assert.deepEqual(
		stored.roles.map((role) => role.name),
		["review", "writing"],
	);
	assert.deepEqual(stored.effective, stored.roles, "the project routes with its own copy");
	assert.equal((await piRoles())[0]?.description, "Check a project's work", "Pi's defaults are unchanged");

	// Reload the page: the project's own roles persist.
	await browser.reload();
	await browser.settled("[data-projects-panel]");
	await openProjectSettings();
	await browser.wait(
		"document.querySelector('[data-projects-roles][data-projects-roles-source=\"project\"]') !== null",
	);
	assert.equal(await browser.evaluate<string>(`document.querySelector('${description}').value`), "Project-only check");

	// The override does not follow later edits to Pi's defaults.
	await setPiRoles([{ ...review, description: "Check all work" }, writing]);
	assert.equal((await piRoles())[0]?.description, "Check all work");
	await new Promise((resolve) => setTimeout(resolve, 400));
	assert.equal(
		await browser.evaluate<string>(`document.querySelector('${description}').value`),
		"Project-only check",
		"the project's own roles do not change with Pi's defaults",
	);
	assert.deepEqual((await projectRolesOf(session)).effective, stored.roles);

	// Reset to Pi defaults asks first, then discards the project's list and follows Pi again.
	await browser.click("[data-projects-roles-reset]");
	await browser.wait("document.querySelector('[data-projects-roles-reset-confirm]') !== null");
	assert.match(await browser.text("[data-projects-roles-reset]"), /Reset to Pi defaults\?/);
	await browser.click("[data-projects-roles-reset-confirm]");
	await browser.wait("document.querySelector('[data-projects-roles][data-projects-roles-source=\"pi\"]') !== null");
	await browser.wait('document.querySelector("[data-projects-roles-preview]").textContent.includes("Check all work")');
	await eventually(
		() => projectRolesOf(session),
		(now) => now.source === "pi" && now.roles.length === 0,
	);
	assert.match(await preview(), /review — Check all work \(\+1 skill\) — default/);
	// Reload: it stays on Pi defaults.
	await browser.reload();
	await browser.settled("[data-projects-panel]");
	await openProjectSettings();
	await browser.wait("document.querySelector('[data-projects-roles][data-projects-roles-source=\"pi\"]') !== null");
	assert.match(await preview(), /review — Check all work \(\+1 skill\) — default/);
	// Saving an unchanged project copy pins Pi's current defaults as the project's own list.
	await browser.click("[data-projects-roles-edit-copy]");
	await browser.wait("document.querySelector('[data-roles-editor]') !== null");
	await browser.wait("document.querySelector('[data-projects-roles-save]').disabled === false");
	await browser.click("[data-projects-roles-save]");
	await browser.wait(
		"document.querySelector('[data-projects-roles][data-projects-roles-source=\"project\"]') !== null",
	);
	const pinned = await eventually(
		() => projectRolesOf(session),
		(now) => now.source === "project" && now.roles[0]?.description === "Check all work",
	);
	assert.deepEqual(
		pinned.roles.map((role) => role.description),
		["Check all work", "Docs and summaries"],
		"the unchanged copy saved Pi's roles as the project's own",
	);
	// Reset to Pi again; then with Pi's default list empty, an empty project copy can still be selected and saved.
	await browser.click("[data-projects-roles-reset]");
	await browser.wait("document.querySelector('[data-projects-roles-reset-confirm]') !== null");
	await browser.click("[data-projects-roles-reset-confirm]");
	await browser.wait("document.querySelector('[data-projects-roles][data-projects-roles-source=\"pi\"]') !== null");
	await setPiRoles([]);
	await browser.wait('document.querySelector("[data-projects-roles]").textContent.includes("No model roles yet")');
	await browser.click("[data-projects-roles-edit-copy]");
	await browser.wait("document.querySelector('[data-roles-editor]') !== null");
	await browser.wait("document.querySelector('[data-projects-roles-save]').disabled === false");
	await browser.click("[data-projects-roles-save]");
	await browser.wait(
		"document.querySelector('[data-projects-roles][data-projects-roles-source=\"project\"]') !== null",
	);
	const optedOut = await eventually(
		() => projectRolesOf(session),
		(now) => now.source === "project" && now.roles.length === 0,
	);
	assert.deepEqual(optedOut.effective, [], "the deliberately empty project list disables roles");
	assert.deepEqual(browser.errors, []);
});

it("fits the Pi settings page and its roles editor on a phone with no sideways scroll", async () => {
	const { server, browser } = page;
	const pi = await piOf();
	await testModelProvider(server, { workspace: pi, by: page.as, script: [] }, context);
	const model = await offeredChoice(pi);
	await setPiRoles([
		{
			name: "review",
			description: "Check another thread's work",
			model,
			default: true,
			prompt: "Read the change and cite the evidence.",
			tools: ["read", "bash"],
			skills: ["requesting-code-review", "systematic-debugging"],
		},
	]);
	await browser.size(PHONE);
	const settings = await settingsThing();
	await page.open(`/w/${pi}/t/${settings}/settings`);
	await browser.settled('[data-projects-role="review"]');
	assert.equal(
		await browser.evaluate("document.documentElement.scrollWidth - innerWidth <= 1"),
		true,
		"Pi's settings page has no sideways scroll on a phone",
	);
	assert.equal(await browser.evaluate("document.querySelectorAll('[data-projects-role-skill]').length === 2"), true);
	// The editor's controls and the warning are there and still fit on a narrow screen.
	await browser.wait("document.querySelector('[data-projects-roles-save]') !== null");
	assert.equal(
		await browser.evaluate(
			"document.querySelector('[data-projects-roles-save]').getBoundingClientRect().right <= innerWidth",
		),
		true,
		"the editor actions fit the phone width",
	);
	assert.deepEqual(browser.errors, []);
});
