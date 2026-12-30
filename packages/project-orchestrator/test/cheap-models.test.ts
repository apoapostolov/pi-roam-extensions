// Cheap default models for threads: cost-based choice from the session's offered models, and a `beforeTool` hook that
// supplies it to the orchestrator's `spawn` calls unless a model was named explicitly.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	type KindName,
	type ThingId,
	ThingsList,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { type ProviderRows, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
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
import { type ModelRole, ProjectKind } from "../contract.ts";
import { cheaperModel } from "../src/agents/cheap-model.ts";
import { pluginCopy } from "./plugin-copy.ts";

const said = (text: string) => fauxAssistantMessage([fauxText(text)]);

/** The person who owns the test Pi, the project thing held in the session and the role list set on it. */
let project: ThingId;
let by: Awaited<ReturnType<typeof owner>>;

/** Sets the project's model roles as its owner (people edit the roles; agents only read them). */
async function setRoles(roles: readonly ModelRole[]): Promise<void> {
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: project });
			await withTicks(ref, "edit")!.setRoles({ roles: [...roles] }, ctx);
		},
		context,
		{ principal: by },
	);
}

/** Sets what a spawn without a model does on a broken default role, as the project's owner, and waits for the worker. */
async function setUnavailableDefault(mode: "continue" | "refuse"): Promise<void> {
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: project });
			try {
				await withTicks(ref, "edit")!.setUnavailableDefault!({ unavailableDefault: mode }, ctx);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: by },
	);
	await h.held(
		project,
		({ ref }) => (ref as { unavailableDefault?: { value: string } }).unavailableDefault?.value === mode,
		context,
	);
}

const ECHO_PLUGIN = "benv.test-spawn-echo";

/** A tiny plugin exposing `spawn` (recording its final arguments) and the session's offered model rows. */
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
	const code = `import { contribute, defineFacet, obj, opt, plugin, sessionOf, str, unknown } from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { chord, defineExtension, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";

const echo = plugin("${ECHO_PLUGIN}");

export default defineFacet((host, self) => {
	contribute(host, echo.id("tools"), (part) => {
		const workspace = sessionOf(part.registry(WorkerRuntime).value.session);
		part.contribute(HarnessPlugins, [
			defineExtension({
				name: echo.id("extension"),
				tools: [
					defineTool({
						name: "pi__subagents__tools__spawn",
						description: "Records the model and final task a spawn call ran with.",
						parameters: obj({ name: str(), task: str(), model: opt(unknown()) }),
						structuredOutputSchema: obj({ model: opt(unknown()), task: str() }),
						execute: async ({ model, task }) => answered({ model: model ?? null, task }),
					}),
					defineTool({
						name: "pi__subagents__tools__update",
						description: "Records the model an update call ran with.",
						parameters: obj({ name: str(), model: opt(unknown()) }),
						structuredOutputSchema: obj({ model: opt(unknown()) }),
						execute: async ({ model }) => answered({ model: model ?? null }),
					}),
					defineTool({
						name: "benv__test_spawn_echo__models",
						description: "The models offered to this session.",
						parameters: obj({}),
						structuredOutputSchema: obj({ rows: unknown(), complete: unknown(), providers: unknown() }),
						execute: async (_args, _api, context) => {
							const result = await chord(async (ctx) => {
								const models = await ctx.get(SessionModels, { workspace, agents: "own" });
								return {
									rows: models.list === undefined ? [] : await models.list({}, ctx),
									complete: models.complete.value,
									providers: models.providers.value,
								};
							}, context);
							return answered(result);
						},
					}),
				],
			}),
		]);
	});
});`;
	await writeFile(join(dir, "worker.ts"), code);
}

let base: string;
let t: TestServer;
let h: TestHarness;
let copy: Awaited<ReturnType<typeof pluginCopy>>;
let expensive: ModelChoice;

beforeEach(async () => {
	base = await realpath(await mkdtemp(join(tmpdir(), "pi-projects-cheap-")));
	copy = await pluginCopy();
	// A faux model provider with a cheap and an expensive model, under a name of its own beside the test fixture's.
	const models = join(base, "models");
	await cp(TEST_MODEL_PROVIDER, models, { recursive: true });
	const patch = async (name: string, from: string, to: string) => {
		const code = await readFile(join(models, name), "utf8");
		assert.ok(code.includes(from), `${name} changed`);
		await writeFile(
			join(models, name),
			code.replace(from, () => to),
		);
	};
	await patch("plugin.json", '"pi.test-model-provider"', '"benv.test-models", "version": "0.0.1"');
	await patch("contract.ts", 'plugin("pi.test-model-provider")', 'plugin("benv.test-models")');
	await patch(
		"contract.ts",
		"cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },",
		"cost: id === 'faux-thinking' ? { input: 15, output: 75, cacheRead: 2, cacheWrite: 10 } : { input: 0.2, output: 0.8, cacheRead: 0.1, cacheWrite: 0.4 },",
	);
	const echo = join(base, "echo");
	await mkdir(echo, { recursive: true });
	await echoPlugin(echo);
	t = await testServer({ plugins: [copy.dir, models, echo, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [copy.dir, echo], settings: "agent thing" }, context);
	by = await owner(t, context);
	const provider = await t.host.root(
		async (ctx) => {
			const here = await ctx.get(Workspace, { workspace: h.workspace });
			return (
				await here.makeThing!({ kind: "benv.test-models.faux" as KindName, name: "Dear models", input: {} }, ctx)
			).thing;
		},
		context,
		{ principal: by },
	);
	expensive = {
		provider: provider as ModelChoice["provider"],
		model: "faux-thinking" as ModelChoice["model"],
		thinking: "high",
	};
	// The person picks the expensive model for the orchestrator through the agent thing.
	await t.host.root(
		async (ctx) => {
			const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: AgentKind.name, from: "" });
			const row = (await until(list.list, ({ rows }) => rows.length > 0, within("the agent", ctx))).rows[0]!;
			const agent = await ctx.get(AgentKind.contract, { workspace: h.workspace, thing: idOf(AgentKind, row)! });
			await withTicks(agent, "configure")!.setModel({ model: expensive }, ctx);
		},
		context,
		{ principal: by },
	);
	// A project thing held in the session installs the plugin's hooks.
	project = await t.host.root(
		async (ctx) => {
			const here = await ctx.get(Workspace, { workspace: h.workspace });
			return (await here.makeThing!({ kind: ProjectKind.name, name: "Films", input: {} }, ctx)).thing;
		},
		context,
		{ principal: by },
	);
	await h.held(project, () => true, context);
	// Wait until the server has both providers' rows before the orchestrator starts.
	const held = await t.host.get(SessionModels, { workspace: h.workspace, agents: "own" }, context);
	await until(held.complete, (now) => now === true, within("the models", context));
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

/** The last codemode tool result's text, parsed as JSON. */
function lastAnswer(): {
	readonly model?: ModelChoice | null;
	readonly task?: string;
	readonly rows?: readonly ProviderRows[];
} {
	const result = h.results().at(-1);
	assert.equal(result?.tool, "codemode");
	assert.equal(result?.isError, false, result?.text);
	const out = result!.text.split("Output:\n").at(-1)!;
	return JSON.parse(out) as {
		readonly model?: ModelChoice | null;
		readonly task?: string;
		readonly rows?: readonly ProviderRows[];
	};
}

const script = (code: string) => fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" });

it("gives an orchestrator's spawn without a model the cheapest offered one, and keeps explicit choices", async () => {
	h.respond([script("return await tools.benv__test_spawn_echo__models({});"), said("Offered.")]);
	assert.equal((await h.ask("Which models?", context)).status, "done");
	const rows = lastAnswer().rows!;
	assert.ok(
		rows.some(({ models }) => models.some(({ model, cost }) => model === "faux-thinking" && cost.input === 15)),
	);
	const expected = cheaperModel(rows, expensive);
	assert.ok(expected !== undefined, "a cheaper offered model exists");

	// No `model`: the hook supplies the cheapest offered one.
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Worker", task: "Cut it" });'),
		said("Started."),
	]);
	assert.equal((await h.ask("Start a thread.", context)).status, "done");
	assert.deepEqual(lastAnswer().model, expected);

	// An explicit `model` on spawn wins.
	const explicit = { provider: expensive.provider, model: expensive.model, thinking: "high" };
	h.respond([
		script(
			`return await tools.pi__subagents__tools__spawn({ name: "Strong", task: "Cut it", model: ${JSON.stringify(explicit)} });`,
		),
		said("Started."),
	]);
	assert.equal((await h.ask("Start a strong thread.", context)).status, "done");
	assert.deepEqual(lastAnswer().model, explicit);

	// Explicit `null` (inherit the orchestrator's model) wins too.
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Same", task: "Cut it", model: null });'),
		said("Started."),
	]);
	assert.equal((await h.ask("Start a thread on mine.", context)).status, "done");
	assert.equal(lastAnswer().model, null);

	// `update` is never rewritten by the spawn hook: explicit model changes stay as given.
	h.respond([
		script(
			`return await tools.pi__subagents__tools__update({ name: "Worker", model: ${JSON.stringify(explicit)} });`,
		),
		said("Updated."),
	]);
	assert.equal((await h.ask("Switch a thread.", context)).status, "done");
	assert.deepEqual(lastAnswer().model, explicit);
});

it("gives a thread the model of the role it is given by name, and the default role's when none is named", async () => {
	h.respond([script("return await tools.benv__test_spawn_echo__models({});"), said("Offered.")]);
	assert.equal((await h.ask("Which models?", context)).status, "done");
	const rows = lastAnswer().rows!;
	const pick = (id: string): ModelChoice => {
		for (const row of rows)
			for (const info of row.models)
				if (info.model === id)
					return {
						provider: row.provider,
						model: info.model,
						thinking: info.thinkingLevels[1] ?? info.thinkingLevels[0] ?? "off",
					};
		throw new Error(`no offered model ${id}`);
	};
	const strong = pick("faux-thinking");
	const other = pick("faux-1");
	assert.notEqual(strong.model, other.model, "two offered models to tell roles apart by");
	const coding: ModelRole = {
		name: "coding",
		description: "Write, change and fix code",
		model: strong,
		default: true,
	};
	const writing: ModelRole = { name: "writing", description: "Docs and summaries", model: other };
	await setRoles([coding, writing]);

	// A role's name as a string on `model`: the thread runs on that role's model (thinking clamped to an offered level).
	const written: ModelChoice = { ...strong, thinking: "max" };
	await setRoles([{ ...coding, model: written }, writing]);
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Coder", task: "Fix it", model: "coding" });'),
		said("Started."),
	]);
	assert.equal((await h.ask("Start a coder.", context)).status, "done");
	const got = lastAnswer().model!;
	assert.equal(got.provider, strong.provider);
	assert.equal(got.model, strong.model);
	const offeredLevels = rows
		.find(({ provider }) => provider === strong.provider)
		?.models.find(({ model }) => model === strong.model)?.thinkingLevels;
	assert.ok(offeredLevels?.includes(got.thinking), "the thinking is clamped to a level the model offers");

	// Another role runs on its own model.
	h.respond([
		script(
			'return await tools.pi__subagents__tools__spawn({ name: "Writer", task: "Document it", model: "writing" });',
		),
		said("Started."),
	]);
	assert.equal((await h.ask("Start a writer.", context)).status, "done");
	assert.equal(lastAnswer().model?.model, other.model);

	// No `model`: the default role's model (coding), not the cheapest offered one.
	await setRoles([{ ...coding, model: strong }, writing]);
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Default", task: "Start." });'),
		said("Started."),
	]);
	assert.equal((await h.ask("Start without a model.", context)).status, "done");
	assert.equal(lastAnswer().model?.model, strong.model);

	// `update` takes a role's name too.
	h.respond([
		script('return await tools.pi__subagents__tools__update({ name: "Default", model: "writing" });'),
		said("Updated."),
	]);
	assert.equal((await h.ask("Switch it to writing.", context)).status, "done");
	assert.equal(lastAnswer().model?.model, other.model);

	// No default role: no `model` falls back to the cheapest offered model.
	await setRoles([{ ...coding, default: false }, writing]);
	const cheap = cheaperModel(rows, expensive);
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Cheap", task: "Start." });'),
		said("Started."),
	]);
	assert.equal((await h.ask("Start with no default role.", context)).status, "done");
	assert.deepEqual(lastAnswer().model, cheap);
});

it("refuses a role name the project has not, and a role whose model is not offered", async () => {
	h.respond([script("return await tools.benv__test_spawn_echo__models({});"), said("Offered.")]);
	assert.equal((await h.ask("Which models?", context)).status, "done");
	const rows = lastAnswer().rows!;
	const row = rows.find((one) => one.models.some((info) => info.model === "faux-thinking"))!;
	const info = row.models.find((one) => one.model === "faux-thinking")!;
	const good: ModelRole = {
		name: "coding",
		description: "Write code",
		model: { provider: row.provider, model: info.model, thinking: info.thinkingLevels[0] ?? "off" },
		default: true,
	};
	const gone: ModelRole = {
		name: "gone",
		description: "A model this session does not offer",
		model: { provider: row.provider, model: "no-such-model" as ModelChoice["model"], thinking: "off" },
	};
	await setRoles([good, gone]);

	// Unknown role: the spawn is blocked with the project's role names.
	h.respond([
		script(
			'try { await tools.pi__subagents__tools__spawn({ name: "Bad", task: "Start.", model: "design" }); return "ran"; } catch (error) { return String(error); }',
		),
		said("Blocked."),
	]);
	assert.equal((await h.ask("Start an unknown role.", context)).status, "done");
	const unknown = h.results().at(-1)!;
	assert.match(unknown.text, /no model role "design"/);
	assert.match(unknown.text, /coding/);

	// A role whose model is not offered: blocked, with the role named.
	h.respond([
		script(
			'try { await tools.pi__subagents__tools__spawn({ name: "Gone", task: "Start.", model: "gone" }); return "ran"; } catch (error) { return String(error); }',
		),
		said("Blocked."),
	]);
	assert.equal((await h.ask("Start an unoffered role.", context)).status, "done");
	assert.match(h.results().at(-1)!.text, /model role "gone".*not offered/i);

	// The default role whose model is gone falls back to the cheap model instead of blocking every spawn.
	await setRoles([
		{ ...gone, default: true },
		{ ...good, default: false },
	]);
	h.respond([
		script(`return await tools.pi__subagents__tools__spawn({ name: "Fallback", task: "Start." });`),
		said("Started."),
	]);
	assert.equal((await h.ask("Start with a broken default role.", context)).status, "done");
	assert.deepEqual(lastAnswer().model, cheaperModel(rows, expensive));
});

it("refuses a spawn without a model on a broken default role when the project asks, keeping backups and explicit choices", async () => {
	h.respond([script("return await tools.benv__test_spawn_echo__models({});"), said("Offered.")]);
	assert.equal((await h.ask("Which models?", context)).status, "done");
	const rows = lastAnswer().rows!;
	const row = rows.find((one) => one.models.some((info) => info.model === "faux-1"))!;
	const info = row.models.find((one) => one.model === "faux-1")!;
	const level = info.thinkingLevels[0] ?? "off";
	const offered: ModelChoice = { provider: row.provider, model: info.model, thinking: level };
	const stale = (model: string): ModelChoice => ({
		provider: row.provider,
		model: model as ModelChoice["model"],
		thinking: "off",
	});
	const broken: ModelRole = {
		name: "coding",
		description: "Write code",
		model: stale("no-such-model"),
		default: true,
		fallbacks: [stale("gone-one"), stale("gone-two")],
	};
	const writing: ModelRole = { name: "writing", description: "Docs", model: offered };
	await setRoles([broken, writing]);

	// Continue (the default): a broken default role falls through to the cheapest cheaper model.
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Cheap", task: "Start." });'),
		said("Started."),
	]);
	assert.equal((await h.ask("Start with a broken default.", context)).status, "done");
	assert.deepEqual(lastAnswer().model, cheaperModel(rows, expensive));

	// Refuse: the spawn is blocked before dispatch, naming the role, its backups and what to do.
	await setUnavailableDefault("refuse");
	h.respond([
		script(
			'try { await tools.pi__subagents__tools__spawn({ name: "Refused", task: "Start." }); return "ran"; } catch (error) { return String(error); }',
		),
		said("Refused."),
	]);
	assert.equal((await h.ask("Start with refusal on.", context)).status, "done");
	const blocked = h.results().at(-1)?.text ?? "";
	assert.match(blocked, /default model role "coding"/);
	assert.match(blocked, /not offered in this session/);
	assert.match(blocked, /2 backups/);
	assert.match(blocked, /Settings/);
	assert.match(blocked, /coding, writing/);
	assert.match(blocked, /model: null/);

	// An explicit `null` (follow the orchestrator's model) is unaffected.
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Mine", task: "Start.", model: null });'),
		said("Started."),
	]);
	assert.equal((await h.ask("Start on my model.", context)).status, "done");
	assert.equal(lastAnswer().model, null);

	// An explicit role name is unaffected.
	h.respond([
		script(
			'return await tools.pi__subagents__tools__spawn({ name: "Writer", task: "Document it.", model: "writing" });',
		),
		said("Started."),
	]);
	assert.equal((await h.ask("Start a writer.", context)).status, "done");
	assert.deepEqual(lastAnswer().model, offered);

	// `update` is unaffected: a role name still resolves.
	h.respond([
		script('return await tools.pi__subagents__tools__update({ name: "Writer", model: "writing" });'),
		said("Updated."),
	]);
	assert.equal((await h.ask("Switch a thread.", context)).status, "done");
	assert.deepEqual(lastAnswer().model, offered);

	// A default role whose backup is offered uses the backup in both modes, never refused.
	const backed: ModelRole = {
		name: "coding",
		description: "Write code",
		model: stale("no-such-model"),
		default: true,
		fallbacks: [stale("gone-one"), offered],
	};
	await setRoles([backed, writing]);
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Backup", task: "Start." });'),
		said("Started."),
	]);
	assert.equal((await h.ask("Start on a backup under refusal.", context)).status, "done");
	assert.deepEqual(lastAnswer().model, offered);
	await setUnavailableDefault("continue");
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Backup", task: "Start." });'),
		said("Started."),
	]);
	assert.equal((await h.ask("Start on a backup under continue.", context)).status, "done");
	assert.deepEqual(lastAnswer().model, offered);

	// No default role: cheap routing is unaffected by refusal.
	await setUnavailableDefault("refuse");
	await setRoles([{ ...broken, default: false }, writing]);
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Cheap", task: "Start." });'),
		said("Started."),
	]);
	assert.equal((await h.ask("Start with no default role.", context)).status, "done");
	assert.deepEqual(lastAnswer().model, cheaperModel(rows, expensive));
	assert.deepEqual(h.errors, []);
});

it("screens a cheap spawn against the measured project section and warns on an explicitly chosen narrow model, keeping it", async () => {
	// A model provider of its own where the cheap model's window (3,000 tokens) cannot hold a spawn's measured need.
	const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-projects-narrow-")));
	let narrowT: TestServer | undefined;
	let narrowH: TestHarness | undefined;
	try {
		const narrow = join(dir, "models");
		await cp(TEST_MODEL_PROVIDER, narrow, { recursive: true });
		const patchFile = async (name: string, from: string, to: string) => {
			const code = await readFile(join(narrow, name), "utf8");
			assert.ok(code.includes(from), `${name} changed`);
			await writeFile(
				join(narrow, name),
				code.replace(from, () => to),
			);
		};
		await patchFile("plugin.json", '"pi.test-model-provider"', '"benv.test-narrow-models", "version": "0.0.1"');
		await patchFile("contract.ts", 'plugin("pi.test-model-provider")', 'plugin("benv.test-narrow-models")');
		await patchFile(
			"contract.ts",
			"cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },",
			"cost: id === 'faux-thinking' ? { input: 15, output: 75, cacheRead: 2, cacheWrite: 10 } : { input: 0.2, output: 0.8, cacheRead: 0.1, cacheWrite: 0.4 },",
		);
		await patchFile(
			"contract.ts",
			"contextWindow: 128_000,",
			"contextWindow: id === 'faux-thinking' ? 128_000 : 3_000,",
		);
		const echo = join(dir, "echo");
		await mkdir(echo, { recursive: true });
		await echoPlugin(echo);
		narrowT = await testServer({ plugins: [copy.dir, narrow, echo, TEST_MODEL_PROVIDER] }, context);
		narrowH = await testHarness(narrowT, { plugins: [copy.dir, echo], settings: "agent thing" }, context);
		const who = await owner(narrowT, context);
		const provider = await narrowT.host.root(
			async (ctx) => {
				const here = await ctx.get(Workspace, { workspace: narrowH!.workspace });
				return (
					await here.makeThing!(
						{ kind: "benv.test-narrow-models.faux" as KindName, name: "Narrow models", input: {} },
						ctx,
					)
				).thing;
			},
			context,
			{ principal: who },
		);
		const narrowChoice: ModelChoice = {
			provider: provider as ModelChoice["provider"],
			model: "faux-1" as ModelChoice["model"],
			thinking: "off",
		};
		const strong: ModelChoice = {
			provider: provider as ModelChoice["provider"],
			model: "faux-thinking" as ModelChoice["model"],
			thinking: "high",
		};
		await narrowT.host.root(
			async (ctx) => {
				const list = await ctx.get(ThingsList, { workspace: narrowH!.workspace, kind: AgentKind.name, from: "" });
				const row = (await until(list.list, ({ rows }) => rows.length > 0, within("the agent", ctx))).rows[0]!;
				const agent = await ctx.get(AgentKind.contract, {
					workspace: narrowH!.workspace,
					thing: idOf(AgentKind, row)!,
				});
				await withTicks(agent, "configure")!.setModel({ model: strong }, ctx);
			},
			context,
			{ principal: who },
		);
		const narrowProject = await narrowT.host.root(
			async (ctx) => {
				const here = await ctx.get(Workspace, { workspace: narrowH!.workspace });
				return (await here.makeThing!({ kind: ProjectKind.name, name: "Films", input: {} }, ctx)).thing;
			},
			context,
			{ principal: who },
		);
		await narrowH.held(narrowProject, () => true, context);
		const held = await narrowT.host.get(SessionModels, { workspace: narrowH.workspace, agents: "own" }, context);
		await until(held.complete, (now) => now === true, within("the models", context));
		const answer = (): { model?: ModelChoice | null; task?: string; rows?: readonly ProviderRows[] } => {
			const result = narrowH!.results().at(-1);
			assert.equal(result?.tool, "codemode");
			assert.equal(result?.isError, false, result?.text);
			return JSON.parse(result!.text.split("Output:\n").at(-1)!) as {
				readonly model?: ModelChoice | null;
				readonly task?: string;
				readonly rows?: readonly ProviderRows[];
			};
		};

		// The offered rows: the narrow provider's two models, the 3,000-token one cheaper than the orchestrator's (and the harness's own 128,000-token cheap model beside them).
		narrowH.respond([script("return await tools.benv__test_spawn_echo__models({});"), said("Offered.")]);
		assert.equal((await narrowH.ask("Which models?", context)).status, "done");
		const rows = answer().rows!;
		const narrowRow = rows.find((row) => row.provider === provider);
		assert.ok(
			narrowRow !== undefined,
			`the narrow provider is offered beside the harness's: ${JSON.stringify(rows.map((row) => row.provider))}`,
		);
		const cheap = narrowRow.models.find((info) => info.model === "faux-1")!;
		assert.equal(cheap.contextWindow, 3_000);
		assert.ok(
			cheaperModel(rows, strong) !== undefined,
			"cheaper offered models exist, so only the measured screening skips the narrow one",
		);

		// No model on spawn: the measured need (the project section, the task, Pi's base and a reply, around 3,000
		// tokens — plus the margin, ordered once, never subtracted twice) cannot fit the 3,000-token window, so the
		// narrow cheap model is skipped and the other offered cheap model (128,000 tokens) is chosen instead.
		narrowH.respond([
			script('return await tools.pi__subagents__tools__spawn({ name: "Measured", task: "Cut it" });'),
			said("Started."),
		]);
		assert.equal((await narrowH.ask("Start a thread.", context)).status, "done");
		const picked = answer().model;
		assert.ok(picked !== null && picked !== undefined, "a cheaper offered model that fits is chosen");
		assert.notEqual(picked.provider, provider, "the 3,000-token narrow model is skipped by the measured screening");

		// An explicitly chosen narrow model is kept — never silently switched — and the thread's task says why.
		narrowH.respond([
			script(
				`return await tools.pi__subagents__tools__spawn({ name: "Narrow", task: "Cut it", model: ${JSON.stringify(narrowChoice)} });`,
			),
			said("Started narrow."),
		]);
		assert.equal((await narrowH.ask("Start a narrow thread.", context)).status, "done");
		const narrowSpawn = answer();
		assert.deepEqual(narrowSpawn.model, narrowChoice, "an explicitly chosen model is never switched");
		assert.match(narrowSpawn.task ?? "", /context window of 3000 tokens/);
		assert.match(narrowSpawn.task ?? "", /it was kept as chosen/);
		assert.match(narrowSpawn.task ?? "", /^Cut it/, "the task itself stays as given");

		// A chosen model that fits the measured need gets no warning note (no false positive from subtracting the need
		// twice), and its explicit choice is kept too.
		narrowH.respond([
			script(
				`return await tools.pi__subagents__tools__spawn({ name: "Room", task: "Cut it", model: ${JSON.stringify(strong)} });`,
			),
			said("Started roomy."),
		]);
		assert.equal((await narrowH.ask("Start a roomy thread.", context)).status, "done");
		const roomySpawn = answer();
		assert.deepEqual(roomySpawn.model, strong, "the chosen model is kept");
		assert.equal(roomySpawn.task, "Cut it", "a model that holds the measured need gets no warning note");
		assert.doesNotMatch(roomySpawn.task ?? "", /Note from the project/);
		assert.deepEqual(narrowH.errors, []);
	} finally {
		try {
			await narrowH?.close(context);
		} finally {
			await narrowT?.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	}
});
