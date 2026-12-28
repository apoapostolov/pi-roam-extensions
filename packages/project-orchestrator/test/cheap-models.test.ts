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
import { ProjectKind } from "../contract.ts";
import { cheaperModel } from "../src/agents/cheap-model.ts";
import { pluginCopy } from "./plugin-copy.ts";

const said = (text: string) => fauxAssistantMessage([fauxText(text)]);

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
						description: "Records the model a spawn call ran with.",
						parameters: obj({ name: str(), task: str(), model: opt(unknown()) }),
						structuredOutputSchema: obj({ model: opt(unknown()) }),
						execute: async ({ model }) => answered({ model: model ?? null }),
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
	const by = await owner(t, context);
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
	const project = await t.host.root(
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
function lastAnswer(): { readonly model?: ModelChoice | null; readonly rows?: readonly ProviderRows[] } {
	const result = h.results().at(-1);
	assert.equal(result?.tool, "codemode");
	assert.equal(result?.isError, false, result?.text);
	const out = result!.text.split("Output:\n").at(-1)!;
	return JSON.parse(out) as { readonly model?: ModelChoice | null; readonly rows?: readonly ProviderRows[] };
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
