// The project's thread roles (`apo.project-orchestrator.thread-roles`), written by the worker when it spawns or updates
// a thread with a model role and read by the composer's profile field: explicit role names, the default role, classifier
// routing, role changes, explicit model overrides, and who may read or write the snapshot.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, until, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type ModelRole, ProjectKind, ProjectSettingsKind, ThreadRoles } from "../contract.ts";
import { installed, pluginCopy } from "./plugin-copy.ts";

const SUBAGENTS = join(installed("@earendil-works/pi-roam"), "plugins", "subagents");
const script = (code: string) => fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" });
const said = (text: string) => fauxAssistantMessage([fauxText(text)]);

const FIXTURE = fileURLToPath(new URL("./thread-roles-fixture/", import.meta.url));

let base: string;
let t: TestServer;
let h: TestHarness;
let copy: Awaited<ReturnType<typeof pluginCopy>>;
let by: Awaited<ReturnType<typeof owner>>;
let project: string;
let coding: ModelChoice;
let review: ModelChoice;

/** The Decision plugin's `Classifiers` stand-in, in its own plugin folder with a copy of the shared declaration. */
async function classifiersFixture(dir: string): Promise<void> {
	await mkdir(dir, { recursive: true });
	await writeFile(
		join(dir, "plugin.json"),
		JSON.stringify({
			name: "apo.decision",
			version: "1.0.0",
			title: "Classifiers fixture",
			description: "A stand-in for the Decision plugin's Classifiers remote",
		}),
	);
	const server = (await readFile(join(FIXTURE, "server.ts"), "utf8")).replace(
		"../../src/shared/decision-contract.ts",
		"./decision-contract.ts",
	);
	await writeFile(join(dir, "server.ts"), server);
	await cp(
		fileURLToPath(new URL("../src/shared/decision-contract.ts", import.meta.url)),
		join(dir, "decision-contract.ts"),
	);
}

beforeEach(async () => {
	base = await realpath(await mkdtemp(join(tmpdir(), "pi-projects-roles-")));
	const fixture = join(base, "decision");
	await classifiersFixture(fixture);
	copy = await pluginCopy();
	t = await testServer({ plugins: [copy.dir, fixture, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [copy.dir, SUBAGENTS], settings: "agent thing" }, context);
	by = await owner(t, context);
	const asOwner = <V>(work: Parameters<typeof t.host.root<V>>[0]) => t.host.root(work, context, { principal: by });
	project = await asOwner(async (ctx) => {
		const here = await ctx.get(Workspace, { workspace: h.workspace });
		return (await here.makeThing!({ kind: ProjectKind.name, name: "Films", input: {} }, ctx)).thing;
	});
	const held = await t.host.get(SessionModels, { workspace: h.workspace, agents: "own" }, context);
	await until(held.complete, (now) => now === true, within("the offered models", context));
	const rows: readonly ProviderRows[] = held.list === undefined ? [] : await held.list({}, context);
	const row = rows.find((one) => one.models.some((info) => info.model === "faux-thinking"));
	assert.ok(row !== undefined, "the faux provider is offered");
	const strong = row.models.find((info) => info.model === "faux-thinking")!;
	const plain = row.models.find((info) => info.model === "faux-1")!;
	coding = { provider: row.provider, model: strong.model, thinking: "high" };
	review = { provider: row.provider, model: plain.model, thinking: "low" };
	await asOwner(async (ctx) => {
		const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: project as never });
		try {
			await withTicks(ref, "edit")!.setRoles(
				{
					roles: [
						{ name: "coding", description: "Write code", model: coding, default: true },
						{ name: "review", description: "Check work", model: review },
					],
				},
				ctx,
			);
		} finally {
			ref.release();
		}
	});
	await h.held(
		project as never,
		({ ref }) => ((ref as { roles?: { value: readonly ModelRole[] } }).roles?.value?.length ?? 0) === 2,
		context,
	);
});

afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		await copy?.remove();
		await rm(base, { recursive: true, force: true });
	}
});

/** The session's thread-role snapshot as its owner reads it, waiting when `done` is given for it to match. */
async function roles(done?: (all: Record<string, string>) => boolean): Promise<Record<string, string>> {
	return await t.host.root(
		async (ctx) => {
			const held = await ctx.get(ThreadRoles, { session: h.session });
			try {
				assert.ok(held.roles, "the read tick gives the roles");
				return done === undefined
					? held.roles.value
					: await until(held.roles, done, within("the recorded roles", ctx));
			} finally {
				held.release();
			}
		},
		context,
		{ principal: by },
	);
}

/** Runs one codemode script as the orchestrator and returns its JSON output. */
async function run(code: string): Promise<Record<string, unknown>> {
	h.respond([script(code), said("Subagent done."), said("Done.")]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const result = h.results().at(-1);
	assert.equal(result?.tool, "codemode", result?.text);
	assert.equal(result?.isError, false, result?.text);
	return JSON.parse(result!.text.split("Output:\n").at(-1)!) as Record<string, unknown>;
}

it("records the role a spawn got by name or by default, and leaves an inherited model unroleged", async () => {
	const explicit = await run(
		'return await tools.pi__subagents__tools__spawn({ name: "Coder", task: "Write it.", model: "coding" });',
	);
	const coder = explicit.conversation as ConversationKey;
	const fallback = await run('return await tools.pi__subagents__tools__spawn({ name: "Default", task: "Go." });');
	const defaulted = fallback.conversation as ConversationKey;
	const inherited = await run(
		'return await tools.pi__subagents__tools__spawn({ name: "Inherited", task: "Go.", model: null });',
	);
	const none = inherited.conversation as ConversationKey;

	const all = await roles((now) => now[coder] === "coding" && now[defaulted] === "coding");
	assert.deepEqual(all, { [coder]: "coding", [defaulted]: "coding" });
	assert.equal(all[none], undefined, "an inherited model has no project role");
});

it("changes a thread's role on update, and clears it when an explicit model replaces the role's model", async () => {
	const spawned = await run('return await tools.pi__subagents__tools__spawn({ name: "Worker", task: "Go." });');
	const conversation = spawned.conversation as ConversationKey;
	await roles((all) => all[conversation] === "coding");

	await run('return await tools.pi__subagents__tools__update({ name: "Worker", model: "review" });');
	await roles((all) => all[conversation] === "review");

	await run('return await tools.pi__subagents__tools__update({ name: "Worker", model: null });');
	await roles((all) => all[conversation] === undefined);

	await run('return await tools.pi__subagents__tools__update({ name: "Worker" });');
	assert.equal((await roles())[conversation], undefined, "an update without a model changes no role");
});

it("records the role a classifier picked for a spawn without a model", async () => {
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: project as never });
			try {
				await withTicks(ref, "edit")!.setClassifierRouting!({ classifierRouting: true }, ctx);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: by },
	);
	await h.held(
		project as never,
		({ ref }) => (ref as { classifierRouting?: { value: boolean } }).classifierRouting?.value === true,
		context,
	);
	const spawned = await run(
		'return await tools.pi__subagents__tools__spawn({ name: "Research", task: "Read the docs." });',
	);
	const conversation = spawned.conversation as ConversationKey;
	await roles((all) => all[conversation] === "review");
});

it("prunes recorded roles that are renamed or removed from the project's roles", async () => {
	const spawned = await run(
		'return await tools.pi__subagents__tools__spawn({ name: "Reviewer", task: "Check it.", model: "review" });',
	);
	const conversation = spawned.conversation as ConversationKey;
	await roles((all) => all[conversation] === "review");

	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: project as never });
			try {
				await withTicks(ref, "edit")!.setRoles(
					{
						roles: [{ name: "coding", description: "Write code", model: coding, default: true }],
					},
					ctx,
				);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: by },
	);
	await roles((all) => all[conversation] === undefined);
});

it("prunes assigned thread roles on a project save and on a reset to Pi defaults, never on a global save alone", async () => {
	const setPiRoles = (roles: readonly ModelRole[]) =>
		t.host.root(
			async (ctx) => {
				const one = await ctx.get(OneThing, { kind: ProjectSettingsKind.name });
				const id = await until(one.thing, (value) => value !== "", within("Pi's settings thing", ctx));
				const settings = await ctx.get(ProjectSettingsKind.contract, {
					workspace: PI_WORKSPACE,
					thing: id as never,
				});
				try {
					await settings.setRoles!({ roles: [...roles] }, ctx);
				} finally {
					settings.release();
					one.release();
				}
			},
			context,
			{ principal: by },
		);
	const effectiveNames = (done: (names: readonly string[]) => boolean) =>
		h.held(
			project as never,
			({ ref }) => {
				const now = ref as {
					readonly effectiveRoles?: { readonly value: readonly ModelRole[] };
					readonly rolesSource?: { readonly value: string };
				};
				return now.effectiveRoles !== undefined && done(now.effectiveRoles.value.map((role) => role.name));
			},
			context,
		);
	const codingRole: ModelRole = { name: "coding", description: "Write code", model: coding, default: true };
	const reviewRole: ModelRole = { name: "review", description: "Check work", model: review };
	const writingRole: ModelRole = { name: "writing", description: "Docs", model: review };
	// Pi's defaults: coding (default) and review; the project follows them.
	await setPiRoles([codingRole, reviewRole]);
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: project as never });
			try {
				// biome-ignore lint/correctness/useHookAtTopLevel: usePiRoles is the project kind's reset method, not a React hook.
				await withTicks(ref, "edit")!.usePiRoles({}, ctx);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: by },
	);
	await effectiveNames((names) => names.join(",") === "coding,review");
	await h.held(
		project as never,
		({ ref }) => (ref as { rolesSource?: { value: string } }).rolesSource?.value === "pi",
		context,
	);
	// A thread spawned with review is recorded by name.
	const reviewer = await run(
		'return await tools.pi__subagents__tools__spawn({ name: "Reviewer", task: "Check it.", model: "review" });',
	);
	const reviewerKey = reviewer.conversation as ConversationKey;
	await roles((all) => all[reviewerKey] === "review");
	// A global save changes nothing in existing sessions: a name Pi no longer has stays recorded (inactive for routing).
	await setPiRoles([codingRole, writingRole]);
	await roles((all) => all[reviewerKey] === "review");
	// A project's own list without the name prunes it.
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: project as never });
			try {
				await withTicks(ref, "edit")!.setRoles({ roles: [codingRole] }, ctx);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: by },
	);
	await roles((all) => all[reviewerKey] === undefined);
	// A thread on the project's own coding role stays assigned when Pi's defaults change; a reset to Pi prunes it.
	const coder = await run(
		'return await tools.pi__subagents__tools__spawn({ name: "Coder", task: "Write it.", model: "coding" });',
	);
	const coderKey = coder.conversation as ConversationKey;
	await roles((all) => all[coderKey] === "coding");
	await setPiRoles([writingRole]);
	await roles((all) => all[coderKey] === "coding");
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: project as never });
			try {
				// biome-ignore lint/correctness/useHookAtTopLevel: usePiRoles is the project kind's reset method, not a React hook.
				await withTicks(ref, "edit")!.usePiRoles({}, ctx);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: by },
	);
	await roles((all) => all[coderKey] === undefined);
	assert.deepEqual(h.errors, []);
});

it("lets session readers hold the roles, without giving them the agents' write tick", async () => {
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(ThreadRoles, { session: h.session });
			try {
				assert.equal(ref.setRole, undefined);
				assert.ok(ref.roles, "the read tick gives the roles");
				assert.deepEqual(ref.roles.value, {});
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: by },
	);
});

it("records a non-standard role level in the v2 thread-role snapshot alongside its family name", async () => {
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: project as never });
			try {
				await withTicks(ref, "edit")!.setRoles(
					{
						roles: [
							{ name: "coding", description: "Write code", model: coding, level: "standard", default: true },
							{ name: "coding", description: "Small code", model: review, level: "minimal" },
						],
					},
					ctx,
				);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: by },
	);
	await h.held(
		project as never,
		({ ref }) =>
			((ref as { effectiveRoles?: { value: readonly ModelRole[] } }).effectiveRoles?.value ?? []).some(
				(role) => role.name === "coding" && role.level === "minimal",
			),
		context,
	);
	const spawned = await run(
		'return await tools.pi__subagents__tools__spawn({ name: "Small coder", task: "Fix a typo.", model: "coding/minimal" });',
	);
	const conversation = spawned.conversation as ConversationKey;
	const snapshot = await t.host.root(
		async (ctx) => {
			const held = await ctx.get(ThreadRoles, { session: h.session });
			try {
				if (held.levels === undefined) throw new Error("the read tick gives the role levels");
				if (held.roles === undefined) throw new Error("the read tick gives the roles");
				const levelsWatch = held.levels;
				const rolesWatch = held.roles;
				const roles = await until(
					rolesWatch,
					(all) => all[conversation] === "coding",
					within("the thread role", ctx),
				);
				const levels = await until(
					levelsWatch,
					(all) => all[conversation] === "minimal",
					within("the thread role level", ctx),
				);
				return { roles, levels };
			} finally {
				held.release();
			}
		},
		context,
		{ principal: by },
	);
	assert.equal(snapshot.roles[conversation], "coding");
	assert.equal(snapshot.levels[conversation], "minimal");
});
