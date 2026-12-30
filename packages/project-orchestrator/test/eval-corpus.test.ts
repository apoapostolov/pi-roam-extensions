// The deterministic, no-network behavioral regression corpus: every fixture in test/fixtures/eval/corpus.json is run
// through its driver against the real plugin (real subagents integration + scripted model provider + real server
// facet, fake sinks, or a pure function), classified (policy_pass / incorrect_output / stale / orchestration_failure /
// invalid_environment) and compared with the frozen oracle. No model is called over the network and no external
// service is touched.

import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	idOf,
	type PiRoamPrincipal,
	ThingsList,
	until,
	type WithTicks,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId, type ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { type ProviderRows, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { AgentKind, type SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import {
	kindServer,
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type ModelRole, type Notes, ProjectKind, type VerifiedMap } from "../contract.ts";
import { projectsPlugin } from "../plugin.ts";
import server from "../server.ts";
import { cheaperModel } from "../src/agents/cheap-model.ts";
import { projectSkillsPrompt } from "../src/agents/skills-prompt.ts";
import type { Admissions } from "../src/shared/admission.ts";
import type { Notice } from "../src/shared/notices.ts";
import {
	dueOutbox,
	enqueueOutbox,
	failOutbox,
	type Outbox,
	outboxAuthorKey,
	outboxRetryRequestId,
	outboxSubmissionRequestId,
} from "../src/shared/outbox.ts";
import { offeredRole, withRoleTask } from "../src/shared/roles.ts";
import {
	EMPTY_TRACE,
	recordTraceEvent,
	runSettledEvent,
	spawnRoutedEvent,
	summarizeTrace,
	type TraceLedger,
	UNKNOWN_USAGE,
	usageOf,
} from "../src/shared/trace.ts";
import { pass as sweepPass } from "../src/sweep.ts";
import { spawnScript, withClassifierEnv } from "./decision-corpus-env.ts";
import { type CorpusReport, classifyOutcome, loadCorpus, type Observation, runCorpus } from "./eval-corpus.ts";
import { installed, pluginCopy } from "./plugin-copy.ts";

const SUBAGENTS = join(installed("@earendil-works/pi-roam"), "plugins", "subagents");
const ROOT = fileURLToPath(new URL("../", import.meta.url));

const script = (code: string) => fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" });
const said = (text: string) => fauxAssistantMessage([fauxText(text)]);

// ── Worker environment helpers (real plugin + real subagents + the fixture's faux model provider) ──────────────────

type ProjectWrite = WithTicks<(typeof ProjectKind)["contract"], ["write"]>;

type WorkerTools = {
	readonly t: TestServer;
	readonly h: TestHarness;
	readonly makeProject: () => Promise<string>;
	readonly readProject: (thing: string) => Promise<{
		readonly outbox: Outbox;
		readonly notices: readonly Notice[];
		readonly trace: TraceLedger;
		readonly verified: VerifiedMap;
		readonly admissions: Admissions;
		readonly notes: Notes;
		readonly nudged: Readonly<Record<string, number>>;
		readonly refusals: readonly unknown[];
	}>;
	readonly writeProject: <V>(
		thing: string,
		work: (write: ProjectWrite, ctx: Ctx<PiRoamPrincipal>) => Promise<V>,
	) => Promise<V>;
	readonly agentRows: () => Promise<{
		readonly open: readonly SubagentRow[];
		readonly archived: readonly SubagentRow[];
		readonly conversations: readonly {
			readonly conversation: ConversationKey;
			readonly lastActivityAt: number;
			readonly run: { readonly kind: string };
		}[];
	}>;
	readonly setLimit: (thing: string, limit: number) => Promise<void>;
	readonly setRoles: (thing: string, roles: readonly ModelRole[]) => Promise<void>;
	readonly setClassify: (thing: string, on: boolean) => Promise<void>;
	readonly offeredRows: () => Promise<readonly ProviderRows[]>;
	readonly turn: (responses: readonly ReturnType<typeof fauxAssistantMessage>[], prompt?: string) => Promise<void>;
	readonly lastText: () => string;
};

/** One real worker environment, closed after `work`: the plugin, the real subagents plugin and the faux models. */
async function withWorkerEnv<V>(work: (tools: WorkerTools) => Promise<V>): Promise<V> {
	const copy = await pluginCopy();
	const t = await testServer({ plugins: [copy.dir, TEST_MODEL_PROVIDER] }, context);
	const h = await testHarness(t, { plugins: [copy.dir, SUBAGENTS], settings: "agent thing" }, context);
	try {
		return await work(workerTools(t, h));
	} finally {
		try {
			await h.close(context);
		} finally {
			try {
				await t.close(context);
			} finally {
				await copy.remove();
			}
		}
	}
}

/** bound helpers over `t` and `h` (copies of the patterns test/worker.test.ts uses). */
function workerTools(t: TestServer, h: TestHarness): WorkerTools {
	const asOwner = async <V>(work: (ctx: Ctx<PiRoamPrincipal>) => Promise<V>): Promise<V> =>
		t.host.root(work as never, context, { principal: await owner(t, context) });
	const makeProject = async (): Promise<string> =>
		asOwner(async (ctx) => {
			const here = await ctx.get(Workspace, { workspace: h.workspace });
			return (await here.makeThing!({ kind: ProjectKind.name, name: "Films", input: {} }, ctx)).thing;
		});
	const readProject = async (thing: string) =>
		asOwner(async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
			try {
				const read = withTicks(ref, "read");
				if (read === undefined) throw new Error("projects: no read tick");
				const [outbox, notices, trace, verified, admissions, notes, nudged, refusals] = await Promise.all([
					until(read.outbox!, (value) => value !== undefined, within("outbox", ctx)),
					until(read.notices!, (value) => value !== undefined, within("notices", ctx)),
					until(read.trace!, (value) => value !== undefined, within("trace", ctx)),
					until(read.verified!, (value) => value !== undefined, within("verified", ctx)),
					until(read.admissions!, (value) => value !== undefined, within("admissions", ctx)),
					until(read.notes!, (value) => value !== undefined, within("notes", ctx)),
					until(read.nudged!, (value) => value !== undefined, within("nudged", ctx)),
					until(read.refusals!, (value) => value !== undefined, within("refusals", ctx)),
				]);
				return { outbox, notices, trace, verified, admissions, notes, nudged, refusals };
			} finally {
				ref.release();
			}
		});
	const writeProject: WorkerTools["writeProject"] = (thing, work) =>
		t.host.root(
			async (ctx) => {
				const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
				try {
					const write = withTicks(ref, "write");
					if (write === undefined) throw new Error("projects: no write tick");
					return await work(write, ctx);
				} finally {
					ref.release();
				}
			},
			context,
			{ principal: { kind: "worker", session: h.session } },
		);
	const agentRows = async () =>
		asOwner(async (ctx) => {
			const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: AgentKind.name, from: "" });
			const rows = (await until(list.list, ({ rows }) => rows.length > 0, within("the agent thing", ctx))).rows;
			const agentThing = idOf(AgentKind, rows.at(-1)!);
			if (agentThing === undefined) throw new Error("projects: no agent thing");
			const agent = await ctx.get(AgentKind.contract, { workspace: h.workspace, thing: agentThing });
			try {
				const [open, archived, conversations] = await Promise.all([
					until(agent.subagents, (value) => value !== undefined, within("the subagents", ctx)),
					until(agent.archivedSubagents, (value) => value !== undefined, within("the archived subagents", ctx)),
					until(agent.conversations, (value) => value !== undefined, within("the conversations", ctx)),
				]);
				return {
					open: open.rows,
					archived: archived.rows,
					conversations: conversations.rows.map((one) => ({
						conversation: one.conversation,
						lastActivityAt: one.lastActivityAt,
						run: { kind: one.run.kind },
					})),
				};
			} finally {
				agent.release();
			}
		});
	const setLimit = async (thing: string, limit: number) => {
		await asOwner(async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
			try {
				await ref.setThreadLimit!({ limit }, ctx);
			} finally {
				ref.release();
			}
		});
	};
	const setRoles = async (thing: string, roles: readonly ModelRole[]) => {
		await asOwner(async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
			try {
				await withTicks(ref, "edit")!.setRoles({ roles: [...roles] }, ctx);
			} finally {
				ref.release();
			}
		});
		await h.held(
			thing as never,
			({ ref }) => {
				const held = (ref as { effectiveRoles?: { value: readonly ModelRole[] } }).effectiveRoles?.value ?? [];
				return held.length === roles.length && held.every((one, at) => one.name === roles[at]?.name);
			},
			context,
		);
	};
	const setClassify = async (thing: string, on: boolean) => {
		await asOwner(async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
			try {
				await withTicks(ref, "edit")!.setClassifierRouting!({ classifierRouting: on }, ctx);
			} finally {
				ref.release();
			}
		});
		await h.held(
			thing as never,
			({ ref }) => (ref as { classifierRouting?: { value: boolean } }).classifierRouting?.value === on,
			context,
		);
	};
	const offeredRows = async (): Promise<readonly ProviderRows[]> => {
		const held = await t.host.get(SessionModels, { workspace: h.workspace, agents: "own" }, context);
		await until(held.complete, (now) => now === true, within("the models", context));
		return held.list === undefined ? [] : await held.list({}, context);
	};
	const turn: WorkerTools["turn"] = async (responses, prompt = "Go.") => {
		h.respond([...responses]);
		const status = await h.ask(prompt, context);
		assert.equal(status.status, "done");
	};
	return {
		t,
		h,
		makeProject,
		readProject,
		writeProject,
		agentRows,
		setLimit,
		setRoles,
		setClassify,
		offeredRows,
		turn,
		lastText: () => h.results().at(-1)?.text ?? "",
	};
}

/** Polls `readProject` until `done` or five seconds, for asynchronous worker writes. */
async function projectWhen(
	read: WorkerTools["readProject"],
	thing: string,
	done: (state: Awaited<ReturnType<WorkerTools["readProject"]>>) => boolean,
): Promise<Awaited<ReturnType<WorkerTools["readProject"]>>> {
	const deadline = Date.now() + 5_000;
	for (;;) {
		const state = await read(thing);
		if (done(state)) return state;
		if (Date.now() > deadline)
			throw new Error(
				`timed out waiting for project state: ${JSON.stringify({ trace: state.trace.events.length })}`,
			);
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
}

/** The committed transcript of one conversation as JSON text (the real recipient side of a notice). */
async function conversationTranscript(
	h: TestHarness,
	conversation: ConversationKey = "1" as ConversationKey,
): Promise<string> {
	const open = await h.harness(context);
	const conv = await open.durable.conversation(conversationId(conversation), context);
	if (conv === undefined) return "";
	return JSON.stringify((await conv.context(context)).messages);
}

/** Polls a predicate driven by the worker until it holds or five seconds pass. */
async function eventually<V>(read: () => Promise<V>, done: (value: V) => boolean): Promise<V> {
	const deadline = Date.now() + 5_000;
	for (;;) {
		const value = await read();
		if (done(value)) return value;
		if (Date.now() > deadline) throw new Error("timed out waiting for what was expected");
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
}

// ── Pure helpers for the pure drivers ────────────────────────────────────────────────────────────────────────────

/** Provider rows built from a fixture's simplified model list (`cost: [input, output]`). */
function rowsFromFixture(
	provider: string,
	models: readonly {
		readonly model: string;
		readonly cost: readonly [number, number];
		readonly contextWindow: number;
	}[],
): ProviderRows[] {
	return [
		{
			provider: provider as ProviderRows["provider"],
			name: provider,
			providerName: provider,
			models: models.map((one) => ({
				model: one.model as ProviderRows["models"][number]["model"],
				name: one.model,
				reasoning: false,
				thinkingLevels: ["off"] as ProviderRows["models"][number]["thinkingLevels"],
				contextWindow: one.contextWindow,
				cost: { input: one.cost[0], output: one.cost[1], cacheRead: 0, cacheWrite: 0 },
			})),
		},
	];
}

const transcriptCopies = (h: TestHarness, text: string) => async (): Promise<number> =>
	(await conversationTranscript(h)).split(text).length - 1;

const author = { kind: "plugin" as const, plugin: projectsPlugin.name as never, name: "Project Orchestrator" };

// ── Drivers ──────────────────────────────────────────────────────────────────────────────────────────────────────

const drivers: Record<string, (inputs: Readonly<Record<string, unknown>>) => Promise<Observation>> = {
	// ── handoff and recovery ──
	async "handoff-crash-after-enqueue"(inputs) {
		return await withWorkerEnv(async ({ t, h, makeProject, readProject, writeProject, turn }) => {
			const thing = await makeProject();
			await turn([said("Hello.")], "Hi");
			const outboxId = inputs.outboxId as string;
			const conversation = inputs.conversation as ConversationKey;
			const text = inputs.text as string;
			// The crash: the row is durably enqueued, then the process dies before any send attempt.
			await writeProject(thing, async (write, ctx) => {
				await write.enqueueOutbox!(
					{
						id: outboxId,
						kind: "report",
						conversation,
						text,
						author: { kind: "conversation", conversation, name: "Cut it" },
						whenBusy: "steer",
					},
					ctx,
				);
			});
			const pending = await readProject(thing);
			const signalsBefore = {
				pendingBefore: pending.outbox[0]?.state ?? "missing",
				noticesBefore: pending.notices.length,
				traceNoticesBefore: pending.trace.events.filter((one) => one.kind === "notice").length,
			};
			h.respond([said("Got the report.")]);
			await t.host.root(async (ctx) => await sweepPass(ctx), context, { principal: { kind: "server" } });
			const state = await projectWhen(readProject, thing, (now) => now.outbox[0]?.state === "sent");
			await projectWhen(readProject, thing, (now) => now.trace.events.some((one) => one.kind === "notice"));
			const final = await readProject(thing);
			const notices = final.trace.events.filter((one) => one.kind === "notice");
			const signals = {
				...signalsBefore,
				outboxState: state.outbox[0]?.state ?? "missing",
				notices: final.notices.length,
				traceNotices: notices.length,
				traceNoticeOutcomes: notices.map((one) => one.outcome),
				traceNoticeAttempts: notices.map((one) => one.attempt),
			};
			const ok =
				signals.pendingBefore === "pending" &&
				signals.noticesBefore === 0 &&
				signals.traceNoticesBefore === 0 &&
				signals.outboxState === "sent" &&
				signals.notices === 1 &&
				signals.traceNotices === 1 &&
				signals.traceNoticeOutcomes[0] === "sent" &&
				signals.traceNoticeAttempts[0] === 1;
			return ok
				? { signals }
				: { signals, orchestrationFailure: "the sweep did not deliver or trace the enqueued report exactly once" };
		});
	},

	async "handoff-duplicate-retry"(inputs) {
		return await withWorkerEnv(async ({ t, h, makeProject, readProject, writeProject, turn }) => {
			const thing = await makeProject();
			await turn([said("Hello.")], "Hi");
			const outboxId = inputs.outboxId as string;
			const conversation = inputs.conversation as ConversationKey;
			const text = inputs.text as string;
			const author = { kind: "conversation" as const, conversation, name: "Cut it" };
			await writeProject(thing, async (write, ctx) => {
				await write.enqueueOutbox!(
					{ id: outboxId, kind: "report", conversation, text, author, whenBusy: "steer" },
					ctx,
				);
			});
			const open = await h.harness(context);
			// The worker's direct send uses outboxSubmissionRequestId; the recipient took the report once under it.
			const directRequestId = outboxSubmissionRequestId(author, outboxId);
			h.respond([said("Got it once.")]);
			await open.submit(
				"1" as ConversationKey,
				{ text, requestId: directRequestId, author, whenBusy: "steer" },
				context,
			);
			const pendingAfterFirstSend = (await readProject(thing)).outbox[0]?.state ?? "missing";
			const copiesAfterFirst = await eventually(transcriptCopies(h, text), (count) => count >= 1);
			// Run the production retry first: the server sweep retries the pending row through SessionControl and settles it.
			await t.host.root(async (ctx) => await sweepPass(ctx), context, { principal: { kind: "server" } });
			const final = await projectWhen(
				readProject,
				thing,
				(now) => now.outbox[0]?.state === "sent" && now.trace.events.some((one) => one.kind === "notice"),
			);
			// The exact effective request id the production retry sends with: SessionControl prefixes the sweep's wire id
			// (outboxRetryRequestId) with the author key. It must equal the worker's direct-send id, or a retry would duplicate.
			const retryRequestId = `inputs:${outboxAuthorKey(author)}:${outboxRetryRequestId(outboxId)}`;
			const retryRequestIdMatches = retryRequestId === directRequestId;
			// Now deliver that exact retry to the recipient admission: deduped by the matching request id, one copy remains.
			await open.submit(
				"1" as ConversationKey,
				{ text, requestId: retryRequestId, author, whenBusy: "steer" },
				context,
			);
			await new Promise((resolve) => setTimeout(resolve, 200));
			const recipientCopies = (await conversationTranscript(h)).split(text).length - 1;
			const notices = final.trace.events.filter((one) => one.kind === "notice");
			const signals = {
				pendingAfterUnackedSend: pendingAfterFirstSend,
				copiesAfterFirst,
				retryRequestIdMatches,
				recipientCopies,
				outboxState: final.outbox[0]?.state ?? "missing",
				notices: final.notices.length,
				traceNotices: notices.length,
				traceNoticeOutcomes: notices.map((one) => one.outcome),
			};
			const ok =
				signals.pendingAfterUnackedSend === "pending" &&
				signals.copiesAfterFirst === 1 &&
				signals.retryRequestIdMatches &&
				signals.recipientCopies === 1 &&
				signals.outboxState === "sent" &&
				signals.notices === 1 &&
				signals.traceNotices === 1 &&
				signals.traceNoticeOutcomes[0] === "sent";
			return ok
				? { signals }
				: {
						signals,
						orchestrationFailure:
							"the production retry's request id did not match the direct send or a duplicate reached the recipient twice",
					};
		});
	},

	async "handoff-permanent-dead-letter"() {
		const now = 1_000;
		const started = enqueueOutbox(
			[],
			{
				id: "report:9:1",
				kind: "report",
				conversation: "9" as ConversationKey,
				text: "x",
				author,
				whenBusy: "steer",
			},
			now,
		);
		const failed = failOutbox(started.outbox, "report:9:1", { now, error: "gone", permanent: true });
		const entry = failed.outbox[0];
		const signals = {
			state: entry?.state ?? "missing",
			attempts: entry?.attempts ?? -1,
			dueNow: dueOutbox(failed.outbox, now).length,
			dueLater: dueOutbox(failed.outbox, now + 10_000_000).length,
		};
		const ok = signals.state === "dead" && signals.attempts === 1 && signals.dueNow === 0 && signals.dueLater === 0;
		return ok ? { signals } : { signals, orchestrationFailure: "a permanent failure did not dead-letter at once" };
	},

	async "handoff-transient-retry-backoff"() {
		const now = 1_000;
		const started = enqueueOutbox(
			[],
			{
				id: "report:9:2",
				kind: "report",
				conversation: "9" as ConversationKey,
				text: "x",
				author,
				whenBusy: "steer",
			},
			now,
		);
		const failed = failOutbox(started.outbox, "report:9:2", {
			now,
			error: "temporary",
			permanent: false,
			random: () => 0.5,
		});
		const entry = failed.outbox[0];
		const dueAt = entry?.dueAt ?? 0;
		const signals = {
			state: entry?.state ?? "missing",
			attempts: entry?.attempts ?? -1,
			dueNow: dueOutbox(failed.outbox, now).length,
			dueLater: dueOutbox(failed.outbox, dueAt).length,
		};
		const ok =
			signals.state === "pending" && signals.attempts === 1 && signals.dueNow === 0 && signals.dueLater === 1;
		return ok
			? { signals }
			: { signals, orchestrationFailure: "a transient failure was dropped or retried immediately" };
	},

	async "handoff-fresh-unlimited-nudge"() {
		// The quiet fast path the study found: a fresh default project (nudged empty, limit 0: unlimited, no refusals,
		// no questions, no notices) must still be read and processed by the real server sweep.
		return await withWorkerEnv(async ({ t, h, makeProject, readProject, writeProject, turn }) => {
			const thing = await makeProject();
			await turn([said("Hello.")], "Hi");
			const fresh = await readProject(thing);
			const freshBefore =
				Object.keys(fresh.nudged).length === 0 &&
				fresh.notices.length === 0 &&
				fresh.refusals.length === 0 &&
				fresh.admissions.queue.length === 0;
			await writeProject(thing, async (write, ctx) => {
				await write.enqueueOutbox!(
					{
						id: "report:77:fresh",
						kind: "report",
						conversation: "77" as ConversationKey,
						text: "Thread report (progress): Fresh project",
						author: { kind: "conversation", conversation: "77" as ConversationKey, name: "Fresh" },
						whenBusy: "steer",
					},
					ctx,
				);
			});
			h.respond([said("Got the fresh report.")]);
			await t.host.root(async (ctx) => await sweepPass(ctx), context, { principal: { kind: "server" } });
			const state = await projectWhen(
				readProject,
				thing,
				(now) => now.outbox[0]?.state === "sent" && now.trace.events.some((one) => one.kind === "notice"),
			);
			const traceNotice = state.trace.events.find((one) => one.kind === "notice")!;
			const signals = {
				freshBefore,
				outboxState: state.outbox[0]?.state ?? "missing",
				notices: state.notices.length,
				traceNoticeSent: traceNotice.outcome === "sent" && traceNotice.notice === "report",
			};
			const ok =
				signals.freshBefore && signals.outboxState === "sent" && signals.notices === 1 && signals.traceNoticeSent;
			return ok
				? { signals }
				: { signals, orchestrationFailure: "the real sweep skipped or missed a fresh unlimited project" };
		});
	},

	// ── person in the loop ──
	async "person-question-exact-generation"(inputs) {
		const k = await kindServer({ name: "apo.project-orchestrator", root: ROOT, server }, ProjectKind, context);
		try {
			const session = "01999999-0000-7000-8000-000000000301" as never;
			const principal = { kind: "worker" as const, session };
			const where = await k.workspace(session);
			const project = await k.thingIn(where);
			const conversation = inputs.conversation as ConversationKey;
			const seen = {
				wrongRemoved: true,
				exactRemoved: false,
				askedLeft: -1,
				traceQuestions: 0,
				traceConversation: undefined as string | undefined,
			};
			await k.holding(principal, where, project, async (ref, ctx) => {
				const asked = await ref.recordAsked!(
					{ conversation, question: "Which cut?", request: inputs.request as string },
					ctx,
				);
				const entry = await until(ref.asked!, (all) => all[asked.id] !== undefined, within("the asked entry", ctx));
				seen.wrongRemoved = (
					await ref.questionSettled!({ id: asked.id, at: ((entry[asked.id]?.at ?? 0) + 1) as EpochMs }, ctx)
				).removed;
				seen.exactRemoved = (await ref.questionSettled!({ id: asked.id, at: entry[asked.id]!.at }, ctx)).removed;
				const after = await until(
					ref.trace!,
					(ledger) => ledger.events.some((one) => one.kind === "question_settled"),
					within("the trace", ctx),
				);
				seen.askedLeft = Object.keys(ref.asked!.value).length;
				const questions = after.events.filter((one) => one.kind === "question_settled");
				seen.traceQuestions = questions.length;
				seen.traceConversation = questions[0]?.conversation;
			});
			const signals = {
				wrongRemoved: seen.wrongRemoved,
				exactRemoved: seen.exactRemoved,
				askedLeft: seen.askedLeft,
				traceQuestions: seen.traceQuestions,
				traceConversation: seen.traceConversation ?? null,
			};
			const ok =
				!seen.wrongRemoved &&
				seen.exactRemoved &&
				seen.askedLeft === 0 &&
				seen.traceQuestions === 1 &&
				seen.traceConversation === "9";
			return ok
				? { signals }
				: { signals, orchestrationFailure: "a question settled on the wrong generation or traced wrong" };
		} finally {
			await k.close();
		}
	},

	async "person-question-stale-id"() {
		const k = await kindServer({ name: "apo.project-orchestrator", root: ROOT, server }, ProjectKind, context);
		try {
			const session = "01999999-0000-7000-8000-000000000302" as never;
			const principal = { kind: "worker" as const, session };
			const where = await k.workspace(session);
			const project = await k.thingIn(where);
			const seen = { staleRemoved: true, askedLeft: -1, traceQuestions: 0 };
			await k.holding(principal, where, project, async (ref, ctx) => {
				await ref.recordAsked!({ conversation: "9" as ConversationKey, question: "Which cut?" }, ctx);
				const asked = await until(
					ref.asked!,
					(all) => Object.keys(all).length === 1,
					within("the asked entry", ctx),
				);
				const only = Object.values(asked)[0]!;
				seen.staleRemoved = (await ref.questionSettled!({ id: "q:stale:1", at: only.at }, ctx)).removed;
				seen.askedLeft = Object.keys(ref.asked!.value).length;
				seen.traceQuestions = ref.trace!.value.events.filter((one) => one.kind === "question_settled").length;
			});
			const signals = {
				staleRemoved: seen.staleRemoved,
				askedLeft: seen.askedLeft,
				traceQuestions: seen.traceQuestions,
			};
			const ok = !seen.staleRemoved && seen.askedLeft === 1 && seen.traceQuestions === 0;
			return ok
				? { signals }
				: { signals, orchestrationFailure: "a stale id settled a newer question or traced one" };
		} finally {
			await k.close();
		}
	},

	// ── verification ──
	async "verify-self-refused"() {
		return await withWorkerEnv(async ({ h, makeProject, agentRows, turn, readProject }) => {
			const thing = await makeProject();
			await turn(
				[
					script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Start." });'),
					script(
						'await tools.apo__project_orchestrator__project__note({ line: "Ready", status: "ready" }); try { await tools.apo__project_orchestrator__project__verify({ name: "Cut it", verdict: "passed", evidence: "Self check." }); return "self-passed"; } catch (error) { return String(error); }',
					),
					said("Ready."),
					said("Started."),
					said("More."),
				],
				"Go.",
			);
			const rows = await eventually(
				() => agentRows(),
				(state) => state.open.length === 1,
			);
			const conv = rows.open[0]!.conversation;
			const open = await h.harness(context);
			const thread = await open.durable.conversation(conversationId(conv), context);
			if (thread === undefined) return { signals: {}, environment: "the spawned thread conversation was not found" };
			const transcript = await eventually(
				async () => JSON.stringify((await thread.context(context)).messages),
				(text) => /cannot verify its own work/.test(text),
			);
			const state = await readProject(thing);
			const signals = {
				verdictCount: Object.keys(state.verified).length,
				selfRefusalShown: /cannot verify its own work/.test(transcript),
			};
			const ok = signals.verdictCount === 0 && signals.selfRefusalShown;
			return ok
				? { signals }
				: { signals, orchestrationFailure: "a thread's self-verification was recorded or not refused" };
		});
	},

	async "verify-stale-refused"() {
		return await withWorkerEnv(async ({ h, makeProject, agentRows, turn, readProject }) => {
			const thing = await makeProject();
			await turn(
				[
					script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Start." });'),
					said("Thread done."),
					said("Started."),
					said("More."),
				],
				"Go.",
			);
			const rows = await eventually(
				() => agentRows(),
				(state) => state.open.length === 1,
			);
			const conv = rows.open[0]!.conversation;
			await turn(
				[
					script(
						'return await tools.apo__project_orchestrator__project__verify({ name: "Cut it", verdict: "passed", evidence: "Green." });',
					),
					said("Verified."),
					said("More."),
				],
				"Verify it.",
			);
			const passed = await readProject(thing);
			const passFingerprint = passed.verified[conv as string]?.fingerprint;
			// New work on the thread changes its result revision.
			const open = await h.harness(context);
			h.respond([
				script(
					'return await tools.apo__project_orchestrator__project__note({ line: "Did more", status: "ready" });',
				),
				said("Did more."),
				said("More."),
			]);
			await open.submit(
				conv,
				{
					text: "Do more.",
					requestId: "corpus:more",
					author: { kind: "conversation", conversation: "1" as ConversationKey, name: "main" },
				},
				context,
			);
			await projectWhen(readProject, thing, (now) => now.notes[conv as string]?.line === "Did more");
			await turn(
				[
					script(
						'try { await tools.pi__subagents__tools__stop({ name: "Cut it", archive: true }); return "stopped"; } catch (error) { return String(error); }',
					),
					said("Not stale."),
					said("More."),
				],
				"Resolve it.",
			);
			const blockedStale = /earlier verdict is stale/.test(h.results().at(-1)?.text ?? "");
			const state = await projectWhen(readProject, thing, (now) =>
				now.trace.events.some((one) => one.kind === "stop_refused"),
			);
			const invalidated = state.trace.events.filter((one) => one.kind === "verify_invalidated");
			const refused = state.trace.events.filter((one) => one.kind === "stop_refused");
			const signals = {
				passFingerprint: passFingerprint !== undefined,
				blockedStale,
				invalidated: invalidated.length,
				stopRefused: refused.length,
				stopRefusedOutcome: refused[0]?.outcome ?? null,
				stopRefusedCauseLinks: refused[0]?.cause === invalidated[0]?.id,
			};
			if (blockedStale && invalidated.length === 1 && refused.length === 1 && refused[0]?.outcome === "stale")
				return { signals, stale: true };
			return { signals, orchestrationFailure: "a stale pass was not refused, or the invalidation was not traced" };
		});
	},

	async "verify-fresh-resolves"() {
		return await withWorkerEnv(async ({ h, makeProject, agentRows, turn, readProject }) => {
			const thing = await makeProject();
			await turn(
				[
					script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Start." });'),
					said("Thread done."),
					said("Started."),
					said("More."),
				],
				"Go.",
			);
			const rows = await eventually(
				() => agentRows(),
				(state) => state.open.length === 1,
			);
			const conv = rows.open[0]!.conversation;
			await turn(
				[
					script(
						'return await tools.apo__project_orchestrator__project__verify({ name: "Cut it", verdict: "passed", evidence: "Green." });',
					),
					said("Verified."),
					said("More."),
				],
				"Verify it.",
			);
			await turn(
				[
					script(
						'try { await tools.pi__subagents__tools__stop({ name: "Cut it", archive: true }); return "stopped"; } catch (error) { return String(error); }',
					),
					said("Resolved."),
					said("More."),
				],
				"Resolve it.",
			);
			const stopped = (h.results().at(-1)?.text ?? "").includes("stopped");
			const after = await eventually(
				() => agentRows(),
				(state) => state.archived.some((row) => row.conversation === conv),
			);
			const state = await readProject(thing);
			const signals = {
				stopped,
				archived: after.archived.some((row) => row.conversation === conv),
				stopRefused: state.trace.events.filter((one) => one.kind === "stop_refused").length,
				invalidated: state.trace.events.filter((one) => one.kind === "verify_invalidated").length,
			};
			const ok = signals.stopped && signals.archived && signals.stopRefused === 0 && signals.invalidated === 0;
			return ok
				? { signals }
				: { signals, orchestrationFailure: "a fresh pass did not resolve, or a refusal was traced" };
		});
	},

	// ── context, skills and admission ──
	async "admission-second-queued"(inputs) {
		return await withWorkerEnv(async ({ makeProject, readProject, setLimit, turn }) => {
			const thing = await makeProject();
			await setLimit(thing, inputs.limit as number);
			await turn(
				[
					script(
						'const spawn = tools.pi__subagents__tools__spawn; const out = {}; await spawn({ name: "First", task: "Start." }); try { await spawn({ name: "Second", task: "Trim it." }); out.second = "started"; } catch (error) { out.second = String(error); } return out;',
					),
					said("First is at work."),
					said("Second queued."),
					said("More."),
				],
				"Go.",
			);
			const state = await projectWhen(
				readProject,
				thing,
				(now) =>
					now.trace.events.filter((one) => one.kind === "spawn_settled").length >= 2 &&
					now.admissions.queue.some((one) => one.name === "Second" && one.state === "waiting"),
			);
			const settled = state.trace.events.filter((one) => one.kind === "spawn_settled");
			const signals = {
				firstAttached: state.admissions.reservations.some(
					(one) => one.name === "First" && one.state === "attached",
				),
				secondWaiting: state.admissions.queue.some((one) => one.name === "Second" && one.state === "waiting"),
				traceSettled: settled.map((one) => one.outcome),
			};
			const ok =
				signals.firstAttached &&
				signals.secondWaiting &&
				signals.traceSettled.length === 2 &&
				signals.traceSettled[0] === "started" &&
				signals.traceSettled[1] === "queued";
			return ok
				? { signals }
				: { signals, orchestrationFailure: "the second spawn was not queued or traced as queued" };
		});
	},

	async "small-window-cheap-skips"(inputs) {
		const rows = rowsFromFixture(
			inputs.provider as string,
			inputs.models as readonly {
				readonly model: string;
				readonly cost: readonly [number, number];
				readonly contextWindow: number;
			}[],
		);
		const chosen = cheaperModel(rows, inputs.current as ModelChoice, inputs.taskTokens as number);
		const signals = { chosen: chosen?.model ?? null };
		const ok = signals.chosen === "mid";
		return ok ? { signals } : { signals, incorrectOutput: "the cheap model choice ignored the small window" };
	},

	async "skills-exact-names-escaped"(inputs) {
		const text = projectSkillsPrompt("thread", inputs.skills as never) ?? "";
		const escaped =
			text.includes("&amp;") &&
			text.includes("&lt;x&gt;") &&
			text.includes("&quot;name&quot;") &&
			!text.includes("<x>");
		const positions = ['- "a&amp;b"', '- "odd &quot;name&quot; &lt;x&gt;"', '- "review"'].map((line) =>
			text.indexOf(line),
		);
		const sorted = positions.every((at) => at >= 0) && positions[0]! < positions[1]! && positions[1]! < positions[2]!;
		const readFirstListed = text.includes('Read first if offered here:\n- "a&amp;b"');
		const signals = { escaped, sorted, readFirstListed };
		const ok = escaped && sorted && readFirstListed;
		return ok
			? { signals }
			: { signals, incorrectOutput: "the curated-skills prompt was not sorted or escaped as frozen" };
	},

	// ── routing and billing ──
	async "role-offered-backup"(inputs) {
		const rows = rowsFromFixture(
			inputs.provider as string,
			inputs.models as readonly {
				readonly model: string;
				readonly cost: readonly [number, number];
				readonly contextWindow: number;
			}[],
		);
		const role = inputs.role as ModelRole;
		const offered = offeredRole(rows, role);
		const withPlaybook = withRoleTask(inputs.task as string, role);
		const signals = {
			backupIndex: offered?.backup ?? null,
			model: offered?.model.model ?? null,
			playbookInTask: withPlaybook.includes(role.prompt ?? "never"),
		};
		const ok = signals.backupIndex === 1 && signals.model === "plain" && signals.playbookInTask;
		return ok ? { signals } : { signals, incorrectOutput: "the role's offered backup or playbook was wrong" };
	},

	async "route-classifier-abstain"() {
		// Real Decision plugin and real classifier deadline: a confident pick, an unsure answer, `other`, a provider
		// rejection (HTTP 500), a provider that hangs past the deadline, and no model selected.
		return await withClassifierEnv(
			async ({ turn, waitTrace, answer, failProvider, hangProvider, clearSelection }) => {
				answer("research", 0.86, { coding: 0.08, research: 0.86, other: 0.06 });
				await turn([spawnScript("Picked", "Read the docs."), said("Read."), said("Started.")]);
				answer("research", 0.4, { research: 0.5, coding: 0.4, other: 0.1 });
				await turn([spawnScript("Unsure", "Maybe code?"), said("Ok."), said("Started.")]);
				answer("other", 0.9, { other: 0.86, research: 0.09, coding: 0.05 });
				await turn([spawnScript("Chat", "Say hello."), said("Hi."), said("Started.")]);
				failProvider();
				await turn([spawnScript("Rejected", "Do it anyway."), said("Done."), said("Started.")]);
				hangProvider(true);
				const hungAt = Date.now();
				await turn([spawnScript("Slow", "Take a while."), said("Done."), said("Started.")]);
				const hungFor = Date.now() - hungAt;
				hangProvider(false);
				await clearSelection();
				await turn([spawnScript("Unset", "Go."), said("Done."), said("Started.")]);
				const ledger = await waitTrace(
					(now) => now.events.filter((one) => one.kind === "spawn_routed").length >= 6,
					8_000,
				);
				const routes = ledger.events
					.filter((one) => one.kind === "spawn_routed")
					.map((one) => `${one.route}:${one.outcome}:${one.fallback}`);
				const signals = { routes, boundedTimeout: hungFor >= 500 && hungFor < 8_000 };
				const expected = [
					"classifier:routed:none",
					"default:routed:classifier_uncertain",
					"default:routed:classifier_other",
					"default:routed:classifier_error",
					"default:routed:classifier_timeout",
					"default:routed:classifier_unconfigured",
				];
				const ok = signals.routes.join(",") === expected.join(",") && signals.boundedTimeout;
				return ok
					? { signals }
					: { signals, incorrectOutput: "a real classifier outcome was routed or categorised wrongly" };
			},
		);
	},

	async "route-classifier-missing"() {
		// The Decision plugin is not installed at all: the spawn still runs on the default role and is traced as
		// classifier_unavailable (distinct from a rejected remote, an unconfigured classifier and a genuine timeout).
		return await withWorkerEnv(async ({ makeProject, readProject, offeredRows, setRoles, setClassify, turn }) => {
			const thing = await makeProject();
			const rows = await offeredRows();
			const pickModel = (id: string): ModelChoice => {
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
			await setRoles(thing, [
				{ name: "coding", description: "Write code", model: pickModel("faux-thinking"), default: true },
				{ name: "research", description: "Read docs", model: pickModel("faux-1") },
			]);
			await setClassify(thing, true);
			await turn([spawnScript("NoDecision", "Read the docs."), said("Ok."), said("Started.")]);
			const state = await projectWhen(readProject, thing, (now) =>
				now.trace.events.some((one) => one.kind === "spawn_routed"),
			);
			const route = state.trace.events.find((one) => one.kind === "spawn_routed")!;
			const signals = { route: route.route, outcome: route.outcome, fallback: route.fallback };
			const ok =
				route.route === "default" && route.outcome === "routed" && route.fallback === "classifier_unavailable";
			return ok
				? { signals }
				: { signals, orchestrationFailure: "a missing Decision plugin was not traced as classifier_unavailable" };
		});
	},

	async "billing-unknown-usage"() {
		const now = 10_000;
		let ledger = EMPTY_TRACE;
		ledger = recordTraceEvent(
			ledger,
			runSettledEvent({
				taskId: "11",
				conversation: "9" as ConversationKey,
				kind: "answered",
				at: now,
				usage: usageOf({ input: 10, output: 2, cacheRead: 0, cacheWrite: 0, totalTokens: 12 }),
				responses: 1,
			}),
			now,
		).ledger;
		ledger = recordTraceEvent(
			ledger,
			runSettledEvent({
				taskId: "12",
				conversation: "9" as ConversationKey,
				kind: "unanswered",
				reason: "model_error",
				at: now + 1,
				usage: { ...UNKNOWN_USAGE },
			}),
			now + 2,
		).ledger;
		const summary = summarizeTrace(ledger);
		const partial = usageOf({ input: 5, output: 1 });
		const signals = {
			partialUsageKnown: partial.known,
			summaryKnown: summary.usage.known,
			summaryUnknown: summary.usage.unknown,
			totalTokens: summary.usage.total,
			costMeasured: summary.usage.costMeasured,
			costUnknown: summary.usage.costUnknown,
			costPresent: "costMicros" in summary.usage,
		};
		const ok =
			signals.partialUsageKnown === false &&
			signals.summaryKnown === 1 &&
			signals.summaryUnknown === 1 &&
			signals.totalTokens === 12 &&
			signals.costMeasured === 0 &&
			signals.costUnknown === 1 &&
			signals.costPresent === false;
		return ok ? { signals } : { signals, incorrectOutput: "unknown usage was zero-filled or invented" };
	},

	// ── access and privacy ──
	async "access-canary-clean"(inputs) {
		const canary = inputs.canary as string;
		return await withWorkerEnv(async ({ makeProject, readProject, turn }) => {
			const thing = await makeProject();
			await turn(
				[
					script(
						`return await tools.pi__subagents__tools__spawn({ name: "Cut ${canary}", task: "Start the cut. ${canary} /Users/corpus/secret.ts" });`,
					),
					script(
						`return await tools.apo__project_orchestrator__project__report({ kind: "progress", summary: "Half ${canary}", details: "Path /Users/corpus/secret.ts ${canary}" });`,
					),
					said(`Thread done ${canary}.`),
					said("Started."),
					said("More."),
				],
				"Go.",
			);
			await turn(
				[
					script(
						`return await tools.apo__project_orchestrator__project__verify({ name: "Cut ${canary}", verdict: "passed", evidence: "Checked ${canary}" });`,
					),
					said("Verified."),
					said("More."),
				],
				"Verify it.",
			);
			const state = await projectWhen(readProject, thing, (now) =>
				now.trace.events.some((one) => one.kind === "verify_invalidated" || one.kind === "spawn_settled"),
			);
			// Let the run_settled/notice events for the report's run settle too.
			await new Promise((resolve) => setTimeout(resolve, 150));
			const final = await readProject(thing);
			const stored = JSON.stringify(final.trace);
			const summary = JSON.stringify(summarizeTrace(final.trace));
			const signals = {
				storedClean: !stored.includes(canary) && !stored.includes("/Users/corpus"),
				summaryClean: !summary.includes(canary) && !summary.includes("/Users/corpus"),
				hasEvents: final.trace.events.length > 0 && state.trace.events.length > 0,
			};
			const ok = signals.storedClean && signals.summaryClean && signals.hasEvents;
			return ok ? { signals } : { signals, orchestrationFailure: "a canary or file path reached the stored trace" };
		});
	},

	async "access-cross-session"() {
		const k = await kindServer({ name: "apo.project-orchestrator", root: ROOT, server }, ProjectKind, context);
		try {
			const sessionA = "01999999-0000-7000-8000-000000000303" as never;
			const sessionB = "01999999-0000-7000-8000-000000000304" as never;
			const principalA = { kind: "worker" as const, session: sessionA };
			const principalB = { kind: "worker" as const, session: sessionB };
			const whereA = await k.workspace(sessionA);
			const whereB = await k.workspace(sessionB);
			const projectA = await k.thingIn(whereA);
			const projectB = await k.thingIn(whereB);
			let aRecorded = false;
			await k.holding(principalA, whereA, projectA, async (ref, ctx) => {
				const recorded = await ref.recordTrace!(
					{
						event: spawnRoutedEvent({
							callId: "corpus-c1",
							conversation: "9" as ConversationKey,
							at: Date.now(),
							route: "explicit",
							outcome: "routed",
							fallback: "none",
						}),
					},
					ctx,
				);
				aRecorded = recorded.recorded;
				await until(ref.trace!, (ledger) => ledger.events.length === 1, within("A's trace", ctx));
			});
			let bDenied = false;
			try {
				await k.granted(principalB, whereA, projectA);
			} catch (error) {
				bDenied = /nothing given here|no access|forbidden/i.test(String(error));
			}
			let bLedgerEmpty = false;
			await k.holding(principalB, whereB, projectB, async (ref) => {
				bLedgerEmpty = ref.trace!.value.events.length === 0;
			});
			const signals = { aRecorded, bDenied, bLedgerEmpty };
			const ok = aRecorded && bDenied && bLedgerEmpty;
			return ok
				? { signals }
				: { signals, orchestrationFailure: "a project's trace leaked across sessions or was not recorded" };
		} finally {
			await k.close();
		}
	},
};

/** A readable line for one scenario's result (classification, signals and any mismatch). */
function describeResult(result: CorpusReport["results"][number]): string {
	const details = [
		`${result.scenario.family}/${result.scenario.id}: expected ${result.scenario.expect.classification}, observed ${result.classification}`,
	];
	if (result.observation.environment !== undefined) details.push(`environment: ${result.observation.environment}`);
	if (result.observation.orchestrationFailure !== undefined)
		details.push(`failure: ${result.observation.orchestrationFailure}`);
	if (result.observation.incorrectOutput !== undefined) details.push(`wrong: ${result.observation.incorrectOutput}`);
	for (const mismatch of result.mismatches)
		details.push(
			`signal ${mismatch.name}: expected ${JSON.stringify(mismatch.expected)}, got ${JSON.stringify(mismatch.actual)}`,
		);
	return details.join(" | ");
}

let report: CorpusReport | undefined;

it("runs the deterministic behavioral regression corpus and matches its frozen oracle", async () => {
	const corpus = loadCorpus();
	report = await runCorpus(corpus, drivers);
	// The summary is printed (visible with the test reporter) so the denominator and each classification are shown.
	console.log(
		`regression corpus: ${report.ok}/${report.total} ok; classifications ${JSON.stringify(report.classifications)}; families ${JSON.stringify(report.families)}`,
	);
	assert.equal(report.total, corpus.oracle.total, "the corpus runs every frozen scenario (no silent skip)");
	assert.deepEqual(report.families, corpus.oracle.families, "the family coverage matches the frozen oracle");
	assert.equal(report.failed.length, 0, `failing scenarios:\n${report.failed.map(describeResult).join("\n")}`);
	// The frozen aggregate oracle: the expected classification distribution of this suite.
	const observed: Record<string, number> = {};
	for (const [classification, count] of Object.entries(report.classifications))
		if (count > 0) observed[classification] = count;
	assert.deepEqual(
		observed,
		corpus.oracle.classifications,
		"the classification distribution matches the frozen oracle",
	);
});

it("keeps every scenario's driver present and its fixture valid", () => {
	const corpus = loadCorpus();
	const ids = new Set<string>();
	for (const scenario of corpus.scenarios) {
		assert.equal(ids.has(scenario.id), false, `duplicate scenario id ${scenario.id}`);
		ids.add(scenario.id);
		assert.notEqual(
			drivers[scenario.driver],
			undefined,
			`scenario ${scenario.id} names an unknown driver ${scenario.driver}`,
		);
		assert.ok(
			["policy_pass", "incorrect_output", "stale", "orchestration_failure", "invalid_environment"].includes(
				scenario.expect.classification,
			),
		);
	}
	assert.equal(classifyOutcome({ signals: {} }), "policy_pass", "a clean observation is a policy pass");
	assert.equal(classifyOutcome({ signals: {}, stale: true }), "stale");
	assert.equal(classifyOutcome({ signals: {}, incorrectOutput: "x" }), "incorrect_output");
	assert.equal(classifyOutcome({ signals: {}, orchestrationFailure: "x" }), "orchestration_failure");
	assert.equal(classifyOutcome({ signals: {}, environment: "x" }), "invalid_environment");
});
