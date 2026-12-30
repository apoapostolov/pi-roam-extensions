// A project on a session's worker: while the session holds one, its agents get the prompt of their role (the main
// conversation orchestrates, every other one is a thread) and the tool that sets a thread's note, and the orchestrator is
// refused calls that wait for a thread: they would hold the person's messages back.

import {
	agentTool,
	arr,
	BACKGROUND_CONTEXT,
	bool,
	type Context,
	contribute,
	defineFacet,
	type EpochMs,
	forbidden,
	int,
	invalid,
	isFullPath,
	nul,
	obj,
	oneOf,
	opt,
	type Reference,
	type SessionId,
	sleep,
	str,
	union,
	until,
	Workspace,
	type WorkspaceId,
	withCancel,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { FilePath } from "@earendil-works/pi-roam/v1/files";
import {
	type ConversationKey,
	conversationId,
	conversationKey,
	type InputAuthor,
	inputDraft,
	type Location,
	ModelChoice,
} from "@earendil-works/pi-roam/v1/harness";
import { type ProviderRows, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import type { ConversationInfo, SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import { SubagentToolsKind } from "@earendil-works/pi-roam/v1/subagents";
import type { RunEnd, RunEndApi } from "@earendil-works/pi-roam/v1/worker";
import {
	chord,
	defineExtension,
	GenerationTask,
	hold,
	hook,
	ToolTask,
	WorkerRuntime,
	withChordHost,
} from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	HarnessPlugins,
	SessionHarness,
	SessionSettings,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import {
	Complexity,
	FILES_AT_ONCE,
	Intercom,
	type ModelRole,
	NOTE_MAX,
	type Notes,
	type Outputs,
	type Pin,
	type Place,
	type ProjectFile,
	type ProjectId,
	ProjectKind,
	type Pulls,
	PullUrl,
	REPORT_DETAILS_MAX,
	REPORT_SUMMARY_MAX,
	REVIEW_REASON_MAX,
	type ReceiptDispatch,
	type ReceiptLocation,
	type ReceiptRequester,
	type ReceiptRoute,
	type ReceiptSkills,
	type ReceiptTools,
	ReportKind,
	type Reports,
	type Reviews,
	STEPS_MAX,
	Steps,
	ThreadRoles,
	type VerifiedRecordV8,
	WORKTREE_CLAIM_MAX,
	WORKTREE_REMOVAL_TOKEN_MAX,
	type Worktree,
} from "./contract.ts";
import { projectsPlugin } from "./plugin.ts";
import { openThreadKeys, openThreadNames, openThreads, queuedBlock, refusedBlock } from "./src/agents/backpressure.ts";
import { fitsNeed, measuredSpawnTokens } from "./src/agents/budget.ts";
import { cheaperModel } from "./src/agents/cheap-model.ts";
import {
	buildIntercomSource,
	INTERCOM_LIST,
	INTERCOM_SEND,
	INTERCOM_STATUS,
	intercomListTool,
	intercomSendTool,
	intercomStatusTool,
	readIntercomProjectSnapshot,
} from "./src/agents/intercom.ts";
import { notHere, placeLine } from "./src/agents/places.ts";
import { NO_WAITING, type ProjectContext, projectPrompt, type ToolNames, waitsForThread } from "./src/agents/prompt.ts";
import { roleModelWrap, spawnRoleModelWrap } from "./src/agents/role-model-args.ts";
import { resolveThread, sharedWorkPrompt, sharingWith, spawnedPlace, spawnTask } from "./src/agents/shared-work.ts";
import { projectSkillsPrompt } from "./src/agents/skills-prompt.ts";
import {
	byOf,
	needsVerification,
	type RevisionInput,
	resultFingerprint,
	reviewDecisionMatches,
	revisionOf,
	SELF_VERIFY,
	settledRevisionCurrent,
	shouldAutoArchive,
	threadNamed,
	type Verdict,
	verdictState,
	workFingerprint,
} from "./src/agents/verify.ts";
import {
	applyWorktree,
	BRANCH_PATTERN,
	inspectWorktree,
	keepingAlive,
	REPO_PATTERN,
	removeWorktree,
	worktreeClaimTtlMs,
	worktreePlanProblem,
	worktreeRemovalRenewMs,
	worktreeRemovalTtlMs,
	worktreeStructureProblem,
} from "./src/agents/worktrees.ts";
import { pullsIn } from "./src/pull-requests/pulls-in.ts";
import {
	ADMISSION_AFTER_MAX,
	ADMISSION_ID_MAX,
	ADMISSION_NAME_MAX,
	ADMISSION_PRIORITY_MAX,
	ADMISSION_PRIORITY_MIN,
	ADMISSION_REASON_MAX,
	ADMISSION_TASK_MAX,
	ADMISSION_TOOL_MAX,
	ADMISSION_TOOLS_MAX,
	type AdmissionLimits,
	type Admissions,
	dispatchKeyOf,
	EMPTY_ADMISSIONS,
	type IntentPlace,
} from "./src/shared/admission.ts";
import { RECALL_LIMIT_MAX, recallKnowledge } from "./src/shared/context-budget.ts";
import { Classifiers } from "./src/shared/decision-contract.ts";
import { sameFolder } from "./src/shared/folders.ts";
import { intercomBusyKeys, intercomExecutingBase, intercomWakeFor } from "./src/shared/intercom.ts";
import { intercomRetryToken, intercomSenderToken } from "./src/shared/intercom-auth.ts";
import { samePin } from "./src/shared/items.ts";
import { activeKnowledge } from "./src/shared/knowledge.ts";
import { reportNotice } from "./src/shared/notices.ts";
import { classifyOutboxError, outboxErrorMessage, outboxSubmissionRequestId } from "./src/shared/outbox.ts";
import {
	type Classification,
	classifierRequest,
	classifierVerdict,
	complexityOf,
	offeredRole,
	parseRoleSpec,
	resolveEffectiveRoles,
	resolveRoleEntry,
	roleIdentifier,
	roleLevel,
	roleLine,
	roleProfile,
	roleSkillsPrompt,
	withRoleTask,
} from "./src/shared/roles.ts";
import { threadStanding } from "./src/shared/threads.ts";
import {
	aggregateRunUsage,
	runSettledEvent,
	spawnRoutedEvent,
	sumUsage,
	TRACE_SCHEMA_VERSION,
	type TraceEvent,
	type TraceFallback,
	type TraceRoute,
	type TraceUsage,
	traceRef,
	usageOf,
} from "./src/shared/trace.ts";

const NOTE = agentTool(ProjectKind.name, "note");
const REPORT = agentTool(ProjectKind.name, "report");
const ADD_FILES = agentTool(ProjectKind.name, "add-files");
const REMEMBER = agentTool(ProjectKind.name, "remember");
const EDIT_MEMORY = agentTool(ProjectKind.name, "edit-memory");
const MAKE_WORKTREE = agentTool(ProjectKind.name, "make-worktree");
const BIND_WORKTREE = agentTool(ProjectKind.name, "bind-worktree");
const REMOVE_WORKTREE = agentTool(ProjectKind.name, "remove-worktree");
const VERIFY = agentTool(ProjectKind.name, "verify");
const LEARN = agentTool(ProjectKind.name, "learn");
const UNLEARN = agentTool(ProjectKind.name, "unlearn");
const RECALL = agentTool(ProjectKind.name, "recall-knowledge");
const RESOLVE_ROLE = agentTool(ProjectKind.name, "resolve-role");
const START_INTENT = agentTool(ProjectKind.name, "start-intent");
const HOLD_FOR_PERSON = agentTool(ProjectKind.name, "hold-for-person");

const UPDATE_TOOL = agentTool(SubagentToolsKind.name, "update");
const NAMES: ToolNames = {
	spawn: agentTool(SubagentToolsKind.name, "spawn"),
	send: agentTool(SubagentToolsKind.name, "send"),
	stop: agentTool(SubagentToolsKind.name, "stop"),
	ask: agentTool(Workspace.name, "ask"),
	note: NOTE,
	report: REPORT,
	addFiles: ADD_FILES,
	remember: REMEMBER,
	editMemory: EDIT_MEMORY,
	makeWorktree: MAKE_WORKTREE,
	bindWorktree: BIND_WORKTREE,
	removeWorktree: REMOVE_WORKTREE,
	verify: VERIFY,
	holdForPerson: HOLD_FOR_PERSON,
	learn: LEARN,
	unlearn: UNLEARN,
	recallKnowledge: RECALL,
	resolveRole: RESOLVE_ROLE,
	startIntent: START_INTENT,
	intercomList: INTERCOM_LIST,
	intercomSend: INTERCOM_SEND,
	intercomStatus: INTERCOM_STATUS,
};

/** One routing decision's fresh offered-model snapshot and the effective roles derived from it (one read). */
type RoleSnapshot = {
	readonly rows: readonly ProviderRows[] | undefined;
	readonly roles: readonly ModelRole[];
};

export default defineFacet((host) => {
	contribute(host, projectsPlugin.id("project-part"), (self) => {
		// The orchestrator names a model role as `model` on the subagents' `spawn` and `update`. Their own schema takes
		// a model choice or null and would refuse the name before the model hook below swaps it for the role's model, so
		// the wrap widens `model` to take a role's name too and refuses a name no hook swapped.
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: projectsPlugin.id("role-model"),
				wraps: [spawnRoleModelWrap(NAMES.spawn), roleModelWrap(UPDATE_TOOL)],
			}),
		]);
		const settings = self.registry(SessionSettings);
		const sessionHarnesses = self.registry(SessionHarness);
		/** The session worker's runtime (its host), captured in the factory for detached background trace writes. */
		const workerRuntime = self.registry(WorkerRuntime);
		/** Whether a conversation is the orchestrator's; `undefined` while the session's settings aren't known. */
		const orchestrates = (conversation: Parameters<typeof conversationKey>[0]) => {
			const now = settings.value;
			return now?.known === true ? conversationKey(conversation) === now.main : undefined;
		};
		/** Where a conversation works: its own choice, else the main one's, else the session's. */
		const locationOf = (conversation: Parameters<typeof conversationKey>[0]) => {
			const now = settings.value;
			if (now?.known !== true) return null;
			const own = now.conversations.get(conversationKey(conversation))?.location;
			if (own !== undefined) return own;
			const main = now.conversations.get(now.main)?.location;
			return main === undefined ? now.location : main;
		};
		/** How many threads that aren't resolved work on each machine. */
		const threadsOn = (machine: string) => {
			const now = settings.value;
			if (now?.known !== true) return 0;
			return [...now.conversations].filter(
				([key, { name, archived, location }]) =>
					name !== undefined &&
					archived !== true &&
					(location ?? locationOf(conversationId(key)))?.machine === machine,
			).length;
		};
		/** Threads start only on the machines the person ticked. */
		const onlyPlaces = hook(ToolTask, {
			beforeTool: async (call, api) => {
				if (call.name !== NAMES.spawn || orchestrates(api.conversationId) !== true) return undefined;
				const asked = (call.arguments as { readonly location?: { readonly machine?: string } }).location?.machine;
				const why = notHere(asked ?? locationOf(api.conversationId)?.machine, placesNow());
				return why === undefined ? undefined : { block: why };
			},
		});
		/** Where the session's agents work, for reading their offered models. */
		let workspaceNow: () => WorkspaceId | undefined = () => undefined;
		/** The session's id, as the worker holds it (the project thing lives in a session workspace). */
		let sessionNow: () => SessionId | undefined = () => undefined;
		/** The role chosen for each in-flight `spawn`/`update` call, consumed once the tool settles. */
		const pendingRoles = new Map<
			string,
			{ readonly name: string; readonly level: "minimal" | "standard" | "high" } | undefined
		>();
		/**
		 * The dispatch receipt prepared for each in-flight `spawn`/`update` call, consumed once the tool settles and the
		 * new (or updated) thread's conversation is known. Only admitted structured metadata: never task or prompt text.
		 */
		const pendingReceipts = new Map<string, ReceiptDispatch>();
		/**
		 * What each thread was last asked to do (its spawn task, or a later message sent to it): by conversation key once
		 * known, and by the thread's name from the moment the tool is called, because a new thread's first prompt can render
		 * before the spawn's after-tool hook runs. Bounded and in memory only: it scores which of the project's knowledge
		 * entries the thread's prompt section lists. Never persisted, never read from a transcript.
		 */
		const taskSnapshots = new Map<ConversationKey, string>();
		const taskNames = new Map<string, string>();
		const TASK_SNAPSHOTS_KEPT = 200;
		const TASK_SNAPSHOT_CHARS = 4_000;
		const rememberTask = (conversation: ConversationKey, text: string) => {
			const trimmed = text.trim().slice(0, TASK_SNAPSHOT_CHARS);
			if (trimmed === "") return;
			taskSnapshots.delete(conversation);
			taskSnapshots.set(conversation, trimmed);
			while (taskSnapshots.size > TASK_SNAPSHOTS_KEPT) {
				const oldest = taskSnapshots.keys().next().value;
				if (oldest === undefined) break;
				taskSnapshots.delete(oldest);
			}
		};
		const rememberNamedTask = (name: string, text: string) => {
			const trimmed = text.trim().slice(0, TASK_SNAPSHOT_CHARS);
			if (trimmed === "" || name === "") return;
			taskNames.delete(name);
			taskNames.set(name, trimmed);
			while (taskNames.size > TASK_SNAPSHOTS_KEPT) {
				const oldest = taskNames.keys().next().value;
				if (oldest === undefined) break;
				taskNames.delete(oldest);
			}
		};
		/** A spawn's task seen before the thread's conversation exists, by the spawn call's id. */
		const pendingSpawnTasks = new Map<string, string>();
		/** A send's message, by the send call's id, to key it once the result names the conversation it reached. */
		const pendingSends = new Map<string, string>();
		/**
		 * The rendered plugin-owned project prompt section for `role`, with `query` scoring its knowledge: handed in by the
		 * project part below so a spawn is screened against the section it will really get, not a fixed guess.
		 */
		let sectionFor: (role: "orchestrator" | "thread", query: string) => string = () => "";
		/** The dispatch intents start_intent launched a nested spawn for, by that start_intent call's own id. */
		const pendingDispatch = new Map<
			string,
			{ readonly project: ProjectId; readonly intentId: string; readonly dispatchId: string }
		>();
		/** The admission reservation an admitted spawn's result attaches (or its failure cancels), by the spawn call's id. */
		const pendingAdmission = new Map<
			string,
			{ readonly project: ProjectId; readonly id: string; readonly dispatchId: string }
		>();
		/** Spawn calls the admission gate queued as an intent: their settled trace outcome is `queued`, not `blocked`. */
		const pendingSpawnQueued = new Set<string>();
		const PENDING_SPAWN_QUEUED_KEPT = 128;
		/** One generation attempt's measured responses (keyed by conversation and the generation task id). */
		type AttemptUsage = {
			readonly conversation: ConversationKey;
			readonly usage: TraceUsage;
			readonly responses: number;
			readonly durationMs?: number;
			readonly seen: Set<string>;
		};
		/**
		 * Per-attempt usage measured from `GenerationTask.afterResponse`, keyed `${conversation}#${generation task id}`: each
		 * generation attempt of a run (a tool round, the final answer) accumulates only its own responses, and a replayed
		 * hook call for the same terminal message is not counted twice. Bounded and process-local; a run whose earlier
		 * attempts were not observed (a resumed run, a restart) or whose history is longer than the bound stays unknown.
		 */
		const attemptUsage = new Map<string, AttemptUsage>();
		/** Each conversation's attempt keys in order since its last run end, and whether attempts overflowed the bound. */
		const conversationAttempts = new Map<ConversationKey, { readonly keys: string[]; overflow: boolean }>();
		const RUN_USAGE_KEPT = 64;
		const ATTEMPTS_PER_CONVERSATION_KEPT = 128;
		const RESPONSES_PER_ATTEMPT_KEPT = 64;
		/** The most committed run entries read to verify a run's measured response count; more history stays unknown. */
		const MAX_RUN_ENTRIES = 256;
		/** How long an unawaited trace write may take before it is aborted (never delays a caller). */
		const traceWriteTimeoutMs = (): number => {
			const ms = Number(process.env.PROJECT_ORCHESTRATOR_TRACE_TIMEOUT_MS);
			return Number.isFinite(ms) && ms > 0 ? ms : 5_000;
		};
		/** A stable signature of one terminal provider message, so a replayed `afterResponse` is not counted twice. */
		const responseSignature = (message: {
			readonly responseId?: string;
			readonly timestamp?: number;
			readonly stopReason?: string;
			readonly model?: string;
			readonly content?: readonly unknown[];
		}): string =>
			`${message.responseId ?? ""}|${message.timestamp ?? 0}|${message.stopReason ?? ""}|${message.model ?? ""}|${message.content?.length ?? 0}`;
		/** Records one terminal response under its conversation and generation attempt (bounded, never throw). */
		const rememberResponse = (
			conversation: ConversationKey,
			taskId: string,
			message: {
				readonly usage?: unknown;
				readonly stopReason?: string;
				readonly responseId?: string;
				readonly timestamp?: number;
				readonly model?: string;
				readonly content?: readonly unknown[];
				readonly durationMs?: number;
			},
		) => {
			const key = `${conversation}#${taskId}`;
			const signature = responseSignature(message);
			const before = attemptUsage.get(key);
			if (before?.seen.has(signature)) return;
			const usage = usageOf(
				message.usage,
				message.stopReason === undefined ? {} : { stopReason: message.stopReason },
			);
			const duration = typeof message.durationMs === "number" ? message.durationMs : undefined;
			const seen = before?.seen ?? new Set<string>();
			if (seen.size < RESPONSES_PER_ATTEMPT_KEPT) seen.add(signature);
			const next: AttemptUsage =
				before === undefined
					? {
							conversation,
							usage,
							responses: 1,
							seen,
							...(duration === undefined ? {} : { durationMs: duration }),
						}
					: {
							conversation,
							usage: sumUsage(before.usage, usage),
							responses: before.responses + 1,
							seen,
							...(before.durationMs === undefined && duration === undefined
								? {}
								: { durationMs: (before.durationMs ?? 0) + (duration ?? 0) }),
						};
			attemptUsage.delete(key);
			attemptUsage.set(key, next);
			let list = conversationAttempts.get(conversation);
			if (list === undefined) list = { keys: [], overflow: false };
			else conversationAttempts.delete(conversation);
			if (!list.keys.includes(key)) {
				if (list.keys.length >= ATTEMPTS_PER_CONVERSATION_KEPT) list.overflow = true;
				else list.keys.push(key);
			}
			conversationAttempts.set(conversation, list);
			while (attemptUsage.size > RUN_USAGE_KEPT * 4) {
				const oldest = attemptUsage.keys().next().value;
				if (oldest === undefined) break;
				attemptUsage.delete(oldest);
			}
			while (conversationAttempts.size > RUN_USAGE_KEPT) {
				const oldest = conversationAttempts.keys().next().value;
				if (oldest === undefined) break;
				const dropped = conversationAttempts.get(oldest);
				conversationAttempts.delete(oldest);
				for (const stale of dropped?.keys ?? []) attemptUsage.delete(stale);
			}
		};
		/** Takes the conversation's attempts for one run end (all of them are since its previous run end). */
		const takeRunAttempts = (conversation: ConversationKey) => {
			const list = conversationAttempts.get(conversation);
			conversationAttempts.delete(conversation);
			const attempts: { readonly usage: TraceUsage; readonly responses: number }[] = [];
			let durationMs: number | undefined;
			for (const key of list?.keys ?? []) {
				const attempt = attemptUsage.get(key);
				if (attempt === undefined) continue;
				attemptUsage.delete(key);
				attempts.push({ usage: attempt.usage, responses: attempt.responses });
				if (attempt.durationMs !== undefined) durationMs = (durationMs ?? 0) + attempt.durationMs;
			}
			return { attempts, overflow: list?.overflow === true, durationMs };
		};
		/**
		 * The number of committed assistant responses in the run `end` reports, read from its committed history; undefined
		 * when the history could not be read or is longer than `MAX_RUN_ENTRIES` (completeness unknown).
		 */
		const countRunResponses = async (api: RunEndApi, end: RunEnd, context: Context): Promise<number | undefined> => {
			const first = end.first;
			const last = end.last;
			if (first === undefined || last === undefined) return end.kind === "answered" ? undefined : 0;
			const page = await api.entries(
				{ minEntryId: first, maxEntryId: last, order: "ascending" },
				MAX_RUN_ENTRIES,
				undefined,
				context,
			);
			if (page.next !== undefined) return undefined;
			let count = 0;
			for (const entry of page.items)
				if ((entry.model ?? []).some((message) => (message as { readonly role?: unknown }).role === "assistant"))
					count++;
			return count;
		};
		/**
		 * Records one metadata-only trace event on the project without blocking the caller: the chord write runs in the
		 * background with a bounded timeout and every failure is swallowed, so a slow, refusing or failed trace write can
		 * never delay or fail the spawn, report, stop or router that described it.
		 */
		const traceNow = (project: ProjectId, event: TraceEvent): void => {
			let background: Context | undefined;
			try {
				// Detached from the hook/tool context so a write still in flight when the hook returns is not cancelled with it.
				background = withChordHost(workerRuntime.value.host, BACKGROUND_CONTEXT);
			} catch {
				background = undefined;
			}
			if (background === undefined) return;
			// A real abortable call: when the timeout fires the bounded context is cancelled, aborting the write so it cannot
			// commit a late side effect; the server's delayed trace write also checks its abort signal before committing.
			const { context: bounded, cancel } = withCancel(background);
			let timer: ReturnType<typeof setTimeout> | undefined;
			const write = chord(async (ctx) => {
				const write = await getThingWith(ProjectKind, project, "write", ctx);
				await write.recordTrace({ event }, ctx);
			}, bounded).then(
				() => undefined,
				() => undefined,
			);
			timer = setTimeout(() => {
				cancel(new Error("projects: the trace write timed out"));
			}, traceWriteTimeoutMs());
			void write.finally(() => {
				if (timer !== undefined) clearTimeout(timer);
			});
		};
		/** Remembers how many spawn calls were queued, keeping the set bounded (an unsettled call cannot grow it). */
		const rememberQueuedSpawn = (callId: string) => {
			pendingSpawnQueued.delete(callId);
			while (pendingSpawnQueued.size >= PENDING_SPAWN_QUEUED_KEPT) {
				const oldest = pendingSpawnQueued.values().next().value;
				if (oldest === undefined) break;
				pendingSpawnQueued.delete(oldest);
			}
			pendingSpawnQueued.add(callId);
		};
		/**
		 * The worktree claim a spawn's location took on the server, keyed by the spawn call's id: the after-tool hook binds
		 * the new thread to it when the spawn settles and drops the claim when the spawn failed or returned no thread. The
		 * server's claim is the authority (it expires on its own); this map only remembers which claim to settle and is
		 * bounded and pruned so a call whose hooks never settle cannot grow it.
		 */
		const pendingWorktreeClaims = new Map<
			string,
			{
				readonly project: ProjectId;
				readonly id: string;
				readonly by: ConversationKey;
				readonly claim: string;
				readonly main?: ConversationKey;
				readonly at: number;
			}
		>();
		/** How many unsettled spawn claims the map keeps; older ones are dropped (their server claims expire on their own). */
		const WORKTREE_CLAIMS_KEPT = 64;
		/** The server claim id of a spawn call: its call id, clamped to the record's bound. */
		const claimIdOf = (callId: string): string => callId.slice(0, WORKTREE_CLAIM_MAX);
		/**
		 * Drops the pending spawn claim of `callId` on the server and forgets it: called when a spawn is blocked after its
		 * claim was taken (a later hook refused it) or failed, so the worktree is free for the next spawn at once. A
		 * no-op when the call holds no claim; the server claim would expire on its own anyway.
		 */
		const dropWorktreeClaim = async (callId: string, context: Context) => {
			const pending = pendingWorktreeClaims.get(callId);
			if (pending === undefined) return;
			pendingWorktreeClaims.delete(callId);
			try {
				await chord(async (ctx) => {
					const write = await getThingWith(ProjectKind, pending.project, "write", ctx);
					await write.releaseWorktreeClaim({ id: pending.id, claim: pending.claim, by: pending.by }, ctx);
				}, context);
			} catch {
				// The claim expires on its own; nothing about a refused spawn should fail on the cleanup.
			}
		};
		/**
		 * Remembers the claim a spawn's location took, forgetting expired ones and keeping the map bounded: a call whose
		 * after-tool hook never runs cannot grow it.
		 */
		const rememberWorktreeClaim = (
			callId: string,
			claim: {
				readonly project: ProjectId;
				readonly id: string;
				readonly by: ConversationKey;
				readonly claim: string;
				readonly main?: ConversationKey;
			},
		) => {
			pendingWorktreeClaims.delete(callId);
			const now = Date.now();
			for (const [key, held] of pendingWorktreeClaims) {
				if (now - held.at > worktreeClaimTtlMs()) pendingWorktreeClaims.delete(key);
			}
			while (pendingWorktreeClaims.size >= WORKTREE_CLAIMS_KEPT) {
				const oldest = pendingWorktreeClaims.keys().next().value;
				if (oldest === undefined) break;
				pendingWorktreeClaims.delete(oldest);
			}
			pendingWorktreeClaims.set(callId, { ...claim, at: now });
		};
		/** The session's offered models last read successfully, for the sync effective-role view in prompts. */
		let offeredCache: readonly ProviderRows[] | undefined;
		/**
		 * The project's effective model roles as held last (the session's offered models last read included): what the
		 * sync prompt sections and thread-role reminder read. Async routing reads fresh rows and updates this cache.
		 */
		let rolesNow: () => readonly ModelRole[] = () => [];
		/**
		 * The project's effective roles read against one fresh offered-model snapshot for a route or resolve_role. The
		 * snapshot is the single per-decision inventory read: missing/failed reads stay `undefined` (unknown), never the
		 * stale prompt cache.
		 */
		let roleSnapshotFor: (context: Context) => Promise<RoleSnapshot> = async () => ({
			rows: undefined,
			roles: [],
		});
		/** The session's thread-role assignments, held live while this session's project part is installed. */
		let threadRoles: Reference<typeof ThreadRoles> | undefined;
		/** The server-issued secret bound to this worker incarnation, and the bind in flight (never sent to models). */
		let intercomSecret: string | undefined;
		let intercomBind: Promise<string> | undefined;
		const ensureIntercomSecret = async (context: Context): Promise<string> => {
			if (intercomSecret !== undefined) return intercomSecret;
			if (intercomBind === undefined) {
				const session = sessionNow();
				if (session === undefined)
					throw invalid("args", "projects: this session is not known yet: try again in a moment");
				intercomBind = chord(async (ctx) => {
					const intercom = await ctx.get(Intercom, { session });
					return (await intercom.bind({}, ctx)).secret;
				}, context).then(
					(secret) => {
						intercomSecret = secret;
						return secret;
					},
					(error: unknown) => {
						intercomBind = undefined;
						throw error;
					},
				);
			}
			return await intercomBind;
		};
		/** Whether the project classifies a spawn without a model into a role. */
		let classifyNow: () => boolean = () => false;
		/** What a spawn without a model does when the default role has no model offered: cheapest model or refused. */
		let unavailableDefaultNow: () => "continue" | "refuse" = () => "continue";
		/** The project's goal, as the classifier reads it beside the task. */
		let goalNow: () => string = () => "";
		/**
		 * The role `task` is classified into, only when the project asks for classification and the classifier is sure:
		 * one bounded call to the Decision API's `Classifiers` remote, none of its failures (missing plugin, no provider,
		 * error, timeout, low confidence, unknown role) ever reaching the caller.
		 */
		/**
		 * The role `task` is classified into, only when the project asks for classification and the classifier is sure,
		 * with the bounded fallback category when it is not (so the trace says why a spawn fell back). One short call to
		 * the Decision API's `Classifiers` remote; none of its failures ever reaches the caller.
		 */
		const classifiedRoleFor = async (
			args: { readonly task?: unknown; readonly name?: unknown },
			roles: readonly ModelRole[],
			context: Context,
		): Promise<{
			readonly role?: string;
			readonly level?: "minimal" | "standard" | "high";
			readonly category: TraceFallback;
		}> => {
			if (roles.length === 0 || typeof args.task !== "string" || args.task.trim() === "")
				return { category: "none" };
			const request = classifierRequest({
				task: args.task,
				name: typeof args.name === "string" ? args.name : "",
				goal: goalNow(),
				roles,
			});
			// The stage tells apart a missing/unreachable Decision remote from a rejected call and from a genuine deadline.
			const outcome = await withinDeadline(
				CLASSIFY_DEADLINE_MS,
				chord(
					async (
						ctx,
					): Promise<
						| { readonly stage: "missing" }
						| { readonly stage: "rejected" }
						| { readonly stage: "answered"; readonly result: Classification }
					> => {
						// Resolving the remote is its own short stage: a missing/unavailable Decision plugin leaves `ctx.get` waiting
						// unbound, which must read as `classifier_unavailable`, never as the provider's own genuine timeout below.
						let classifiers: Awaited<ReturnType<typeof ctx.get<typeof Classifiers>>>;
						try {
							const resolved = await withinDeadline(CLASSIFY_GET_DEADLINE_MS, ctx.get(Classifiers, {}));
							if (resolved.kind !== "settled") return { stage: "missing" };
							classifiers = resolved.value;
						} catch {
							return { stage: "missing" };
						}
						try {
							return { stage: "answered", result: (await classifiers.classify(request, ctx)) as Classification };
						} catch {
							return { stage: "rejected" };
						}
					},
					context,
				),
			);
			if (outcome.kind === "timeout") return { category: "classifier_timeout" };
			if (outcome.kind === "rejected") return { category: "classifier_error" };
			if (outcome.value.stage === "missing") return { category: "classifier_unavailable" };
			if (outcome.value.stage === "rejected") return { category: "classifier_error" };
			return classifierVerdict(outcome.value.result, roles);
		};
		/**
		 * One fresh read of the models the session's agents are offered, or none while they can't be read (missing or
		 * failed: unknown). Also updates the sync prompt cache; routing decisions read it once and pass that snapshot on.
		 */
		const offeredRows = async (context: Context): Promise<readonly ProviderRows[] | undefined> => {
			// Diagnostic test knob: makes an inventory read fail (missing/failure -> unknown), as an unavailable
			// SessionModels read would, without touching the stale prompt cache.
			if (process.env.PROJECT_ORCHESTRATOR_MODELS_FAIL === "1") {
				offeredCache = undefined;
				return undefined;
			}
			const workspace = workspaceNow();
			if (workspace === undefined) {
				offeredCache = undefined;
				return undefined;
			}
			try {
				const rows = await chord(async (ctx) => {
					const models = await ctx.get(SessionModels, { workspace, agents: "own" });
					return models.list === undefined ? undefined : await models.list({}, ctx);
				}, context);
				offeredCache = rows;
				return rows;
			} catch {
				offeredCache = undefined;
				return undefined;
			}
		};
		/**
		 * Role `role`'s model as the session offers it: its own model when the session offers it, else its first offered
		 * backup, in order, the thinking clamped to a level the model has; `backup` is that backup's index when one ran. A
		 * refusal naming the role when the session offers none of its models. No offered rows to check against: the role's
		 * own choice, as given (and no backup index is known).
		 */
		const roleModel = (
			role: ModelRole,
			rows: readonly ProviderRows[] | undefined,
		):
			| {
					readonly model: ModelRole["model"];
					readonly backup?: number;
					readonly resolved: Omit<ReceiptRoute, "via" | "role">;
			  }
			| { readonly block: string } => {
			if (rows === undefined)
				return {
					model: role.model,
					resolved: { requested: role.model, chosen: role.model, inventory: "unknown" },
				};
			const offered = offeredRole(rows, role);
			if (offered !== undefined)
				return {
					model: offered.model,
					...(offered.backup === undefined ? {} : { backup: offered.backup }),
					resolved: {
						requested: role.model,
						chosen: offered.model,
						...(offered.backup === undefined ? {} : { fallback: offered.backup }),
						inventory: "known",
					},
				};
			const backups = role.fallbacks?.length ?? 0;
			const nor = backups === 0 ? "" : ` (nor are its ${backups} backup${backups === 1 ? "" : "s"})`;
			return {
				block: `projects: the model role "${role.name}" is set to ${role.model.provider}/${role.model.model}, which is not offered in this session${nor}; ask the person to pick another model for that role in the project's Settings (or in Pi's default roles, if the project uses them).`,
			};
		};
		/**
		 * Threads get their model by role or by default: `model: "<role name>"` on the orchestrator's `spawn` or `update`
		 * becomes that role's model — its own when the session offers it, else its first offered backup; no `model` on
		 * `spawn` is the default role's model the same way, else the cheapest offered model cheaper than the orchestrator's;
		 * an explicit model (or `null`) is left as given. A spawn given a role whose profile has a playbook also gets that
		 * playbook appended to its task. Every spawn routing decision records one metadata-only `spawn_routed` trace event
		 * (route source, backup index, bounded fallback category); a refused routing records it with outcome `refused`.
		 */
		/**
		 * The provider and model id of a model choice as the spawn arguments carry it (a plain `{ provider, model }`
		 * object), when `value` looks like one.
		 */
		const modelChoiceOf = (value: unknown): { readonly provider: string; readonly model: string } | undefined => {
			if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
			const choice = value as { readonly provider?: unknown; readonly model?: unknown };
			if (typeof choice.provider !== "string" || typeof choice.model !== "string") return undefined;
			return { provider: choice.provider, model: choice.model };
		};
		/**
		 * A note appended to a spawn's task when the model chosen for the thread (an explicit model object, a role's model
		 * or the default role's) cannot hold the measured spawn in its context window: the choice is kept — never
		 * silently switched — and the thread is told the window and the measured need so it can keep the work narrow or
		 * ask the orchestrator to split it. An unoffered or unknown model stays quiet: there is nothing to measure against.
		 */
		const narrowModelNote = (
			model: unknown,
			task: unknown,
			rows: readonly ProviderRows[] | undefined,
		): string | undefined => {
			if (typeof task !== "string" || task.trim() === "") return undefined;
			const choice = modelChoiceOf(model);
			if (choice === undefined) return undefined;
			if (rows === undefined) return undefined;
			const info = rows
				.find((row) => row.provider === choice.provider)
				?.models.find((one) => one.model === choice.model);
			if (info === undefined) return undefined;
			const needed = measuredSpawnTokens({ task, section: sectionFor("thread", task) });
			// One reservation: the measured need plus the margin against the window (never the need twice).
			if (fitsNeed(info, needed)) return undefined;
			return `\n\nNote from the project: the model chosen for this thread (${choice.provider}/${choice.model}) has a context window of ${info.contextWindow} tokens, and this task with the project's context needs about ${needed} tokens; it was kept as chosen. Keep the work narrow, or tell the orchestrator to split it across threads.`;
		};
		const threadModel = hook(ToolTask, {
			beforeTool: async (call, api, context) => {
				const isSpawn = call.name === NAMES.spawn;
				const isUpdate = call.name === UPDATE_TOOL;
				if ((!isSpawn && !isUpdate) || orchestrates(api.conversationId) !== true) return undefined;
				pendingRoles.delete(call.id);
				pendingReceipts.delete(call.id);
				// A spawn refused here must not keep the worktree claim the placement hook took before this hook ran.
				const refuse = async (block: string) => {
					pendingRoles.delete(call.id);
					pendingReceipts.delete(call.id);
					await dropWorktreeClaim(call.id, context);
					return { block };
				};
				const project = projectNow();
				const args = (call.arguments ?? {}) as {
					readonly model?: unknown;
					readonly task?: unknown;
					readonly location?: unknown;
				};
				// One fresh offered-model snapshot and its effective roles for this whole spawn/update decision.
				let snapshotPromise: Promise<RoleSnapshot> | undefined;
				const snapshot = () => {
					snapshotPromise ??= roleSnapshotFor(context);
					return snapshotPromise;
				};
				// Who asked, as far as this worker can prove: the calling conversation (never a person's name).
				const caller = conversationKey(api.conversationId);
				/** One metadata-only `spawn_routed` trace event for a spawn's routing decision (never for an update). */
				const traceRoute = async (fields: {
					readonly route: TraceRoute;
					readonly outcome: "routed" | "refused" | "none";
					readonly fallback: TraceFallback;
					readonly backupIndex?: number;
					readonly requestedLevel?: "minimal" | "standard" | "high";
					readonly resolvedLevel?: "minimal" | "standard" | "high";
					readonly levelFallback?: boolean;
				}) => {
					if (!isSpawn || project === undefined) return;
					traceNow(
						project,
						spawnRoutedEvent({ callId: call.id, conversation: caller, at: Date.now(), ...fields }),
					);
				};
				const refuseRoute = async (
					block: string,
					route: { readonly route: TraceRoute; readonly fallback: TraceFallback; readonly backupIndex?: number },
				) => {
					await traceRoute({ ...route, outcome: "refused" });
					return await refuse(block);
				};
				const known = settings.value;
				const main = known?.known === true ? known.main : undefined;
				const callerName =
					known?.known === true && caller !== main ? known.conversations.get(caller)?.name : undefined;
				const requester: ReceiptRequester = {
					conversation: caller,
					kind: known?.known === true ? (caller === main ? "orchestrator" : "thread") : "unknown",
					...(callerName === undefined ? {} : { name: callerName }),
				};
				const place =
					isSpawn && known?.known === true ? spawnedPlace(known, caller, args.location, namedMachine) : undefined;
				const location: ReceiptLocation | undefined =
					place === undefined
						? undefined
						: {
								machine: place.machine as ReceiptLocation["machine"],
								folder: place.folder as ReceiptLocation["folder"],
							};
				const base = { requester, ...(location === undefined ? {} : { location }) };
				const dispatchKind = isSpawn ? ("spawn" as const) : ("update" as const);
				const remember = (dispatch: Omit<ReceiptDispatch, "dispatch" | "requester" | "location">) => {
					pendingReceipts.set(call.id, { ...base, dispatch: dispatchKind, ...dispatch });
				};
				const routeOf = (
					via: ReceiptRoute["via"],
					role: ModelRole,
					resolved: Omit<ReceiptRoute, "via" | "role" | "level" | "requestedLevel" | "levelFallback">,
					levels: {
						readonly requestedLevel?: "minimal" | "standard" | "high";
						readonly levelFallback?: boolean;
					} = {},
				): ReceiptRoute => ({
					via,
					role: role.name,
					level: roleLevel(role),
					...(levels.requestedLevel === undefined ? {} : { requestedLevel: levels.requestedLevel }),
					...(levels.levelFallback === true ? { levelFallback: true } : {}),
					...resolved,
				});
				/** The task with the narrow-model note appended, when the chosen model cannot hold the measured spawn. */
				const withTaskNote = (
					task: unknown,
					model: unknown,
					rows: readonly ProviderRows[] | undefined,
				): string | undefined => {
					if (typeof task !== "string") return undefined;
					const note = narrowModelNote(model, task, rows);
					return note === undefined ? undefined : `${task}${note}`;
				};
				// A spawn given a role gets its playbook appended to the task; the task itself stays as given.
				const forRole = (role: ModelRole) => {
					if (!isSpawn || typeof args.task !== "string") return call.arguments;
					const task = withRoleTask(args.task, role);
					return task === args.task ? call.arguments : { ...call.arguments, task };
				};
				// A string in `model` is a role's name: the role's model replaces it before the call is validated.
				if (typeof args.model === "string") {
					const given = args.model.trim();
					const { roles: knownRoles, rows } = await snapshot();
					const spec = parseRoleSpec(given);
					const entry = resolveRoleEntry(knownRoles, spec.name, spec.level ?? "standard");
					if (entry === undefined) {
						const names = knownRoles.map(roleIdentifier).join(", ");
						return await refuseRoute(
							`projects: no model role "${args.model}" in this project. Its model roles are: ${names || "none yet"}. Leave \`model\` out to use the default role or a cheaper model.`,
							{ route: "explicit", fallback: "unknown_role" },
						);
					}
					const role = entry.role;
					const resolved = roleModel(role, rows);
					if ("block" in resolved)
						return await refuseRoute(resolved.block, { route: "explicit", fallback: "role_primary_unoffered" });
					pendingRoles.set(call.id, { name: role.name, level: roleLevel(role) });
					await traceRoute({
						route: "explicit",
						outcome: "routed",
						fallback: resolved.backup === undefined ? "none" : "role_primary_unoffered",
						...(resolved.backup === undefined ? {} : { backupIndex: resolved.backup }),
						requestedLevel: entry.requestedLevel,
						resolvedLevel: roleLevel(role),
						...(entry.levelFallback ? { levelFallback: true } : {}),
					});
					remember({
						route: routeOf("explicit-role", role, resolved.resolved, {
							requestedLevel: entry.requestedLevel,
							...(entry.levelFallback ? { levelFallback: true } : {}),
						}),
						...roleReceiptFields(role, isSpawn),
					});
					const baseArgs = { ...forRole(role), model: resolved.model };
					const task = withTaskNote((baseArgs as { readonly task?: unknown }).task, resolved.model, rows);
					return { arguments: task === undefined ? baseArgs : { ...baseArgs, task } };
				}
				// `null`: the thread follows the orchestrator's model; left as given. On `update` an explicit model
				// replaces the thread's role model, so its assigned role ends.
				if (Object.hasOwn(call.arguments ?? {}, "model")) {
					if (args.model === null) {
						if (isUpdate) pendingRoles.set(call.id, undefined);
						await traceRoute({ route: "inherit", outcome: "routed", fallback: "none" });
						remember({ route: { via: "follow-model", inventory: "unknown" } });
						return undefined;
					}
					// A model object while the project has roles is refused: roles are how this project gives a thread its
					// model, and a copied model id goes stale when a person edits a role in Settings.
					const { roles: knownRoles, rows } = await snapshot();
					if (knownRoles.length > 0) {
						const example = knownRoles[0] === undefined ? "coding" : roleIdentifier(knownRoles[0]);
						const names = knownRoles.map(roleIdentifier).join(", ");
						return await refuseRoute(
							`projects: this project gives threads their models by role, not by a model object — pass \`model\` as a role's name (a string, e.g. \`model: "${example}"\`) or leave it out, or \`null\` to follow your own model. Its model roles are: ${names}. A person can pick another model in a thread's composer.`,
							{ route: "explicit", fallback: "model_object_refused" },
						);
					}
					// No roles configured: an explicit model object is allowed, as before. Its choice is never switched,
					// but a spawn on a model too narrow for the measured work is told so in its task.
					if (isUpdate) pendingRoles.set(call.id, undefined);
					await traceRoute({ route: "explicit", outcome: "routed", fallback: "none" });
					const requested = args.model as ModelChoice;
					remember({
						route: { via: "explicit-model", requested, chosen: requested, inventory: "unknown" },
					});
					if (!isSpawn) return undefined;
					const task = withTaskNote(args.task, args.model, rows);
					return task === undefined ? undefined : { arguments: { ...call.arguments, task } };
				}
				// An update without a model changes none.
				if (!isSpawn) return undefined;
				// Why this route had to fall back (classifier failure, unoffered default): one bounded category.
				let fallbackBecause: TraceFallback | undefined;
				const { roles: knownRoles, rows } = await snapshot();
				// No model: classified into a role when the project asks for it and one fits with confidence.
				if (classifyNow()) {
					const verdict = await classifiedRoleFor(args, knownRoles, context);
					const entry =
						verdict.role === undefined
							? undefined
							: resolveRoleEntry(knownRoles, verdict.role, verdict.level ?? "standard");
					if (entry !== undefined) {
						const role = entry.role;
						const resolved = roleModel(role, rows);
						if ("model" in resolved) {
							pendingRoles.set(call.id, { name: role.name, level: roleLevel(role) });
							await traceRoute({
								route: "classifier",
								outcome: "routed",
								fallback: resolved.backup === undefined ? "none" : "role_primary_unoffered",
								...(resolved.backup === undefined ? {} : { backupIndex: resolved.backup }),
								requestedLevel: entry.requestedLevel,
								resolvedLevel: roleLevel(role),
								...(entry.levelFallback ? { levelFallback: true } : {}),
							});
							remember({
								route: routeOf("classified-role", role, resolved.resolved, {
									requestedLevel: entry.requestedLevel,
									...(entry.levelFallback ? { levelFallback: true } : {}),
								}),
								...roleReceiptFields(role, isSpawn),
							});
							const baseArgs = { ...forRole(role), model: resolved.model };
							const task = withTaskNote((baseArgs as { readonly task?: unknown }).task, resolved.model, rows);
							return { arguments: task === undefined ? baseArgs : { ...baseArgs, task } };
						}
						fallbackBecause = "classifier_role_unoffered";
					} else if (verdict.category !== "none") {
						fallbackBecause = verdict.category;
					}
				}
				// No model: the default role's model, when the session offers it (or as configured while inventory is unknown).
				const fallback = knownRoles.find((one) => one.default === true);
				if (fallback !== undefined) {
					const picked = roleModel(fallback, rows);
					if ("model" in picked) {
						pendingRoles.set(call.id, { name: fallback.name, level: roleLevel(fallback) });
						await traceRoute({
							route: "default",
							outcome: "routed",
							fallback: fallbackBecause ?? (picked.backup === undefined ? "none" : "role_primary_unoffered"),
							...(picked.backup === undefined ? {} : { backupIndex: picked.backup }),
							requestedLevel: roleLevel(fallback),
							resolvedLevel: roleLevel(fallback),
						});
						remember({
							route: routeOf("default-role", fallback, picked.resolved, { requestedLevel: roleLevel(fallback) }),
							...roleReceiptFields(fallback, isSpawn),
						});
						const baseArgs = { ...forRole(fallback), model: picked.model };
						const task = withTaskNote((baseArgs as { readonly task?: unknown }).task, picked.model, rows);
						return { arguments: task === undefined ? baseArgs : { ...baseArgs, task } };
					}
					// The default role has no offered model and the session's inventory is known: this project may refuse
					// rather than let the spawn fall through to the cheapest offered model.
					if (unavailableDefaultNow() === "refuse")
						return await refuseRoute(unavailableDefaultBlock(fallback, knownRoles), {
							route: "default",
							fallback: "default_refused",
						});
					fallbackBecause = fallbackBecause ?? "default_unoffered";
				}
				// Else the cheapest offered model cheaper than the orchestrator's own.
				const now = settings.value;
				if (now?.known !== true) {
					await traceRoute({ route: "inherit", outcome: "none", fallback: fallbackBecause ?? "cheap_none" });
					remember({ route: { via: "unknown", inventory: "unknown" } });
					return undefined;
				}
				const current = now.conversations.get(now.main)?.model ?? now.model;
				if (current === undefined || current === null) {
					await traceRoute({ route: "inherit", outcome: "none", fallback: fallbackBecause ?? "cheap_none" });
					remember({ route: { via: "follow-model", inventory: "unknown" } });
					return undefined;
				}
				if (rows === undefined) {
					await traceRoute({ route: "inherit", outcome: "none", fallback: fallbackBecause ?? "cheap_none" });
					remember({ route: { via: "follow-model", inventory: "unknown" } });
					return undefined;
				}
				// Screen the candidate against the spawn as it will really be: its task, the plugin's rendered project
				// section for a thread doing that task, Pi's unmeasured base and a reply — not a fixed 2,000-token guess.
				const task = typeof args.task === "string" ? args.task : "";
				const needed = measuredSpawnTokens({ task, section: sectionFor("thread", task) });
				const model = cheaperModel(rows, current, needed);
				if (model === undefined) {
					await traceRoute({ route: "inherit", outcome: "none", fallback: fallbackBecause ?? "cheap_none" });
					remember({ route: { via: "follow-model", inventory: "known" } });
					return undefined;
				}
				await traceRoute({ route: "cheap", outcome: "routed", fallback: fallbackBecause ?? "none" });
				remember({ route: { via: "cheaper-model", chosen: model, inventory: "known" } });
				return { arguments: { ...call.arguments, model } };
			},
		});
		/**
		 * Records the role `threadModel` chose on the session's thread-role snapshot and the call's compact dispatch
		 * receipt on the project, once the spawn or update succeeded. The `conversation` comes from the tool's result: a
		 * spawn's own conversation, or the one `update` acted on.
		 */
		const roleRecorded = hook(ToolTask, {
			afterTool: async (call, result, _api, context) => {
				const hasRole = pendingRoles.has(call.id);
				const dispatch = pendingReceipts.get(call.id);
				if (!hasRole && dispatch === undefined) return undefined;
				const role = pendingRoles.get(call.id);
				pendingRoles.delete(call.id);
				pendingReceipts.delete(call.id);
				if (result.isError === true) return undefined;
				const details = result.details;
				const conversation =
					typeof details === "object" && details !== null && !Array.isArray(details)
						? (details as { readonly conversation?: unknown }).conversation
						: undefined;
				if (typeof conversation !== "string" || conversation === "") return undefined;
				const key = conversation as ConversationKey;
				if (hasRole) {
					const session = sessionNow();
					if (session !== undefined)
						await chord(async (ctx) => {
							const held = await ctx.get(ThreadRoles, { session });
							const write = withTicks(held, "write");
							if (write !== undefined)
								await write.setRole!(
									{
										conversation: key,
										...(role === undefined ? {} : { role: role.name, level: role.level }),
									},
									ctx,
								);
						}, context);
				}
				const project = projectNow();
				if (dispatch !== undefined && project !== undefined)
					await chord(async (ctx) => {
						const write = await getThingWith(ProjectKind, project, "write", ctx);
						await write.recordReceipt({ conversation: key, dispatch }, ctx);
					}, context);
				return undefined;
			},
		});
		// Remembers what each thread was asked to do (its spawn task, and later a message sent to it), bounded and in
		// memory only: it scores which knowledge entries that thread's project prompt section lists. Never persisted or
		// read from any transcript. Both are remembered by the thread's name from the tool call on — a new thread's first
		// prompt can render before the tool's after-tool hook runs — and by conversation key once a result names it.
		const prunePending = (pending: Map<string, string>) => {
			while (pending.size > 64) {
				const oldest = pending.keys().next().value;
				if (oldest === undefined) break;
				pending.delete(oldest);
			}
		};
		const taskSnapshot = hook(ToolTask, {
			beforeTool: async (call) => {
				if (call.name === NAMES.spawn) {
					const args = call.arguments as { readonly name?: unknown; readonly task?: unknown };
					if (typeof args.task === "string" && args.task.trim() !== "") {
						pendingSpawnTasks.set(call.id, args.task);
						prunePending(pendingSpawnTasks);
						if (typeof args.name === "string") rememberNamedTask(args.name, args.task);
					}
					return undefined;
				}
				if (call.name !== NAMES.send) return undefined;
				// The native subagents `send` names its target `to` (a thread's name, or `main`) and its text `message`;
				// `name` and `text` are accepted as fallbacks for older callers.
				const args = call.arguments as {
					readonly to?: unknown;
					readonly name?: unknown;
					readonly message?: unknown;
					readonly text?: unknown;
				};
				const message =
					typeof args.message === "string" ? args.message : typeof args.text === "string" ? args.text : undefined;
				const target =
					typeof args.to === "string" ? args.to : typeof args.name === "string" ? args.name : undefined;
				if (message === undefined || target === undefined) return undefined;
				pendingSends.set(call.id, message);
				prunePending(pendingSends);
				// `main` is the orchestrator, not a thread: only a thread's name updates the ranking snapshot.
				if (target !== "main") rememberNamedTask(target, message);
				const now = settings.value;
				if (now?.known === true) {
					for (const [key, row] of now.conversations) {
						if (row.name !== target || row.archived === true) continue;
						rememberTask(key, message);
						break;
					}
				}
				return undefined;
			},
			afterTool: async (call, result) => {
				const task = pendingSpawnTasks.get(call.id) ?? pendingSends.get(call.id);
				pendingSpawnTasks.delete(call.id);
				pendingSends.delete(call.id);
				if (task === undefined || result.isError === true) return undefined;
				const conversation = spawnConversation(result);
				if (conversation !== undefined) rememberTask(conversation, task);
				return undefined;
			},
		});
		/**
		 * Records a metadata-only trace for every orchestrator spawn: `spawn_requested` when the call starts and
		 * `spawn_settled` once Durable settles it (started with its new thread, queued as an admission intent, blocked by
		 * a hook, or failed). Trace failures never block the spawn: `traceNow` swallows them. A nested spawn dispatched by
		 * `start_intent` links its request to the dispatch intent's id as `cause`.
		 */
		const spawnTrace = hook(ToolTask, {
			beforeTool: async (call, api, _context) => {
				if (call.name !== NAMES.spawn || orchestrates(api.conversationId) !== true) return undefined;
				const project = projectNow();
				if (project === undefined) return undefined;
				pendingSpawnQueued.delete(call.id);
				const dispatched = call.parent === undefined ? undefined : pendingDispatch.get(call.parent.callId);
				traceNow(project, {
					v: TRACE_SCHEMA_VERSION,
					id: traceRef(`spawn_requested:${call.id}`),
					at: Date.now() as EpochMs,
					kind: "spawn_requested",
					conversation: conversationKey(api.conversationId),
					task: traceRef(call.id),
					outcome: "requested",
					...(dispatched === undefined ? {} : { cause: traceRef(dispatched.intentId) }),
				});
				return undefined;
			},
			afterTool: async (call, result, api, _context) => {
				if (call.name !== NAMES.spawn || orchestrates(api.conversationId) !== true) return undefined;
				const project = projectNow();
				const queued = pendingSpawnQueued.delete(call.id);
				if (project === undefined) return undefined;
				const error = result.isError === true;
				const conversation = error ? undefined : spawnConversation(result);
				const outcome: "started" | "queued" | "blocked" | "failed" =
					conversation !== undefined
						? "started"
						: queued
							? "queued"
							: error && isBlockedResult(result)
								? "blocked"
								: "failed";
				traceNow(project, {
					v: TRACE_SCHEMA_VERSION,
					id: traceRef(`spawn_settled:${call.id}`),
					at: Date.now() as EpochMs,
					kind: "spawn_settled",
					conversation: conversationKey(api.conversationId),
					...(conversation === undefined ? {} : { subject: conversation }),
					task: traceRef(call.id),
					outcome,
					cause: traceRef(`spawn_requested:${call.id}`),
				});
				return undefined;
			},
		});
		/**
		 * Durable's generation hooks, used only as the observation points they are: `afterResponse` measures each terminal
		 * provider message's usage into a bounded process-local map (never awaited work, never stored there), and
		 * `onRunEnd` records one `run_settled` event per run end (post-commit, never awaited, not replayed after a crash)
		 * with the run's summed usage or explicit unknown usage. Nothing here is claimed to be durable delivery, and every
		 * failure is swallowed so a trace can never affect the run.
		 */
		const traceGeneration = hook(GenerationTask, {
			afterResponse: (message, api) => {
				try {
					rememberResponse(
						conversationKey(api.conversationId),
						String(api.taskId),
						message as {
							readonly usage?: unknown;
							readonly stopReason?: string;
							readonly responseId?: string;
							readonly timestamp?: number;
							readonly model?: string;
							readonly content?: readonly unknown[];
							readonly durationMs?: number;
						},
					);
				} catch {
					// Usage observation is best-effort and never affects the generation.
				}
			},
			onRunEnd: (end, api, context) => {
				const project = projectNow();
				if (project === undefined) return;
				const conversation = conversationKey(api.conversationId);
				let collected: ReturnType<typeof takeRunAttempts>;
				try {
					collected = takeRunAttempts(conversation);
				} catch {
					collected = { attempts: [], overflow: true, durationMs: undefined };
				}
				// onRunEnd is post-commit and unawaited: the history read and trace write happen in the background, and
				// the run's usage stays explicit unknown whenever its observed responses cannot be verified complete.
				void (async () => {
					try {
						let responsesInRun: number | undefined;
						if (!collected.overflow) {
							try {
								responsesInRun = await countRunResponses(api, end, context);
							} catch {
								responsesInRun = undefined;
							}
						}
						const aggregated = aggregateRunUsage(collected.attempts, responsesInRun);
						const event = runSettledEvent({
							taskId: String(end.taskId),
							conversation,
							kind: end.kind,
							...(end.kind === "unanswered" ? { reason: end.reason } : {}),
							at: Date.now(),
							usage: aggregated.usage,
							...(aggregated.responses === 0 ? {} : { responses: aggregated.responses }),
							...(collected.durationMs === undefined ? {} : { durationMs: collected.durationMs }),
						});
						traceNow(project, event);
					} catch {
						// Observation only: a trace failure never affects the run.
					}
				})();
			},
		});
		// One hook for the plugin's life: it applies only while the session holds a project.
		const neverWait = hook(ToolTask, {
			beforeTool: async (call, api) =>
				waitsForThread(call.name, call.arguments, NAMES) && orchestrates(api.conversationId) === true
					? { block: NO_WAITING }
					: undefined,
		});
		// A thread that would start in a folder where other open threads already work is told, in its task, to make its
		// own worktree before it changes code there.
		const sharedFolder = hook(ToolTask, {
			beforeTool: async (call, api) => {
				if (call.name !== NAMES.spawn) return undefined;
				const now = settings.value;
				if (now?.known !== true) return undefined;
				const args = call.arguments as {
					readonly name?: unknown;
					readonly task?: unknown;
					readonly location?: unknown;
				};
				if (typeof args.task !== "string") return undefined;
				const caller = conversationKey(api.conversationId);
				const place = spawnedPlace(now, caller, args.location, namedMachine);
				const others = sharingWith(now, place, { name: typeof args.name === "string" ? args.name : undefined });
				if (place === undefined || others.length === 0) return undefined;
				return {
					arguments: {
						...call.arguments,
						task: spawnTask(args.task, others, place, NAMES.makeWorktree, NAMES.bindWorktree),
					},
				};
			},
		});
		// A spawn into a provisioned, unowned worktree of this project claims it for the new thread, atomically on the
		// server so two spawns into one worktree cannot both pass; one into another thread's bound or claimed worktree
		// (or an unfinished one) is refused before the thread starts.
		const worktreePlacement = hook(ToolTask, {
			beforeTool: async (call, api, context) => {
				if (call.name !== NAMES.spawn) return undefined;
				const now = settings.value;
				const project = projectNow();
				if (now?.known !== true || project === undefined) return undefined;
				const args = call.arguments as { readonly location?: unknown };
				const caller = conversationKey(api.conversationId);
				const place = spawnedPlace(now, caller, args.location, namedMachine);
				if (place === undefined) return undefined;
				const list = await worktreesOf(project, context);
				const record = list.find((one) => one.state !== "released" && sameFolder(one.folder, place.folder));
				if (record === undefined) return undefined;
				if (record.machine !== undefined && record.machine !== place.machine)
					return {
						block: `projects: the worktree at ${record.folder} is on another machine (${record.machine}), not ${place.machine}`,
					};
				if (record.state === "reserved")
					return {
						block: `projects: the worktree at ${record.folder} is still being provisioned; call ${NAMES.makeWorktree} again`,
					};
				if (record.removal !== undefined && Date.now() - record.removal.at <= worktreeRemovalTtlMs())
					return {
						block: `projects: the worktree at ${record.folder} is being removed by another conversation; make a new worktree for this thread`,
					};
				const isMain = orchestrates(api.conversationId) === true;
				if (!isMain && record.by !== caller)
					return {
						block: `projects: the worktree at ${record.folder} was provisioned by another conversation; ask the orchestrator for one`,
					};
				const claim = claimIdOf(call.id);
				const live = record.claim;
				if (
					live !== undefined &&
					Date.now() - live.at <= worktreeClaimTtlMs() &&
					!(live.call === claim && live.by === caller)
				)
					return {
						block: `projects: the worktree at ${record.folder} is already being claimed by another spawn; make a new worktree for this thread`,
					};
				if (record.state === "bound" || record.owner !== undefined)
					return {
						block: `projects: the worktree at ${record.folder} is already bound to another thread; make a new worktree for this thread`,
					};
				try {
					await chord(async (ctx) => {
						const write = await getThingWith(ProjectKind, project, "write", ctx);
						await write.claimWorktree(
							{ id: record.id, claim, by: caller, ...(isMain ? { main: caller } : {}) },
							ctx,
						);
					}, context);
				} catch (error) {
					return { block: messageOf(error) };
				}
				rememberWorktreeClaim(call.id, {
					project,
					id: record.id,
					by: caller,
					claim,
					...(isMain ? { main: caller } : {}),
				});
				return undefined;
			},
		});
		// Once the spawn settled, its new conversation owns the worktree it was started in; a spawn that failed or
		// created no thread drops its claim so the worktree is free again.
		const worktreeClaimed = hook(ToolTask, {
			afterTool: async (call, result, _api, context) => {
				const claim = pendingWorktreeClaims.get(call.id);
				if (claim === undefined) return undefined;
				pendingWorktreeClaims.delete(call.id);
				const conversation = result.isError === true ? undefined : spawnConversation(result);
				try {
					await chord(async (ctx) => {
						const write = await getThingWith(ProjectKind, claim.project, "write", ctx);
						if (conversation === undefined)
							await write.releaseWorktreeClaim({ id: claim.id, claim: claim.claim, by: claim.by }, ctx);
						else
							await write.bindWorktree(
								{
									id: claim.id,
									owner: conversation,
									by: claim.by,
									claim: claim.claim,
									...(claim.main === undefined ? {} : { main: claim.main }),
								},
								ctx,
							);
					}, context);
				} catch {
					// The claim expires on its own (worktreeClaimTtlMs); a settled spawn is not turned into an error here.
				}
				return undefined;
			},
		});
		// The project held last: the hook below is made once, as `neverWait`.
		let held: ProjectId | undefined;
		/** A pull request a thread opens with the GitHub CLI is its output, whether or not it says so. */
		const pullsOpened = hook(ToolTask, {
			afterTool: async (call, result, api, context) => {
				const pulls = pullsIn(call.name, call.arguments, result);
				const project = held;
				if (pulls.length > 0 && project !== undefined && orchestrates(api.conversationId) === false) {
					const conversation = conversationKey(api.conversationId);
					await chord(
						async (ctx) =>
							(await getThingWith(ProjectKind, project, "write", ctx)).addPulls(
								{ conversation, pulls, opened: true },
								ctx,
							),
						context,
					);
				}
				return undefined;
			},
		});
		/**
		 * Admission before an orchestrator spawn: while the project has an open-thread or executing limit, each spawn is
		 * decided atomically by the server first. An admitted spawn holds a reservation (the call id is its operation id)
		 * that the afterTool hook below attaches to the new thread; a spawn past a limit is not started and its full
		 * intent stays durably queued (the block names the intent id, to start later with start_intent). A nested spawn
		 * that start_intent dispatched skips admission: its reservation was made for that intent. The wrap's optional
		 * `priority` and `after` arguments are read here and stripped before the subagents tool runs.
		 */
		const admissionGate = hook(ToolTask, {
			beforeTool: async (call, api, context) => {
				if (call.name !== NAMES.spawn || orchestrates(api.conversationId) !== true) return undefined;
				const project = projectNow();
				if (project === undefined) return undefined;
				const raw = (call.arguments ?? {}) as Record<string, unknown>;
				const hasExtras = Object.hasOwn(raw, "priority") || Object.hasOwn(raw, "after");
				const stripped: Record<string, unknown> = hasExtras
					? Object.fromEntries(Object.entries(raw).filter(([key]) => key !== "priority" && key !== "after"))
					: raw;
				const answerArgs = () => (hasExtras ? { arguments: stripped as never } : undefined);
				const parent = call.parent;
				if (parent !== undefined) {
					const dispatched = pendingDispatch.get(parent.callId);
					const marker = call.id.startsWith(`${parent.callId}/start:`);
					if (dispatched !== undefined || marker) {
						if (dispatched !== undefined)
							pendingAdmission.set(call.id, {
								project,
								id: dispatched.intentId,
								dispatchId: dispatched.dispatchId,
							});
						return answerArgs();
					}
				}
				const limits = admissionLimitsNow();
				if (limits.maxThreads <= 0 && limits.maxExecuting <= 0) return answerArgs();
				const now = settings.value;
				const caller = conversationKey(api.conversationId);
				const name =
					typeof raw.name === "string" && raw.name.trim() !== ""
						? raw.name.trim().slice(0, ADMISSION_NAME_MAX)
						: "thread";
				const task = typeof raw.task === "string" ? raw.task.slice(0, ADMISSION_TASK_MAX) : "";
				const contextMode = raw.context === "fork" ? "fork" : "fresh";
				const role = typeof raw.model === "string" ? raw.model.trim().slice(0, 60) : undefined;
				const chosen =
					raw.model === undefined || role !== undefined ? undefined : (raw.model as ModelChoice | null);
				const place = now?.known === true ? spawnedPlace(now, caller, raw.location, namedMachine) : undefined;
				const tools = Array.isArray(raw.tools)
					? raw.tools
							.filter((one): one is string => typeof one === "string" && one !== "")
							.map((one) => one.slice(0, ADMISSION_TOOL_MAX))
							.slice(0, ADMISSION_TOOLS_MAX)
					: raw.tools === null
						? null
						: undefined;
				const observed = await observedInventory(context);
				const decision = await chord(async (ctx) => {
					const write = await getThingWith(ProjectKind, project, "write", ctx);
					return await write.admitSpawn(
						{
							id: call.id.slice(0, ADMISSION_ID_MAX),
							name,
							caller,
							task,
							context: contextMode,
							...(role === undefined ? {} : { role }),
							...(chosen === undefined ? {} : { model: chosen }),
							...(place === undefined
								? {}
								: {
										location: {
											machine: place.machine as IntentPlace["machine"],
											folder: place.folder as IntentPlace["folder"],
										},
									}),
							...(tools === undefined ? {} : { tools }),
							dependsOn: readAfter(raw.after),
							priority: clampPriority(raw.priority),
							claim: "spawn",
							observedOpen: observed.open,
							observedNames: [...observed.names],
							observedBusy: [...observed.busy],
							observedConversations: [...observed.conversations],
						},
						ctx,
					);
				}, context);
				if (decision.admitted) {
					pendingAdmission.set(call.id, {
						project,
						id: decision.id,
						dispatchId: decision.dispatchId,
					});
					return answerArgs();
				}
				if (decision.queued) rememberQueuedSpawn(call.id);
				return {
					block: decision.queued
						? queuedBlock(decision.reason, name, decision.id)
						: refusedBlock(decision.reason, name),
				};
			},
		});
		/**
		 * Once an admitted spawn settles, its reservation is attached to the new thread's conversation (details or
		 * structured output), or failed (freeing the slot) when the spawn did not create one.
		 */
		const admissionAttached = hook(ToolTask, {
			afterTool: async (call, result, _api, context) => {
				const pending = pendingAdmission.get(call.id);
				if (pending === undefined) return undefined;
				pendingAdmission.delete(call.id);
				const failure = result.isError === true ? resultErrorText(result) : undefined;
				const conversation = failure === undefined ? spawnConversation(result) : undefined;
				await chord(async (ctx) => {
					const write = await getThingWith(ProjectKind, pending.project, "write", ctx);
					if (failure !== undefined || conversation === undefined)
						await write.failAdmission(
							{
								id: pending.id,
								dispatchId: pending.dispatchId,
								reason: failure ?? "the spawn returned no conversation",
							},
							ctx,
						);
					else await write.attachAdmission({ id: pending.id, dispatchId: pending.dispatchId, conversation }, ctx);
				}, context);
				return undefined;
			},
		});
		/** A thread's question to people is recorded, so the server can tell the orchestrator once it is settled. */
		const askedRecord = hook(ToolTask, {
			afterTool: async (call, result, api, context) => {
				if (call.name !== NAMES.ask || orchestrates(api.conversationId) !== false) return undefined;
				if (result.isError === true) return undefined;
				const project = projectNow();
				if (project === undefined) return undefined;
				const args = call.arguments as { readonly question?: unknown };
				if (typeof args.question !== "string" || args.question.trim() === "") return undefined;
				const receipt = result.structuredOutput as { readonly request?: unknown } | undefined;
				const request = typeof receipt?.request === "string" ? receipt.request.slice(0, 120) : undefined;
				const conversation = conversationKey(api.conversationId);
				const question = args.question.trim().slice(0, 400);
				await chord(
					async (ctx) =>
						(await getThingWith(ProjectKind, project, "write", ctx)).recordAsked(
							{ conversation, question, ...(request === undefined ? {} : { request }) },
							ctx,
						),
					context,
				);
				return undefined;
			},
		});
		/**
		 * Resolving a thread (`archive: true`) needs a passed verification bound to the thread's current result revision.
		 * Reads fresh project state and the live thread row every time (no cached pass): new work, a new run or changed
		 * outputs make an earlier pass stale; a failed verdict or a legacy unbound record never passes.
		 */
		const verifiedFirst = hook(ToolTask, {
			beforeTool: async (call, api, context) => {
				if (call.name !== NAMES.stop || orchestrates(api.conversationId) !== true) return undefined;
				const args = call.arguments as { readonly name?: unknown; readonly archive?: unknown };
				if (args.archive !== true || typeof args.name !== "string") return undefined;
				const now = settings.value;
				const project = projectNow();
				if (now?.known !== true || project === undefined) return undefined;
				const thread = threadNamed(now, args.name);
				if (thread === undefined || thread.archived === true) return undefined;
				const [state, fresh] = await Promise.all([
					readThreadState(thread.conversation, context),
					freshProjectState(project, context),
				]);
				const current =
					state === undefined
						? undefined
						: fingerprintOf(
								state.row,
								thread.conversation,
								fresh.outputs[thread.conversation],
								fresh.pulls,
								fresh.notes[thread.conversation]?.at,
								fresh.reports[thread.conversation]?.at,
							).fingerprint;
				const status = verdictState(fresh.verified[thread.conversation] as Verdict | undefined, current);
				if (status === "fresh-pass") return undefined;
				const at = Date.now();
				const caller = conversationKey(api.conversationId);
				const staleId = traceRef(
					`verify_invalidated:${thread.conversation}:${fresh.verified[thread.conversation]?.at ?? 0}`,
				);
				if (status === "stale") {
					traceNow(project, {
						v: TRACE_SCHEMA_VERSION,
						id: staleId,
						at: at as EpochMs,
						kind: "verify_invalidated",
						conversation: caller,
						subject: thread.conversation,
						task: traceRef(call.id),
						outcome: "stale",
					});
				}
				traceNow(project, {
					v: TRACE_SCHEMA_VERSION,
					id: traceRef(`stop_refused:${call.id}`),
					at: at as EpochMs,
					kind: "stop_refused",
					conversation: caller,
					subject: thread.conversation,
					task: traceRef(call.id),
					outcome: status,
					...(status === "stale" ? { cause: staleId } : {}),
				});
				return { block: needsVerification(args.name, status) };
			},
		});
		let placesNow: () => readonly Place[] = () => [];
		let maxThreadsNow: () => number = () => 0;
		let maxExecutingNow: () => number = () => 0;
		/** All of the project's read ticks, for the hooks that check the project's state before a call. */
		let projectNow: () => ProjectId | undefined = () => undefined;
		/** The live registry rows of the session's subagents, read from the session's agent thing. */
		let readAgentRows:
			| ((context: Context) => Promise<{
					readonly main: ConversationKey | undefined;
					readonly subagents: readonly SubagentRow[];
					readonly archivedSubagents: readonly SubagentRow[];
					readonly conversations: readonly ConversationInfo[];
			  }>)
			| undefined;
		/** The project's two admission limits as the worker holds them: 0 is unlimited for that quota. */
		const admissionLimitsNow = (): AdmissionLimits => ({
			maxThreads: maxThreadsNow(),
			maxExecuting: maxExecutingNow(),
		});
		/**
		 * The inventory the worker observes for admission (the fallback when the server cannot read the session's agent
		 * thing): the open threads from the session's settings (or the agent rows), and the conversations busy now.
		 */
		const observedInventory = async (
			context: Context,
		): Promise<{
			readonly open: number;
			readonly names: readonly string[];
			readonly busy: readonly string[];
			readonly conversations: readonly string[];
		}> => {
			const now = settings.value;
			const rows = readAgentRows === undefined ? undefined : await readAgentRows(context);
			const known = now?.known === true;
			const open = known ? openThreads(now.conversations, now.main) : (rows?.subagents.length ?? 0);
			const names = known
				? openThreadNames(now.conversations, now.main)
				: (rows?.subagents.map((row) => row.name) ?? []);
			const conversations = known
				? openThreadKeys(now.conversations, now.main)
				: (rows?.subagents.map((row) => row.conversation as string) ?? []);
			const main = known ? now.main : rows?.main;
			const busy = [
				...new Set(
					(rows?.conversations ?? [])
						.filter((row) => row.conversation !== main && row.run.kind === "busy")
						.map((row) => row.conversation as string),
				),
			];
			return { open, names, busy, conversations };
		};
		/** Archives a thread through the session's agent archive tick. */
		let archiveThreadNow:
			| ((conversation: ConversationKey, context: Context, archived?: boolean) => Promise<void>)
			| undefined;
		/** The thread's live registry row and whether it is archived; `undefined` before the session reports it. */
		const readThreadState = async (
			conversation: ConversationKey,
			context: Context,
		): Promise<{ readonly row: SubagentRow; readonly archived: boolean } | undefined> => {
			const rows =
				readAgentRows === undefined ? { subagents: [], archivedSubagents: [] } : await readAgentRows(context);
			const open = rows.subagents.find((row) => row.conversation === conversation);
			if (open !== undefined) return { row: open, archived: false };
			const archived = rows.archivedSubagents.find((row) => row.conversation === conversation);
			return archived === undefined ? undefined : { row: archived, archived: true };
		};
		/** The target thread's result revision as a fingerprint, and the raw parts it is made of. */
		const fingerprintOf = (
			row: SubagentRow,
			conversation: ConversationKey,
			output: Outputs[string] | undefined,
			pulls: Pulls,
			noteAt?: number,
			reportAt?: number,
		): { readonly fingerprint: string; readonly work: string; readonly input: RevisionInput } => {
			const input = revisionOf({ conversation, row, output, pulls, noteAt, reportAt });
			return { fingerprint: resultFingerprint(input), work: workFingerprint(input), input };
		};
		/** Fresh project read state for the verification tool and gate (never a cached pass). */
		const freshProjectState = async (project: ProjectId, context: Context) =>
			chord(async (ctx) => {
				const ref = await getThingWith(ProjectKind, project, "read", ctx);
				const [verified, outputs, pulls, notes, reports, reviews] = await Promise.all([
					until(ref.verified, (value) => value !== undefined, ctx),
					until(ref.outputs, (value) => value !== undefined, ctx),
					until(ref.pulls, (value) => value !== undefined, ctx),
					until(ref.notes, (value) => value !== undefined, ctx),
					until(ref.reports, (value) => value !== undefined, ctx),
					until(ref.reviews, (value) => value !== undefined, ctx),
				]);
				return { verified, outputs, pulls, notes, reports, reviews } as const;
			}, context);
		/** A machine `given` names, by its id or by the name the person gave it in the project's places. */
		const namedMachine = (given: string): string | undefined => {
			const places = placesNow();
			return (
				places.find((one) => one.machine === given)?.machine ?? places.find((one) => one.name === given)?.machine
			);
		};
		thingHarness(self, ProjectKind, (things, { agent, here }) => {
			const project = things.at(-1);
			held = project?.thing;
			if (project === undefined) return {};
			const read = withTicks(project.ref, "read");
			placesNow = () => read?.places.value ?? [];
			maxThreadsNow = () => read?.maxThreads.value ?? 0;
			maxExecutingNow = () => read?.maxExecuting.value ?? 0;
			projectNow = () => project?.thing;
			/** The plugin-owned project section's input as the worker reads it now; `query` scores its eligible knowledge. */
			const projectContextFor = (query: string, now: number): ProjectContext => ({
				instructions: read?.goal.value ?? "",
				memory: read?.memory.value ?? "",
				places: placesNow().map((place) => placeLine(place, threadsOn(place.machine))),
				roles: rolesNow().map(roleLine),
				classifyRoles: read?.classifierRouting.value === true,
				refuseDefault: unavailableDefaultNow() === "refuse",
				pins: (read?.pins.value ?? []).map(pinWords),
				files: unpinned(read?.files.value ?? [], read?.pins.value ?? []).map(({ path }) => path),
				maxThreads: maxThreadsNow(),
				maxExecuting: maxExecutingNow(),
				knowledge: activeKnowledge(read?.knowledge.value ?? []),
				query,
				now,
			});
			// A spawn is screened against the section a thread will really get for its task, not a fixed guess.
			sectionFor = (role, query) => {
				try {
					return projectPrompt(role, projectContextFor(query, Date.now()), NAMES);
				} catch {
					return "";
				}
			};
			readAgentRows = async (context) => {
				const agentRead = withTicks(agent, "read");
				if (agentRead === undefined)
					return { main: undefined, subagents: [], archivedSubagents: [], conversations: [] };
				const [main, subagents, archivedSubagents, conversations] = await Promise.all([
					until(agentRead.main, (value) => value !== undefined && value !== null, context),
					until(agentRead.subagents, () => true, context),
					until(agentRead.archivedSubagents, () => true, context),
					until(agentRead.conversations, () => true, context),
				]);
				return {
					main: main ?? undefined,
					subagents: subagents.rows,
					archivedSubagents: archivedSubagents.rows,
					conversations: conversations.rows,
				};
			};
			archiveThreadNow = async (conversation, context, archived = true) => {
				const archive = withTicks(agent, "archive");
				if (archive === undefined) throw forbidden("projects: the session's agents may not archive a thread here");
				await archive.archiveAgent({ conversation, archived }, context);
			};
			workspaceNow = () => here.info.value.workspace;
			sessionNow = () => here.info.value.workspace as SessionId;
			/**
			 * The project's effective roles from the stored source and Pi defaults, with the automatic suggested roles
			 * when the project follows Pi and its saved default list is empty. A server older than the roles members
			 * answers only `roles` (the project's stored list), which stays the fallback.
			 */
			const rolesFromRows = (rows: readonly ProviderRows[] | undefined): readonly ModelRole[] => {
				const now = read as
					| {
							readonly effectiveRoles?: { readonly value?: readonly ModelRole[] };
							readonly roles?: { readonly value?: readonly ModelRole[] };
							readonly rolesSource?: { readonly value?: "pi" | "project" };
							readonly piRolesState?: { readonly value?: "ready" | "loading" | "failed" };
					  }
					| undefined;
				const own = now?.roles?.value ?? [];
				const source = now?.rolesSource?.value ?? (own.length > 0 ? "project" : "pi");
				const piSaved = source === "pi" ? (now?.effectiveRoles?.value ?? []) : [];
				return resolveEffectiveRoles(source, own, piSaved, now?.piRolesState?.value, rows);
			};
			rolesNow = () => rolesFromRows(offeredCache);
			roleSnapshotFor = async (context) => {
				const rows = await offeredRows(context);
				return { rows, roles: rolesFromRows(rows) };
			};
			classifyNow = () => read?.classifierRouting.value === true;
			unavailableDefaultNow = () => read?.unavailableDefault.value ?? "continue";
			goalNow = () => read?.goal.value ?? "";
			/** Where a conversation key works: its own choice, else the main one's, else the session's; null while unknown. */
			const locationOfKey = (key: ConversationKey): Location | null | undefined => {
				const now = settings.value;
				if (now?.known !== true) return null;
				const own = now.conversations.get(key)?.location;
				if (own !== undefined) return own;
				const main = now.conversations.get(now.main)?.location;
				return main === undefined ? now.location : main;
			};
			/** Moves a thread to a worktree, never the orchestrator. */
			const moveTo = async (conversation: ConversationKey, location: Location, context: Context) => {
				const now = settings.value;
				if (now?.known !== true)
					throw invalid("args", "projects: this session's settings aren't known yet: try again in a moment");
				if (conversation === now.main) throw forbidden("projects: the orchestrator never moves into a worktree");
				const configure = withTicks(agent, "configure");
				if (configure === undefined)
					throw forbidden(
						"projects: this session cannot move a thread right now: ask the person to check the session's access",
					);
				await configure.moveLocation(
					{ conversation, location: { machine: location.machine, folder: location.folder } },
					context,
				);
			};

			return {
				description:
					"This session's project: the line each thread shows in the person's list, the project's files and shared memory, and worktrees for threads.",
				// Holds the session's thread-role assignments for this part's life, so a thread's prompt reads its
				// assigned role live without a call of its own.
				effect: async (_h, context) => {
					// Read the session's offered models once before work resumes, so the sync prompt sections (which
					// cannot await) already know the automatic suggested roles on the first turn and first spawn.
					await offeredRows(context);
					const ref = hold(ThreadRoles, { session: here.info.value.workspace as SessionId }, context);
					threadRoles = ref;
					context.abortSignal?.addEventListener(
						"abort",
						() => {
							if (threadRoles === ref) threadRoles = undefined;
						},
						{ once: true },
					);
					// The durable peer intercom outbox retries pending rows itself: server retries go through SessionControl
					// (same effective request id), while the worker re-runs full wake eligibility and atomically claims its
					// slot through the authenticated retry capability.
					void ensureIntercomSecret(context).catch(() => {});
					const harnessRegistry = sessionHarnesses;
					const retryMs = Number(process.env.PROJECT_ORCHESTRATOR_INTERCOM_RETRY_MS) || 2_000;
					const aborted = () => context.abortSignal?.aborted === true;
					void (async () => {
						while (!aborted()) {
							try {
								await sleep(retryMs, context);
							} catch {
								break;
							}
							if (aborted()) break;
							try {
								const sessionId = sessionNow();
								if (sessionId === undefined) continue;
								const secret = await ensureIntercomSecret(context);
								const retryToken = intercomRetryToken(secret);
								const due = await chord(async (ctx) => {
									const intercom = await ctx.get(Intercom, { session: sessionId });
									return await intercom.due(
										{ project: project.thing as unknown as string, limit: 10, retryToken },
										ctx,
									);
								}, context);
								if (due.length === 0) continue;
								const open = (await until(harnessRegistry, (value) => value !== undefined, context))!;
								for (const entry of due) {
									const rows = readAgentRows === undefined ? undefined : await readAgentRows(context);
									const current = settings.value;
									if (rows === undefined || current?.known !== true) continue;
									const snapshot = await readIntercomProjectSnapshot(project.thing, context);
									if (!snapshot.known) continue;
									const source = buildIntercomSource(
										entry.sender,
										current,
										rows,
										snapshot,
										undefined,
										Date.now(),
									);
									const wake =
										entry.target === undefined
											? { eligible: false, reason: "recipient thread is no longer open", wakes: false }
											: intercomWakeFor(source, entry.target);
									const claim = await chord(async (ctx) => {
										const intercom = await ctx.get(Intercom, { session: sessionId });
										return await intercom.claimRetry(
											{
												retryToken,
												id: entry.id,
												eligible: wake.eligible,
												reason: wake.reason,
												wakes: wake.wakes,
												observedBusy: intercomBusyKeys(source),
												maxExecuting: source.maxExecuting,
												executingBase: intercomExecutingBase(source),
											},
											ctx,
										);
									}, context);
									const row = claim.row;
									if (!claim.ok || row === null || row.target === undefined || row.text === undefined)
										continue;
									const senderToken = intercomSenderToken(secret, row.sender);
									try {
										await open.submit(
											row.target,
											{
												text: row.text,
												author: row.author,
												requestId: outboxSubmissionRequestId(row.author, row.id),
												whenBusy: "followUp",
											},
											context,
										);
										await chord(async (ctx) => {
											const intercom = await ctx.get(Intercom, { session: sessionId });
											await intercom.ack({ sender: row.sender, senderToken, id: row.id }, ctx);
										}, context);
									} catch (error) {
										if (aborted()) break;
										const permanent = classifyOutboxError(error) === "permanent";
										try {
											await chord(async (ctx) => {
												const intercom = await ctx.get(Intercom, { session: sessionId });
												await intercom.fail(
													{
														sender: row.sender,
														senderToken,
														id: row.id,
														error: outboxErrorMessage(error),
														permanent,
													},
													ctx,
												);
											}, context);
										} catch {}
									}
								}
							} catch {
								// The next tick tries again; the outbox row stays durable meanwhile.
							}
						}
					})();
				},
				hooks: [
					spawnTrace,
					traceGeneration,
					neverWait,
					onlyPlaces,
					admissionGate,
					sharedFolder,
					worktreePlacement,
					pullsOpened,
					threadModel,
					roleRecorded,
					taskSnapshot,
					worktreeClaimed,
					admissionAttached,
					askedRecord,
					verifiedFirst,
				],
				tools: [
					noteTool(project.thing),
					reportTool(project.thing, () => settings.value),
					intercomListTool({
						project: project.thing,
						settings: () => settings.value,
						readAgentRows,
						threadRoles: () => threadRoles,
						session: () => sessionNow(),
						secret: ensureIntercomSecret,
					}),
					intercomSendTool({
						project: project.thing,
						settings: () => settings.value,
						readAgentRows,
						threadRoles: () => threadRoles,
						session: () => sessionNow(),
						secret: ensureIntercomSecret,
					}),
					intercomStatusTool({
						project: project.thing,
						settings: () => settings.value,
						readAgentRows,
						threadRoles: () => threadRoles,
						session: () => sessionNow(),
						secret: ensureIntercomSecret,
					}),
					addFilesTool(project.thing, locationOf),
					...memoryTools(project.thing),
					verifyTool(project.thing, () => settings.value, {
						readThreadState,
						archiveThread: (conversation, context) =>
							archiveThreadNow === undefined
								? Promise.reject(new Error("projects: the session's agent archive tick is not held"))
								: archiveThreadNow(conversation, context, true),
						restoreThread: (conversation, context) =>
							archiveThreadNow === undefined
								? Promise.reject(new Error("projects: the session's agent archive tick is not held"))
								: archiveThreadNow(conversation, context, false),
						freshProjectState: (context) => freshProjectState(project.thing, context),
						fingerprintOf,
						shouldArchive: shouldAutoArchive,
					}),
					holdForPersonTool(project.thing, () => settings.value, {
						readThreadState,
						freshProjectState: (context) => freshProjectState(project.thing, context),
						fingerprintOf,
					}),
					...knowledgeTools(project.thing, () => settings.value),
					resolveRoleTool(roleSnapshotFor),
					startIntentTool({
						project: project.thing,
						settings: () => settings.value,
						observe: observedInventory,
						dispatch: pendingDispatch,
						read: async (context) =>
							await chord(async (ctx) => {
								const ref = await getThingWith(ProjectKind, project.thing, "read", ctx);
								const [admissions, maxThreads, maxExecuting] = await Promise.all([
									until(ref.admissions, (value) => value !== undefined, ctx),
									until(ref.maxThreads, (value) => value !== undefined, ctx),
									until(ref.maxExecuting, (value) => value !== undefined, ctx),
								]);
								return {
									admissions: (admissions ?? EMPTY_ADMISSIONS) as Admissions,
									maxThreads: maxThreads ?? 0,
									maxExecuting: maxExecuting ?? 0,
								};
							}, context),
					}),
					...worktreeTools({
						project: project.thing,
						settings: () => settings.value,
						locationOf: locationOfKey,
						moveTo,
					}),
				],
				prompt: [
					{
						key: "project",
						render: ({ conversationId: asking }) => {
							const main = orchestrates(asking);
							if (main === undefined) return undefined;
							// What the work at hand is about: the goal for the orchestrator; for a thread, the latest task or message
							// remembered for its conversation, else for its name (a new thread's first prompt can render before the
							// spawn's after-tool hook keyed the conversation), else the goal.
							const key = conversationKey(asking);
							const named = main
								? undefined
								: taskNames.get(
										(settings.value?.known === true
											? settings.value.conversations.get(key)?.name
											: undefined) ?? "",
									);
							const query = main
								? (read?.goal.value ?? "")
								: (taskSnapshots.get(key) ?? named ?? read?.goal.value ?? "");
							return projectPrompt(
								main ? "orchestrator" : "thread",
								projectContextFor(query, Date.now()),
								NAMES,
							);
						},
					},
					{
						// Threads that share a folder share their work: the orchestrator hands each a worktree of its own, and a
						// thread that works where another open one does makes one before it changes code.
						key: "shared-work",
						render: ({ conversationId: asking }) => {
							const main = orchestrates(asking);
							const now = settings.value;
							if (main === undefined || now?.known !== true) return undefined;
							return sharedWorkPrompt(main ? "orchestrator" : "thread", now, {
								conversation: conversationKey(asking),
								makeWorktree: NAMES.makeWorktree,
								bindWorktree: NAMES.bindWorktree,
							});
						},
					},
					{
						// The skills a person curated for the project: suggested, and which workers are told to read first.
						// Empty means no section at all, so Pi's prompt stays exactly as it was.
						key: "project-skills",
						render: ({ conversationId: asking }) => {
							const main = orchestrates(asking);
							if (main === undefined) return undefined;
							const curated = read?.skills.value ?? [];
							return projectSkillsPrompt(main ? "orchestrator" : "thread", curated);
						},
					},
					{
						// A thread's assigned role, on later turns: the required skills stay in force for the whole assignment
						// (the spawn task carries them on the first turn), with the reminder to re-check after a move and
						// report a missing skill. Never the orchestrator's own thread, and nothing for unknown or cleared
						// assignments or a role that no longer exists.
						key: "thread-role",
						render: ({ conversationId: asking }) => {
							if (orchestrates(asking) !== false) return undefined;
							const held = threadRoles;
							if (held === undefined) return undefined;
							const assigned = withTicks(held, "read");
							if (assigned === undefined) return undefined;
							const key = conversationKey(asking);
							const name = assigned.roles.value[key];
							if (name === undefined) return undefined;
							const levels = (assigned as { readonly levels?: { readonly value?: Record<string, unknown> } })
								.levels?.value;
							const role = resolveRoleEntry(rolesNow(), name, complexityOf(levels?.[key]))?.role;
							return role === undefined ? undefined : roleSkillsPrompt(role);
						},
					},
				],
			};
		});
	});
});

/**
 * The refusal of a spawn without a model while the default role has no offered model (the session's inventory is
 * known): names the role and its backups, and says what to do — fix the role in Settings, pass another role's name,
 * or `null` to follow the orchestrator's model.
 */
function unavailableDefaultBlock(role: ModelRole, roles: readonly ModelRole[]): string {
	const backups = role.fallbacks?.length ?? 0;
	const nor = backups === 0 ? "" : ` (nor are its ${backups} backup${backups === 1 ? "" : "s"})`;
	const names = roles.map(roleIdentifier).join(", ") || "none yet";
	return `projects: the default model role "${roleIdentifier(role)}" is set to ${role.model.provider}/${role.model.model}, which is not offered in this session${nor}, and this project refuses spawns without a model while the default role has no model offered. Ask the person to pick an available model for that role in Settings, pass another role's name as \`model\` (its model roles are: ${names}), or pass \`model: null\` to follow your own model.`;
}

/**
 * What the thread actually got from a chosen role's delegation profile on this dispatch, for its receipt: the
 * advisory tool allowlist, the exact skill names delivered as guidance only, and whether a playbook was appended (its
 * text is never stored). Only a spawn's task carries these; an update leaves the task history untouched (the new
 * role's skill reminder arrives in later turns' prompt, not on the update), so an update records none of them.
 */
function roleReceiptFields(
	role: ModelRole,
	delivered: boolean,
): Pick<ReceiptDispatch, "tools" | "skills" | "playbook"> {
	if (!delivered) return {};
	const tools: ReceiptTools | undefined =
		role.tools === undefined || role.tools.length === 0 ? undefined : { names: [...role.tools], policy: "advisory" };
	const names = (role.skills ?? []).filter((skill) => skill.trim() !== "");
	const skills: ReceiptSkills | undefined =
		names.length === 0 ? undefined : { names: [...names], delivery: "guidance-only" };
	const playbook = role.prompt?.trim() ? (true as const) : undefined;
	return {
		...(tools === undefined ? {} : { tools }),
		...(skills === undefined ? {} : { skills }),
		...(playbook === undefined ? {} : { playbook }),
	};
}

/** How long a role classification may hold a spawn: past the request's own 2 s timeout, still short. */
const CLASSIFY_DEADLINE_MS = 3_000;
/** How long the Decision remote itself may take to resolve before it counts as missing/unavailable (not a timeout). */
const CLASSIFY_GET_DEADLINE_MS = 750;

/**
 * Runs `work` with a deadline of `ms`, preserving how it ended: its value, a genuine timeout, or a rejection (never
 * flattened into the timeout category). A race the work loses still has its rejection absorbed here.
 */
type DeadlineOutcome<T> =
	| { readonly kind: "settled"; readonly value: T }
	| { readonly kind: "timeout" }
	| { readonly kind: "rejected" };
function withinDeadline<T>(ms: number, work: Promise<T>): Promise<DeadlineOutcome<T>> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<DeadlineOutcome<T>>((resolve) => {
		timer = setTimeout(() => resolve({ kind: "timeout" }), ms);
	});
	const safe: Promise<DeadlineOutcome<T>> = work.then(
		(value): DeadlineOutcome<T> => ({ kind: "settled", value }),
		(): DeadlineOutcome<T> => ({ kind: "rejected" }),
	);
	return Promise.race([safe, timeout]).finally(() => {
		if (timer !== undefined) clearTimeout(timer);
	});
}

/** Sets the calling conversation's line in the project's list, and its steps. */
function noteTool(project: ProjectId) {
	return defineTool({
		name: NOTE,
		description: `Sets the line your thread shows in the person's list of threads: one plain sentence, at most ${NOTE_MAX} characters. \`status\` when your work rests: \`ready\` once there is a result ready for review (a passed review resolves the thread; a failed review sends it back to rework and out of Ready for review until you set it ready again), \`waiting\` while it waits for another thread or something outside; left out, none. \`pull_request\` is the GitHub address of one you opened or work on. The line and status replace those before. \`steps\` is your plan, in order, a few words each; \`done\` how many of them, from the first, are finished. Either stays until given again, so \`{ done: 2 }\` alone is a whole call.`,
		parameters: obj({
			line: opt(str({ min: 1, max: NOTE_MAX })),
			status: opt(oneOf("ready", "waiting")),
			pull_request: opt(PullUrl),
			steps: opt(Steps),
			done: opt(int({ min: 0, max: STEPS_MAX })),
		}),
		structuredOutputSchema: obj({}),
		execute: async ({ line, status, pull_request, steps, done }, api, context) => {
			if (status !== undefined && line === undefined)
				throw invalid("args", "projects: give the `line` that goes with the status");
			const conversation = conversationKey(api.conversationId);
			await chord(async (ctx) => {
				const write = await getThingWith(ProjectKind, project, "write", ctx);
				if (steps !== undefined || done !== undefined)
					await write.setPlan(
						{
							conversation,
							...(steps === undefined ? {} : { steps }),
							...(done === undefined ? {} : { done }),
						},
						ctx,
					);
				if (line !== undefined)
					await write.setNote({ conversation, line, ...(status === undefined ? {} : { status }) }, ctx);
				if (pull_request !== undefined) await write.addPulls({ conversation, pulls: [pull_request] }, ctx);
			}, context);
			return answered({});
		},
	});
}

/** Sends the calling thread's report to the orchestrator's conversation, and keeps its kind and line on the project. */
function reportTool(project: ProjectId, settings: () => SessionSettings | undefined | null) {
	return defineTool({
		name: REPORT,
		description: `Reports where your thread's work stands to the orchestrator, as a message it reads at its next step. \`progress\` after a major milestone or a finding that changes the plan, \`stalled\` when you have gone a while without getting anywhere and are not sure why, \`problem\` when something blocks the work or would derail it. \`summary\` is one plain line of at most ${REPORT_SUMMARY_MAX} characters; \`details\` (at most ${REPORT_DETAILS_MAX}) is what you tried and what would get you moving. The report does not end your turn, and your final answer still says how the work came out. Your row in the project panel shows a \`stalled\` or \`problem\` report until you send \`progress\`. The orchestrator is told, not the person, unless the orchestrator passes it on.`,
		parameters: obj({
			kind: ReportKind,
			summary: str({ min: 1, max: REPORT_SUMMARY_MAX }),
			details: opt(str({ min: 1, max: REPORT_DETAILS_MAX })),
		}),
		structuredOutputSchema: obj({}),
		execute: async ({ kind, summary, details }, api, context) => {
			const now = settings();
			if (now?.known !== true)
				throw invalid("args", "projects: this session's settings aren't known yet: report again in a moment");
			const conversation = conversationKey(api.conversationId);
			// The orchestrator is who reports come to: it answers the person itself.
			if (conversation === now.main)
				throw forbidden("projects: only a thread reports; the orchestrator just answers the person");
			const main = await api.conversation(conversationId(now.main), context);
			if (main === undefined) throw invalid("args", "projects: the orchestrator's conversation isn't open");
			const author: InputAuthor = {
				kind: "conversation",
				conversation,
				name: now.conversations.get(conversation)?.name ?? "thread",
			};
			// One logical report per tool task: its stable event id is also the Durable request id's seed, so a replay
			// and a server retry both dedupe to one admission.
			const id = `report:${conversation}:${api.taskId}`;
			const text = reportNotice(kind, summary, details);
			// Persist the full pending report (and its panel summary) durably BEFORE attempting any send: a crash from
			// here on leaves a pending row the server's sweep retries.
			const { fresh } = await chord(
				async (ctx) =>
					(await getThingWith(ProjectKind, project, "write", ctx)).enqueueOutbox(
						{
							id,
							kind: "report",
							conversation,
							text,
							author,
							whenBusy: "steer",
							report: { kind, summary },
						},
						ctx,
					),
				context,
			);
			if (!fresh) return answered({});
			// Attempt immediate delivery (a steer, so it reaches an orchestrator in the middle of a turn); acknowledge
			// only after the send resolved. A failure leaves the row pending for the server sweep.
			try {
				await main.submit(
					{
						...inputDraft(author, text, []),
						whenBusy: "steer",
						requestId: outboxSubmissionRequestId(author, id),
					},
					context,
				);
				await chord(
					async (ctx) => (await getThingWith(ProjectKind, project, "write", ctx)).outboxAck({ id }, ctx),
					context,
				);
			} catch (error) {
				const permanent = classifyOutboxError(error) === "permanent";
				const message = outboxErrorMessage(error);
				try {
					await chord(
						async (ctx) =>
							(await getThingWith(ProjectKind, project, "write", ctx)).outboxFail(
								{ id, error: message, permanent },
								ctx,
							),
						context,
					);
				} catch {
					// The failure record could not be written either: the row stays pending and the sweep retries it.
				}
			}
			return answered({});
		},
	});
}

/** A pin as the prompt says it: a path, or a thing by its name and id. */
function pinWords(pin: Pin): string {
	return pin.kind === "file" ? pin.file.path : `"${pin.name}" (thing ${pin.thing} in this session)`;
}

/** The files not pinned too: each is said once. */
function unpinned(files: readonly ProjectFile[], pins: readonly Pin[]): readonly ProjectFile[] {
	return files.filter((file) => !pins.some((pin) => samePin(pin, { kind: "file", file })));
}

/** Adds files on the machine the calling conversation works on to the project. */
function addFilesTool(
	project: ProjectId,
	locationOf: (
		conversation: Parameters<typeof conversationKey>[0],
	) => { readonly machine: ProjectFile["machine"] } | null,
) {
	return defineTool({
		name: ADD_FILES,
		description:
			"Adds files or folders to the project, where the person sees and opens them (the Project panel's Threads and Context tabs). `paths` are " +
			"full paths on the machine you work on. The files stay where they are, so keep them: a deleted one shows as missing.",
		parameters: obj({ paths: arr(str({ min: 1 }), { min: 1, max: FILES_AT_ONCE }) }),
		structuredOutputSchema: obj({}),
		execute: async ({ paths }, api, context) => {
			const machine = locationOf(api.conversationId)?.machine;
			if (machine === undefined) throw forbidden("projects: you work on no machine, so there is no file to add");
			const partial = paths.find((path) => !isFullPath(path));
			if (partial !== undefined) throw forbidden(`projects: "${partial}" is not a full path`);
			const files = paths.map((path) => ({ machine, path }));
			const conversation = conversationKey(api.conversationId);
			await chord(
				async (ctx) =>
					(await getThingWith(ProjectKind, project, "write", ctx)).addFiles({ files, conversation }, ctx),
				context,
			);
			return answered({});
		},
	});
}

/** The shared memory's tools: a line more, and a correction. */
function memoryTools(project: ProjectId) {
	return [
		defineTool({
			name: REMEMBER,
			description:
				"Adds one line to the project's shared memory, which the orchestrator and every thread read: a decision, a " +
				"requirement, a pitfall. Say it so that it stands alone.",
			parameters: obj({ line: str({ min: 1, max: 1_000 }) }),
			structuredOutputSchema: obj({}),
			execute: async ({ line }, _api, context) => {
				await chord(
					async (ctx) => (await getThingWith(ProjectKind, project, "write", ctx)).remember({ line }, ctx),
					context,
				);
				return answered({});
			},
		}),
		defineTool({
			name: EDIT_MEMORY,
			description:
				"Corrects the project's shared memory: replaces `old`, which must occur exactly once in it, by `new` (empty: drops it).",
			parameters: obj({ old: str({ min: 1 }), new: str() }),
			structuredOutputSchema: obj({}),
			execute: async (change, _api, context) => {
				await chord(
					async (ctx) => (await getThingWith(ProjectKind, project, "write", ctx)).editMemory(change, ctx),
					context,
				);
				return answered({});
			},
		}),
	];
}

/** The project's worktree records, read fresh from the server (not a held snapshot that may lag behind our own write). */
async function worktreesOf(project: ProjectId, context: Context): Promise<readonly Worktree[]> {
	return await chord(async (ctx) => {
		const ref = await getThingWith(ProjectKind, project, "read", ctx);
		const list = await until(ref.worktrees, (value) => value !== undefined, ctx);
		return list ?? [];
	}, context);
}

/** Where the worktree tools run and what they act on. */
type WorktreeHost = {
	readonly project: ProjectId;
	readonly settings: () => SessionSettings | undefined | null;
	readonly locationOf: (conversation: ConversationKey) => Location | null | undefined;
	readonly moveTo: (conversation: ConversationKey, location: Location, context: Context) => Promise<void>;
};

/** Worktree provisioning, binding and removal on the machine the calling conversation works on. */
const worktreeTools = (host: WorktreeHost) => [
	defineTool({
		name: MAKE_WORKTREE,
		description:
			"Provisions a git worktree on the machine you work on: a new branch from the remote's default branch, in a folder " +
			"of its own. It never moves you: it answers the folder and base; bind the worktree to a thread with " +
			"`bind_worktree` (a thread starting at that folder with a spawn location is bound to it too). Retrying the same " +
			"repository and branch adopts an exact existing worktree; a conflicting branch, folder or base is refused. `repo` " +
			"is a folder in the repository, or its GitHub address, which is cloned there once. `fresh: false`: the remote " +
			"couldn't be reached, so it starts from what was last fetched.",
		parameters: obj({
			repo: union([str({ pattern: REPO_PATTERN }), FilePath]),
			branch: str({ min: 1, max: 120, pattern: BRANCH_PATTERN }),
		}),
		structuredOutputSchema: obj({
			folder: str(),
			base: str(),
			fresh: bool(),
			baseSha: str(),
			branch: str(),
			id: str(),
			adopted: bool(),
		}),
		execute: async ({ repo, branch }, { env, conversationId: callerId }, context) => {
			if (env === undefined) throw forbidden("projects: you work on no machine");
			const caller = conversationKey(callerId);
			const now = host.settings();
			const machine = now?.known === true ? host.locationOf(caller)?.machine : undefined;
			const first = await inspectWorktree(env, repo, branch, context, machine === undefined ? {} : { machine });
			const structural = worktreeStructureProblem(first);
			if (structural !== undefined) throw invalid("args", `projects: ${structural}`);
			const candidate: Worktree = {
				id: first.id,
				...(machine === undefined ? {} : { machine }),
				repo: first.repo,
				root: first.root,
				branch: first.branch,
				folder: first.folder,
				base: first.base,
				baseSha: first.baseSha,
				state: "reserved",
				by: caller,
				at: Date.now() as EpochMs,
			};
			const reserved = await chord(async (ctx) => {
				const write = await getThingWith(ProjectKind, host.project, "write", ctx);
				return await write.reserveWorktree({ worktree: candidate }, ctx);
			}, context);
			let plan = first;
			if (reserved.worktree.baseSha !== plan.baseSha)
				plan = await inspectWorktree(env, repo, branch, context, {
					...(machine === undefined ? {} : { machine }),
					expectedBaseSha: reserved.worktree.baseSha,
				});
			const allowAhead = reserved.existing;
			const problem = worktreePlanProblem(plan, allowAhead);
			if (problem !== undefined) throw invalid("args", `projects: ${problem}`);
			const applied = await applyWorktree(env, plan, context, { allowAhead });
			await chord(async (ctx) => {
				const write = await getThingWith(ProjectKind, host.project, "write", ctx);
				await write.provisionedWorktree({ id: reserved.worktree.id, by: caller }, ctx);
			}, context);
			return answered({
				folder: plan.folder,
				base: plan.base,
				fresh: plan.fresh,
				baseSha: plan.baseSha,
				branch: plan.branch,
				id: reserved.worktree.id,
				adopted: applied.adopted,
			});
		},
	}),
	defineTool({
		name: BIND_WORKTREE,
		description:
			"Binds a provisioned worktree of this project to a thread of this session and moves that thread to its folder " +
			"before it writes code. `thread` is the thread's conversation key (as spawn answers in `conversation`) or its " +
			"name; left out, the calling thread binds itself. The orchestrator never binds itself or moves into a worktree, " +
			"a thread cannot take another thread's worktree, and an archived thread cannot be bound to one.",
		parameters: obj({
			folder: str({ min: 1 }),
			thread: opt(str({ min: 1, max: 200 })),
		}),
		structuredOutputSchema: obj({ folder: str(), thread: str(), name: str(), id: str() }),
		execute: async ({ folder, thread }, { conversationId: callerId }, context) => {
			const now = host.settings();
			if (now?.known !== true)
				throw invalid("args", "projects: this session's settings aren't known yet: try again in a moment");
			const caller = conversationKey(callerId);
			const list = await worktreesOf(host.project, context);
			const record = [...list].reverse().find((one) => sameFolder(one.folder, folder) && one.state !== "released");
			if (record === undefined) {
				const gone = [...list].reverse().find((one) => sameFolder(one.folder, folder));
				if (gone !== undefined) throw invalid("args", `projects: the worktree at ${folder} was already removed`);
				throw invalid("args", `projects: no worktree made by this project at ${folder}`);
			}
			if (record.state === "reserved")
				throw invalid(
					"args",
					`projects: the worktree at ${record.folder} is not provisioned yet; call ${NAMES.makeWorktree} again`,
				);
			if (record.claim !== undefined && Date.now() - record.claim.at <= worktreeClaimTtlMs())
				throw invalid(
					"args",
					`projects: the worktree at ${record.folder} is being claimed by a starting thread; try again in a moment`,
				);
			if (record.removal !== undefined && Date.now() - record.removal.at <= worktreeRemovalTtlMs())
				throw invalid(
					"args",
					`projects: the worktree at ${record.folder} is being removed by another conversation; try again in a moment`,
				);
			const asked = thread?.trim();
			let targetKey: ConversationKey;
			let targetName: string;
			if (asked === undefined || asked === "") {
				if (caller === now.main)
					throw forbidden(
						"projects: the orchestrator never moves into a worktree; pass `thread` with a thread's conversation key or name",
					);
				const own = now.conversations.get(caller);
				if (own?.name === undefined)
					throw invalid(
						"args",
						"projects: only a thread of this session can bind a worktree to itself; pass `thread` naming one",
					);
				if (own.archived === true)
					throw invalid(
						"args",
						`projects: the thread "${own.name}" is archived: a worktree cannot be bound to it`,
					);
				targetKey = caller;
				targetName = own.name;
			} else {
				const resolved = resolveThread(now, asked);
				if ("problem" in resolved) {
					if (resolved.problem === "main")
						throw forbidden("projects: the orchestrator is not a thread and never moves into a worktree");
					if (resolved.problem === "ambiguous")
						throw invalid(
							"args",
							`projects: more than one thread is named "${asked}": pass its conversation key`,
						);
					if (resolved.problem === "archived")
						throw invalid(
							"args",
							`projects: the thread "${asked}" is archived: a worktree cannot be bound to it`,
						);
					throw invalid("args", `projects: no thread "${asked}" in this session`);
				}
				targetKey = resolved.key as ConversationKey;
				targetName = resolved.name;
			}
			if (targetKey === now.main)
				throw forbidden("projects: the orchestrator is not a thread and never moves into a worktree");
			const entry = now.conversations.get(targetKey);
			if (entry === undefined || entry.name === undefined)
				throw invalid("args", `projects: "${targetName}" is not a thread of this session`);
			if (entry.archived === true)
				throw invalid("args", `projects: the thread "${targetName}" is archived: a worktree cannot be bound to it`);
			if (caller !== now.main && targetKey !== caller)
				throw forbidden("projects: only the orchestrator can bind a worktree to another thread");
			if (caller !== now.main && record.by !== caller && record.owner !== caller)
				throw forbidden(`projects: the worktree at ${record.folder} was provisioned by another conversation`);
			if (record.owner !== undefined && record.owner !== targetKey)
				throw forbidden(`projects: the worktree at ${record.folder} belongs to another thread`);
			const machine = record.machine ?? host.locationOf(targetKey)?.machine ?? host.locationOf(caller)?.machine;
			if (machine === undefined) throw forbidden("projects: there is no machine to place the worktree on");
			await chord(async (ctx) => {
				const write = await getThingWith(ProjectKind, host.project, "write", ctx);
				await write.bindWorktree(
					{
						id: record.id,
						owner: targetKey,
						by: caller,
						...(caller === now.main ? { main: caller } : {}),
					},
					ctx,
				);
			}, context);
			const at = host.locationOf(targetKey);
			if (at == null || at.machine !== machine || !sameFolder(at.folder, record.folder))
				await host.moveTo(targetKey, { machine, folder: record.folder } as Location, context);
			return answered({ folder: record.folder, thread: targetKey, name: targetName, id: record.id });
		},
	}),
	defineTool({
		name: REMOVE_WORKTREE,
		description:
			"Removes a worktree this project made for a thread, once its work is merged or dropped. Refused while it holds " +
			"uncommitted changes, and for a thread removing another thread's worktree; its branch stays. Refused from " +
			"another machine than the worktree's (the worktree is left as it was), while a spawn is claiming it, or while " +
			"another removal attempt is running. Safe to retry after an interrupted removal, and it moves the owning " +
			"thread back to the repository's folder. Never touches the person's own checkout.",
		parameters: obj({ folder: str({ min: 1 }) }),
		structuredOutputSchema: obj({}),
		execute: async ({ folder }, { env, conversationId: callerId, callId }, context) => {
			const now = host.settings();
			if (now?.known !== true)
				throw invalid("args", "projects: this session's settings aren't known yet: try again in a moment");
			const caller = conversationKey(callerId);
			// This attempt's fencing token: the tool call's own id, so a Durable replay of the same call resumes its
			// hold while a second concurrent call from the same conversation has its own token and is refused.
			const removal = (callId || crypto.randomUUID()).slice(0, WORKTREE_REMOVAL_TOKEN_MAX);
			const list = await worktreesOf(host.project, context);
			const record = [...list].reverse().find((one) => sameFolder(one.folder, folder));
			if (record === undefined)
				throw invalid(
					"args",
					`projects: no worktree made by this project at ${folder}; the person's own checkout is never touched`,
				);
			if (record.owner !== undefined) {
				if (caller !== now.main && record.owner !== caller)
					throw forbidden(
						`projects: the worktree at ${record.folder} belongs to another thread; only the orchestrator or its thread can remove it`,
					);
			} else if (caller !== now.main && record.by !== caller) {
				throw forbidden(`projects: the worktree at ${record.folder} was provisioned by another conversation`);
			}
			// Git runs on the machine this conversation works on: a worktree recorded on another machine cannot be removed
			// here (a missing folder would otherwise read as an already interrupted removal and be released falsely).
			const machine = host.locationOf(caller)?.machine;
			if (record.machine !== undefined && machine !== record.machine)
				throw forbidden(
					`projects: the worktree at ${record.folder} is on another machine (${record.machine}), not ${machine ?? "this one"}; its thread on that machine can remove it`,
				);
			if (record.claim !== undefined && Date.now() - record.claim.at <= worktreeClaimTtlMs())
				throw invalid(
					"args",
					`projects: the worktree at ${record.folder} is being claimed by a starting thread; remove it after that spawn settles`,
				);
			if (
				record.removal !== undefined &&
				Date.now() - record.removal.at <= worktreeRemovalTtlMs() &&
				!(record.removal.by === caller && record.removal.token === removal)
			)
				throw invalid(
					"args",
					`projects: the worktree at ${record.folder} is already being removed by another attempt; try again when it settles`,
				);
			if (env === undefined) throw forbidden("projects: you work on no machine");
			// Take the server's removal hold before git touches anything: the same serialized update refuses a spawn's
			// claim and leaves no claim able to slip in between this check and the removal.
			if (record.state !== "released")
				await chord(async (ctx) => {
					const write = await getThingWith(ProjectKind, host.project, "write", ctx);
					await write.beginWorktreeRemoval(
						{
							id: record.id,
							by: caller,
							token: removal,
							...(caller === now.main ? { main: caller } : {}),
						},
						ctx,
					);
				}, context);
			let root: string;
			try {
				// A slow git renews its hold every minute, so a live removal's hold cannot expire mid-flight.
				root = await keepingAlive(
					() => removeWorktree(env, record.folder, context, record.root),
					async () => {
						await chord(async (ctx) => {
							const write = await getThingWith(ProjectKind, host.project, "write", ctx);
							await write.renewWorktreeRemoval({ id: record.id, by: caller, token: removal }, ctx);
						}, context);
					},
					worktreeRemovalRenewMs(),
				);
			} catch (error) {
				// Git refused (uncommitted work, a folder that is no worktree): drop this attempt's removal hold so the
				// worktree can be claimed or removed again.
				if (record.state !== "released")
					await chord(async (ctx) => {
						const write = await getThingWith(ProjectKind, host.project, "write", ctx);
						await write.cancelWorktreeRemoval({ id: record.id, by: caller, token: removal }, ctx);
					}, context).catch(() => undefined);
				throw error;
			}
			const owner = record.owner;
			if (owner !== undefined && owner !== now.main) {
				const at = host.locationOf(owner);
				if (
					at != null &&
					sameFolder(at.folder, record.folder) &&
					(record.machine === undefined || at.machine === record.machine)
				)
					await host.moveTo(owner, { machine: record.machine ?? at.machine, folder: root } as Location, context);
			}
			if (record.state !== "released")
				await chord(async (ctx) => {
					const write = await getThingWith(ProjectKind, host.project, "write", ctx);
					await write.releasedWorktree(
						{
							id: record.id,
							by: caller,
							removal,
							...(caller === now.main ? { main: caller } : {}),
						},
						ctx,
					);
				}, context);
			return answered({});
		},
	}),
];

/** The worker's live view and project state the verification tool reads. */
type VerifyDeps = {
	readonly readThreadState: (
		conversation: ConversationKey,
		context: Context,
	) => Promise<{ readonly row: SubagentRow; readonly archived: boolean } | undefined>;
	readonly archiveThread: (conversation: ConversationKey, context: Context) => Promise<void>;
	readonly restoreThread: (conversation: ConversationKey, context: Context) => Promise<void>;
	readonly freshProjectState: (context: Context) => Promise<{
		readonly verified: Readonly<Record<string, VerifiedRecordV8>>;
		readonly outputs: Outputs;
		readonly pulls: Pulls;
		readonly notes: Notes;
		readonly reports: Reports;
		readonly reviews: Reviews;
	}>;
	readonly fingerprintOf: (
		row: SubagentRow,
		conversation: ConversationKey,
		output: Outputs[string] | undefined,
		pulls: Pulls,
		noteAt?: number,
		reportAt?: number,
	) => { readonly fingerprint: string; readonly work: string; readonly input: RevisionInput };
	readonly shouldArchive: (args: {
		readonly verdict: "passed" | "failed";
		readonly archived: boolean;
		readonly row: SubagentRow;
		readonly output: Outputs[string] | undefined;
		readonly pulls: Pulls;
		readonly reviewedFingerprint?: string;
		readonly currentFingerprint?: string;
		readonly held?: boolean;
	}) => boolean;
};

/**
 * Records an independent, revision-bound verification verdict of a thread's work, by its name as the person sees it.
 * Refuses a thread verifying itself; records the trusted calling conversation and the target's current result
 * fingerprint and work revision on the single verified value; a passed verdict on a resting ready-for-review thread
 * archives it and clears its hold through a guarded review-state write (Outputs are never cleared or restored), while
 * a failed verdict leaves the thread open and moves it out of Ready for review through the derived work revision.
 */
/** Test-only barrier after the original decision snapshot is taken; inert unless the test env/global sets it. */
async function verifyDecisionGate(): Promise<void> {
	if (process.env.PROJECT_ORCHESTRATOR_TEST_VERIFY_GATE !== "1") return;
	const gate = (globalThis as { readonly __projectOrchestratorVerifyGate?: () => Promise<void> })
		.__projectOrchestratorVerifyGate;
	if (gate !== undefined) await gate();
}

/** Test-only barrier after a successful settlement commit and before its post-settle archive check. */
async function verifyPostSettleGate(): Promise<void> {
	if (process.env.PROJECT_ORCHESTRATOR_TEST_VERIFY_POST_SETTLE_GATE !== "1") return;
	const gate = (
		globalThis as {
			readonly __projectOrchestratorVerifyPostSettleGate?: () => Promise<void>;
		}
	).__projectOrchestratorVerifyPostSettleGate;
	if (gate !== undefined) await gate();
}

function verifyTool(project: ProjectId, settings: () => SessionSettings | undefined | null, deps: VerifyDeps) {
	return defineTool({
		name: VERIFY,
		description:
			"Records the verdict of an independent check of a thread's work: `passed`, or `failed` with what is wrong. `name` is the thread's name as the person sees it; `evidence` is what was checked and how. A thread cannot verify itself; the call records the calling conversation and the thread's current result revision, so new work makes an earlier pass stale. A passed verdict on a resting thread ready for review resolves (archives) it automatically (Outputs stay untouched; the fresh pass settles the row); a failed verdict moves a ready thread out of Ready for review into idle rework (it does not stay ready), and any review hold is cleared through its guarded state write. The orchestrator resolves other resting threads (archive: true) only while a passed verdict matches their current result. Use hold_for_person when the review needs the person's attention instead of the AI settling it.",
		parameters: obj({
			name: str({ min: 1, max: 200 }),
			verdict: oneOf("passed", "failed"),
			evidence: str({ min: 1, max: 400 }),
		}),
		structuredOutputSchema: obj({ archived: bool() }),
		execute: async ({ name, verdict, evidence }, api, context) => {
			const now = settings();
			if (now?.known !== true)
				throw invalid("args", "projects: this session's settings aren't known yet: try again in a moment");
			const thread = threadNamed(now, name);
			if (thread === undefined)
				throw invalid("args", `projects: there is no thread named "${name}" in this session`);
			const caller = conversationKey(api.conversationId);
			if (caller === thread.conversation) throw forbidden(SELF_VERIFY);
			const by = byOf(now, caller);
			const [state, fresh] = await Promise.all([
				deps.readThreadState(thread.conversation, context),
				deps.freshProjectState(context),
			]);
			if (state === undefined)
				throw invalid(
					"args",
					`projects: the thread "${name}" has no recorded run state yet: try again in a moment`,
				);
			const target = deps.fingerprintOf(
				state.row,
				thread.conversation,
				fresh.outputs[thread.conversation],
				fresh.pulls,
				fresh.notes[thread.conversation]?.at,
				fresh.reports[thread.conversation]?.at,
			);
			const snapshotOf = (freshNow: Awaited<ReturnType<VerifyDeps["freshProjectState"]>>) => {
				const output = freshNow.outputs[thread.conversation];
				const verified = freshNow.verified[thread.conversation];
				return {
					output: {
						...(output?.status === undefined ? {} : { status: output.status }),
						files: output?.files ?? [],
						pulls: output?.pulls ?? [],
					},
					noteAt: freshNow.notes[thread.conversation]?.at ?? null,
					reportAt: freshNow.reports[thread.conversation]?.at ?? null,
					review: freshNow.reviews[thread.conversation] ?? null,
					verified:
						verified === undefined
							? null
							: {
									at: verified.at,
									verdict: verified.verdict,
									...(verified.fingerprint === undefined ? {} : { fingerprint: verified.fingerprint }),
									...(verified.workFingerprint === undefined
										? {}
										: { workFingerprint: verified.workFingerprint }),
								},
				};
			};
			const initialExpected = snapshotOf(fresh);
			await verifyDecisionGate();
			const commit = async (args: {
				readonly expected: ReturnType<typeof snapshotOf>;
				readonly verdict: "passed" | "failed";
				readonly fingerprint: string;
				readonly workFingerprint: string;
			}) =>
				await chord(async (ctx) => {
					const write = await getThingWith(ProjectKind, project, "write", ctx);
					return await write.commitVerdict(
						{
							conversation: thread.conversation,
							expected: { verified: args.expected.verified, review: args.expected.review },
							verdict: {
								verdict: args.verdict,
								evidence,
								by,
								verifier: caller,
								fingerprint: args.fingerprint,
								workFingerprint: args.workFingerprint,
							},
						},
						ctx,
					);
				}, context);
			const clearInitialHold = async () => {
				const hold = initialExpected.review;
				if (hold?.kind !== "needs-person") return;
				await chord(async (ctx) => {
					const write = await getThingWith(ProjectKind, project, "write", ctx);
					await write.setReviewState({ conversation: thread.conversation, expected: hold, state: null }, ctx);
				}, context);
			};
			const revisionNow = async () => {
				const current = await deps.readThreadState(thread.conversation, context);
				const freshNow = await deps.freshProjectState(context);
				if (current === undefined) return undefined;
				return {
					state: current,
					fresh: freshNow,
					revision: deps.fingerprintOf(
						current.row,
						thread.conversation,
						freshNow.outputs[thread.conversation],
						freshNow.pulls,
						freshNow.notes[thread.conversation]?.at,
						freshNow.reports[thread.conversation]?.at,
					),
				};
			};
			if (verdict === "passed") {
				if (!state.archived && thread.archived !== true) {
					const latest = await revisionNow();
					const latestStanding =
						latest === undefined
							? undefined
							: threadStanding(latest.state.row, latest.fresh.outputs[thread.conversation], latest.fresh.pulls, {
									verified: latest.fresh.verified[thread.conversation],
									revision: latest.revision.fingerprint,
									workRevision: latest.revision.work,
									record: latest.fresh.reviews[thread.conversation],
								});
					if (
						latest !== undefined &&
						reviewDecisionMatches(initialExpected, snapshotOf(latest.fresh)) &&
						deps.shouldArchive({
							verdict,
							archived: latest.state.archived,
							row: latest.state.row,
							output: latest.fresh.outputs[thread.conversation],
							pulls: latest.fresh.pulls,
							reviewedFingerprint: target.fingerprint,
							currentFingerprint: latest.revision.fingerprint,
							held: latestStanding?.review === "needs-you",
						})
					) {
						await deps.archiveThread(thread.conversation, context);
						const after = await revisionNow();
						if (
							after?.state.archived === true &&
							after.revision.fingerprint === target.fingerprint &&
							reviewDecisionMatches(initialExpected, snapshotOf(after.fresh))
						) {
							const result = await commit({
								expected: initialExpected,
								verdict: "passed",
								fingerprint: target.fingerprint,
								workFingerprint: target.work,
							});
							if (result.committed) {
								await clearInitialHold();
								await verifyPostSettleGate();
								const post = await revisionNow();
								if (
									post !== undefined &&
									settledRevisionCurrent({
										archived: post.state.archived,
										fingerprint: post.revision.fingerprint,
										work: post.revision.work,
										expectedFingerprint: target.fingerprint,
										expectedWork: target.work,
									})
								)
									return answered({ archived: true });
								if (post?.state.archived === true) {
									try {
										await deps.restoreThread(thread.conversation, context);
									} catch {}
								}
								return answered({ archived: false });
							}
							try {
								await deps.restoreThread(thread.conversation, context);
							} catch {}
							return answered({ archived: false });
						}
						if (after?.state.archived === true) {
							try {
								await deps.restoreThread(thread.conversation, context);
							} catch {}
						}
					}
				} else {
					const latest = await revisionNow();
					if (
						latest?.state.archived === true &&
						latest.revision.fingerprint === target.fingerprint &&
						reviewDecisionMatches(initialExpected, snapshotOf(latest.fresh))
					) {
						const result = await commit({
							expected: initialExpected,
							verdict: "passed",
							fingerprint: target.fingerprint,
							workFingerprint: target.work,
						});
						if (result.committed) {
							await clearInitialHold();
							await verifyPostSettleGate();
							const post = await revisionNow();
							if (
								post !== undefined &&
								settledRevisionCurrent({
									archived: post.state.archived,
									fingerprint: post.revision.fingerprint,
									work: post.revision.work,
									expectedFingerprint: target.fingerprint,
									expectedWork: target.work,
								})
							)
								return answered({ archived: false });
						}
						return answered({ archived: false });
					}
				}
				const committed = await commit({
					expected: initialExpected,
					verdict: "passed",
					fingerprint: target.fingerprint,
					workFingerprint: target.work,
				});
				if (committed.committed) await clearInitialHold();
				return answered({ archived: false });
			}
			const committed = await commit({
				expected: initialExpected,
				verdict: "failed",
				fingerprint: target.fingerprint,
				workFingerprint: target.work,
			});
			if (committed.committed) await clearInitialHold();
			return answered({ archived: false });
		},
	});
}

/**
 * Deliberately holds a ready-for-review thread for the person's attention (or clears that hold): only the orchestrator
 * may call it, and only a resting thread in the ready-for-review group may be held. The hold binds to the thread's
 * current result revision, so new work, another verdict or resolving ends it.
 */
function holdForPersonTool(
	project: ProjectId,
	settings: () => SessionSettings | undefined | null,
	deps: Pick<VerifyDeps, "readThreadState" | "freshProjectState" | "fingerprintOf">,
) {
	return defineTool({
		name: HOLD_FOR_PERSON,
		description: `Holds a ready-for-review thread for the person's attention instead of resolving or sending it back: it stays in Ready for review marked Needs your review, with an optional short reason (at most ${REVIEW_REASON_MAX} characters) the person sees in the panel. Only the orchestrator may call it, and only a resting ready-for-review thread; \`clear: true\` removes the hold, returning the thread to awaiting review if it is still ready. A hold ends by itself when the thread's result changes, when it is verified again, or when it is resolved. Use verify when the AI review can settle the work; do not hold work the AI can decide itself.`,
		parameters: obj({
			name: str({ min: 1, max: 200 }),
			reason: opt(str({ min: 1, max: REVIEW_REASON_MAX })),
			clear: opt(bool()),
		}),
		structuredOutputSchema: obj({ held: bool() }),
		execute: async ({ name, reason, clear }, api, context) => {
			const now = settings();
			if (now?.known !== true)
				throw invalid("args", "projects: this session's settings aren't known yet: try again in a moment");
			const thread = threadNamed(now, name);
			if (thread === undefined)
				throw invalid("args", `projects: there is no thread named "${name}" in this session`);
			const caller = conversationKey(api.conversationId);
			if (caller !== now.main)
				throw forbidden("projects: only the orchestrator can hold a thread for the person's attention");
			const by = byOf(now, caller);
			if (clear === true) {
				const fresh = await deps.freshProjectState(context);
				const current = fresh.reviews[thread.conversation] ?? null;
				if (current?.kind === "needs-person") {
					const result = await chord(
						async (ctx) =>
							await (await getThingWith(ProjectKind, project, "write", ctx)).setReviewState(
								{ conversation: thread.conversation, expected: current, state: null },
								ctx,
							),
						context,
					);
					if (!result.committed)
						throw invalid(
							"args",
							"projects: the thread's review state changed while clearing its hold; try again",
						);
				}
				return answered({ held: false });
			}
			const [state, fresh] = await Promise.all([
				deps.readThreadState(thread.conversation, context),
				deps.freshProjectState(context),
			]);
			if (state === undefined)
				throw invalid(
					"args",
					`projects: the thread "${name}" has no recorded run state yet: try again in a moment`,
				);
			if (state.archived || thread.archived === true)
				throw invalid(
					"args",
					`projects: the thread "${name}" is archived: a review hold applies only to a ready-for-review thread`,
				);
			const target = deps.fingerprintOf(
				state.row,
				thread.conversation,
				fresh.outputs[thread.conversation],
				fresh.pulls,
				fresh.notes[thread.conversation]?.at,
				fresh.reports[thread.conversation]?.at,
			);
			const standing = threadStanding(state.row, fresh.outputs[thread.conversation], fresh.pulls, {
				verified: fresh.verified[thread.conversation],
				revision: target.fingerprint,
				workRevision: target.work,
				record: fresh.reviews[thread.conversation],
			});
			if (standing.group !== "ready")
				throw invalid(
					"args",
					`projects: the thread "${name}" is not ready for review (${
						standing.review === "changes-requested" ? "changes requested; rework it first" : standing.group
					}); hold only a resting ready-for-review thread`,
				);
			const clean = reason?.trim();
			const current = fresh.reviews[thread.conversation] ?? null;
			const result = await chord(
				async (ctx) =>
					await (await getThingWith(ProjectKind, project, "write", ctx)).setReviewState(
						{
							conversation: thread.conversation,
							expected: current,
							state: {
								kind: "needs-person",
								by,
								fingerprint: target.work,
								...(clean === undefined || clean === "" ? {} : { reason: clean }),
							},
						},
						ctx,
					),
				context,
			);
			if (!result.committed)
				throw invalid("args", `projects: the thread "${name}"'s review state changed while holding it; try again`);
			return answered({ held: true });
		},
	});
}

/**
 * Reads one of the project's model roles as a delegation profile: the model a thread given that role would run on now
 * (its own when the session offers it, else its first offered backup, thinking clamped; null with `offered: false`
 * when none of them is offered), its backups, the tools it reaches for and its playbook. Read-only: the same role
 * resolution a spawn goes through, so the orchestrator can pass the exact model, tools and playbook on.
 */
function resolveRoleTool(snapshot: (context: Context) => Promise<RoleSnapshot>) {
	return defineTool({
		name: RESOLVE_ROLE,
		description:
			"Reads one of the project's model roles as a delegation profile, without starting a thread. `name` is the role's family name or `name/level` (for example `coding/high`); `level` (`minimal`, `standard` or `high`) picks a level when the family has several, falling back within the family when that level is not configured. Answers `{ role, level, description, default, model, offered, fallbacks, tools, prompt, skills }`: `role` is the family name and `level` the level of the entry used; `model` is the model a thread given this role would run on now — the role's own model when the session offers it, else the first backup it offers, thinking clamped to a level the model has — or null when the session offers none of the role's models (`offered: false`, and a spawn given the role by name is refused); `fallbacks` are its backup models in order, each clamped where offered; `tools` is the allowlist to give the thread (null: inherit all of yours); `prompt` is the role's playbook (null: none); `skills` are the exact skill names the role's threads are told to load first (empty: none). The plugin sends a role's playbook and skill instruction with the thread itself: do not copy skill paths into the task. An unknown role is refused with the project's role identifiers listed.",
		parameters: obj({ name: str({ min: 1, max: 39 }), level: opt(Complexity) }),
		structuredOutputSchema: obj({
			role: str(),
			level: Complexity,
			description: str(),
			default: bool(),
			model: union([ModelChoice, nul()]),
			offered: bool(),
			fallbacks: arr(ModelChoice),
			tools: union([arr(str()), nul()]),
			prompt: union([str(), nul()]),
			skills: arr(str()),
		}),
		replay: "safe",
		execute: async ({ name, level }, _api, context) => {
			const { roles: all, rows } = await snapshot(context);
			const spec = parseRoleSpec(name);
			const entry = resolveRoleEntry(all, spec.name, level ?? spec.level ?? "standard");
			if (entry === undefined) {
				const names = all.map(roleIdentifier).join(", ");
				throw invalid(
					"args",
					`projects: no model role "${name}" in this project. Its model roles are: ${names || "none yet"}.`,
				);
			}
			const profile = roleProfile(entry.role, rows);
			return answered({
				role: profile.role,
				level: profile.level,
				description: profile.description,
				default: profile.default,
				model: profile.model,
				offered: profile.offered,
				fallbacks: [...profile.fallbacks],
				tools: profile.tools === null ? null : [...profile.tools],
				prompt: profile.prompt,
				skills: [...profile.skills],
			});
		},
	});
}

/** An error's words as text, for a tool or hook refusal. */
function messageOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** A spawn's optional `priority`, clamped to its bounds (not a finite number: 0). */
function clampPriority(value: unknown): number {
	const number = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : 0;
	return Math.max(ADMISSION_PRIORITY_MIN, Math.min(ADMISSION_PRIORITY_MAX, number));
}

/** A spawn's optional `after`: prerequisite thread names, trimmed, bounded, without blanks. */
function readAfter(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	const names: string[] = [];
	for (const one of value) {
		if (typeof one !== "string") continue;
		const name = one.trim().slice(0, ADMISSION_NAME_MAX);
		if (name === "" || names.includes(name)) continue;
		names.push(name);
		if (names.length >= ADMISSION_AFTER_MAX) break;
	}
	return names;
}

/** The conversation named in `value` (a spawn result's details or structured output), when it carries one. */
function conversationIn(value: unknown): ConversationKey | undefined {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
	const conversation = (value as { readonly conversation?: unknown }).conversation;
	return typeof conversation === "string" && conversation !== "" ? (conversation as ConversationKey) : undefined;
}

/** The conversation a spawn result created: from its details first, then from its structured output. */
function spawnConversation(result: unknown): ConversationKey | undefined {
	if (typeof result !== "object" || result === null) return undefined;
	const outcome = result as { readonly details?: unknown; readonly structuredOutput?: unknown };
	return conversationIn(outcome.details) ?? conversationIn(outcome.structuredOutput);
}

/** A failed tool result's reason as text: its diagnostics first, then its output text, then its structured output. */
function resultErrorText(result: unknown): string {
	const value =
		typeof result === "object" && result !== null
			? (result as {
					readonly diagnostics?: unknown;
					readonly output?: unknown;
					readonly structuredOutput?: unknown;
				})
			: {};
	const diagnostics = Array.isArray(value.diagnostics) ? value.diagnostics : [];
	const messages = diagnostics
		.map((one) =>
			typeof one === "object" && one !== null ? (one as { readonly message?: unknown }).message : undefined,
		)
		.filter((one): one is string => typeof one === "string" && one !== "");
	if (messages.length > 0) return messages.join("; ").slice(0, ADMISSION_REASON_MAX);
	const output = value.output;
	if (Array.isArray(output)) {
		const text = output
			.map((one) =>
				typeof one === "object" && one !== null && (one as { readonly type?: unknown }).type === "text"
					? ((one as { readonly text?: unknown }).text ?? "")
					: "",
			)
			.filter((one): one is string => typeof one === "string")
			.join(" ")
			.trim();
		if (text !== "") return text.slice(0, ADMISSION_REASON_MAX);
	}
	if (typeof value.structuredOutput === "string" && value.structuredOutput.trim() !== "")
		return value.structuredOutput.trim().slice(0, ADMISSION_REASON_MAX);
	return "the spawn failed";
}

/** Whether a failed tool result was blocked by a hook (`Tool call blocked: …`) rather than failing while running. */
function isBlockedResult(result: unknown): boolean {
	return resultErrorText(result).startsWith("Tool call blocked:");
}

/** What `start_intent` reads and does with the project and the worker. */
type StartIntentDeps = {
	readonly project: ProjectId;
	readonly settings: () => SessionSettings | undefined | null;
	readonly read: (context: Context) => Promise<{
		readonly admissions: Admissions;
		readonly maxThreads: number;
		readonly maxExecuting: number;
	}>;
	readonly observe: (context: Context) => Promise<{
		readonly open: number;
		readonly names: readonly string[];
		readonly busy: readonly string[];
		readonly conversations: readonly string[];
	}>;
	readonly dispatch: Map<
		string,
		{ readonly project: ProjectId; readonly intentId: string; readonly dispatchId: string }
	>;
};

/**
 * Starts one queued dispatch intent the project admitted into a reserved slot: a waiting intent first tries admission
 * again (with the worker's observed inventory), then the tool spawns the thread as a nested call of the subagents'
 * spawn tool with the intent's saved name, task, context, role or model, location and tools. The nested call skips
 * admission (its reservation is this intent's) and the afterTool hook attaches it; a failed spawn releases the slot and
 * marks the intent failed.
 */
function startIntentTool(deps: StartIntentDeps) {
	return defineTool({
		name: START_INTENT,
		description:
			"Starts a queued thread the project admitted into a reserved slot, by its intent id (named in the admission notice). It spawns the thread with the intent's saved name, task, context, role or model, location and tools; a still-waiting intent first tries admission again. Never spawn admitted queued work a second time with spawn.",
		parameters: obj({ id: str({ min: 1, max: ADMISSION_ID_MAX }) }),
		structuredOutputSchema: obj({ started: bool(), id: str(), name: str(), conversation: str() }),
		execute: async ({ id }, api, context) => {
			const now = deps.settings();
			if (now?.known !== true || conversationKey(api.conversationId) !== now.main)
				throw forbidden("projects: only the orchestrator starts queued work");
			const first = await deps.read(context);
			const queued = first.admissions.queue.find((one) => one.id === id);
			if (queued === undefined) throw invalid("args", `projects: no queued intent ${id} in this project`);
			let dispatchId: string;
			if (queued.state === "waiting") {
				// A still-waiting intent tries admission again, claiming the new attempt for start_intent atomically. A
				// concurrent direct admission that claimed it first wins: this call dispatches nothing and fails nothing.
				const observed = await deps.observe(context);
				const admitted = await chord(async (ctx) => {
					const write = await getThingWith(ProjectKind, deps.project, "write", ctx);
					return await write.admitSpawn(
						{
							id: queued.id,
							name: queued.name,
							caller: queued.by,
							task: queued.task,
							context: queued.context,
							...(queued.role === undefined ? {} : { role: queued.role }),
							...(queued.model === undefined ? {} : { model: queued.model }),
							...(queued.location === undefined ? {} : { location: queued.location }),
							...(queued.tools === undefined ? {} : { tools: queued.tools }),
							dependsOn: queued.dependsOn,
							priority: queued.priority,
							claim: "start",
							observedOpen: observed.open,
							observedNames: [...observed.names],
							observedBusy: [...observed.busy],
							observedConversations: [...observed.conversations],
						},
						ctx,
					);
				}, context);
				if (!admitted.admitted) {
					if (admitted.state === "attached" && admitted.conversation !== undefined)
						return answered({ started: true, id, name: queued.name, conversation: admitted.conversation });
					throw invalid("args", `projects: intent ${id} cannot start: ${admitted.reason}`);
				}
				dispatchId = admitted.dispatchId;
			} else {
				// A promoted (reserved) attempt is claimed atomically before any spawn: one claim wins per attempt. A
				// concurrent direct admission or start_intent finds the claim and dispatches nothing, never releasing the
				// winner's slot; an already attached intent answers its existing conversation without spawning again.
				const claim = await chord(async (ctx) => {
					const write = await getThingWith(ProjectKind, deps.project, "write", ctx);
					return await write.claimStart({ id }, ctx);
				}, context);
				if (!claim.claimed) {
					if (claim.state === "attached" && claim.conversation !== undefined)
						return answered({ started: true, id, name: claim.name, conversation: claim.conversation });
					throw invalid("args", `projects: intent ${id} cannot start: ${claim.reason}`);
				}
				dispatchId = claim.dispatchId;
			}
			const fresh = await deps.read(context);
			const intent = fresh.admissions.queue.find((one) => one.id === id);
			if (intent === undefined) throw invalid("args", `projects: no queued intent ${id} in this project`);
			const spawnArgs: Record<string, unknown> = {
				name: intent.name,
				task: intent.task,
				context: intent.context,
				...(intent.model === undefined
					? intent.role === undefined
						? {}
						: { model: intent.role }
					: { model: intent.model }),
				...(intent.location === undefined ? {} : { location: intent.location }),
				...(intent.tools === undefined ? {} : { tools: intent.tools }),
			};
			deps.dispatch.set(api.callId, { project: deps.project, intentId: intent.id, dispatchId });
			let outcome: {
				readonly isError?: boolean;
				readonly structuredOutput?: unknown;
				readonly details?: unknown;
				readonly diagnostics?: unknown;
			};
			try {
				outcome = (await api.executeTool(NAMES.spawn, spawnArgs as never, context, {
					key: dispatchKeyOf(dispatchId),
				})) as typeof outcome;
			} catch (error) {
				const why = (error instanceof Error ? error.message : String(error)).slice(0, ADMISSION_REASON_MAX);
				await chord(async (ctx) => {
					const write = await getThingWith(ProjectKind, deps.project, "write", ctx);
					await write.failAdmission({ id: intent.id, dispatchId, reason: why }, ctx);
				}, context);
				throw error;
			} finally {
				deps.dispatch.delete(api.callId);
			}
			if (outcome.isError === true) {
				const why = resultErrorText(outcome);
				await chord(async (ctx) => {
					const write = await getThingWith(ProjectKind, deps.project, "write", ctx);
					await write.failAdmission({ id: intent.id, dispatchId, reason: why }, ctx);
				}, context);
				throw new Error(`projects: could not start intent ${intent.id}: ${why}`);
			}
			const conversation = spawnConversation(outcome);
			if (conversation === undefined) {
				await chord(async (ctx) => {
					const write = await getThingWith(ProjectKind, deps.project, "write", ctx);
					await write.failAdmission(
						{ id: intent.id, dispatchId, reason: "the spawn returned no conversation" },
						ctx,
					);
				}, context);
				throw new Error(`projects: could not start intent ${intent.id}: the spawn returned no conversation`);
			}
			await chord(async (ctx) => {
				const write = await getThingWith(ProjectKind, deps.project, "write", ctx);
				await write.attachAdmission({ id: intent.id, dispatchId, conversation }, ctx);
			}, context);
			return answered({ started: true, id: intent.id, name: intent.name, conversation });
		},
	});
}

/** The typed knowledge entries' tools: one more, and one removed. */
function knowledgeTools(project: ProjectId, settings: () => SessionSettings | undefined | null) {
	return [
		defineTool({
			name: LEARN,
			description:
				"Adds one durable entry to the project's knowledge, which the orchestrator and every thread read: a decision, a fact, a requirement, a pitfall or a preference. Say it so that it stands alone; `evidence` (optional) is what shows it. Use this for durable context instead of the legacy shared memory; recording the same kind and statement again keeps the first entry and answers its id.",
			parameters: obj({
				kind: oneOf("decision", "fact", "requirement", "pitfall", "preference"),
				text: str({ min: 1, max: 600 }),
				evidence: opt(str({ min: 1, max: 300 })),
			}),
			structuredOutputSchema: obj({ id: str() }),
			execute: async ({ kind, text, evidence }, api, context) => {
				const now = settings();
				if (now?.known !== true)
					throw invalid("args", "projects: this session's settings aren't known yet: try again in a moment");
				const caller = conversationKey(api.conversationId);
				const by = byOf(now, caller);
				const { id } = await chord(
					async (ctx) =>
						(await getThingWith(ProjectKind, project, "write", ctx)).learn(
							{ kind, text, ...(evidence === undefined ? {} : { evidence }), by, from: caller },
							ctx,
						),
					context,
				);
				return answered({ id });
			},
		}),
		defineTool({
			name: UNLEARN,
			description:
				"Archives one of your own entries in the project's knowledge, by its id; it leaves the agents' prompt and stays restorable by a person. Another entry's id is refused.",
			parameters: obj({ id: str({ min: 1, max: 8 }) }),
			structuredOutputSchema: obj({}),
			execute: async ({ id }, _api, context) => {
				await chord(
					async (ctx) => (await getThingWith(ProjectKind, project, "write", ctx)).unlearn({ id }, ctx),
					context,
				);
				return answered({});
			},
		}),
		defineTool({
			name: RECALL,
			description:
				"Searches this project's own knowledge — the entries the prompt section did not list, an archived-looking question, or a specific topic — without reading any transcript. `query` (words about the subject) is ranked lexically against statements and evidence; `kind` narrows to one of `decision`, `fact`, `requirement`, `pitfall`, `preference`, or `memory` to search the legacy shared memory's lines instead; `limit` caps the hits (1 to 20, default 8). Answers `{ query, kind, limit, considered, matched, returned, hits, omitted }`: each hit carries its `id`, `kind`, `text`, `evidence`, `by`, `authorKind`, `alwaysInclude`, `revision`, `updatedAt`, `at`, `source` (provenance to cite or archive by id) and `score`; `omitted` counts every entry not returned by reason (`kind`, `archived`, `superseded`, `noMatch`, `limit`) with the first omitted ids. Read-only, bounded to this project and to your own read access.",
			parameters: obj({
				query: opt(str({ max: 400 })),
				kind: opt(oneOf("decision", "fact", "requirement", "pitfall", "preference", "memory")),
				limit: opt(int({ min: 1, max: RECALL_LIMIT_MAX })),
			}),
			structuredOutputSchema: obj({
				query: str(),
				kind: str(),
				limit: int(),
				considered: int(),
				matched: int(),
				returned: int(),
				hits: arr(
					obj({
						id: str(),
						kind: str(),
						text: str(),
						evidence: opt(str()),
						by: str(),
						authorKind: str(),
						alwaysInclude: opt(bool()),
						revision: opt(int()),
						updatedAt: opt(int()),
						at: opt(int()),
						source: opt(obj({ conversation: str(), entry: opt(str()) })),
						score: int(),
					}),
				),
				omitted: obj({
					total: int(),
					reasons: obj({ kind: int(), archived: int(), superseded: int(), noMatch: int(), limit: int() }),
					entries: arr(obj({ id: str(), reason: str() })),
				}),
			}),
			replay: "safe",
			execute: async ({ query, kind, limit }, _api, context) => {
				const outcome = await chord(async (ctx) => {
					// The project's own read tick: the same access check every read of a project's knowledge goes through.
					const ref = await getThingWith(ProjectKind, project, "read", ctx);
					const [knowledge, memory] = await Promise.all([
						until(ref.knowledge, (value) => value !== undefined, ctx),
						until(ref.memory, (value) => value !== undefined, ctx),
					]);
					return recallKnowledge({
						entries: knowledge ?? [],
						memory: memory ?? "",
						...(query === undefined ? {} : { query }),
						...(kind === undefined ? {} : { kind }),
						...(limit === undefined ? {} : { limit }),
						now: Date.now(),
					});
				}, context);
				return answered({
					query: outcome.query,
					kind: outcome.kind,
					limit: outcome.limit,
					considered: outcome.considered,
					matched: outcome.matched,
					returned: outcome.returned,
					hits: outcome.hits.map((hit) => ({
						id: hit.id,
						kind: hit.kind,
						text: hit.text,
						by: hit.by,
						authorKind: hit.authorKind,
						score: hit.score,
						...(hit.evidence === undefined ? {} : { evidence: hit.evidence }),
						...(hit.alwaysInclude === undefined ? {} : { alwaysInclude: hit.alwaysInclude }),
						...(hit.revision === undefined ? {} : { revision: hit.revision }),
						...(hit.updatedAt === undefined ? {} : { updatedAt: hit.updatedAt }),
						...(hit.at === undefined ? {} : { at: hit.at }),
						...(hit.source === undefined
							? {}
							: {
									source: {
										conversation: hit.source.conversation,
										...(hit.source.entry === undefined ? {} : { entry: hit.source.entry }),
									},
								}),
					})),
					omitted: {
						total: outcome.omitted.total,
						reasons: {
							kind: outcome.omitted.reasons.kind ?? 0,
							archived: outcome.omitted.reasons.archived ?? 0,
							superseded: outcome.omitted.reasons.superseded ?? 0,
							noMatch: outcome.omitted.reasons.noMatch ?? 0,
							limit: outcome.omitted.reasons.limit ?? 0,
						},
						entries: outcome.omitted.entries.map((entry) => ({ id: entry.id, reason: entry.reason })),
					},
				});
			},
		}),
	];
}
