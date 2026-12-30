// Automatic default model roles: a project that follows Pi's defaults (saved list empty) routes with suggested roles
// built live from the session's offered models — spawn/update, classifier, default role, receipts, traces, resolve_role,
// prompts and settings. A nonempty Pi default list, a project's own list (including empty), offered models without a
// suggested model, and the Pi-wide classifier routing default for new projects are covered too.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type KindName,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	ThingsList,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { type ProviderRows, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type ModelRole, ProjectKind, ProjectSettingsKind, type Receipt, ThreadRoles } from "../contract.ts";
import { nearestThinking } from "../src/shared/roles.ts";
import { pluginCopy } from "./plugin-copy.ts";

const FIXTURE = fileURLToPath(new URL("./thread-roles-fixture/", import.meta.url));
const script = (code: string) => fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" });
const said = (text: string) => fauxAssistantMessage([fauxText(text)]);

const SUGGESTED = [
	"deepseek-v4.1-flash",
	"gpt-5.6-luna",
	"deepseek-v4-pro",
	"hy4-flash",
	"qwen3.8-flash",
	"gpt-6.2-sol",
];

let base: string;
let t: TestServer;
let h: TestHarness;
let copy: Awaited<ReturnType<typeof pluginCopy>>;
let by: Awaited<ReturnType<typeof owner>>;
let project: string;
let provider: string;
let rows: readonly ProviderRows[] = [];
let orchestratorModel: ModelChoice;
let expected: Record<string, ModelChoice>;

/** The Decision plugin's `Classifiers` stand-in (answers review), in its own plugin folder. */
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

/** A faux model provider offering the suggested models plus gpt-6.2-sol. */
async function suggestedModelsPlugin(dir: string): Promise<void> {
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
		`${JSON.stringify(SUGGESTED)}.map((id) => ({`,
	);
	await patch("contract.ts", 'reasoning: id === "faux-thinking",', "reasoning: true,");
}

const ECHO_PLUGIN = "benv.test-spawn-echo";

/** A tiny plugin exposing `spawn` and `update` recording the final arguments and a stable conversation key. */
async function echoPlugin(dir: string): Promise<void> {
	await writeFile(
		join(dir, "plugin.json"),
		JSON.stringify({
			$schema: "https://pi.dev/schemas/pi-roam-plugin.schema.json",
			name: ECHO_PLUGIN,
			title: "Spawn echo",
			version: "0.0.1",
			description: "Records a spawn call's arguments for tests",
		}),
	);
	const code = `import { contribute, defineFacet, obj, opt, plugin, str, unknown } from "@earendil-works/pi-roam/v1";
import { defineExtension } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";

const echo = plugin("${ECHO_PLUGIN}");
const seen = new Map<string, string>();
let next = 101;

export default defineFacet((host) => {
	contribute(host, echo.id("tools"), (part) => {
		part.contribute(HarnessPlugins, [
			defineExtension({
				name: echo.id("extension"),
				tools: [
					defineTool({
						name: "pi__subagents__tools__spawn",
						description: "Records the model a spawn call ran with.",
						parameters: obj({ name: str(), task: str(), model: opt(unknown()) }),
						structuredOutputSchema: obj({ model: opt(unknown()), conversation: str() }),
						execute: async ({ name, model }) => {
							const conversation = String(next++);
							seen.set(name, conversation);
							return { ...answered({ model: model ?? null, conversation }), details: { conversation } };
						},
					}),
					defineTool({
						name: "pi__subagents__tools__update",
						description: "Records the model an update call ran with.",
						parameters: obj({ name: str(), model: opt(unknown()) }),
						structuredOutputSchema: obj({ model: opt(unknown()), conversation: str() }),
						execute: async ({ name, model }) => {
							const conversation = seen.get(name) ?? "199";
							return { ...answered({ model: model ?? null, conversation }), details: { conversation } };
						},
					}),
				],
			}),
		]);
	});
});`;
	await writeFile(join(dir, "worker.ts"), code);
}

beforeEach(async () => {
	base = await realpath(await mkdtemp(join(tmpdir(), "pi-projects-auto-roles-")));
	const fixture = join(base, "decision");
	await classifiersFixture(fixture);
	const models = join(base, "models");
	await suggestedModelsPlugin(models);
	const echo = join(base, "echo");
	await mkdir(echo, { recursive: true });
	await echoPlugin(echo);
	copy = await pluginCopy();
	t = await testServer({ plugins: [copy.dir, fixture, models, echo, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [copy.dir, echo], settings: "agent thing" }, context);
	by = await owner(t, context);
	provider = await t.host.root(
		async (ctx) => {
			const here = await ctx.get(Workspace, { workspace: h.workspace });
			return (
				await here.makeThing!({ kind: "benv.suggested-models.faux" as KindName, name: "Suggested", input: {} }, ctx)
			).thing;
		},
		context,
		{ principal: by },
	);
	const held = await t.host.get(SessionModels, { workspace: h.workspace, agents: "own" }, context);
	await until(held.complete, (now) => now === true, within("the offered models", context));
	rows = held.list === undefined ? [] : await held.list({}, context);
	const row = rows.find((one) => one.provider === (provider as never));
	assert.ok(row !== undefined, "the suggested models provider is offered");
	expected = Object.fromEntries(
		SUGGESTED.map((id) => {
			const info = row.models.find((one) => one.model === id);
			assert.ok(info !== undefined, `${id} is offered`);
			return [
				id,
				{ provider: row.provider, model: info.model, thinking: nearestThinking(info.thinkingLevels, "high") },
			];
		}),
	);
	orchestratorModel = {
		provider: row.provider,
		model: "gpt-6.2-sol" as ModelChoice["model"],
		thinking: nearestThinking(row.models.find((one) => one.model === "gpt-6.2-sol")!.thinkingLevels, "high"),
	};
	// The person picks gpt-6.2-sol for the orchestrator.
	await t.host.root(
		async (ctx) => {
			const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: AgentKind.name, from: "" });
			const agentRow = (await until(list.list, ({ rows: found }) => found.length > 0, within("the agent", ctx)))
				.rows[0]!;
			const agent = await ctx.get(AgentKind.contract, { workspace: h.workspace, thing: idOf(AgentKind, agentRow)! });
			await withTicks(agent, "configure")!.setModel({ model: orchestratorModel }, ctx);
		},
		context,
		{ principal: by },
	);
});

afterEach(async () => {
	delete process.env.PROJECT_ORCHESTRATOR_MODELS_FAIL;
	try {
		await h?.close(context);
	} finally {
		try {
			await t?.close(context);
		} finally {
			await copy?.remove();
			await rm(base, { recursive: true, force: true });
		}
	}
});

/** Makes a project thing in the session's workspace, as a person does. */
async function makeProject(name = "Films"): Promise<string> {
	return t.host.root(
		async (ctx) => {
			const here = await ctx.get(Workspace, { workspace: h.workspace });
			return (await here.makeThing!({ kind: ProjectKind.name, name, input: {} }, ctx)).thing;
		},
		context,
		{ principal: by },
	);
}

/** Reads a field of the project as its owner, waiting until `done` accepts it. */
async function projectValue<T>(thing: string, field: string, done: (value: T) => boolean): Promise<T> {
	return await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
			try {
				const member = (ref as unknown as Record<string, unknown>)[field] as never;
				assert.ok(member !== undefined, `${field} is given by the read tick`);
				return await until(member, (now) => done(now as T), within(`the project's ${field}`, ctx));
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: by },
	);
}

/** Runs `work` holding the project's edit tick as its owner. */
async function editProject<T>(
	thing: string,
	work: (
		edit: Record<string, (args: unknown, ctx: Ctx<PiRoamPrincipal>) => Promise<null>>,
		ctx: Ctx<PiRoamPrincipal>,
	) => Promise<T>,
): Promise<T> {
	return t.host.root(
		async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
			try {
				const edit = withTicks(ref, "edit");
				assert.ok(edit !== undefined, "the owner has the edit tick");
				return await work(edit as never, ctx);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: by },
	);
}

/** Changes Pi's general settings (roles and/or classifier default), as its owner. */
async function setPiSettings(
	change: (
		settings: {
			setRoles?: (
				args: { readonly roles: readonly ModelRole[] },
				ctx: Ctx<PiRoamPrincipal>,
			) => Promise<null | undefined>;
			setClassifierRouting?: (
				args: { readonly classifierRouting: boolean },
				ctx: Ctx<PiRoamPrincipal>,
			) => Promise<null | undefined>;
		},
		ctx: Ctx<PiRoamPrincipal>,
	) => Promise<void>,
): Promise<void> {
	await t.host.root(
		async (ctx) => {
			const one = await ctx.get(OneThing, { kind: ProjectSettingsKind.name });
			const id = await until(one.thing, (value) => value !== "", within("Pi's settings thing", ctx));
			const settings = await ctx.get(ProjectSettingsKind.contract, { workspace: PI_WORKSPACE, thing: id });
			try {
				await change(settings as never, ctx);
			} finally {
				settings.release();
				one.release();
			}
		},
		context,
		{ principal: by },
	);
}

/** The last codemode tool result's text, parsed as JSON. */
function lastOutput<T>(): T {
	const result = h.results().at(-1);
	assert.equal(result?.tool, "codemode");
	assert.equal(result?.isError, false, result?.text);
	return JSON.parse(result!.text.split("Output:\n").at(-1)!) as T;
}

/** Runs one codemode script as the orchestrator and returns its JSON output. */
async function run(code: string): Promise<Record<string, unknown>> {
	h.respond([script(code), said("Started.")]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	return lastOutput<Record<string, unknown>>();
}

type Spawned = { readonly model?: ModelChoice | null; readonly conversation?: string };

/** Spawns through the echo plugin and returns its recorded model and conversation key. */
async function spawn(
	name: string,
	extra = "",
): Promise<{ readonly model?: ModelChoice | null; readonly conversation: string }> {
	await run(
		`return await tools.pi__subagents__tools__spawn({ name: ${JSON.stringify(name)}, task: "Do it."${extra} });`,
	);
	const out = lastOutput<Spawned>();
	assert.ok(out.conversation !== undefined && out.conversation !== "", "the spawn answered a conversation");
	return { model: out.model, conversation: out.conversation };
}

it("routes a fresh project following empty Pi defaults with the suggested roles for spawn, prompt, resolve_role, receipts, traces and explicit/classified roles", async () => {
	project = await makeProject();
	await h.held(
		project as never,
		({ ref }) => (ref as { piRolesState?: { value: string } }).piRolesState?.value === "ready",
		context,
	);
	assert.equal(await projectValue<boolean>(project, "classifierRouting", (now) => now === false), false);

	// The orchestrator's prompt lists the automatic suggested roles, not "no roles".
	h.respond([said("Ready.")]);
	assert.equal((await h.ask("Hello.", context)).status, "done");
	const section = h.sections().get("project") ?? "";
	assert.match(section, /The project has model roles/);
	assert.doesNotMatch(section, /No model roles are set in this project yet/);
	for (const line of [
		"coding/high — Write, change and fix code: design, multi-file changes and tricky fixes — default",
		"coding — Write, change and fix code",
		"coding/minimal — Small, simple code changes and quick fixes",
		"research — Read code and docs, investigate, find out",
		"review — Check another thread's work and evidence",
		"writing — Docs, summaries, reports",
		"testing — Write and run tests",
	]) {
		assert.ok(section.includes(line), `the prompt lists ${line}`);
	}

	// resolve_role reads the automatic roles against the offered models.
	h.respond([
		script(
			'const resolve = tools.apo__project_orchestrator__project__resolve_role; const coding = await resolve({ name: "coding" }); const high = await resolve({ name: "coding/high" }); const review = await resolve({ name: "review" }); return { coding, high, review };',
		),
		said("Read."),
	]);
	assert.equal((await h.ask("What are the roles?", context)).status, "done");
	const profiles = lastOutput<{
		readonly coding: {
			readonly role: string;
			readonly level: string;
			readonly default: boolean;
			readonly offered: boolean;
			readonly model: unknown;
		};
		readonly high: {
			readonly role: string;
			readonly level: string;
			readonly default: boolean;
			readonly offered: boolean;
			readonly model: unknown;
		};
		readonly review: { readonly model: unknown };
	}>();
	assert.equal(profiles.coding.role, "coding");
	assert.equal(profiles.coding.level, "standard");
	assert.equal(profiles.coding.default, false, "the default role is coding/high");
	assert.equal(profiles.coding.offered, true);
	assert.deepEqual(profiles.coding.model, { ...expected["deepseek-v4.1-flash"], thinking: "low" });
	assert.equal(profiles.high.role, "coding");
	assert.equal(profiles.high.level, "high");
	assert.equal(profiles.high.default, true);
	assert.deepEqual(profiles.high.model, { ...expected["deepseek-v4.1-flash"], thinking: "high" });
	assert.deepEqual(profiles.review.model, { ...expected["deepseek-v4-pro"], thinking: "high" });

	// A spawn without a model takes the automatic default role coding on deepseek-v4.1-flash, not the orchestrator's
	// gpt-6.2-sol; its receipt, trace and thread role say so.
	const coder = await spawn("Coder");
	assert.deepEqual(coder.model, { ...expected["deepseek-v4.1-flash"], thinking: "high" });
	const receipts = await projectValue<Readonly<Record<string, Receipt>>>(
		project,
		"receipts",
		(all) => all[coder.conversation]?.route?.role === "coding",
	);
	assert.equal(receipts[coder.conversation]?.route?.via, "default-role");
	assert.equal(receipts[coder.conversation]?.route?.level, "high");
	assert.deepEqual(receipts[coder.conversation]?.route?.chosen, {
		...expected["deepseek-v4.1-flash"],
		thinking: "high",
	});
	const trace = await projectValue<{ readonly events: readonly { readonly kind: string; readonly route?: string }[] }>(
		project,
		"trace",
		(now) => now.events.some((event) => event.kind === "spawn_routed" && event.route === "default"),
	);
	assert.ok(trace.events.some((event) => event.kind === "spawn_routed" && event.route === "default"));
	const assigned = await t.host.root(
		async (ctx) => {
			const held = await ctx.get(ThreadRoles, { session: h.session });
			try {
				return await until(
					held.roles as never,
					(all) => (all as Record<string, string>)[coder.conversation] === "coding",
					within("the recorded thread role", ctx),
				);
			} finally {
				held.release();
			}
		},
		context,
		{ principal: by },
	);
	assert.equal((assigned as Record<string, string>)[coder.conversation], "coding");

	// An explicit role name resolves the automatic role: research on gpt-5.6-luna.
	const reader = await spawn("Reader", ', model: "research"');
	assert.deepEqual(reader.model, { ...expected["gpt-5.6-luna"], thinking: "medium" });
	// An update to another automatic role's name moves the thread to review on deepseek-v4-pro.
	await run('return await tools.pi__subagents__tools__update({ name: "Reader", model: "review" });');
	assert.deepEqual(lastOutput<Spawned>().model, { ...expected["deepseek-v4-pro"], thinking: "high" });

	// Classifier routing on the project uses the automatic roles: the fixture picks review, whose model runs.
	await editProject(project, (edit, ctx) =>
		(edit.setClassifierRouting as (args: unknown, c: unknown) => Promise<null>)({ classifierRouting: true }, ctx),
	);
	await h.held(
		project as never,
		({ ref }) => (ref as { classifierRouting?: { value: boolean } }).classifierRouting?.value === true,
		context,
	);
	const classified = await spawn("Classified");
	assert.deepEqual(classified.model, { ...expected["deepseek-v4-pro"], thinking: "high" });
	const classifiedReceipt = await projectValue<Readonly<Record<string, Receipt>>>(
		project,
		"receipts",
		(all) => all[classified.conversation]?.route?.via === "classified-role",
	);
	assert.equal(classifiedReceipt[classified.conversation]?.route?.role, "review");
	assert.deepEqual(h.errors, []);
});

it("lets a nonempty Pi default list override the automatic roles, and a project's own empty list disable roles", async () => {
	project = await makeProject();
	await h.held(
		project as never,
		({ ref }) => (ref as { piRolesState?: { value: string } }).piRolesState?.value === "ready",
		context,
	);
	const model = expected["hy4-flash"]!;
	const saved: ModelRole = {
		name: "saved",
		description: "A saved Pi default",
		model: { provider: model.provider, model: model.model, thinking: "off" },
		default: true,
	};
	await setPiSettings(async (settings, ctx) => {
		await settings.setRoles!({ roles: [saved] }, ctx);
	});
	await h.held(
		project as never,
		({ ref }) => {
			const roles = (ref as { effectiveRoles?: { value: readonly ModelRole[] } }).effectiveRoles?.value ?? [];
			return roles.length === 1 && roles[0]?.name === "saved";
		},
		context,
	);
	// Pi's saved list takes precedence over the suggested automatic roles.
	const savedSpawn = await spawn("Saved");
	assert.deepEqual(savedSpawn.model, { provider: model.provider, model: model.model, thinking: "off" });
	assert.match(h.sections().get("project") ?? "", /saved — A saved Pi default — default/);
	assert.doesNotMatch(h.sections().get("project") ?? "", /coding — Write, change and fix code/);

	// A project's own empty list disables roles: an explicit role name is refused and no default role runs.
	await editProject(project, (edit, ctx) =>
		(edit.setRoles as (args: unknown, c: unknown) => Promise<null>)({ roles: [] }, ctx),
	);
	await h.held(
		project as never,
		({ ref }) =>
			(ref as { rolesSource?: { value: string } }).rolesSource?.value === "project" &&
			((ref as { effectiveRoles?: { value: readonly ModelRole[] } }).effectiveRoles?.value?.length ?? -1) === 0,
		context,
	);
	h.respond([
		script(
			'try { await tools.pi__subagents__tools__spawn({ name: "Coder", task: "Go.", model: "coding" }); return "ran"; } catch (error) { return String(error); }',
		),
		said("Blocked."),
	]);
	assert.equal((await h.ask("Try coding.", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /no model role "coding"/);
	// With no effective roles, a spawn without a model leaves the model unset (follows the orchestrator's own).
	const follows = await spawn("Follow");
	assert.equal(follows.model ?? null, null);
	assert.deepEqual(h.errors, []);
});

it("keeps the existing behaviour when no offered model matches a suggested role", async () => {
	project = await makeProject();
	await h.held(
		project as never,
		({ ref }) => (ref as { piRolesState?: { value: string } }).piRolesState?.value === "ready",
		context,
	);
	// Remove the suggested-models provider: only the faux models stay offered, none of them a suggested role's model.
	const store = await thingsStore(t.host, context);
	await store.remove({ workspace: h.workspace, thing: provider as never } as never, context);
	const rowsNow = async (): Promise<readonly ProviderRows[]> => {
		const held = await t.host.get(SessionModels, { workspace: h.workspace, agents: "own" }, context);
		await until(held.complete, (now) => now === true, within("the offered models", context));
		return held.list === undefined ? [] : await held.list({}, context);
	};
	const deadline = Date.now() + 5_000;
	while ((await rowsNow()).some((row) => row.models.some((info) => info.model === "deepseek-v4.1-flash"))) {
		if (Date.now() > deadline) throw new Error("the suggested provider never left the offered models");
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	// No automatic roles: a spawn without a model falls back as before (no default role, the model left unset) and the
	// prompt says the project has no model roles.
	const fallback = await spawn("Fallback");
	assert.equal(fallback.model ?? null, null);
	h.respond([said("Still here.")]);
	assert.equal((await h.ask("Hello again.", context)).status, "done");
	assert.match(h.sections().get("project") ?? "", /No model roles are set in this project yet/);
	assert.doesNotMatch(h.sections().get("project") ?? "", /The project has model roles/);
	// resolve_role has no automatic role to share.
	h.respond([
		script(
			'try { await tools.apo__project_orchestrator__project__resolve_role({ name: "coding" }); return "found"; } catch (error) { return String(error); }',
		),
		said("None."),
	]);
	assert.equal((await h.ask("Which coding role?", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /no model role "coding"/);
	assert.match(h.results().at(-1)?.text ?? "", /none yet/);
	assert.deepEqual(h.errors, []);
});

it("reads changed inventory fresh for spawn, update and resolve_role instead of the stale prompt cache", async () => {
	project = await makeProject();
	await h.held(
		project as never,
		({ ref }) => (ref as { piRolesState?: { value: string } }).piRolesState?.value === "ready",
		context,
	);
	// Warm the prompt cache with the automatic suggested roles.
	h.respond([said("Ready.")]);
	assert.equal((await h.ask("Hello.", context)).status, "done");
	assert.match(h.sections().get("project") ?? "", /coding\/high — .* — default/);
	// Spawn one thread by an explicit role while the suggested models are offered.
	const reader = await spawn("Reader", ', model: "research"');
	assert.deepEqual(reader.model, { ...expected["gpt-5.6-luna"], thinking: "medium" });
	// Hidden now: remove the suggested provider and wait for the offered rows to drop it.
	const store = await thingsStore(t.host, context);
	await store.remove({ workspace: h.workspace, thing: provider as never } as never, context);
	const deadline = Date.now() + 5_000;
	for (;;) {
		const held = await t.host.get(SessionModels, { workspace: h.workspace, agents: "own" }, context);
		await until(held.complete, (now) => now === true, within("the offered models", context));
		const present = held.list === undefined ? [] : await held.list({}, context);
		if (!present.some((row) => row.models.some((info) => info.model === "deepseek-v4.1-flash"))) break;
		if (Date.now() > deadline) throw new Error("the suggested provider never left the offered models");
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	// A spawn without a model no longer sees automatic roles: no stale coding model is used.
	const afterChange = await spawn("After change");
	assert.equal(afterChange.model ?? null, null);
	// An update naming an automatic role is refused against the fresh roles, not the stale cache.
	h.respond([
		script(
			'try { await tools.pi__subagents__tools__update({ name: "Reader", model: "research" }); return "ran"; } catch (error) { return String(error); }',
		),
		said("Blocked."),
	]);
	assert.equal((await h.ask("Move Reader.", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /no model role "research"/);
	// resolve_role reads the fresh roles too: no automatic coding role remains.
	h.respond([
		script(
			'try { await tools.apo__project_orchestrator__project__resolve_role({ name: "coding" }); return "found"; } catch (error) { return String(error); }',
		),
		said("None."),
	]);
	assert.equal((await h.ask("Which coding role?", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /no model role "coding"/);
	// The fresh snapshot also refreshed the prompt cache: no suggested roles are listed now.
	h.respond([said("Still here.")]);
	assert.equal((await h.ask("Hello again.", context)).status, "done");
	assert.match(h.sections().get("project") ?? "", /No model roles are set in this project yet/);
	assert.deepEqual(h.errors, []);
});

it("treats an unreadable offered-model inventory as unknown, never stale cache, and keeps manual roles stable", async () => {
	project = await makeProject();
	await h.held(
		project as never,
		({ ref }) => (ref as { piRolesState?: { value: string } }).piRolesState?.value === "ready",
		context,
	);
	// Warm the prompt cache with the automatic suggested roles.
	h.respond([said("Ready.")]);
	assert.equal((await h.ask("Hello.", context)).status, "done");
	assert.match(h.sections().get("project") ?? "", /coding\/high — .* — default/);
	process.env.PROJECT_ORCHESTRATOR_MODELS_FAIL = "1";
	try {
		// With the inventory unreadable (unknown), automatic roles cannot be derived: a spawn without a model does
		// not use the stale coding role from the prompt cache, and resolve_role no longer finds it.
		const unknown = await spawn("Unknown");
		assert.equal(unknown.model ?? null, null);
		h.respond([
			script(
				'try { await tools.apo__project_orchestrator__project__resolve_role({ name: "coding" }); return "found"; } catch (error) { return String(error); }',
			),
			said("None."),
		]);
		assert.equal((await h.ask("Which coding role?", context)).status, "done");
		assert.match(h.results().at(-1)?.text ?? "", /no model role "coding"/);
		// A project's own manual roles stay stable: unknown inventory passes their configured model through.
		const manualModel: ModelRole = {
			name: "manual",
			description: "A manual role",
			model: { ...expected["deepseek-v4.1-flash"], thinking: "high" },
			default: true,
		};
		await editProject(project, (edit, ctx) =>
			(edit.setRoles as (args: unknown, c: unknown) => Promise<null>)({ roles: [manualModel] }, ctx),
		);
		await h.held(
			project as never,
			({ ref }) =>
				(ref as { rolesSource?: { value: string } }).rolesSource?.value === "project" &&
				((ref as { effectiveRoles?: { value: readonly ModelRole[] } }).effectiveRoles?.value ?? []).some(
					(role) => role.name === "manual",
				),
			context,
		);
		const manual = await spawn("Manual");
		assert.deepEqual(manual.model, { ...expected["deepseek-v4.1-flash"], thinking: "high" });
		const receipts = await projectValue<Readonly<Record<string, Receipt>>>(
			project,
			"receipts",
			(all) => all[manual.conversation]?.route?.role === "manual",
		);
		assert.equal(receipts[manual.conversation]?.route?.inventory, "unknown");
		assert.deepEqual(receipts[manual.conversation]?.route?.chosen, {
			...expected["deepseek-v4.1-flash"],
			thinking: "high",
		});
		// An update naming the manual role resolves the same configured model while inventory is unknown.
		await run('return await tools.pi__subagents__tools__update({ name: "Manual", model: "manual" });');
		assert.deepEqual(lastOutput<Spawned>().model, {
			...expected["deepseek-v4.1-flash"],
			thinking: "high",
		});
		// resolve_role reports the stable manual profile: as configured, offered under unknown inventory.
		h.respond([
			script('return await tools.apo__project_orchestrator__project__resolve_role({ name: "manual" });'),
			said("Read."),
		]);
		assert.equal((await h.ask("What is manual?", context)).status, "done");
		const profile = lastOutput<{
			readonly role: string;
			readonly offered: boolean;
			readonly model: unknown;
		}>();
		assert.equal(profile.role, "manual");
		assert.equal(profile.offered, true);
		assert.deepEqual(profile.model, { ...expected["deepseek-v4.1-flash"], thinking: "high" });
	} finally {
		delete process.env.PROJECT_ORCHESTRATOR_MODELS_FAIL;
	}
	assert.deepEqual(h.errors, []);
});

it("starts a new project with classifier routing on when Pi's general default is on, classifies without the project toggle, and lets the project turn it off", async () => {
	await setPiSettings(async (settings, ctx) => {
		await settings.setClassifierRouting!({ classifierRouting: true }, ctx);
	});
	project = await makeProject();
	await h.held(
		project as never,
		({ ref }) =>
			(ref as { piRolesState?: { value: string } }).piRolesState?.value === "ready" &&
			(ref as { classifierRouting?: { value: boolean } }).classifierRouting?.value === true,
		context,
	);
	assert.equal(await projectValue<boolean>(project, "classifierRouting", (now) => now === true), true);
	// The worker classifies a spawn without a model with the configured Decision stand-in (review), using the automatic
	// suggested roles, without touching the project's own toggle.
	const classified = await spawn("Reviewer");
	assert.deepEqual(classified.model, { ...expected["deepseek-v4-pro"], thinking: "high" });
	// Turning the project's own switch off makes the next spawn use the default role without classification.
	await editProject(project, (edit, ctx) =>
		(edit.setClassifierRouting as (args: unknown, c: unknown) => Promise<null>)({ classifierRouting: false }, ctx),
	);
	await h.held(
		project as never,
		({ ref }) => (ref as { classifierRouting?: { value: boolean } }).classifierRouting?.value === false,
		context,
	);
	const coded = await spawn("Coder");
	assert.deepEqual(coded.model, { ...expected["deepseek-v4.1-flash"], thinking: "high" });
	assert.deepEqual(h.errors, []);
});
