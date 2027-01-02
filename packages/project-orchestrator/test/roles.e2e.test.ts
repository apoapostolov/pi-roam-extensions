// Pi's Project Orchestrator default model roles and a project's own roles in the real app: the Settings page of the
// seeded settings thing (without an open session) under a real new-session model offer, editing, saving and reloading;
// a project following Pi's defaults live, editing a project copy, keeping its override, resetting to Pi; and a phone
// layout with no sideways scroll.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SkillsKind } from "@earendil-works/pi-roam/v1/prompt";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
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

/** Makes new sessions at Pi start in `folder` on This device. */
async function setNewSessionFolder(pi: WorkspaceId, folder: string): Promise<void> {
	const device = await page.server.host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		try {
			return (await until(one.thing, (id) => id !== "", within("This device", ctx))) as ThingId;
		} finally {
			one.release();
		}
	}, context);
	const defaults = await page.server.host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: SessionDefaultsKind.name });
		try {
			return (await until(one.thing, (id) => id !== "", within("Pi's session defaults", ctx))) as ThingId;
		} finally {
			one.release();
		}
	}, context);
	await page.server.host.root(
		async (ctx) => {
			const ref = await ctx.get(SessionDefaultsKind.contract, { workspace: pi, thing: defaults as never });
			try {
				await withTicks(ref, "edit")!.setFields!(
					{ location: { kind: "folder", location: { machine: device as never, folder: folder as never } } },
					ctx,
				);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: page.as },
	);
}

/** Turns the project-skills switch of Pi's skills settings on or off as the page's person. */
async function setProjectSkillsSwitch(pi: WorkspaceId, project: boolean): Promise<void> {
	const skills = await page.server.host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: SkillsKind.name });
		try {
			return (await until(one.thing, (id) => id !== "", within("Pi's skills settings", ctx))) as ThingId;
		} finally {
			one.release();
		}
	}, context);
	await page.server.host.root(
		async (ctx) => {
			const ref = await ctx.get(SkillsKind.contract, { workspace: pi, thing: skills as never });
			try {
				await withTicks(ref, "edit")!.set!({ project }, ctx);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: page.as },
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

/** A faux model provider plugin offering the suggested models, in a temp folder of its own. */
async function suggestedModelsPlugin(): Promise<{ readonly dir: string; readonly remove: () => Promise<void> }> {
	const base = await mkdtemp(join(tmpdir(), "pi-roles-suggested-"));
	const dir = join(base, "models");
	await cp(TEST_MODEL_PROVIDER, dir, { recursive: true });
	const patch = async (name: string, from: string, to: string) => {
		const code = await readFile(join(dir, name), "utf8");
		assert.ok(code.includes(from), `${name} changed`);
		await writeFile(
			join(dir, name),
			code.replace(from, () => to),
		);
	};
	await patch("plugin.json", '"pi.test-model-provider"', '"benv.suggested-models", "version": "0.0.1"');
	await patch("contract.ts", 'plugin("pi.test-model-provider")', 'plugin("benv.suggested-models")');
	await patch(
		"contract.ts",
		'["faux-1", "faux-thinking"].map((id) => ({',
		'["deepseek-v4.1-flash", "gpt-5.6-luna", "deepseek-v4-pro", "hy4-flash", "qwen3.8-flash"].map((id) => ({',
	);
	await patch("contract.ts", 'reasoning: id === "faux-thinking",', "reasoning: true,");
	return { dir, remove: () => rm(base, { recursive: true, force: true }) };
}

/** Makes a thing of the suggested models provider's kind in Pi, as the page's person. */
async function makeSuggestedProvider(pi: WorkspaceId): Promise<void> {
	await page.server.host.root(
		async (ctx) => {
			const things = await ctx.get(Things, {});
			await makeThing(
				things,
				{ name: "benv.suggested-models.faux" } as never,
				{
					workspace: pi,
					name: "Suggested",
					input: {},
					by: { kind: "person", person: page.as.person },
				},
				ctx,
			);
			return null;
		},
		context,
		{ principal: { kind: "server" } as never },
	);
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
		"Roles (Default Models)",
		"Projects using Pi defaults follow these roles",
		"projects with their own roles are unaffected",
		"Saved list empty: projects using Pi defaults use suggested roles",
		"Classification of Worker Roles",
		"Needs the Decision API and a selected classifier model.",
	]) {
		assert.ok(text.toLowerCase().includes(words.toLowerCase()), `the page says ${JSON.stringify(words)}`);
	}
	assert.deepEqual(
		await browser.evaluate(
			"[...document.querySelectorAll('[data-projects-general-settings] h2')].map((heading) => heading.textContent)",
		),
		["Roles (Default Models)", "Classification of Worker Roles"],
		"both headings are semantic H2",
	);
	for (const stale of [
		"Default model roles",
		"Classifier routing for new projects",
		"Saved changes apply to projects using Pi defaults",
		"Default role",
		"Up to 12 exact names",
		"otherwise routes normally",
	]) {
		assert.ok(!text.toLowerCase().includes(stale.toLowerCase()), `the page no longer says ${JSON.stringify(stale)}`);
	}
	assert.ok(
		await browser.evaluate("document.querySelector('[data-projects-auto-roles-preview]') !== null"),
		"the automatic roles preview or its reason is shown",
	);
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
	const reloaded = await browser.text("[data-projects-general-settings]");
	assert.ok(reloaded.includes("Up to 12 skills."), "the Global Settings skill hint stays concise");
	assert.ok(!reloaded.includes("Up to 12 exact names"), "the long skill hint is not shown in Global Settings");
	assert.ok(
		!reloaded.toLowerCase().includes("default role"),
		"the default-role health hint is removed in Global Settings",
	);
	assert.deepEqual(browser.errors, []);
});

it("suggests Pi's visible skills in Global Settings and hides skills switched off there", async () => {
	const { server, browser } = page;
	const pi = await piOf();
	await testModelProvider(server, { workspace: pi, by: page.as, script: [] }, context);
	const base = await mkdtemp(join(tmpdir(), "pi-global-skills-"));
	const first = "po-e2e-global-skill";
	const hidden = "po-e2e-hidden-skill";
	for (const name of [first, hidden]) {
		const dir = join(base, ".pi", "skills", name);
		await mkdir(dir, { recursive: true });
		await writeFile(
			join(dir, "SKILL.md"),
			["---", `name: ${name}`, `description: ${name} description`, "---", "Body.", ""].join("\n"),
		);
	}
	try {
		await setNewSessionFolder(pi, base);
		const settings = await settingsThing();
		await page.open(`/w/${pi}/t/${settings}/settings`);
		await browser.settled("[data-projects-general-settings] [data-roles-editor]");
		await browser.click("[data-projects-roles-add]");
		await browser.wait("document.querySelectorAll('[data-projects-role]').length === 1");
		await browser.type('[data-projects-role] input[aria-label="Role name"]', "review");
		await browser.wait("document.querySelector('[data-projects-role=\"review\"]') !== null");
		const entry = '[data-projects-role="review"] [data-projects-role-skill-entry]';
		await browser.click(entry);
		await browser.wait(`document.querySelector('[data-projects-role-skill-option="${first}"]') !== null`);
		assert.match(
			await browser.text(`[data-projects-role-skill-option="${first}"]`),
			new RegExp(`${first} description`),
			"the real prompt inventory supplies the suggestion with its description",
		);
		await browser.type(entry, "po-e2e");
		await browser.wait(`document.querySelector('[data-projects-role-skill-option="${first}"]') !== null`);
		await browser.click(`[data-projects-role-skill-option="${first}"]`);
		await browser.wait(`document.querySelector('[data-projects-role-skill="${first}"]') !== null`);
		// Switching project skills off at Pi hides them from suggestions, and exact manual entry still works.
		await setProjectSkillsSwitch(pi, false);
		await browser.wait(`document.querySelector('[data-projects-role-skill-option="${hidden}"]') === null`);
		await browser.type(entry, hidden);
		await browser.wait(`document.querySelectorAll('[data-projects-role-skill-option]').length === 0`);
		assert.equal(
			await browser.evaluate(`document.querySelector('[data-projects-role-skill="${hidden}"]') === null`),
			true,
			"a switched-off project skill is not added by clicking or Tab",
		);
		await browser.enter();
		await browser.wait(`document.querySelector('[data-projects-role-skill="${hidden}"]') !== null`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await rm(base, { recursive: true, force: true });
	}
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
	await browser.wait(
		'document.querySelector("[data-projects-roles-defaults]").textContent.includes("saved roles list is empty")',
	);
	await browser.wait(
		'document.querySelector("[data-projects-roles-preview]").textContent.includes("No suggested model is offered here")',
	);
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

it("says saved-empty uses automatic roles and enables classifier routing for new projects from Pi's settings switch", async () => {
	const { server, browser } = page;
	const pi = await piOf();
	await testModelProvider(server, { workspace: pi, by: page.as, script: [] }, context);
	const settings = await settingsThing();
	await page.open(`/w/${pi}/t/${settings}/settings`);
	await browser.settled("[data-projects-general-settings] [data-roles-editor]");
	// Saved list empty: the note and the automatic preview state say what happens (the faux models match no suggested role).
	const general = await browser.text("[data-projects-general-settings]");
	assert.ok(general.includes("Saved list empty: projects using Pi defaults use suggested roles"));
	await browser.wait('document.querySelector("[data-projects-auto-roles-preview]") !== null');
	assert.match(
		await browser.text("[data-projects-auto-roles-preview]"),
		/No suggested model is offered here; no automatic roles are used/,
	);
	// Turn Pi's classifier routing default on.
	const piSwitch = '[data-projects-general-settings] [role="checkbox"]';
	assert.equal(await browser.evaluate(`document.querySelector('${piSwitch}').getAttribute("aria-checked")`), "false");
	await browser.click(piSwitch);
	await browser.wait(`document.querySelector('${piSwitch}').getAttribute("aria-checked") === "true"`);
	await browser.reload();
	await browser.settled("[data-projects-general-settings] [data-roles-editor]");
	assert.equal(
		await browser.evaluate(`document.querySelector('${piSwitch}').getAttribute("aria-checked")`),
		"true",
		"the Pi setting persists",
	);
	// Make a new project from the sidebar: its own Switch starts ticked without anyone touching it, and its roles note
	// says the saved Pi list is empty and automatic suggested roles apply.
	await page.open(`/w/${pi}?app=pi.coding.app`);
	await browser.settled("[data-projects-new]");
	await browser.click("[data-projects-new]");
	await browser.settled('input[aria-label="Project name"]');
	await browser.type('input[aria-label="Project name"]', "Classified");
	await browser.click('[data-sheet-frame] button[type="submit"]');
	await browser.settled("[data-projects-panel]");
	const session = (await browser.evaluate("location.pathname.split('/')[3]")) as WorkspaceId;
	await browser.click("[data-projects-gear]");
	await browser.wait("document.querySelector('[data-projects-settings]') !== null");
	assert.deepEqual(
		await browser.evaluate(
			`[...document.querySelectorAll('[data-projects-settings] h2')].map((heading) => heading.textContent.trim())`,
		),
		["Classification of Worker Roles", "Model roles", "Concurrency"],
	);
	const projectSwitch = '[data-projects-classifier] [role="checkbox"]';
	await browser.wait(`document.querySelector('${projectSwitch}') !== null`);
	assert.equal(
		await browser.evaluate(`document.querySelector('${projectSwitch}').getAttribute("aria-checked")`),
		"true",
		"a new project starts with classifier routing on",
	);
	assert.match(
		await browser.text("[data-projects-roles-defaults]"),
		/Pi's saved roles list is empty: suggested roles from this session's offered models are used automatically/,
	);
	assert.match(
		await browser.text("[data-projects-roles-preview]"),
		/No suggested model is offered here; no automatic roles are used/,
	);
	// A person can still turn the project's own switch off, and it persists.
	await browser.click(projectSwitch);
	await browser.wait(`document.querySelector('${projectSwitch}').getAttribute("aria-checked") === "false"`);
	await browser.reload();
	await browser.settled("[data-projects-panel]");
	await openProjectSettings();
	await browser.wait(`document.querySelector('${projectSwitch}').getAttribute("aria-checked") === "false"`);
	const project = await projectRolesOf(session);
	assert.equal(project.source, "pi");
	assert.deepEqual(browser.errors, []);
});

it("previews the automatic suggested roles from the offered models on Pi's page and a new project, and copies them", async () => {
	await page.close(context);
	await copy.remove();
	const suggested = await suggestedModelsPlugin();
	try {
		copy = await pluginCopy();
		page = await openPage(
			{
				plugins: [copy.dir, suggested.dir],
				as: owner,
				viewport: DESKTOP,
				colorScheme: "dark",
				ownServer: "suggested models",
			},
			context,
		);
		await knownConflicts(page.browser);
		const pi = await piOf();
		await makeSuggestedProvider(pi);
		const settings = await settingsThing();
		await page.open(`/w/${pi}/t/${settings}/settings`);
		await page.browser.settled("[data-projects-general-settings] [data-roles-editor]");
		await page.browser.wait(
			'document.querySelector("[data-projects-auto-roles-preview]").getAttribute("data-projects-auto-roles-preview") === "ready"',
		);
		const autoPreview = await page.browser.text("[data-projects-auto-roles-preview]");
		for (const line of [
			"coding/high — Write, change and fix code: design, multi-file changes and tricky fixes — default",
			"coding — Write, change and fix code",
			"coding/minimal — Small, simple code changes and quick fixes",
			"research — Read code and docs, investigate, find out",
			"review — Check another thread's work and evidence",
			"writing — Docs, summaries, reports",
			"testing — Write and run tests",
		]) {
			assert.ok(autoPreview.includes(line), `Pi's page previews ${line}`);
		}
		// Make a project from the sidebar: its Settings shows the automatic roles as the effective ones and the note says
		// Pi's saved list is empty; a copy starts from those suggested roles.
		await page.open(`/w/${pi}?app=pi.coding.app`);
		await page.browser.settled("[data-projects-new]");
		await page.browser.click("[data-projects-new]");
		await page.browser.settled('input[aria-label="Project name"]');
		await page.browser.type('input[aria-label="Project name"]', "Auto roles");
		await page.browser.click('[data-sheet-frame] button[type="submit"]');
		await page.browser.settled("[data-projects-panel]");
		const session = (await page.browser.evaluate("location.pathname.split('/')[3]")) as WorkspaceId;
		await page.browser.click("[data-projects-gear]");
		await page.browser.wait(
			'document.querySelector("[data-projects-roles-defaults]").textContent.includes("saved roles list is empty")',
		);
		await page.browser.wait(
			'document.querySelector("[data-projects-roles-preview]").textContent.includes("coding/high — Write, change and fix code: design, multi-file changes and tricky fixes — default")',
		);
		assert.match(
			await page.browser.text("[data-projects-roles-preview]"),
			/research — Read code and docs, investigate, find out/,
		);
		assert.deepEqual(await projectRolesOf(session), { roles: [], source: "pi", effective: [] });
		// Edit a project copy: the draft starts from the automatic suggested roles and saving pins them to the project.
		await page.browser.click("[data-projects-roles-edit-copy]");
		await page.browser.wait("document.querySelector('[data-roles-editor]') !== null");
		assert.ok(await page.browser.evaluate("document.querySelector('[data-projects-role=\"coding\"]') !== null"));
		await page.browser.click("[data-projects-roles-save]");
		await page.browser.wait(
			"document.querySelector('[data-projects-roles][data-projects-roles-source=\"project\"]') !== null",
		);
		await eventually(
			() => projectRolesOf(session),
			(now) => now.source === "project" && now.roles.some((role) => role.name === "coding" && role.default === true),
		);
		const pinned = await projectRolesOf(session);
		assert.deepEqual(
			pinned.roles.map((role) => `${role.name}/${role.level ?? "standard"}`),
			[
				"coding/high",
				"coding/standard",
				"coding/minimal",
				"research/standard",
				"review/standard",
				"writing/standard",
				"testing/standard",
			],
		);
		assert.equal(pinned.roles.find((role) => role.name === "coding")?.model.model, "deepseek-v4.1-flash");
		assert.deepEqual(page.browser.errors, []);
	} finally {
		await suggested.remove();
	}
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
