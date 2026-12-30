// Classifier role routing on a real worker with the Decision plugin beside the project's: a person turns classification
// on for a project and the orchestrator's `spawn` without a model is classified into a configured role through the
// Decision API's `Classifiers` remote (its provider answered by a stand-in fetch); unsure, failed or timed-out
// classifications fall back to the default role, and explicit models are never classified.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { DecisionProviderKind, DecisionSettingsKind } from "@apoapostolov/pi-roam-decision/contract";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	type KindName,
	type ThingId,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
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
import { type ModelRole, ProjectKind } from "../contract.ts";
import { cheaperModel } from "../src/agents/cheap-model.ts";
import { CLASSIFY_COMPLEXITY_QUESTION, CLASSIFY_OTHER, CLASSIFY_QUESTION } from "../src/shared/roles.ts";
import { pluginCopy } from "./plugin-copy.ts";

const DECISION = fileURLToPath(new URL("../../decision/", import.meta.url));

const said = (text: string) => fauxAssistantMessage([fauxText(text)]);
const script = (code: string) => fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" });

/** The person who owns the test Pi, the project thing held in the session and the session's offered model rows. */
let project: ThingId;
let by: Awaited<ReturnType<typeof owner>>;
let rows: readonly ProviderRows[] = [];
let expensive: ModelChoice;
let pi: WorkspaceId;
let decisionSettings: ThingId;

// ── The classifier provider's stand-in: OpenAI's Decisions endpoint answered in the test process ───────────────────

const realFetch = globalThis.fetch;
/** Every request the Decision plugin sent to the provider, in order: its URL and JSON body. */
let sent: { readonly url: string; readonly body: Record<string, unknown> | undefined }[] = [];
/** How the provider answers next: its response body, or a hang until the request's deadline aborts it. */
let reply: (body: Record<string, unknown>) => Response = () => new Response("no reply", { status: 500 });
let hang = false;

async function standIn(input: string | URL | Request, init?: RequestInit): Promise<Response> {
	const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
	const body = init?.body === undefined ? undefined : (JSON.parse(String(init.body)) as Record<string, unknown>);
	sent.push({ url, body });
	if (url !== "https://api.openai.com/v1/decisions") return new Response("not found", { status: 404 });
	if (hang)
		return await new Promise<Response>((_, reject) => {
			const abort = () => reject(new Error("aborted"));
			if (init?.signal?.aborted) abort();
			else init?.signal?.addEventListener("abort", abort, { once: true });
		});
	return reply(body ?? {});
}

/** The provider answers the role and complexity questions with `choice` at `confidence` over `probabilities`. */
function answers(
	choice: string,
	confidence: number,
	probabilities: Record<string, number>,
	complexity: "minimal" | "standard" | "high" = "standard",
	complexityConfidence = 0.9,
	complexityProbabilities: Record<string, number> = { high: 0.05, standard: 0.05, minimal: 0.05, [complexity]: 0.9 },
): void {
	reply = () =>
		new Response(
			JSON.stringify({
				model: "gpt-6-luna",
				answers: [
					{
						name: CLASSIFY_QUESTION,
						type: "choice",
						choice,
						probabilities: Object.entries(probabilities).map(([value, probability]) => ({
							value,
							probability,
						})),
						confidence,
					},
					{
						name: CLASSIFY_COMPLEXITY_QUESTION,
						type: "choice",
						choice: complexity,
						probabilities: Object.entries(complexityProbabilities).map(([value, probability]) => ({
							value,
							probability,
						})),
						confidence: complexityConfidence,
					},
				],
			}),
			{ status: 200, headers: { "content-type": "application/json" } },
		);
}

// ── The worker fixture: the project plugin, the Decision plugin on the server, and an echo of spawn arguments ──────

const ECHO_PLUGIN = "benv.test-spawn-echo";

/** A tiny plugin exposing `spawn` and `update` (recording their final arguments) and the session's offered rows. */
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
						structuredOutputSchema: obj({ rows: unknown() }),
						execute: async (_args, _api, context) => {
							const result = await chord(async (ctx) => {
								const models = await ctx.get(SessionModels, { workspace, agents: "own" });
								return { rows: models.list === undefined ? [] : await models.list({}, ctx) };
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

beforeEach(async () => {
	sent = [];
	hang = false;
	reply = () => new Response("no reply", { status: 500 });
	rows = [];
	globalThis.fetch = standIn as typeof fetch;
	base = await realpath(await mkdtemp(join(tmpdir(), "pi-projects-classify-")));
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
	t = await testServer({ plugins: [copy.dir, models, echo, DECISION, TEST_MODEL_PROVIDER] }, context);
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
			const row = (await until(list.list, ({ rows: found }) => found.length > 0, within("the agent", ctx))).rows[0]!;
			const agent = await ctx.get(AgentKind.contract, { workspace: h.workspace, thing: idOf(AgentKind, row)! });
			await withTicks(agent, "configure")!.setModel({ model: expensive }, ctx);
		},
		context,
		{ principal: by },
	);
	// The Decision plugin: its vault, an OpenAI-preset provider with a key, and its classifier model selected.
	await t.host.root(async (ctx) => {
		const vault = (await ctx.get(OneThing, { kind: FileVaultKind.name })).thing;
		await until(vault, (id) => id !== "", within("the file vault", ctx));
	}, context);
	const store = await thingsStore(t.host, context);
	pi = store.pi;
	const seeded = (await store.placesIn(pi, context)).find((row) => row.kind === DecisionSettingsKind.name);
	assert.ok(seeded !== undefined, "the Decision API settings thing is seeded in Pi");
	decisionSettings = seeded.thing;
	const made = await t.host.root(
		async (ctx) => {
			const things = await ctx.get(Things, {});
			return await makeThing(
				things,
				DecisionProviderKind,
				{
					workspace: pi,
					name: "OpenAI",
					input: { name: "OpenAI", preset: "openai", baseUrl: "", accountId: "", key: "" },
					by: { kind: "person", person: by.person },
				},
				ctx,
			);
		},
		context,
		{ principal: by },
	);
	const decisionProvider = made.thing as unknown as ThingId;
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(DecisionProviderKind.contract, { workspace: pi, thing: decisionProvider });
			try {
				await ref.setKey!({ key: "oa-test-key-1234" }, ctx);
				await until(ref.keySet!, (on) => on === true, within("the key saved", ctx));
			} finally {
				ref.release();
			}
			const settings = await ctx.get(DecisionSettingsKind.contract, { workspace: pi, thing: decisionSettings });
			try {
				await settings.select!({ provider: String(decisionProvider), model: "gpt-6-luna" }, ctx);
			} finally {
				settings.release();
			}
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
		try {
			await t?.close(context);
		} finally {
			globalThis.fetch = realFetch;
			await copy?.remove();
			await rm(base, { recursive: true, force: true });
		}
	}
});

/** The last codemode tool result's text, parsed as JSON. */
function lastAnswer(): { readonly model?: ModelChoice | null } {
	const result = h.results().at(-1);
	assert.equal(result?.tool, "codemode");
	assert.equal(result?.isError, false, result?.text);
	const out = result!.text.split("Output:\n").at(-1)!;
	return JSON.parse(out) as { readonly model?: ModelChoice | null };
}

/** The session's offered model rows, asked through the echo plugin once. */
async function offered(): Promise<readonly ProviderRows[]> {
	h.respond([script("return await tools.benv__test_spawn_echo__models({});"), said("Offered.")]);
	assert.equal((await h.ask("Which models?", context)).status, "done");
	const out = JSON.parse(h.results().at(-1)!.text.split("Output:\n").at(-1)!) as {
		readonly rows: readonly ProviderRows[];
	};
	return out.rows;
}

/** One offered model as a role's model, at an offered thinking level so the hook's clamp leaves it as it is. */
function pick(id: string): ModelChoice {
	for (const row of rows)
		for (const info of row.models)
			if (info.model === id)
				return {
					provider: row.provider,
					model: info.model,
					thinking: info.thinkingLevels[1] ?? info.thinkingLevels[0] ?? "off",
				};
	throw new Error(`no offered model ${id}`);
}

/** Sets the project's model roles as its owner. */
async function setRoles(roles: readonly ModelRole[]): Promise<void> {
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: project });
			try {
				await withTicks(ref, "edit")!.setRoles({ roles: [...roles] }, ctx);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: by },
	);
	await h.held(
		project,
		({ ref }) => {
			const held = (ref as { roles?: { value: readonly ModelRole[] } }).roles?.value ?? [];
			return held.length === roles.length && held.every((one, at) => one.name === roles[at]?.name);
		},
		context,
	);
}

/** Turns classifier routing on or off for the project as its owner. */
async function setClassify(on: boolean): Promise<void> {
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: project });
			try {
				await withTicks(ref, "edit")!.setClassifierRouting!({ classifierRouting: on }, ctx);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: by },
	);
	await h.held(
		project,
		({ ref }) => (ref as { classifierRouting?: { value: boolean } }).classifierRouting?.value === on,
		context,
	);
}

/** Turns refusal of spawns on a broken default role on or off for the project as its owner. */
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

/** Starts one thread without a model, ending the orchestrator's turn. */
async function spawnWithoutModel(name: string, task: string): Promise<ModelChoice | null> {
	h.respond([
		script(
			`return await tools.pi__subagents__tools__spawn({ name: ${JSON.stringify(name)}, task: ${JSON.stringify(task)} });`,
		),
		said("Started."),
	]);
	assert.equal((await h.ask(`Start ${name}.`, context)).status, "done");
	return lastAnswer().model ?? null;
}

it("classifies a spawn without a model into a role only when a person turns it on, and keeps explicit models", async () => {
	rows = await offered();
	const strong = pick("faux-thinking");
	const other = pick("faux-1");
	assert.notEqual(strong.model, other.model, "two offered models to tell roles apart by");
	const coding: ModelRole = {
		name: "coding",
		description: "Write, change and fix code",
		model: strong,
		default: true,
	};
	const research: ModelRole = { name: "research", description: "Read code and docs, investigate", model: other };
	await setRoles([coding, research]);

	// Off by default: the default role's model, no classifier call.
	assert.deepEqual(await spawnWithoutModel("Coder", "Write the exporter."), strong);
	assert.equal(sent.length, 0, "nothing is classified while the setting is off");

	await setClassify(true);
	answers("research", 0.86, { coding: 0.08, research: 0.86, other: 0.06 });
	assert.deepEqual(
		await spawnWithoutModel("Reader", "Read the docs and report what the API does."),
		other,
		"the classified role's model is used",
	);
	assert.equal(sent.length, 1);
	const call = sent[0]!;
	assert.equal(call.url, "https://api.openai.com/v1/decisions");
	const state = JSON.stringify((call.body as { input?: unknown }).input);
	assert.match(state, /Read the docs and report what the API does\./, "the task is the state");
	assert.match(state, /Reader/, "the thread's name is the state");
	assert.match(state, /Films|goal/i, "the project's goal is beside it");
	const questions = call.body?.questions as readonly { name: string; choices?: readonly { value: string }[] }[];
	assert.equal(questions[0]?.name, CLASSIFY_QUESTION);
	assert.deepEqual(
		questions[0]?.choices?.map(({ value }) => value),
		["coding", "research", CLASSIFY_OTHER],
	);
	assert.match(h.sections().get("project") ?? "", /A classifier also picks a role/);

	// A raw model object is refused while the project has roles — and is never classified.
	const explicit = { ...strong };
	h.respond([
		script(
			`try { await tools.pi__subagents__tools__spawn({ name: "Strong", task: "Write the exporter.", model: ${JSON.stringify(explicit)} }); return "ran"; } catch (error) { return String(error); }`,
		),
		said("Refused."),
	]);
	assert.equal((await h.ask("Start a strong one.", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /gives threads their models by role/);
	assert.equal(sent.length, 1, "a raw model object is not classified");

	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Same", task: "Start.", model: null });'),
		said("Started."),
	]);
	assert.equal((await h.ask("Start one on my model.", context)).status, "done");
	assert.equal(lastAnswer().model, null);
	assert.equal(sent.length, 1, "an explicit null is not classified");

	h.respond([
		script(
			'return await tools.pi__subagents__tools__spawn({ name: "Writer", task: "Document it.", model: "coding" });',
		),
		said("Started."),
	]);
	assert.equal((await h.ask("Start a coder by name.", context)).status, "done");
	assert.deepEqual(lastAnswer().model, strong);
	assert.equal(sent.length, 1, "a role name is resolved, not classified");

	h.respond([
		script('return await tools.pi__subagents__tools__update({ name: "Reader", model: "coding" });'),
		said("Updated."),
	]);
	assert.equal((await h.ask("Switch it to coding.", context)).status, "done");
	assert.deepEqual(lastAnswer().model, strong);
	assert.equal(sent.length, 1, "an update is never classified");
	assert.deepEqual(h.errors, []);
});

it("refuses a spawn on a broken default role under refusal unless the classifier picks an offered role", async () => {
	rows = await offered();
	const other = pick("faux-1");
	const row = rows.find((one) => one.models.some((info) => info.model === "faux-1"))!;
	const stale = (model: string): ModelChoice => ({
		provider: row.provider,
		model: model as ModelChoice["model"],
		thinking: "off",
	});
	const broken: ModelRole = {
		name: "coding",
		description: "Write, change and fix code",
		model: stale("no-such-model"),
		default: true,
		fallbacks: [stale("gone-too")],
	};
	const research: ModelRole = { name: "research", description: "Read code and docs, investigate", model: other };
	const ghost: ModelRole = {
		name: "ghost",
		description: "A role whose model this session does not offer",
		model: stale("no-such-model-2"),
	};
	await setRoles([broken, research, ghost]);
	await setClassify(true);
	await setUnavailableDefault("refuse");

	// A confident classifier pick whose model is offered still wins before the default role is consulted.
	answers("research", 0.9, { research: 0.86, coding: 0.08, ghost: 0.03, other: 0.03 });
	assert.deepEqual(await spawnWithoutModel("Reader", "Read the docs."), other);

	// `other` (no role override) falls to the broken default role and is blocked, naming the role and its backups.
	answers(CLASSIFY_OTHER, 0.9, { other: 0.86, research: 0.08, coding: 0.03, ghost: 0.03 });
	h.respond([
		script(
			'try { await tools.pi__subagents__tools__spawn({ name: "Chat", task: "Say hello." }); return "started"; } catch (error) { return String(error); }',
		),
		said("Blocked."),
	]);
	assert.equal((await h.ask("Chat.", context)).status, "done");
	const missed = h.results().at(-1)?.text ?? "";
	assert.match(missed, /default model role "coding"/);
	assert.match(missed, /not offered in this session/);
	assert.match(missed, /1 backup/);
	assert.match(missed, /Settings/);
	assert.match(missed, /model: null/);

	// A classifier pick whose own model is unoffered falls to the default role and is blocked the same way.
	answers("ghost", 0.9, { ghost: 0.86, research: 0.08, coding: 0.03, other: 0.03 });
	h.respond([
		script(
			'try { await tools.pi__subagents__tools__spawn({ name: "Ghost", task: "Do something odd." }); return "started"; } catch (error) { return String(error); }',
		),
		said("Blocked."),
	]);
	assert.equal((await h.ask("Try a ghost.", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /default model role "coding"/);

	// The same miss under continue (the default) still falls through to the cheapest offered model.
	await setUnavailableDefault("continue");
	assert.deepEqual(
		await spawnWithoutModel("Chat", "Say hello."),
		cheaperModel(rows, expensive),
		"a broken default with refusal off still uses the default then cheap path",
	);
	assert.deepEqual(h.errors, []);
});

it("falls back to the default role when the classification is unsure, unoffered or fails, and never blocks", async () => {
	rows = await offered();
	const strong = pick("faux-thinking");
	const other = pick("faux-1");
	const row = rows.find((one) => one.models.some((info) => info.model === "faux-1"))!;
	const coding: ModelRole = {
		name: "coding",
		description: "Write, change and fix code",
		model: strong,
		default: true,
	};
	const research: ModelRole = { name: "research", description: "Read code and docs, investigate", model: other };
	const ghost: ModelRole = {
		name: "ghost",
		description: "A role whose model this session does not offer",
		model: { provider: row.provider, model: "no-such-model" as ModelChoice["model"], thinking: "off" },
	};
	const backup: ModelRole = {
		name: "backup",
		description: "A role whose own model is gone but whose backup is offered",
		model: { provider: row.provider, model: "no-such-model" as ModelChoice["model"], thinking: "off" },
		fallbacks: [other],
	};
	await setRoles([coding, research, ghost, backup]);
	await setClassify(true);

	// Low confidence.
	answers("research", 0.4, { research: 0.5, coding: 0.4, ghost: 0.05, other: 0.05 });
	assert.deepEqual(await spawnWithoutModel("Read", "Read the docs."), strong, "low confidence: the default role");

	// Confident in the right answer but barely ahead of the next one.
	answers("research", 0.9, { research: 0.46, coding: 0.44, ghost: 0.05, other: 0.05 });
	assert.deepEqual(await spawnWithoutModel("Read", "Read the docs."), strong, "a small lead: the default role");

	// The classifier picks `other`: no role override.
	answers(CLASSIFY_OTHER, 0.9, { other: 0.86, research: 0.08, coding: 0.04, ghost: 0.02 });
	assert.deepEqual(await spawnWithoutModel("Chat", "Say hello."), strong, "other: the default role");

	// The classifier picks a configured role whose model this session does not offer: fall back, don't block.
	answers("ghost", 0.9, { ghost: 0.86, research: 0.08, coding: 0.04, other: 0.02 });
	assert.deepEqual(await spawnWithoutModel("Ghost", "Do something odd."), strong, "an unoffered role: the default");

	// The classifier picks a role whose own model is gone but whose backup is offered: the backup runs it.
	answers("backup", 0.9, { backup: 0.86, research: 0.08, coding: 0.04, ghost: 0.01, other: 0.01 });
	assert.deepEqual(await spawnWithoutModel("Backup", "Do something else."), other, "a role's offered backup");

	// The provider fails: a 500 is retried once and fails as a result; the spawn goes on with the default role.
	reply = () => new Response("provider exploded", { status: 500 });
	assert.deepEqual(await spawnWithoutModel("Read", "Read the docs."), strong, "a provider error: the default role");

	// The provider does not answer within the call's short timeout: the spawn goes on with the default role.
	hang = true;
	const startedAt = Date.now();
	assert.deepEqual(await spawnWithoutModel("Read", "Read the docs."), strong, "a timeout: the default role");
	const waited = Date.now() - startedAt;
	assert.ok(waited >= 1_500 && waited < 8_000, `the classifier's 2 s timeout bounded the spawn (waited ${waited} ms)`);
	hang = false;

	// No classifier model selected (or its provider has no key): Decision API refuses before any request.
	await t.host.root(
		async (ctx) => {
			const settings = await ctx.get(DecisionSettingsKind.contract, { workspace: pi, thing: decisionSettings });
			try {
				await settings.clearSelection!({}, ctx);
			} finally {
				settings.release();
			}
		},
		context,
		{ principal: by },
	);
	const before = sent.length;
	assert.deepEqual(await spawnWithoutModel("Read", "Read the docs."), strong, "nothing selected: the default role");
	assert.equal(sent.length, before, "nothing was sent to a provider without a selected model");
	assert.deepEqual(h.errors, []);
});

it("routes a classified spawn to its complexity level, applies role floors and falls back to standard when complexity is unsure", async () => {
	rows = await offered();
	const strong = pick("faux-thinking");
	const other = pick("faux-1");
	const codingHigh: ModelRole = {
		name: "coding",
		description: "Deep code",
		model: strong,
		level: "high",
		default: true,
	};
	const codingStandard: ModelRole = {
		name: "coding",
		description: "Usual code",
		model: other,
		level: "standard",
	};
	const reviewStandard: ModelRole = {
		name: "review",
		description: "Check work",
		model: strong,
		level: "standard",
	};
	const reviewMinimal: ModelRole = {
		name: "review",
		description: "Small check",
		model: other,
		level: "minimal",
	};
	await setRoles([codingHigh, codingStandard, reviewStandard, reviewMinimal]);
	await setClassify(true);

	// Confident role and complexity: high runs the high-level role's model.
	answers("coding", 0.9, { coding: 0.88, review: 0.07, other: 0.05 }, "high");
	assert.deepEqual(await spawnWithoutModel("Deep", "Design the exporter."), strong);
	// Standard runs the standard-level role's model.
	answers("coding", 0.9, { coding: 0.88, review: 0.07, other: 0.05 }, "standard");
	assert.deepEqual(await spawnWithoutModel("Usual", "Change the label."), other);
	// The role question asked two questions: role and complexity.
	const questions = (sent.at(-1)?.body as { questions?: readonly { name: string }[] } | undefined)?.questions ?? [];
	assert.deepEqual(
		questions.map((one) => one.name),
		[CLASSIFY_QUESTION, CLASSIFY_COMPLEXITY_QUESTION],
	);
	// A review family floor raises a minimal pick to standard (the standard entry's model runs).
	answers("review", 0.9, { review: 0.88, coding: 0.07, other: 0.05 }, "minimal");
	assert.deepEqual(await spawnWithoutModel("Review", "Check the change."), strong);
	// An unsure complexity answer falls back to standard.
	answers("coding", 0.9, { coding: 0.88, review: 0.07, other: 0.05 }, "high", 0.4, {
		high: 0.5,
		standard: 0.4,
		minimal: 0.1,
	});
	assert.deepEqual(await spawnWithoutModel("Unsure", "Change the label."), other);
	assert.deepEqual(h.errors, []);
});
