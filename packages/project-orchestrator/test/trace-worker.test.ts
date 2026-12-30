// Trace events emitted by the real worker with the subagents plugin beside the project's, a scripted model provider
// (with two priced models) and the real Decision plugin for the classifier: spawn_requested/routed/settled with route
// source, backup index and bounded fallback categories, run_settled with measured usage, verify invalidation and stop
// refusal, and canaries that never reach the stored trace.

import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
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
import type { ConversationKey, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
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
import { CLASSIFY_COMPLEXITY_QUESTION, CLASSIFY_OTHER, CLASSIFY_QUESTION } from "../src/shared/roles.ts";
import { type TraceLedger, validRef } from "../src/shared/trace.ts";
import { installed, pluginCopy } from "./plugin-copy.ts";

const DECISION = fileURLToPath(new URL("../../decision/", import.meta.url));
const SUBAGENTS = join(installed("@earendil-works/pi-roam"), "plugins", "subagents");

const said = (text: string) => fauxAssistantMessage([fauxText(text)]);
const script = (code: string) => fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" });

let project: ThingId;
let by: Awaited<ReturnType<typeof owner>>;
let rows: readonly ProviderRows[] = [];
let expensive: ModelChoice;
let pi: WorkspaceId;
let decisionSettings: ThingId;
let base: string;
let t: TestServer;
let h: TestHarness;
let copy: Awaited<ReturnType<typeof pluginCopy>>;

// ── The classifier provider's stand-in (the real Decision plugin calls this fetch) ────────────────────────────────

const realFetch = globalThis.fetch;
let sent: { readonly url: string; readonly body: Record<string, unknown> | undefined }[] = [];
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

beforeEach(async () => {
	sent = [];
	hang = false;
	reply = () => new Response("no reply", { status: 500 });
	rows = [];
	globalThis.fetch = standIn as typeof fetch;
	base = await realpath(await mkdtemp(join(tmpdir(), "pi-projects-trace-")));
	copy = await pluginCopy();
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
	t = await testServer({ plugins: [copy.dir, models, DECISION, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [copy.dir, SUBAGENTS], settings: "agent thing" }, context);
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
	project = await t.host.root(
		async (ctx) => {
			const here = await ctx.get(Workspace, { workspace: h.workspace });
			return (await here.makeThing!({ kind: ProjectKind.name, name: "Films", input: {} }, ctx)).thing;
		},
		context,
		{ principal: by },
	);
	await h.held(project, () => true, context);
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

/** Runs `work` on the test server as the machine's owner. */
async function asOwner<V>(work: (ctx: Parameters<Parameters<typeof t.host.root<V>>[0]>[0]) => Promise<V>): Promise<V> {
	return t.host.root(work, context, { principal: by });
}

/** The project's trace ledger, read fresh from the server. */
async function traceOf(): Promise<TraceLedger> {
	return asOwner(async (ctx) => {
		const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: project });
		try {
			const read = withTicks(ref, "read");
			if (read === undefined) throw new Error("projects: no read tick");
			return await until(read.trace!, (value) => value !== undefined, within("the trace", ctx));
		} finally {
			ref.release();
		}
	});
}

/** Waits up to five seconds for the trace ledger to satisfy `done`. */
async function waitTrace(done: (ledger: TraceLedger) => boolean, ms = 5_000): Promise<TraceLedger> {
	const deadline = Date.now() + ms;
	for (;;) {
		const ledger = await traceOf();
		if (done(ledger)) return ledger;
		if (Date.now() > deadline) throw new Error(`timed out waiting for the trace: ${JSON.stringify(ledger)}`);
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
}

/** The session's offered model rows, asked through the server once. */
async function offered(): Promise<readonly ProviderRows[]> {
	const held = await t.host.get(SessionModels, { workspace: h.workspace, agents: "own" }, context);
	await until(held.complete, (now) => now === true, within("the models", context));
	return held.list === undefined ? [] : await held.list({}, context);
}

/** One offered model as a role's model, at an offered thinking level. */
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

/** Sets the project's model roles as its owner and waits until the worker holds them. */
async function setRoles(roles: readonly ModelRole[]): Promise<void> {
	await asOwner(async (ctx) => {
		const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: project });
		try {
			await withTicks(ref, "edit")!.setRoles({ roles: [...roles] }, ctx);
		} finally {
			ref.release();
		}
	});
	await h.held(
		project,
		({ ref }) => {
			const held = (ref as { effectiveRoles?: { value: readonly ModelRole[] } }).effectiveRoles?.value ?? [];
			return held.length === roles.length && held.every((one, at) => one.name === roles[at]?.name);
		},
		context,
	);
}

/** Turns classifier routing on or off for the project as its owner. */
async function setClassify(on: boolean): Promise<void> {
	await asOwner(async (ctx) => {
		const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: project });
		try {
			await withTicks(ref, "edit")!.setClassifierRouting!({ classifierRouting: on }, ctx);
		} finally {
			ref.release();
		}
	});
	await h.held(
		project,
		({ ref }) => (ref as { classifierRouting?: { value: boolean } }).classifierRouting?.value === on,
		context,
	);
}

/** The thread conversation a spawn answered, or null when the spawn did not start a thread. */
function spawnedConversation(): string | null {
	const result = h.results().at(-1);
	if (result === undefined || result.tool !== "codemode") return null;
	const out = result.text.split("Output:\n").at(-1) ?? "";
	try {
		const value = JSON.parse(out) as { readonly conversation?: unknown; readonly isError?: unknown };
		return typeof value.conversation === "string" ? value.conversation : null;
	} catch {
		return null;
	}
}

it("traces every spawn from request to routing to settle, with route source, backup index and run usage", async () => {
	rows = await offered();
	const strong = pick("faux-thinking");
	const plain = pick("faux-1");
	const row = rows.find((one) => one.models.some((info) => info.model === "faux-1"))!;
	const stale = (model = "no-such-model"): ModelChoice => ({
		provider: row.provider,
		model: model as ModelChoice["model"],
		thinking: "off",
	});
	const coding: ModelRole = {
		name: "coding",
		description: "Write, change and fix code",
		model: strong,
		default: true,
	};
	const research: ModelRole = { name: "research", description: "Read code and docs, investigate", model: plain };
	const backupRole: ModelRole = {
		name: "backup",
		description: "A role whose own model is gone but whose backup is offered",
		model: stale(),
		fallbacks: [stale("also-gone"), plain],
	};
	await setRoles([coding, research, backupRole]);

	// 1. Explicit role by name, primary model offered.
	h.respond([
		script(
			'return await tools.pi__subagents__tools__spawn({ name: "Coder", task: "Fix the build.", model: "coding" });',
		),
		said("Thread done."),
		said("Started."),
	]);
	assert.equal((await h.ask("Start a coder.", context)).status, "done");
	const coder = spawnedConversation();
	assert.ok(coder !== null, "the coder thread started");

	// 2. Explicit role whose primary is unoffered: backup index 1.
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Backup", task: "Do it.", model: "backup" });'),
		said("Backup done."),
		said("Started."),
	]);
	assert.equal((await h.ask("Start a backup.", context)).status, "done");
	assert.ok(spawnedConversation() !== null);

	// 3. No model: the default role.
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Default", task: "Go." });'),
		said("Default done."),
		said("Started."),
	]);
	assert.equal((await h.ask("Start without a model.", context)).status, "done");
	assert.ok(spawnedConversation() !== null);

	// 4. Explicit null: inherit the orchestrator's model.
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Inherit", task: "Go.", model: null });'),
		said("Inherit done."),
		said("Started."),
	]);
	assert.equal((await h.ask("Start on my model.", context)).status, "done");
	assert.ok(spawnedConversation() !== null);

	// 5. Unknown role name: refused before any thread starts.
	h.respond([
		script(
			'try { await tools.pi__subagents__tools__spawn({ name: "Ghost", task: "Go.", model: "ghost" }); return "ran"; } catch (error) { return String(error); }',
		),
		said("Blocked."),
	]);
	assert.equal((await h.ask("Start a ghost.", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /no model role "ghost"/);

	// 6. A raw model object while roles exist: refused.
	h.respond([
		script(
			`try { await tools.pi__subagents__tools__spawn({ name: "Raw", task: "Go.", model: ${JSON.stringify(strong)} }); return "ran"; } catch (error) { return String(error); }`,
		),
		said("Blocked."),
	]);
	assert.equal((await h.ask("Start a raw one.", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /gives threads their models by role/);

	const ledger = await waitTrace(
		(now) =>
			now.events.filter((one) => one.kind === "spawn_settled").length >= 6 &&
			now.events.filter((one) => one.kind === "run_settled").length >= 4,
	);
	const requested = ledger.events.filter((one) => one.kind === "spawn_requested");
	const routed = ledger.events.filter((one) => one.kind === "spawn_routed");
	const settled = ledger.events.filter((one) => one.kind === "spawn_settled");
	assert.equal(requested.length, 6);
	assert.equal(routed.length, 6);
	assert.equal(settled.length, 6);
	// The same call id ties the request, its routing and its settlement together; cause links are the canonical
	// event ids (opaque hashes), never readable prefixes made of caller text.
	for (const route of routed) {
		assert.ok(requested.some((one) => one.id === route.cause && one.task === route.task));
		assert.equal(validRef(route.id), true, "a route event id is a canonical safe reference");
	}
	for (const done of settled) {
		assert.ok(requested.some((one) => one.id === done.cause && one.task === done.task));
	}
	assert.deepEqual(
		routed.map((one) => [one.route, one.outcome, one.fallback ?? null, one.backupIndex ?? null]),
		[
			["explicit", "routed", "none", null],
			["explicit", "routed", "role_primary_unoffered", 1],
			["default", "routed", "none", null],
			["inherit", "routed", "none", null],
			["explicit", "refused", "unknown_role", null],
			["explicit", "refused", "model_object_refused", null],
		],
	);
	assert.deepEqual(
		settled.map((one) => one.outcome),
		["started", "started", "started", "started", "blocked", "blocked"],
	);
	// A started spawn names the new thread as its subject.
	const coderSettle = settled.find((one) => one.subject === (coder as ConversationKey));
	assert.ok(coderSettle !== undefined, "the settlement names the spawned thread");

	// run_settled: one per ended run, with the usage the scripted provider reported (measured by the harness from the
	// response: known with real token numbers and a catalog-estimated cost, never an invented zero).
	const runs = ledger.events.filter((one) => one.kind === "run_settled");
	const threadRun = runs.find((one) => one.conversation === (coder as ConversationKey));
	assert.ok(threadRun !== undefined, "the thread's run settled with an event");
	assert.equal(threadRun.outcome, "answered");
	assert.equal(threadRun.usage?.known, true);
	assert.ok((threadRun.usage?.total ?? 0) > 0, "the measured token total is recorded");
	assert.ok((threadRun.usage?.input ?? 0) >= 0 && (threadRun.usage?.output ?? 0) >= 0);
	assert.equal(threadRun.usage?.costBasis, "estimated");
	assert.ok(threadRun.usage?.costMicros !== undefined, "the catalog-estimated cost is recorded");
	assert.ok((threadRun.responses ?? 0) >= 1, "the run counts the responses it measured");
	assert.equal(threadRun.task, threadRun.run, "a run's task and run ref are its generation task id");
	assert.deepEqual(h.errors, []);
});

it("traces classifier and cheap routes with bounded fallback categories", async () => {
	rows = await offered();
	const strong = pick("faux-thinking");
	const plain = pick("faux-1");
	const coding: ModelRole = { name: "coding", description: "Write code", model: strong, default: true };
	const research: ModelRole = { name: "research", description: "Read docs", model: plain };
	await setRoles([coding, research]);
	await setClassify(true);

	// Confident pick: route source classifier, no fallback.
	answers("research", 0.86, { coding: 0.08, research: 0.86, other: 0.06 });
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Reader", task: "Read the docs." });'),
		said("Read."),
		said("Started."),
	]);
	assert.equal((await h.ask("Read.", context)).status, "done");

	// The classifier answers `other`: the default role, fallback category classifier_other.
	answers(CLASSIFY_OTHER, 0.9, { other: 0.86, research: 0.09, coding: 0.05 });
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Chat", task: "Say hello." });'),
		said("Hi."),
		said("Started."),
	]);
	assert.equal((await h.ask("Chat.", context)).status, "done");

	// The provider errors (rejects the request): fallback category classifier_error, still the default role.
	reply = () => new Response("provider exploded", { status: 500 });
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Err", task: "Do it anyway." });'),
		said("Done."),
		said("Started."),
	]);
	assert.equal((await h.ask("Try.", context)).status, "done");

	// The provider hangs past the classifier deadline: a genuine timeout, bounded, never blocking the spawn.
	hang = true;
	const hungAt = Date.now();
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Slow", task: "Take a while." });'),
		said("Done."),
		said("Started."),
	]);
	assert.equal((await h.ask("Try a slow one.", context)).status, "done");
	const hungFor = Date.now() - hungAt;
	hang = false;
	assert.ok(hungFor >= 800 && hungFor < 8_000, `the classifier deadline bounded the spawn (${hungFor} ms)`);

	// No classifier model selected: the Decision remote refuses before any request; classifier_unconfigured.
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
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Unset", task: "Go anyway." });'),
		said("Done."),
		said("Started."),
	]);
	assert.equal((await h.ask("Try unset.", context)).status, "done");

	let ledger = await waitTrace((now) => now.events.filter((one) => one.kind === "spawn_routed").length >= 5);
	const routes = ledger.events.filter((one) => one.kind === "spawn_routed");
	assert.deepEqual(
		routes.map((one) => [one.route, one.outcome, one.fallback]),
		[
			["classifier", "routed", "none"],
			["default", "routed", "classifier_other"],
			["default", "routed", "classifier_error"],
			["default", "routed", "classifier_timeout"],
			["default", "routed", "classifier_unconfigured"],
		],
	);

	// With no roles at all and the orchestrator on the expensive model, a spawn without a model takes the cheaper one.
	await setClassify(false);
	await setRoles([]);
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Cheap", task: "Small job." });'),
		said("Cheap done."),
		said("Started."),
	]);
	assert.equal((await h.ask("Go cheap.", context)).status, "done");
	ledger = await waitTrace((now) => now.events.filter((one) => one.kind === "spawn_routed").length >= 6);
	const cheap = ledger.events.filter((one) => one.kind === "spawn_routed").at(-1)!;
	assert.equal(cheap.route, "cheap");
	assert.equal(cheap.outcome, "routed");
	assert.equal(cheap.fallback, "none");
	assert.deepEqual(h.errors, []);
});

it("traces verify invalidation and stop refusal, and keeps canaries out of the stored trace", async () => {
	const canary = "CANARY-SECRET-7f3a9c";
	h.respond([
		script(
			`return await tools.pi__subagents__tools__spawn({ name: "Cut it ${canary}", task: "Start the cut. ${canary} /Users/secret/path/file.ts" });`,
		),
		said(`Thread done ${canary}.`),
		said("Started."),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const thread = spawnedConversation();
	assert.ok(thread !== null);

	// A pass recorded, then new work on the thread, then a resolve attempt: the pass is stale and the stop is refused.
	h.respond([
		script(
			`return await tools.apo__project_orchestrator__project__verify({ name: "Cut it ${canary}", verdict: "passed", evidence: "Green. ${canary}" });`,
		),
		said("Verified."),
		said("More."),
	]);
	assert.equal((await h.ask("Verify it.", context)).status, "done");
	const open = await h.harness(context);
	h.respond([
		script('return await tools.apo__project_orchestrator__project__note({ line: "Did more", status: "ready" });'),
		said("Did more."),
		said("More."),
	]);
	await open.submit(
		thread as ConversationKey,
		{
			text: `Do more. ${canary}`,
			requestId: "test:more",
			author: { kind: "conversation", conversation: "1" as ConversationKey, name: "main" },
		},
		context,
	);
	await waitTrace((now) => now.events.some((one) => one.kind === "spawn_settled"));
	// Wait until the note is stored (the thread's result revision changed).
	const deadline = Date.now() + 5_000;
	for (;;) {
		const noted = await asOwner(async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: project });
			try {
				return withTicks(ref, "read")!.notes!.value[thread]?.line === "Did more";
			} finally {
				ref.release();
			}
		});
		if (noted) break;
		if (Date.now() > deadline) throw new Error("the thread's note never arrived");
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	h.respond([
		script(
			'try { await tools.pi__subagents__tools__stop({ name: "Cut it ' +
				canary +
				'", archive: true }); return "stopped"; } catch (error) { return String(error); }',
		),
		said("Blocked."),
		said("More."),
	]);
	assert.equal((await h.ask("Resolve it.", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /earlier verdict is stale/);

	const ledger = await waitTrace(
		(now) =>
			now.events.some((one) => one.kind === "stop_refused") &&
			now.events.some((one) => one.kind === "verify_invalidated"),
	);
	const invalidated = ledger.events.find((one) => one.kind === "verify_invalidated")!;
	assert.equal(invalidated.outcome, "stale");
	assert.equal(invalidated.subject, thread);
	const refused = ledger.events.find((one) => one.kind === "stop_refused")!;
	assert.equal(refused.outcome, "stale");
	assert.equal(refused.subject, thread);
	assert.equal(refused.cause, invalidated.id, "the stop refusal links to the invalidation that caused it");

	// Metadata only: no canary (thread name, task text, verify evidence, note line, thread reply) and no file path in
	// the stored ledger or its summary.
	const stored = JSON.stringify(ledger);
	assert.equal(stored.includes(canary), false, "a canary reached the stored trace");
	assert.equal(stored.includes("/Users/secret"), false, "a file path reached the stored trace");
	assert.equal(stored.includes("Green."), false, "verification evidence reached the stored trace");
	assert.deepEqual(h.errors, []);
});

it("never delays or fails a spawn, a report send or a stop on a slow or failing trace write", async () => {
	// Slow writes: each trace write takes 3 s, but the spawn turn answers at once and the event lands afterwards.
	process.env.PROJECT_ORCHESTRATOR_TRACE_WRITE_MS = "3000";
	try {
		const started = Date.now();
		h.respond([
			script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Start." });'),
			said("Thread done."),
			said("Started."),
			said("More."),
		]);
		assert.equal((await h.ask("Go.", context)).status, "done");
		const elapsed = Date.now() - started;
		assert.ok(elapsed < 2_500, `the spawn turn waited for its slow trace write (${elapsed} ms)`);
		// Not awaited: right after the turn the slow spawn_settled event has not landed yet.
		const during = await traceOf();
		assert.equal(
			during.events.some((one) => one.kind === "spawn_settled"),
			false,
			"the spawn settled before its slow trace write completed, so it never awaited it",
		);
		// Wait for every delayed write of this slow turn to land before switching the knob off and testing failure.
		await waitTrace((now) => {
			const kinds = now.events.map((one) => one.kind);
			return (
				kinds.includes("spawn_requested") &&
				kinds.includes("spawn_routed") &&
				kinds.includes("spawn_settled") &&
				kinds.filter((kind) => kind === "run_settled").length >= 2
			);
		}, 10_000);
	} finally {
		delete process.env.PROJECT_ORCHESTRATOR_TRACE_WRITE_MS;
	}

	// Failing writes: the spawn, a thread's report send (outbox + notice) and a stop still work; nothing is traced.
	process.env.PROJECT_ORCHESTRATOR_TRACE_WRITE_FAIL = "1";
	try {
		const before = (await traceOf()).events.length;
		h.respond([
			script('return await tools.pi__subagents__tools__spawn({ name: "Fail thread", task: "Start." });'),
			script(
				'return await tools.apo__project_orchestrator__project__report({ kind: "progress", summary: "Half done" });',
			),
			said("Reported."),
			said("Started."),
			said("More."),
		]);
		assert.equal((await h.ask("Go.", context)).status, "done");
		const readNotices = async () =>
			asOwner(async (ctx) => {
				const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: project });
				try {
					const read = withTicks(ref, "read");
					if (read === undefined) throw new Error("no read tick");
					return await until(read.notices!, (value) => value !== undefined, within("the notices", ctx));
				} finally {
					ref.release();
				}
			});
		const noticesDeadline = Date.now() + 5_000;
		let notices = await readNotices();
		while (notices.length === 0 && Date.now() < noticesDeadline) {
			await new Promise((resolve) => setTimeout(resolve, 50));
			notices = await readNotices();
		}
		assert.equal(notices.length, 1, "the report was delivered and its notice kept despite the failing trace write");
		h.respond([
			script(
				'return await tools.apo__project_orchestrator__project__verify({ name: "Fail thread", verdict: "passed", evidence: "Green." });',
			),
			said("Verified."),
			said("More."),
		]);
		assert.equal((await h.ask("Verify it.", context)).status, "done");
		h.respond([
			script(
				'try { await tools.pi__subagents__tools__stop({ name: "Fail thread", archive: true }); return "stopped"; } catch (error) { return String(error); }',
			),
			said("Resolved."),
			said("More."),
		]);
		assert.equal((await h.ask("Resolve it.", context)).status, "done");
		assert.match(h.results().at(-1)?.text ?? "", /stopped/);
		await new Promise((resolve) => setTimeout(resolve, 100));
		assert.equal((await traceOf()).events.length, before, "a failing trace write stores no event");
		assert.deepEqual(h.errors, []);
	} finally {
		delete process.env.PROJECT_ORCHESTRATOR_TRACE_WRITE_FAIL;
	}
});

it("aborts a slow trace write at its timeout, dropping it with no late side effect", async () => {
	process.env.PROJECT_ORCHESTRATOR_TRACE_WRITE_MS = "500";
	process.env.PROJECT_ORCHESTRATOR_TRACE_TIMEOUT_MS = "80";
	try {
		h.respond([
			script('return await tools.pi__subagents__tools__spawn({ name: "Timeout thread", task: "Start." });'),
			said("Thread done."),
			said("Started."),
			said("More."),
		]);
		assert.equal((await h.ask("Go.", context)).status, "done");
		assert.equal(h.results().at(-1)?.isError, false, "the spawn itself succeeded while its trace writes timed out");
		// Wait past the server-side delay: a write that was merely race-losing would still commit its event late.
		await new Promise((resolve) => setTimeout(resolve, 700));
		const ledger = await traceOf();
		assert.deepEqual(ledger.events, [], "every timed-out trace write was aborted before it could commit");
		assert.deepEqual(h.errors, []);
	} finally {
		delete process.env.PROJECT_ORCHESTRATOR_TRACE_WRITE_MS;
		delete process.env.PROJECT_ORCHESTRATOR_TRACE_TIMEOUT_MS;
	}
});
