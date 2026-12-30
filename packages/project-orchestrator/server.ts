// The project kind on the server: its instructions, notes, files and pins, values the base stores and retires with the project; the
// "listed" mark and the Selection the sidebar shows.
// roam-test: keeps no state

import {
	type Admission,
	type Admit,
	allow,
	arr,
	bool,
	type Context,
	type Ctx,
	constant,
	defineFacet,
	deny,
	type EpochMs,
	type FacetHost,
	forbidden,
	idOf,
	int,
	invalid,
	type JsonValue,
	keyed,
	map,
	method,
	obj,
	opt,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	reportError,
	SessionId,
	type Static,
	str,
	type ThingId,
	ThingsList,
	until,
	untilAborted,
	type Watchable,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey, type ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import {
	callerKey,
	OneThing,
	ServerRuntime,
	SessionAccess,
	serveMarks,
	serveSelections,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { AgentKind, SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import {
	type AskedEntry,
	Complexity,
	EMPTY_INSTRUCTIONS,
	FILES_KEPT,
	GOAL_MAX,
	Instructions,
	instructionsText,
	KNOWLEDGE_ACTIVE_KEPT,
	KNOWLEDGE_ARCHIVED_KEPT,
	KNOWLEDGE_BY_MAX,
	KNOWLEDGE_EVIDENCE_MAX,
	KNOWLEDGE_KINDS,
	KNOWLEDGE_TEXT_MAX,
	KnowledgeEntry,
	type KnowledgeKind,
	Listed,
	MEMORY_MAX,
	MODEL_ROLES_KEPT,
	type ModelRole,
	type ModelRoleV1,
	type ModelRoleV4,
	Notes,
	OUTPUTS_KEPT,
	Outputs,
	PINS_KEPT,
	Pin,
	Place,
	Plans,
	ProjectFile,
	ProjectKind,
	ProjectSessions,
	ProjectSettingsKind,
	ProjectSkills,
	Projects,
	PULLS_KEPT,
	Pulls,
	REVIEWS_KEPT,
	type Receipt,
	type ReceiptDispatch,
	type ReceiptDispatchV6,
	Receipts,
	type ReceiptsV6,
	type ReceiptV6,
	type Refusal,
	Reports,
	type ReviewRecord,
	Reviews,
	RoleDefaultsState,
	RoleName,
	Roles,
	RolesSource,
	SessionItems,
	type SkillDelivery,
	type StoredRolesValue,
	ThreadRoleLevelsMap,
	ThreadRoles,
	ThreadRolesMap,
	UnavailableDefault,
	type VerifiedMap,
	VerifiedMapV8,
	type VerifiedRecord,
	type VerifiedRecordV8,
	type VerifiedWrite,
	VIEWS_KEPT,
	View,
	Watch,
	WORKTREES_KEPT,
	type Worktree,
	type WorktreeClaim,
	type WorktreeRemoval,
	Worktrees,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { projectsPlugin } from "./plugin.ts";
import { worktreeClaimTtlMs, worktreeRemovalTtlMs } from "./src/agents/worktrees.ts";
import { newsOf, told } from "./src/pull-requests/news.ts";
import { readPulls } from "./src/pull-requests/pulls.ts";
import { serveWatch } from "./src/pull-requests/watch.ts";
import { servePulse } from "./src/pulse.ts";
import { IntercomService, serveIntercom } from "./src/server/intercom.ts";
import {
	type AdmissionInventory,
	Admissions,
	type AdmitResult,
	type AttachResult,
	admissionTiming,
	attachReservation,
	type ClaimStartResult,
	cancelIntent as cancelIntentState,
	claimStart as claimStartState,
	admit as decideAdmission,
	EMPTY_ADMISSIONS,
	failReservation,
	type PromoteResult,
	promote as promoteIntents,
	type ReconcileResult,
	reconcile as reconcileAdmissionState,
	releaseReservation,
} from "./src/shared/admission.ts";
import { CONTEXT_BUDGET, invariantsChars } from "./src/shared/context-budget.ts";
import { sameFolder } from "./src/shared/folders.ts";
import { sameFile, samePin } from "./src/shared/items.ts";
import { knowledgeOwnedBy, sameKnowledgeClaim } from "./src/shared/knowledge.ts";
import { Notice, noticeText, reviewNotice } from "./src/shared/notices.ts";
import {
	enqueueOutbox as enqueueOutboxEntry,
	failOutbox,
	OUTBOX_PENDING_MAX,
	Outbox,
	succeedOutbox,
} from "./src/shared/outbox.ts";
import { planned } from "./src/shared/plan.ts";
import {
	addPulseCardState,
	armPulseState,
	claimPulseState,
	completePulseState,
	emptyPulseConfigV1,
	emptyPulseState,
	failPulseState,
	migratePulseState,
	missPulseState,
	normalisePulseCardFields,
	PULSE_CARD_ID_MAX,
	PULSE_LEGACY_CARD_ID,
	PULSE_LEGACY_CARD_NAME,
	type PulseCardEdit,
	type PulseCardFields,
	type PulseConfigV1,
	PulseState,
	type PulseStateV1,
	pulseCardProblem,
	pulseConfigV1Of,
	removePulseCardState,
	runPulseNowState,
	sanitizePulseOp,
	scheduleFromPulseConfigV1,
	setPulseCardState,
	withPulseEnabled,
	withPulsePaused,
} from "./src/shared/pulse.ts";
import { keepReceipt, withDispatch, withReviewRequest } from "./src/shared/receipts.ts";
import { complexityOf, normaliseRoles, roleProblem } from "./src/shared/roles.ts";
import { patchProjectSkills } from "./src/shared/skills.ts";
import {
	allocateNoticeAttempt,
	canonicalTraceEvent,
	EMPTY_TRACE,
	noticeAttemptEvent,
	questionSettledEvent,
	recordTraceEvent,
	rejectTraceEvent,
	TRACE_SCHEMA_VERSION,
	type TraceEvent,
	type TraceEventLegacy,
	TraceLedger,
	type TraceLedgerLegacy,
	traceEventProblem,
	traceRef,
} from "./src/shared/trace.ts";
import { serveSweep } from "./src/sweep.ts";

/** How many threads' notes a project keeps, the newest: a long project's old ones go. */
const NOTES_KEPT = 200;

const Goal = projectsPlugin.thingValue(ProjectKind, "goal", {
	version: 1,
	schema: str({ max: GOAL_MAX }),
	empty: "",
});

const StoredInstructions = projectsPlugin.thingValue(ProjectKind, "instructions", {
	version: 1,
	schema: Instructions,
	empty: EMPTY_INSTRUCTIONS,
});

const StoredNotes = projectsPlugin.thingValue(ProjectKind, "notes", { version: 1, schema: Notes, empty: {} });

/** Explicit review states (person hold, changes requested, settled), by conversation. */
const StoredReviews = projectsPlugin.thingValue(ProjectKind, "reviews", {
	version: 1,
	schema: Reviews,
	empty: {},
});

const StoredPlans = projectsPlugin.thingValue(ProjectKind, "plans", { version: 1, schema: Plans, empty: {} });

const StoredReports = projectsPlugin.thingValue(ProjectKind, "reports", { version: 1, schema: Reports, empty: {} });

const Files = projectsPlugin.thingValue(ProjectKind, "files", { version: 1, schema: arr(ProjectFile), empty: [] });

const Pins = projectsPlugin.thingValue(ProjectKind, "pins", { version: 1, schema: arr(Pin), empty: [] });

const StoredOutputs = projectsPlugin.thingValue(ProjectKind, "outputs", { version: 1, schema: Outputs, empty: {} });

const StoredPulls = projectsPlugin.thingValue(ProjectKind, "pulls", { version: 1, schema: Pulls, empty: {} });

const Memory = projectsPlugin.thingValue(ProjectKind, "memory", {
	version: 1,
	schema: str({ max: MEMORY_MAX }),
	empty: "",
});

const Reacts = projectsPlugin.thingValue(ProjectKind, "reacts", { version: 1, schema: bool(), empty: true });

const ClassifierRouting = projectsPlugin.thingValue(ProjectKind, "classifier-routing", {
	version: 1,
	schema: bool(),
	empty: false,
});

/** What a spawn without a model does when the default role has no model offered: cheapest model (`continue`, default) or refused. */
const StoredUnavailableDefault = projectsPlugin.thingValue(ProjectKind, "unavailable-default", {
	version: 1,
	schema: UnavailableDefault,
	empty: "continue",
});

const Places = projectsPlugin.thingValue(ProjectKind, "places", { version: 1, schema: arr(Place), empty: [] });

/** Legacy dormant custom views: kept for existing stored data and ProjectKind v2 compatibility; the panel and agents no longer use them. */
const Views = projectsPlugin.thingValue(ProjectKind, "views", { version: 1, schema: arr(View), empty: [] });

/**
 * A stored roles value of an older version as the roles of version 4: every role as it was (version 1 roles carry only
 * name, description, model and default) and its delegation profile — playbook, tools, backup models, skills — when
 * it has one, with its complexity level (a missing or invalid level becomes standard). A version 3 value is the
 * wrapped `{ source, roles }` shape. An entry that is no role at all is dropped.
 */
export function migrateRoles(old: JsonValue, from: number): ModelRole[] {
	if (from > 3) return [];
	let list: readonly JsonValue[] = [];
	if (Array.isArray(old)) list = old;
	else if (typeof old === "object" && old !== null) {
		const wrapped = old as { readonly [key: string]: unknown };
		if (Array.isArray(wrapped.roles)) list = wrapped.roles as JsonValue[];
	}
	const roles: ModelRole[] = [];
	for (const entry of list) {
		if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
		const role = entry as { readonly [key: string]: unknown };
		if (typeof role.name !== "string" || typeof role.description !== "string" || !isChoice(role.model)) continue;
		const prompt = typeof role.prompt === "string" && role.prompt.trim() !== "" ? { prompt: role.prompt } : {};
		const tools = Array.isArray(role.tools)
			? role.tools.filter((tool): tool is string => typeof tool === "string" && tool.trim() !== "")
			: [];
		const fallbacks = Array.isArray(role.fallbacks) ? role.fallbacks.filter(isChoice) : [];
		const skills = Array.isArray(role.skills)
			? role.skills.filter((skill): skill is string => typeof skill === "string" && skill.trim() !== "")
			: [];
		roles.push({
			name: role.name,
			description: role.description,
			model: role.model,
			level: complexityOf(role.level),
			...(role.default === true ? { default: true } : {}),
			...prompt,
			...(tools.length === 0 ? {} : { tools }),
			...(fallbacks.length === 0 ? {} : { fallbacks }),
			...(skills.length === 0 ? {} : { skills }),
		});
	}
	return roles.slice(-MODEL_ROLES_KEPT);
}

/**
 * A stored roles value of an older version as version 4: versions 1 and 2 are plain arrays (nonempty becomes the
 * project's own `project`, empty follows Pi `pi`); version 3 is the wrapped `{ source, roles }` shape, keeping its
 * source (an explicit empty project list stays `project`). Junk and anything newer than this code's version becomes
 * empty Pi defaults.
 */
export function migrateStoredRoles(old: JsonValue, from: number): StoredRolesValue {
	if (from > 3) return { source: "pi", roles: [] };
	if (from === 3) {
		if (typeof old !== "object" || old === null || Array.isArray(old)) return { source: "pi", roles: [] };
		const wrapped = old as { readonly [key: string]: unknown };
		const roles = migrateRoles(old, from);
		const source =
			wrapped.source === "project"
				? "project"
				: wrapped.source === "pi"
					? "pi"
					: roles.length === 0
						? "pi"
						: "project";
		return { source, roles };
	}
	const roles = migrateRoles(old, from);
	return { source: roles.length === 0 ? "pi" : "project", roles };
}

/** Pi's saved default roles of version 1 as version 2: each role keeps its fields and gets an explicit level (standard when missing). */
export function migrateSettingsRoles(old: JsonValue, from: number): ModelRole[] {
	if (from > 1) return [];
	return migrateRoles(old, 2);
}

/** Stored dispatch/result receipts of version 1 as version 2: the shapes are unchanged (level fields are optional). */
export function migrateReceipts(old: JsonValue, from: number): Receipts {
	if (from > 1 || typeof old !== "object" || old === null || Array.isArray(old)) return {};
	return old as Receipts;
}

/** Stored trace ledger of version 1 as version 2: events keep their fields (the level fields are optional). */
export function migrateTrace(old: JsonValue, from: number): TraceLedger {
	if (from > 1 || typeof old !== "object" || old === null || Array.isArray(old)) return EMPTY_TRACE;
	const ledger = old as { readonly [key: string]: unknown };
	if (!Array.isArray(ledger.events) || typeof ledger.drops !== "object" || ledger.drops === null) return EMPTY_TRACE;
	return old as TraceLedger;
}

/** Roles as versions 1 through 3 of the project kind carry them: each without its `skills` list or level (for `accepts`). */
function withoutRoleSkills(roles: readonly ModelRole[]): ModelRoleV1[] {
	return roles.map(({ skills: _skills, level: _level, ...rest }) => rest);
}

/** Roles as versions 4 through 7 of the project kind and versions 1 and 2 of the settings kind carry them: without their level. */
function withoutRoleLevel(roles: readonly ModelRole[]): ModelRoleV4[] {
	return roles.map(({ level: _level, ...rest }) => rest);
}

/** `setRoles`'s arguments as older versions carried them, mapped to the current shape with an explicit standard level. */
function acceptedSetRoles(old: { readonly roles: readonly (ModelRoleV1 | ModelRoleV4)[] }): {
	readonly roles: ModelRole[];
} {
	return { roles: old.roles.map((role) => ({ ...role, level: "standard" as const })) };
}

/** `setRoles`'s result (null) mapped back for versions 1 through 7. */
function acceptedSetRolesResult(value: null): null {
	return value;
}

/** Receipts as versions 6 and 7 of the project kind read them: routes without the level fields. */
function withoutReceiptLevels(all: Readonly<Record<string, Receipt>>): ReceiptsV6 {
	const out: Record<string, ReceiptV6> = {};
	for (const [key, receipt] of Object.entries(all)) {
		const { route, ...rest } = receipt;
		if (route === undefined) {
			out[key] = rest;
			continue;
		}
		const { level: _level, requestedLevel: _requested, levelFallback: _fallback, ...routeRest } = route;
		out[key] = { ...rest, route: routeRest };
	}
	return out;
}

/** Receipt dispatch arguments written by versions 6 and 7 holders, mapped to the current shape. */
function acceptedRecordReceipt(old: { readonly conversation: ConversationKey; readonly dispatch: ReceiptDispatchV6 }): {
	readonly conversation: ConversationKey;
	readonly dispatch: ReceiptDispatch;
} {
	return {
		conversation: old.conversation,
		dispatch: old.dispatch as unknown as ReceiptDispatch,
	};
}

/** Trace events written by version 7 holders, mapped to the current shape (the level fields stay absent). */
function acceptedRecordTrace(old: { readonly event: TraceEventLegacy }): { readonly event: TraceEvent } {
	return { event: old.event as unknown as TraceEvent };
}

/** Trace ledgers as version 7 of the project kind reads them: events without the level fields. */
function withoutTraceLevels(ledger: TraceLedger): TraceLedgerLegacy {
	return {
		...ledger,
		events: ledger.events.map((event) => {
			const { requestedLevel: _requested, resolvedLevel: _resolved, levelFallback: _fallback, ...rest } = event;
			return rest;
		}),
	};
}

/** Whether `value` has a model choice's shape: a provider, a model and a thinking level, each text. */
function isChoice(value: unknown): value is ModelChoice {
	if (typeof value !== "object" || value === null) return false;
	const choice = value as { readonly [key: string]: unknown };
	return (
		typeof choice.provider === "string" && typeof choice.model === "string" && typeof choice.thinking === "string"
	);
}

/**
 * A stored knowledge list of version 1 as the list of version 2: every record kept as it was (id, kind, text, by,
 * from, at, evidence), with a first revision and its creation time as the last update time; an entry that is no
 * knowledge record at all is dropped. Optional v2 fields already present are kept when they have their shape.
 */
/** Stored notices of an older version as notices of version 2: their shape is unchanged (only a new kind joined). */
export function migrateNotices(old: JsonValue, from: number): Notice[] {
	if (from > 2 || !Array.isArray(old)) return [];
	return old as Notice[];
}

/**
 * Stored worktrees of version 1 as version 2: every record kept as it was (version 2 only adds the optional spawn
 * `claim`, which a version 1 record never had); an entry that is no worktree record at all is dropped.
 */
export function migrateWorktrees(old: JsonValue, from: number): Worktree[] {
	if (from > 2 || !Array.isArray(old)) return [];
	const kept: Worktree[] = [];
	for (const raw of old) {
		if (typeof raw !== "object" || raw === null || Array.isArray(raw)) continue;
		const record = raw as { readonly [key: string]: unknown };
		if (typeof record.id !== "string" || record.id === "") continue;
		if (typeof record.folder !== "string" || record.folder === "") continue;
		if (typeof record.state !== "string") continue;
		kept.push(record as unknown as Worktree);
	}
	return kept.slice(-WORKTREES_KEPT);
}

/** A worktree record as older versions knew it: the same fields, without the spawn claim and removal hold version 4 added. */
function worktreeBeforeClaim(record: Worktree): Omit<Worktree, "claim" | "removal"> {
	const { claim: _claim, removal: _removal, ...rest } = record;
	return rest;
}

/**
 * How versions 1 through 4 holders see the worktree members after version 5: records and results lose the spawn claim
 * and the removal hold, arguments without the new optional fields (and a release without `by`, which the server
 * refuses) pass as given.
 */
const worktreeAccepts = {
	state: { worktrees: (current: readonly Worktree[]) => current.map(worktreeBeforeClaim) },
	methods: {
		reserveWorktree: {
			args: (old: { readonly worktree: Worktree }) => old,
			result: (current: { readonly worktree: Worktree; readonly existing: boolean }) => ({
				...current,
				worktree: worktreeBeforeClaim(current.worktree),
			}),
		},
		provisionedWorktree: { result: (current: Worktree) => worktreeBeforeClaim(current) },
		bindWorktree: {
			args: (old: { readonly id: string; readonly owner: ConversationKey; readonly by: ConversationKey }) => old,
			result: (current: Worktree) => worktreeBeforeClaim(current),
		},
		releasedWorktree: { args: (old: { readonly id: string }) => old },
	},
};

/** Whether a record's pending spawn claim is still live: a claim older than the TTL is treated as gone. */
function liveClaim(record: Worktree, now: number): WorktreeClaim | undefined {
	const claim = record.claim;
	return claim !== undefined && now - claim.at <= worktreeClaimTtlMs() ? claim : undefined;
}

/** Whether a record's removal hold is still live: a hold older than the TTL is treated as gone. */
function liveRemoval(record: Worktree, now: number): WorktreeRemoval | undefined {
	const removal = record.removal;
	return removal !== undefined && now - removal.at <= worktreeRemovalTtlMs() ? removal : undefined;
}

/**
 * Whether conversation `by` may bind, release or begin removing `record`: the conversation that provisioned it, the
 * thread that owns it, the conversation that started the spawn holding its claim, or the session's orchestrator (as
 * `orchestratorOf` verified it).
 */
function mayManageWorktree(
	record: Worktree,
	by: ConversationKey | undefined,
	orchestrator: ConversationKey | undefined,
): boolean {
	if (by === undefined || by === "") return false;
	if (orchestrator !== undefined && by === orchestrator) return true;
	return by === record.by || by === record.owner || by === record.claim?.by;
}

/**
 * The session's main conversation key as the server's own state holds it: the `main` member of the latest agent thing
 * of the session (`workspace` is the session's workspace). None when there is no agent thing here (a project outside a
 * session) or it could not be read.
 */
async function sessionMainOf(workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<ConversationKey | undefined> {
	try {
		const things = await ctx.get(ThingsList, { workspace, kind: AgentKind.name, from: "" });
		try {
			const listed = await things.list.watch(ctx);
			try {
				const row = listed.value.rows.findLast((one) => !one.hidden);
				if (row === undefined) return undefined;
				const agentThing = idOf(AgentKind, row);
				if (agentThing === undefined) return undefined;
				const agent = await ctx.get(AgentKind.contract, { workspace, thing: agentThing });
				try {
					const main = await until(agent.main, (value) => value !== undefined && value !== null, ctx);
					return main === undefined || main === null ? undefined : (main as ConversationKey);
				} finally {
					agent.release();
				}
			} finally {
				await listed.stop();
			}
		} finally {
			things.release();
		}
	} catch {
		return undefined;
	}
}

/**
 * The orchestrator conversation a worktree method may be called as: a `claimed` key must be the session's main
 * conversation as `sessionMainOf` reads it from the session's agent thing — the caller's word alone is refused.
 */
async function orchestratorOf(
	workspace: WorkspaceId,
	claimed: ConversationKey | undefined,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<ConversationKey | undefined> {
	if (claimed === undefined) return undefined;
	const actual = await sessionMainOf(workspace, ctx);
	if (actual === undefined || actual !== claimed)
		throw forbidden("projects: `main` is not this session's orchestrator conversation");
	return claimed;
}

/**
 * Stored thread refusals of version 1 as version 2: each gains a stable per-refusal id (so a stale clear can never
 * remove a newer refusal), keeping its name, time and caller; an entry that is no refusal at all is dropped.
 */
export function migrateRefusals(old: JsonValue, from: number): Refusal[] {
	if (from > 2 || !Array.isArray(old)) return [];
	const refusals: Refusal[] = [];
	for (const raw of old) {
		if (typeof raw !== "object" || raw === null || Array.isArray(raw)) continue;
		const record = raw as { readonly [key: string]: unknown };
		if (typeof record.name !== "string" || record.name === "") continue;
		if (typeof record.at !== "number" || !Number.isFinite(record.at) || record.at < 0) continue;
		const by = typeof record.by === "string" && record.by !== "" ? record.by : "";
		const id =
			typeof record.id === "string" && record.id !== ""
				? record.id.slice(0, 80)
				: `legacy:${record.name}:${record.at}`;
		refusals.push({ id, name: record.name.slice(0, 200), at: record.at as EpochMs, by: by as never });
	}
	return refusals.slice(-20);
}

/**
 * Stored asked questions of version 1 as version 2: version 1 was keyed by conversation and had no conversation
 * field; each becomes one entry keyed by an exact id (`legacy:<conversation>:<at>`) with its conversation, text,
 * time and optional request; an entry that is no question is dropped.
 */
export function migrateAsked(old: JsonValue, from: number): Record<string, AskedEntry> {
	if (from > 2 || typeof old !== "object" || old === null || Array.isArray(old)) return {};
	const next: Record<string, AskedEntry> = {};
	for (const [key, raw] of Object.entries(old)) {
		if (typeof raw !== "object" || raw === null || Array.isArray(raw)) continue;
		const record = raw as { readonly [key: string]: unknown };
		const conversation =
			from >= 2 && typeof record.conversation === "string" && record.conversation !== ""
				? record.conversation
				: from >= 2
					? undefined
					: key;
		if (conversation === undefined || conversation === "") continue;
		const question = typeof record.question === "string" ? record.question.slice(0, 400) : undefined;
		const at =
			typeof record.at === "number" && Number.isFinite(record.at) && record.at >= 0
				? (record.at as EpochMs)
				: undefined;
		if (question === undefined || at === undefined) continue;
		const request =
			typeof record.request === "string" && record.request !== "" ? record.request.slice(0, 120) : undefined;
		const id = from >= 2 ? key : `legacy:${conversation}:${at}`;
		next[id] = {
			conversation: conversation as never,
			question,
			at,
			...(request === undefined ? {} : { request }),
		};
	}
	return next;
}

/**
 * Stored verification verdicts of an older version as version 2: every version 1 record is kept as it was (verdict,
 * evidence, by, at) and marked `legacy: true` with no verifier or fingerprint, so it is never a fresh pass. A record
 * that is no verdict at all is dropped.
 */
export function migrateVerified(old: JsonValue, from: number): VerifiedMap {
	if (from > 2 || typeof old !== "object" || old === null || Array.isArray(old)) return {};
	const next: Record<string, VerifiedRecord> = {};
	for (const [conversation, raw] of Object.entries(old)) {
		if (typeof raw !== "object" || raw === null || Array.isArray(raw)) continue;
		const record = raw as Record<string, unknown>;
		const verdict = record.verdict === "passed" || record.verdict === "failed" ? record.verdict : undefined;
		const evidence =
			typeof record.evidence === "string" && record.evidence.trim() !== ""
				? record.evidence.slice(0, 400)
				: undefined;
		const by = typeof record.by === "string" ? record.by.slice(0, 200) : undefined;
		const at =
			typeof record.at === "number" && Number.isFinite(record.at) && record.at >= 0
				? (record.at as EpochMs)
				: undefined;
		if (verdict === undefined || evidence === undefined || by === undefined || at === undefined) continue;
		if (
			from >= 2 &&
			typeof record.verifier === "string" &&
			record.verifier !== "" &&
			typeof record.fingerprint === "string" &&
			record.fingerprint !== ""
		) {
			next[conversation] = {
				verdict,
				evidence,
				by,
				at,
				verifier: record.verifier as ConversationKey,
				fingerprint: record.fingerprint.slice(0, 200),
			};
		} else {
			next[conversation] = { verdict, evidence, by, at, legacy: true };
		}
	}
	return next;
}

/** The verified map as versions 1 through 7 carry it: the same records without the version 8 work fingerprint. */
function withoutVerdictWork(map: VerifiedMapV8): VerifiedMap {
	return Object.fromEntries(
		Object.entries(map).map(([conversation, record]) => {
			const { workFingerprint: _workFingerprint, ...rest } = record;
			return [conversation, rest];
		}),
	);
}

/** The Pulse value as version 8 of the project kind read it: the first card as the project's single pulse. */
function pulseAsV8(current: PulseState): PulseStateV1 {
	const first = current.cards[0];
	if (first === undefined)
		return {
			enabled: current.enabled,
			paused: current.paused,
			config: emptyPulseConfigV1(),
			runtime: { revision: 0 },
			history: [],
		};
	return {
		enabled: current.enabled,
		paused: current.paused,
		config: pulseConfigV1Of(first),
		runtime: first.runtime,
		history: first.history,
	};
}

/** What a version 8 holder passes to `setPulse`: the project's on/off and the single pulse's configuration. */
type V8PulseEdit = { readonly enabled: boolean; readonly config: PulseConfigV1 };

/** The current Pulse members a version 8 `setPulse` replacement drives (the implementation's own edit-tick code). */
type PulseMembers<X> = {
	readonly pulse?: { readonly value: PulseState };
	readonly setPulse?: (args: { readonly enabled: boolean }, ctx: X) => Promise<null>;
	readonly addPulseCard?: (args: PulseCardFields, ctx: X) => Promise<{ readonly id: string }>;
	readonly setPulseCard?: (args: PulseCardEdit, ctx: X) => Promise<null>;
};

/**
 * A version 8 holder's `setPulse({ enabled, config })`: its single pulse's schedule and instruction are saved onto the
 * card `pulse` (created when the project has none), then Pulse is turned on or off. A card saved through this path
 * keeps its name and any cron text it had.
 */
async function acceptedV8SetPulse<X extends Context>(
	old: V8PulseEdit,
	ctx: X,
	current: PulseMembers<X>,
): Promise<null> {
	const cards = current.pulse?.value.cards ?? [];
	const existing = cards.find((one) => one.id === PULSE_LEGACY_CARD_ID) ?? cards[0];
	const schedule = scheduleFromPulseConfigV1(old.config, existing?.schedule);
	if (existing === undefined) {
		await current.addPulseCard?.({ name: PULSE_LEGACY_CARD_NAME, schedule, instruction: old.config.payload }, ctx);
	} else {
		await current.setPulseCard?.(
			{ id: existing.id, name: existing.name, schedule, instruction: old.config.payload },
			ctx,
		);
	}
	await current.setPulse?.({ enabled: old.enabled }, ctx);
	return null;
}

/** `runPulseNow`'s version 8 arguments, mapped to the current shape (no card named: the first card). */
function acceptedRunPulseNowV8(old: { readonly op?: string }): { readonly card?: string; readonly op?: string } {
	return old;
}

/** A version 8 scheduling call's arguments, mapped to the current shape (no card named: the matching or first card). */
function acceptedPulseCardArgsV8<T extends object>(old: T): T & { readonly card?: string } {
	return old;
}

/** The card a run id belongs to: the card holding it in flight, or the first card when there is none (or none named). */
function pulseCardForRun(state: PulseState, runId: string): string | undefined {
	return state.cards.find((one) => one.runtime.inFlight?.runId === runId)?.id ?? state.cards[0]?.id;
}

/** The card a claim without a card id reaches: the one holding that pending request or next slot, else the first card. */
function pulseCardForClaim(
	state: PulseState,
	input: { readonly runId: string; readonly trigger: string; readonly slot: string; readonly plannedAt: number },
): string | undefined {
	const matched = state.cards.find((one) =>
		input.trigger === "manual"
			? one.runtime.pending?.runId === input.runId
			: one.runtime.nextSlot === input.slot && one.runtime.nextAt === input.plannedAt,
	);
	return matched?.id ?? state.cards[0]?.id;
}

/** The card a missed-slot report without a card id reaches: the one whose next slot is that slot, else the first card. */
function pulseCardForSlot(state: PulseState, slot: string, plannedAt: number): string | undefined {
	const matched = state.cards.find((one) => one.runtime.nextSlot === slot && one.runtime.nextAt === plannedAt);
	return matched?.id ?? state.cards[0]?.id;
}

/**
 * Stored verification verdicts as version 3: versions 1 and 2 migrate through `migrateVerified` and gain no work
 * fingerprint; version 3 records keep their optional work fingerprint. A record that is no verdict is dropped.
 */
export function migrateVerifiedV8(old: JsonValue, from: number): VerifiedMapV8 {
	if (from > 3 || typeof old !== "object" || old === null || Array.isArray(old)) return {};
	if (from <= 2) return migrateVerified(old, from);
	const next: Record<string, VerifiedRecordV8> = {};
	for (const [conversation, raw] of Object.entries(old)) {
		if (typeof raw !== "object" || raw === null || Array.isArray(raw)) continue;
		const record = raw as Record<string, unknown>;
		const verdict = record.verdict === "passed" || record.verdict === "failed" ? record.verdict : undefined;
		const evidence =
			typeof record.evidence === "string" && record.evidence.trim() !== ""
				? record.evidence.slice(0, 400)
				: undefined;
		const by = typeof record.by === "string" ? record.by.slice(0, 200) : undefined;
		const at =
			typeof record.at === "number" && Number.isFinite(record.at) && record.at >= 0
				? (record.at as EpochMs)
				: undefined;
		if (verdict === undefined || evidence === undefined || by === undefined || at === undefined) continue;
		const verifier = typeof record.verifier === "string" && record.verifier !== "" ? record.verifier : undefined;
		const fingerprint =
			typeof record.fingerprint === "string" && record.fingerprint !== ""
				? record.fingerprint.slice(0, 200)
				: undefined;
		const workFingerprint =
			typeof record.workFingerprint === "string" && record.workFingerprint !== ""
				? record.workFingerprint.slice(0, 200)
				: undefined;
		next[conversation] =
			record.legacy === true || verifier === undefined
				? { verdict, evidence, by, at, ...(record.legacy === true ? { legacy: true as const } : {}) }
				: {
						verdict,
						evidence,
						by,
						at,
						verifier: verifier as ConversationKey,
						...(fingerprint === undefined ? {} : { fingerprint }),
						...(workFingerprint === undefined ? {} : { workFingerprint }),
					};
	}
	return next;
}

export function migrateKnowledge(old: JsonValue, from: number): KnowledgeEntry[] {
	if (from > 2 || !Array.isArray(old)) return [];
	const entries: KnowledgeEntry[] = [];
	for (const raw of old) {
		if (typeof raw !== "object" || raw === null || Array.isArray(raw)) continue;
		const record = raw as { readonly [key: string]: unknown };
		const id = typeof record.id === "string" && record.id !== "" && record.id.length <= 8 ? record.id : undefined;
		const kind =
			typeof record.kind === "string" && (KNOWLEDGE_KINDS as readonly string[]).includes(record.kind)
				? (record.kind as KnowledgeKind)
				: undefined;
		const text =
			typeof record.text === "string" && record.text.trim() !== "" && record.text.length <= KNOWLEDGE_TEXT_MAX
				? record.text
				: undefined;
		const by = typeof record.by === "string" && record.by.length <= KNOWLEDGE_BY_MAX ? record.by : undefined;
		const fromKey = typeof record.from === "string" && record.from !== "" ? record.from : undefined;
		const at =
			typeof record.at === "number" && Number.isFinite(record.at) && record.at >= 0
				? (record.at as EpochMs)
				: undefined;
		if (id === undefined || kind === undefined || text === undefined || by === undefined || at === undefined)
			continue;
		const evidence =
			typeof record.evidence === "string" && record.evidence.trim() !== ""
				? record.evidence.slice(0, KNOWLEDGE_EVIDENCE_MAX)
				: undefined;
		const revision =
			typeof record.revision === "number" && Number.isInteger(record.revision) && record.revision >= 1
				? record.revision
				: 1;
		const updatedAt =
			typeof record.updatedAt === "number" && Number.isFinite(record.updatedAt) && record.updatedAt >= 0
				? (record.updatedAt as EpochMs)
				: at;
		const author = knowledgeAuthorOfJson(record.author);
		const editedBy = knowledgeAuthorOfJson(record.editedBy);
		const source = knowledgeSourceOfJson(record.source);
		const archivedAt =
			typeof record.archivedAt === "number" && Number.isFinite(record.archivedAt) && record.archivedAt >= 0
				? (record.archivedAt as EpochMs)
				: undefined;
		const supersededBy =
			typeof record.supersededBy === "string" && record.supersededBy.length <= 8 ? record.supersededBy : undefined;
		entries.push({
			id,
			kind,
			text,
			by,
			...(fromKey === undefined ? {} : { from: fromKey as KnowledgeEntry["from"] }),
			at,
			...(evidence === undefined ? {} : { evidence }),
			revision,
			updatedAt,
			...(author === undefined ? {} : { author }),
			...(editedBy === undefined ? {} : { editedBy }),
			...(source === undefined ? {} : { source }),
			...(archivedAt === undefined ? {} : { archivedAt }),
			...(supersededBy === undefined ? {} : { supersededBy }),
			...(record.alwaysInclude === true ? { alwaysInclude: true as const } : {}),
		});
	}
	// The active list keeps its 100 newest; an archived record stays in the archive.
	const active = entries.filter((entry) => entry.archivedAt === undefined).slice(-KNOWLEDGE_ACTIVE_KEPT);
	const archived = entries.filter((entry) => entry.archivedAt !== undefined).slice(-KNOWLEDGE_ARCHIVED_KEPT);
	return [...active, ...archived];
}

function knowledgeAuthorOfJson(value: unknown): KnowledgeEntry["author"] {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
	const author = value as { readonly [key: string]: unknown };
	if (author.kind === "person" && typeof author.person === "string" && typeof author.name === "string") {
		if (author.person === "" || author.name === "" || author.name.length > KNOWLEDGE_BY_MAX) return undefined;
		return { kind: "person", person: author.person as never, name: author.name };
	}
	if (author.kind === "agent" && typeof author.session === "string" && author.session !== "")
		return { kind: "agent", session: author.session as never };
	return undefined;
}

function knowledgeSourceOfJson(value: unknown): KnowledgeEntry["source"] {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
	const source = value as { readonly [key: string]: unknown };
	if (typeof source.conversation !== "string" || source.conversation === "") return undefined;
	const entry = typeof source.entry === "string" && source.entry.length <= 200 ? source.entry : undefined;
	return {
		conversation: source.conversation as never,
		...(entry === undefined ? {} : { entry }),
	};
}

/** A knowledge entry's server-derived author: a person (their name) or a session's agent (its session). */
type AgentAuthor = Extract<NonNullable<KnowledgeEntry["author"]>, { readonly kind: "agent" }>;

function knowledgeAuthorOf(principal: PiRoamPrincipal | undefined): NonNullable<KnowledgeEntry["author"]> {
	if (principal?.kind === "person") {
		const name = principal.name.trim().slice(0, KNOWLEDGE_BY_MAX) || "Person";
		return { kind: "person", person: principal.person, name };
	}
	if (principal?.kind === "worker") return { kind: "agent", session: principal.session };
	throw forbidden("projects: only a person or a session's agent writes knowledge");
}

function knowledgeAgentSession(principal: PiRoamPrincipal | undefined): AgentAuthor {
	if (principal?.kind !== "worker")
		throw forbidden("projects: only a session's agent writes knowledge through the agents' tools");
	return { kind: "agent", session: principal.session };
}

/**
 * The model roles a project keeps: version 2 added each role's delegation profile (playbook, tools, backup models);
 * version 3 wraps the list with its source (`pi` or `project`) and allows each role's skills; version 4 adds each
 * role's complexity level (missing becomes standard). Versions 1 and 2 stored a plain array: a nonempty list becomes
 * the project's own roles, an empty one follows Pi.
 */
const StoredRoles = projectsPlugin.thingValue(ProjectKind, "roles", {
	version: 4,
	schema: obj({ source: RolesSource, roles: Roles }),
	empty: { source: "pi", roles: [] },
	migrate: migrateStoredRoles,
});
const Noticed = projectsPlugin.thingValue(ProjectKind, "noticed", {
	version: 1,
	schema: arr(str({ max: 160 })),
	empty: [],
});
const Nudged = projectsPlugin.thingValue(ProjectKind, "nudged", {
	version: 1,
	schema: map(int<EpochMs>({ min: 0 })),
	empty: {},
});
const MaxThreads = projectsPlugin.thingValue(ProjectKind, "max-threads", {
	version: 1,
	schema: int({ min: 0, max: 50 }),
	empty: 0,
});
/** Executing threads: active reservations plus unmanaged busy threads (0: unlimited). Version 3 of the project kind. */
const MaxExecuting = projectsPlugin.thingValue(ProjectKind, "max-executing", {
	version: 1,
	schema: int({ min: 0, max: 50 }),
	empty: 0,
});
/** Durable admission reservations and the bounded dispatch-intent queue. Version 3 of the project kind. */
const StoredAdmissions = projectsPlugin.thingValue(ProjectKind, "admissions", {
	version: 1,
	schema: Admissions,
	empty: EMPTY_ADMISSIONS,
});
/** A project's refusals: version 2 gives each refusal its own id for generation-checked clears. */
const Refusals = projectsPlugin.thingValue(ProjectKind, "refusals", {
	version: 2,
	schema: arr(
		obj({ id: str({ min: 1, max: 80 }), name: str({ max: 200 }), at: int<EpochMs>({ min: 0 }), by: ConversationKey }),
		{ max: 20 },
	),
	empty: [],
	migrate: migrateRefusals,
});
/** A project's asked questions: version 2 keys each question by its exact id and stores its conversation. */
const Asked = projectsPlugin.thingValue(ProjectKind, "asked", {
	version: 2,
	schema: map(
		obj({
			conversation: ConversationKey,
			question: str({ max: 400 }),
			at: int<EpochMs>({ min: 0 }),
			request: opt(str({ max: 120 })),
		}),
	),
	empty: {},
	migrate: migrateAsked,
});
/** A project's durable notice outbox: pending report rows plus the newest settled ones. */
const StoredOutbox = projectsPlugin.thingValue(ProjectKind, "outbox", {
	version: 1,
	schema: Outbox,
	empty: [],
});
/** A project's compact dispatch/result receipts by thread conversation: version 2 adds role complexity levels, structured metadata only. */
const StoredReceipts = projectsPlugin.thingValue(ProjectKind, "receipts", {
	version: 2,
	schema: Receipts,
	empty: {},
	migrate: migrateReceipts,
});
/** A project's verification verdicts: version 3 adds the thread work revision to version 2's full result binding. */
const Verified = projectsPlugin.thingValue(ProjectKind, "verified", {
	version: 3,
	schema: VerifiedMapV8,
	empty: {},
	migrate: migrateVerifiedV8,
});
/** A project's knowledge: version 2 adds revisions, edition provenance, archive state and always-included priority. */
const Knowledge = projectsPlugin.thingValue(ProjectKind, "knowledge", {
	version: 2,
	schema: arr(KnowledgeEntry, { max: KNOWLEDGE_ACTIVE_KEPT + KNOWLEDGE_ARCHIVED_KEPT }),
	empty: [],
	migrate: migrateKnowledge,
});
/** A project's notices: version 2 adds the "review" kind (a person asking the orchestrator to review a thread). */
const Notices = projectsPlugin.thingValue(ProjectKind, "notices", {
	version: 2,
	schema: arr(Notice),
	empty: [],
	migrate: migrateNotices,
});
/** The worktrees a project provisioned, with their ownership and base for resumable recovery: version 2 adds a starting spawn's claim. */
const StoredWorktrees = projectsPlugin.thingValue(ProjectKind, "worktrees", {
	version: 2,
	schema: Worktrees,
	empty: [],
	migrate: migrateWorktrees,
});
/** The curated skills a project recommends to its agents, by exact Pi skill name: version 1 entries `{ name, delivery }`. Absent means none (follow Pi). */
const StoredSkills = projectsPlugin.thingValue(ProjectKind, "skills", {
	version: 1,
	schema: ProjectSkills,
	empty: [],
});
/** A project's local, metadata-only trace ledger: version 2 adds role complexity levels to spawn_routed events; trace schema version 1, bounded events and drop counters. */
const StoredTrace = projectsPlugin.thingValue(ProjectKind, "trace", {
	version: 2,
	schema: TraceLedger,
	empty: EMPTY_TRACE,
	migrate: migrateTrace,
});
/** Diagnostic/test knobs for the non-blocking trace writes: delay before the write (ms) and forced failure. */
const traceWriteDelayMs = (): number => {
	const delay = Number(process.env.PROJECT_ORCHESTRATOR_TRACE_WRITE_MS);
	return Number.isFinite(delay) && delay > 0 ? delay : 0;
};
const traceWriteFails = (): boolean => process.env.PROJECT_ORCHESTRATOR_TRACE_WRITE_FAIL === "1";
/** Waits `ms` unless the context aborts first (a cancelled trace write is dropped instead of committing late). */
function pauseForTrace(ms: number, ctx: { readonly abortSignal?: AbortSignal }): Promise<void> {
	if (!(ms > 0)) return Promise.resolve();
	return new Promise((resolve, reject) => {
		const signal = ctx.abortSignal;
		const aborted = () => new Error("projects: the trace write was aborted");
		if (signal?.aborted) {
			reject(signal.reason ?? aborted());
			return;
		}
		const onAbort = () => {
			clearTimeout(timer);
			reject(signal?.reason ?? aborted());
		};
		const timer = setTimeout(() => {
			signal?.removeEventListener("abort", onAbort);
			resolve();
		}, ms);
		signal?.addEventListener("abort", onAbort, { once: true });
	});
}

/** A project's Pulse: its on/off and pause, the pulse cards (each with its schedule, instruction, runtime and ledger). Version 2 is the multi-pulse shape; version 1's single pulse migrates into the card `pulse`. */
const StoredPulse = projectsPlugin.thingValue(ProjectKind, "pulse", {
	version: 2,
	schema: PulseState,
	empty: emptyPulseState(),
	migrate: migratePulseState,
});

const StoredWatch = projectsPlugin.thingValue(ProjectKind, "watch", { version: 1, schema: Watch, empty: {} });

/** How many opened pull requests a project watches, the newest. */
const WATCHED_KEPT = 200;

const MEMORY_FULL = `projects: the shared memory holds ${MEMORY_MAX} characters: shorten or drop what no longer matters first`;

const KNOWLEDGE_FULL = `projects: the project has ${KNOWLEDGE_ACTIVE_KEPT} active knowledge entries: archive one before adding another`;

const KNOWLEDGE_ARCHIVE_FULL = `projects: the knowledge archive holds ${KNOWLEDGE_ARCHIVED_KEPT} entries: restore one before archiving another`;

const KNOWLEDGE_DUPLICATE = "projects: another active knowledge entry has the same kind and text";

const VIEWS_FULL = `projects: a project has at most ${VIEWS_KEPT} custom views: remove one first`;

/** The plugin's author on the messages it sends the orchestrator. */
const AUTHOR = { kind: "plugin", plugin: projectsPlugin.name, name: "Project Orchestrator" } as const;

/** How long a pull request's state holds before it is asked for again. */
const PULL_LASTS_MS = 60_000;

const ROLES_KEPT = 200;

/** The stored thread-role snapshot of one session: version 2 adds each thread's complexity level. */
const ThreadRolesDoc = obj({ roles: ThreadRolesMap, levels: ThreadRoleLevelsMap });
type ThreadRolesDocValue = Static<typeof ThreadRolesDoc>;

/** A version 1 thread-roles document (roles without levels) as version 2: each existing role reads as standard. */
export function migrateThreadRolesDoc(old: JsonValue, from: number): ThreadRolesDocValue {
	if (from > 1 || typeof old !== "object" || old === null || Array.isArray(old)) return { roles: {}, levels: {} };
	const record = old as { readonly [key: string]: unknown };
	const roles: Record<string, string> = {};
	if (typeof record.roles === "object" && record.roles !== null && !Array.isArray(record.roles)) {
		for (const [key, value] of Object.entries(record.roles as Record<string, unknown>)) {
			if (typeof value === "string") roles[key] = value;
		}
	}
	const levels: Record<string, Complexity> = {};
	if (typeof record.levels === "object" && record.levels !== null && !Array.isArray(record.levels)) {
		for (const [key, value] of Object.entries(record.levels as Record<string, unknown>)) {
			if (typeof value === "string" && complexityOf(value) === value && key in roles)
				levels[key] = complexityOf(value);
		}
	}
	return { roles, levels };
}

const ThreadRolesStore = projectsPlugin.document("thread-roles", {
	version: 2,
	schema: ThreadRolesDoc,
	keyed: true,
	persist: true,
	initial: () => ({ roles: {}, levels: {} }),
	migrate: migrateThreadRolesDoc,
	checkpointWhen: () => true,
});

/** Server-private: a session owns its thread roles, keyed by its id. */
const ThreadRolesService = projectsPlugin.local("thread-roles-store", {
	version: 1,
	params: {},
	members: {
		snapshots: keyed(ThreadRolesDoc),
		write: method(
			obj({
				session: SessionId,
				conversation: ConversationKey,
				role: opt(RoleName),
				level: opt(Complexity),
			}),
		),
		prune: method(obj({ session: SessionId, names: arr(RoleName) })),
		clear: method(obj({ session: SessionId })),
	},
});

const threadRolesDenied: Admission<never> = deny("projects: no access to these thread roles");
const admitThreadRoles: Admit<typeof ThreadRoles, PiRoamPrincipal> = ({ session }, principal, self) => {
	if (principal.kind === "worker" && principal.session === session)
		return constant(allow({ granted: ["read", "write"] }));
	if (principal.kind !== "person") return constant(threadRolesDenied);
	const { answer } = self.get(SessionAccess, { session, callerKey: callerKey(principal) });
	return self.derive([answer], ([access]) =>
		access?.ticks.includes("read") ? allow({ granted: ["read"] }) : threadRolesDenied,
	);
};

function serveThreadRoles(host: FacetHost<PiRoamPrincipal>) {
	host.serve(ThreadRolesService, (_params, self) => {
		const snapshots = self.document(ThreadRolesStore);
		return {
			snapshots,
			write: ({ session, conversation, role, level }, ctx) =>
				self.tx(async (tx) => {
					const value = await tx.draft(snapshots, session);
					const next = { ...value.roles };
					const nextLevels = { ...value.levels };
					if (role === undefined) {
						delete next[conversation];
						delete nextLevels[conversation];
					} else {
						next[conversation] = role;
						nextLevels[conversation] = level ?? "standard";
					}
					const entries = Object.entries(next);
					value.roles = Object.fromEntries(entries.length <= ROLES_KEPT ? entries : entries.slice(-ROLES_KEPT));
					value.levels = Object.fromEntries(
						Object.entries(nextLevels).filter(([key]) => Object.hasOwn(value.roles, key)),
					);
					return null;
				}, ctx),
			prune: async ({ session, names }, ctx) => {
				const keep = new Set(names);
				await self.tx(async (tx) => {
					const value = await tx.draft(snapshots, session);
					value.roles = Object.fromEntries(Object.entries(value.roles).filter(([, role]) => keep.has(role)));
					value.levels = Object.fromEntries(
						Object.entries(value.levels).filter(([key]) => Object.hasOwn(value.roles, key)),
					);
					return null;
				}, ctx);
				return null;
			},
			clear: async ({ session }, ctx) => {
				await snapshots.retire(session, ctx);
				return null;
			},
		};
	});
}

/** Pi's default model roles stored value: version 2 adds each role's complexity level; none until a person saves roles. */
const SettingsRoles = projectsPlugin.thingValue(ProjectSettingsKind, "default-roles", {
	version: 2,
	schema: Roles,
	empty: [],
	migrate: migrateSettingsRoles,
});

/** Pi's default for classifier routing on a new project: off until a person turns it on. */
const SettingsClassifierRouting = projectsPlugin.thingValue(ProjectSettingsKind, "default-classifier-routing", {
	version: 1,
	schema: bool(),
	empty: false,
});

/** What the live projection of Pi's default roles shows: the roles and how the read stands. */
type DefaultsShown = { readonly roles: ModelRole[]; readonly state: RoleDefaultsState };

/** No defaults while the seed thing is not made yet. */
const LOADING_DEFAULTS: DefaultsShown = { roles: [], state: "loading" };

/** No defaults after a failed read; the projection retries. */
const FAILED_DEFAULTS: DefaultsShown = { roles: [], state: "failed" };

/** How long a failed read of Pi's default roles waits before trying again. */
const DEFAULTS_RETRY_MS = 5_000;

/**
 * Pi's default model roles as the server sees them, live: the one seeded settings thing's roles, held from the root
 * for as long as the seed exists. Every project's `effectiveRoles` derives from this, so there is one read and one
 * precedence for the worker and the page. A missing seed reads none while loading; a failed or refused read logs once
 * and reports `failed`, never throwing and never failing a spawn; a healthy read shows `ready` and the roles.
 */
const ProjectRolesDefaults = projectsPlugin.local("role-defaults", {
	version: 1,
	params: {},
	members: { roles: Roles, load: RoleDefaultsState },
});

/** The roles a followed setting value holds, or none for a malformed value. */
function rolesOf(value: unknown): ModelRole[] {
	return Array.isArray(value) ? (value as ModelRole[]).map((role) => role) : [];
}

/**
 * The classifier-routing default Pi's general settings hold now, read on demand for a new project's `making` hook.
 * A local method rather than a followed projection: project creation needs the current value once, before its
 * commit, and the settings thing may be seeded, changed or reloaded at any time. A missing seed, a failed read or an
 * unreadable value reads off (the legacy behaviour), never failing the make.
 */
const ProjectClassifierDefault = projectsPlugin.local("classifier-default", {
	version: 1,
	params: {},
	members: { forNewProject: method(obj({}), bool()) },
});

/** Serves `ProjectClassifierDefault` on `host` by reading the seeded settings thing as the server. */
function serveProjectClassifierDefault(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ProjectClassifierDefault, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		return {
			forNewProject: async (_args, ctx) => {
				try {
					return await runtime.value.host.root(async (root) => {
						const seeded = await root.get(OneThing, { kind: ProjectSettingsKind.name });
						const id = seeded.thing.value as string;
						if (id === "") return false;
						const ref = await root.get(ProjectSettingsKind.contract, {
							workspace: PI_WORKSPACE,
							thing: id as ThingId,
						});
						return ref.classifierRouting !== undefined && ref.classifierRouting.value === true;
					}, ctx);
				} catch {
					return false;
				}
			},
		};
	});
}

/** Serves `ProjectRolesDefaults` on `host`: OneThing followed, the seed read as the server at `PI_WORKSPACE`. */
function serveProjectRolesDefaults(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ProjectRolesDefaults, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		const seeded = self.get(OneThing, { kind: ProjectSettingsKind.name });
		// The seed thing's id followed live (the things layer makes a deleted seed again): a new id re-attaches the read.
		// The first id is read in `open`, once the references are live and before the follow attaches.
		let generation = 0;
		const asked = self.writable({ id: "", n: 0 });
		self.open(
			async () => {
				asked.set({ id: seeded.thing.value as string, n: ++generation });
				return null;
			},
			() => {},
		);
		self.on(seeded.thing, ({ value }) => {
			asked.set({ id: value, n: ++generation });
		});
		let reported = false;
		const reportOnce = (error: unknown, context: Parameters<typeof reportError>[2]) => {
			if (reported) return;
			reported = true;
			reportError("projects: Pi's default model roles could not be read", error, context);
		};
		const followed = self.follow<{ readonly id: string; readonly n: number }, DefaultsShown>(
			asked,
			async (now, observer, context) => {
				if (now.id === "") return { value: LOADING_DEFAULTS, detach: () => {} };
				const { context: lifetime, cancel } = withCancel(context);
				let retry: ReturnType<typeof setTimeout> | undefined;
				const detach = () => {
					cancel();
					if (retry !== undefined) clearTimeout(retry);
					retry = undefined;
				};
				const again = () => {
					if (retry !== undefined) return;
					retry = setTimeout(() => {
						retry = undefined;
						try {
							asked.set({ id: now.id, n: ++generation });
						} catch {
							// The object ended meanwhile: nothing to retry.
						}
					}, DEFAULTS_RETRY_MS);
				};
				try {
					const held = Promise.withResolvers<Watchable<readonly ModelRole[]>>();
					const root = runtime.value.host.root(async (ctx) => {
						const ref = await ctx.get(ProjectSettingsKind.contract, {
							workspace: PI_WORKSPACE,
							thing: now.id as ThingId,
						});
						if (ref.roles === undefined) throw forbidden("projects: Pi's default model roles cannot be read");
						held.resolve(ref.roles);
						try {
							await untilAborted(lifetime);
						} finally {
							ref.release();
						}
					}, lifetime);
					root.catch((error: unknown) => held.reject(error));
					const watch = await (await held.promise).watch(lifetime);
					let current: DefaultsShown = { roles: rolesOf(watch.value), state: "ready" };
					watch.start(async (call) => {
						if (call.kind === "value") {
							current = { roles: rolesOf(call.value), state: "ready" };
						} else {
							reportOnce(call.error, context);
							current = FAILED_DEFAULTS;
							again();
						}
						observer.advance({ kind: "value", value: current, ops: [["r", current]], retired: false }, context);
					});
					void watch.closed.then((end) => {
						if (lifetime.abortSignal?.aborted === true) return;
						observer.end(end);
					});
					return { value: current, detach };
				} catch (error) {
					cancel();
					reportOnce(error, context);
					again();
					return {
						value: FAILED_DEFAULTS,
						detach: () => {
							if (retry !== undefined) clearTimeout(retry);
							retry = undefined;
						},
					};
				}
			},
		);
		return {
			roles: self.derive([followed], ([shown]) => shown.roles),
			load: self.derive([followed], ([shown]) => shown.state),
		};
	});
}

export default defineFacet((host, facet) => {
	serveMarks(host, [Listed]);
	serveSelections(host, [ProjectSessions, SessionItems, Projects]);
	serveWatch(host);
	serveSweep(host);
	servePulse(host);
	serveIntercom(host);
	serveThreadRoles(host);
	serveProjectRolesDefaults(host);
	serveProjectClassifierDefault(host);
	host.serve(
		ThreadRoles,
		({ session }, principal, _admitted, self) => {
			const store = self.get(ThreadRolesService, {});
			const snapshot = store.snapshots.at(session);
			return {
				roles: () => self.derive([snapshot], ([value]) => value?.roles ?? {}),
				levels: () => self.derive([snapshot], ([value]) => value?.levels ?? {}),
				setRole: async ({ conversation, role, level }, ctx) => {
					if (principal.kind !== "worker" || principal.session !== session)
						throw forbidden("projects: only this session's agents can set thread roles");
					await store.write({ session, conversation, role, level }, ctx);
					return null;
				},
			};
		},
		{ admit: admitThreadRoles },
	);
	facet.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(ThreadRolesService, {})).clear({ session }, ctx);
		await (await ctx.get(IntercomService, {})).clear({ session }, ctx);
	});
	thingServer(host, ProjectKind, {
		// Versions 1 through 8 holders bind: version 4 changed the `roles` state's role schema (each role may carry
		// skills) and `setRoles`'s arguments to match, version 5 changed the worktree records (spawn claim and
		// removal hold), their methods' arguments and results, version 6 adds the `receipts` state and `recordReceipt`
		// method, version 7 adds the `trace` state and `recordTrace` method, and version 8 adds each role's complexity
		// level plus the level fields on receipts and spawn-routed traces, the `reviews` metadata state with the
		// work-fingerprint verdict schema (`verified` mapping strips it for every older holder) and `setReviewState` and
		// `commitVerdict`, and the `pulse` clock state and methods. Version 9 turns `pulse` into pulse cards: a version 8
		// holder reads the first card as its single pulse, its `setPulse({ enabled, config })` saves that card (creating
		// it when there is none) and turns Pulse on or off through the server's own edit-tick code, and its scheduling
		// calls without a card id reach the card holding that run or next slot (or the first card). Roles are mapped
		// without the level for versions 4 to 7 and without skills or level for versions 1 to 3; receipts are mapped
		// without the level fields for versions 6 and 7, trace events for version 7; verified verdicts are mapped
		// without the work fingerprint for versions 1 to 7; versions 1 to 4 also map the worktree records. Version 5
		// sees neither receipts nor trace, so it needs only its roles and verified mapping; versions 1 to 7 simply do not
		// see the added reviews or pulse members.
		accepts: {
			1: {
				state: {
					roles: withoutRoleSkills,
					worktrees: worktreeAccepts.state.worktrees,
					verified: withoutVerdictWork,
				},
				methods: {
					setRoles: { args: acceptedSetRoles, result: acceptedSetRolesResult },
					...worktreeAccepts.methods,
				},
			},
			2: {
				state: {
					roles: withoutRoleSkills,
					worktrees: worktreeAccepts.state.worktrees,
					verified: withoutVerdictWork,
				},
				methods: {
					setRoles: { args: acceptedSetRoles, result: acceptedSetRolesResult },
					...worktreeAccepts.methods,
				},
			},
			3: {
				state: {
					roles: withoutRoleSkills,
					worktrees: worktreeAccepts.state.worktrees,
					verified: withoutVerdictWork,
				},
				methods: {
					setRoles: { args: acceptedSetRoles, result: acceptedSetRolesResult },
					...worktreeAccepts.methods,
				},
			},
			4: {
				state: {
					roles: withoutRoleLevel,
					effectiveRoles: withoutRoleLevel,
					worktrees: worktreeAccepts.state.worktrees,
					verified: withoutVerdictWork,
				},
				methods: {
					setRoles: { args: acceptedSetRoles },
					...worktreeAccepts.methods,
				},
			},
			5: {
				state: { roles: withoutRoleLevel, effectiveRoles: withoutRoleLevel, verified: withoutVerdictWork },
				methods: { setRoles: { args: acceptedSetRoles } },
			},
			6: {
				state: {
					roles: withoutRoleLevel,
					effectiveRoles: withoutRoleLevel,
					receipts: withoutReceiptLevels,
					verified: withoutVerdictWork,
				},
				methods: {
					setRoles: { args: acceptedSetRoles },
					recordReceipt: { args: acceptedRecordReceipt },
				},
			},
			7: {
				state: {
					roles: withoutRoleLevel,
					effectiveRoles: withoutRoleLevel,
					receipts: withoutReceiptLevels,
					trace: withoutTraceLevels,
					verified: withoutVerdictWork,
				},
				methods: {
					setRoles: { args: acceptedSetRoles },
					recordReceipt: { args: acceptedRecordReceipt },
					recordTrace: { args: acceptedRecordTrace },
				},
			},
			8: {
				state: { pulse: pulseAsV8 },
				methods: {
					setPulse: { call: acceptedV8SetPulse },
					runPulseNow: { args: acceptedRunPulseNowV8 },
					claimPulseRun: { args: acceptedPulseCardArgsV8 },
					completePulseRun: { args: acceptedPulseCardArgsV8 },
					failPulseRun: { args: acceptedPulseCardArgsV8 },
					missPulseRun: { args: acceptedPulseCardArgsV8 },
					armPulse: { args: acceptedPulseCardArgsV8 },
				},
			},
		},
		values: [
			Goal,
			StoredInstructions,
			StoredNotes,
			StoredPlans,
			StoredReports,
			Files,
			Pins,
			StoredOutputs,
			StoredPulls,
			Memory,
			Reacts,
			ClassifierRouting,
			StoredUnavailableDefault,
			StoredWatch,
			Places,
			Views,
			StoredRoles,
			StoredSkills,
			Noticed,
			Nudged,
			MaxThreads,
			MaxExecuting,
			StoredAdmissions,
			Refusals,
			Asked,
			StoredOutbox,
			StoredReceipts,
			Verified,
			Knowledge,
			Notices,
			StoredWorktrees,
			StoredTrace,
			StoredPulse,
			StoredReviews,
		],
		making: async ({ thing }, ctx) => {
			// A new project starts with the Pi-wide classifier default as it is at creation: the value is written into
			// the project's own stored value, so changing the Pi default later never flips an existing project.
			const defaults = await ctx.get(ProjectClassifierDefault, {});
			const on = await defaults.forNewProject({}, ctx);
			await ClassifierRouting.start(thing, on, ctx);
		},
		implement: ({ thing, workspace, self }) => {
			const goal = Goal.at(self, thing);
			const instructions = StoredInstructions.at(self, thing);
			const notes = StoredNotes.at(self, thing);
			const plans = StoredPlans.at(self, thing);
			const reports = StoredReports.at(self, thing);
			const files = Files.at(self, thing);
			const pins = Pins.at(self, thing);
			const outputs = StoredOutputs.at(self, thing);
			const pulls = StoredPulls.at(self, thing);
			const memory = Memory.at(self, thing);
			const reacts = Reacts.at(self, thing);
			const classifierRouting = ClassifierRouting.at(self, thing);
			const unavailableDefault = StoredUnavailableDefault.at(self, thing);
			const places = Places.at(self, thing);
			const views = Views.at(self, thing);
			const roles = StoredRoles.at(self, thing);
			const defaults = self.get(ProjectRolesDefaults, {});
			const skills = StoredSkills.at(self, thing);
			const watch = StoredWatch.at(self, thing);
			const noticed = Noticed.at(self, thing);
			const nudged = Nudged.at(self, thing);
			const maxThreads = MaxThreads.at(self, thing);
			const maxExecuting = MaxExecuting.at(self, thing);
			const admissions = StoredAdmissions.at(self, thing);
			const refusals = Refusals.at(self, thing);
			const asked = Asked.at(self, thing);
			const outbox = StoredOutbox.at(self, thing);
			const receipts = StoredReceipts.at(self, thing);
			const verified = Verified.at(self, thing);
			const knowledge = Knowledge.at(self, thing);
			const notices = Notices.at(self, thing);
			const worktrees = StoredWorktrees.at(self, thing);
			const trace = StoredTrace.at(self, thing);
			const pulse = StoredPulse.at(self, thing);
			const reviews = StoredReviews.at(self, thing);
			const runtime = self.registry(ServerRuntime);
			/**
			 * Appends metadata-only trace events to the project's ledger without delaying the transition that records
			 * them: the update starts immediately, is not awaited and swallows every failure, and every reference field is
			 * canonicalised (hashed when not a safe internal id) so no caller string is ever stored raw. Notice attempts are
			 * allocated atomically inside the serialized ledger update (one past the attempts already committed), so a
			 * delayed failure and a faster retry never pick the same attempt or overwrite each other.
			 */
			const appendTrace = (events: readonly TraceEvent[], ctx: Parameters<typeof trace.update>[1]) => {
				if (events.length === 0) return;
				try {
					const now = Date.now();
					const delay = traceWriteDelayMs();
					const run = async (): Promise<void> => {
						if (traceWriteFails()) return;
						try {
							await pauseForTrace(delay, ctx);
						} catch {
							return;
						}
						await trace.update((before) => {
							let ledger = before;
							for (const raw of events) {
								const allocated = allocateNoticeAttempt(ledger, canonicalTraceEvent(raw));
								ledger = recordTraceEvent(
									ledger,
									{ ...allocated, project: thing as unknown as ThingId },
									now,
								).ledger;
							}
							return ledger;
						}, ctx);
					};
					void run().catch(() => undefined);
				} catch {
					// The trace is diagnostic: a failed append is never turned into a failed transition or a delay.
				}
			};
			/** Changes one thread's outputs. */
			const change = (
				conversation: string,
				to: (before: Outputs[string]) => Outputs[string],
				ctx: Parameters<typeof outputs.update>[1],
			) =>
				outputs.update((all) => {
					const next = to(all[conversation] ?? { files: [], pulls: [] });
					// The newest thread last, so the oldest go first.
					const { [conversation]: _, ...others } = all;
					return Object.fromEntries([...Object.entries(others), [conversation, next]].slice(-NOTES_KEPT));
				}, ctx);
			return {
				outputs: () => outputs.value,
				pulls: () => pulls.value,
				memory: () => memory.value,
				reacts: () => reacts.value,
				classifierRouting: () => classifierRouting.value,
				unavailableDefault: () => unavailableDefault.value,
				places: () => places.value,
				views: () => views.value,
				roles: () => self.derive([roles.value], ([value]) => value.roles),
				rolesSource: () => self.derive([roles.value], ([value]) => value.source),
				effectiveRoles: () =>
					self.derive([roles.value, defaults.roles], ([value, piRoles]) =>
						value.source === "project" ? value.roles : piRoles,
					),
				piRolesState: () => self.derive([defaults.load], ([load]) => load),
				skills: () => skills.value,
				noticed: () => noticed.value,
				nudged: () => nudged.value,
				maxThreads: () => maxThreads.value,
				maxExecuting: () => maxExecuting.value,
				admissions: () => admissions.value,
				refusals: () => refusals.value,
				asked: () => asked.value,
				outbox: () => outbox.value,
				receipts: () => receipts.value,
				verified: () => verified.value,
				reviews: () => reviews.value,
				knowledge: () => knowledge.value,
				notices: () => notices.value,
				worktrees: () => worktrees.value,
				trace: () => trace.value,
				pulse: () => pulse.value,
				goal: () => goal.value,
				instructions: () => instructions.value,
				notes: () => notes.value,
				plans: () => plans.value,
				reports: () => reports.value,
				files: () => files.value,
				pins: () => pins.value,
				setGoal: async ({ goal: text }, ctx) => {
					await goal.update(() => text, ctx);
					await instructions.update(() => ({ ...EMPTY_INSTRUCTIONS, mainGoal: text }), ctx);
					return null;
				},
				setInstructions: async ({ instructions: given }, ctx) => {
					const clean = trimmedInstructions(given);
					const text = instructionsText(clean);
					if (text.length > GOAL_MAX) throw invalid("args", messages("instructionsTooLong", GOAL_MAX));
					await instructions.update(() => clean, ctx);
					await goal.update(() => text, ctx);
					return null;
				},
				setNote: async ({ conversation, line, status }, ctx) => {
					await notes.update((before) => {
						// Monotonic per conversation: the note timestamp is also the write identity against older settlements.
						const at = Math.max(Date.now(), (before[conversation]?.at ?? 0) + 1) as EpochMs;
						return newest({ ...before, [conversation]: { line, at } });
					}, ctx);
					await change(
						conversation,
						({ files, pulls }) => ({ files, pulls, ...(status === undefined ? {} : { status }) }),
						ctx,
					);
					// A new note changes the result revision, ending any earlier review record for the old work.
					await reviews.update((before) => withoutReview(before, conversation), ctx);
					return null;
				},
				setPlan: async ({ conversation, steps, done }, ctx) => {
					await plans.update((all) => {
						// The newest thread last, so the oldest go first.
						const { [conversation]: before, ...others } = all;
						const next = planned(before, steps, done);
						if (next === undefined) throw invalid("args", "projects: give `steps` before `done`");
						return Object.fromEntries([...Object.entries(others), [conversation, next]].slice(-NOTES_KEPT));
					}, ctx);
					return null;
				},
				setReport: async ({ conversation, kind, summary }, ctx) => {
					await reports.update((all) => {
						// The newest thread last, so the oldest go first; monotonic at is the report's write identity.
						const { [conversation]: previous, ...others } = all;
						const at = Math.max(Date.now(), (previous?.at ?? 0) + 1) as EpochMs;
						return Object.fromEntries(
							[...Object.entries(others), [conversation, { kind, summary, at }]].slice(-NOTES_KEPT),
						);
					}, ctx);
					return null;
				},
				addFiles: async ({ files: added, conversation }, ctx) => {
					await files.update((before) => {
						const kept = before.filter((file) => !added.some((one) => sameFile(file, one)));
						return [...kept, ...added].slice(-FILES_KEPT);
					}, ctx);
					if (conversation !== undefined)
						await change(
							conversation,
							(before) => ({
								...before,
								files: [
									...before.files.filter((file) => !added.some((one) => sameFile(file, one))),
									...added,
								].slice(-OUTPUTS_KEPT),
							}),
							ctx,
						);
					return null;
				},
				addPulls: async ({ conversation, pulls: added, opened }, ctx) => {
					await change(
						conversation,
						(before) => ({ ...before, pulls: [...new Set([...before.pulls, ...added])].slice(-PULLS_KEPT) }),
						ctx,
					);
					if (opened === true)
						await watch.update((before) => {
							const fresh = { conversation, failed: "", conflict: "", said: "", wakes: 0 };
							const all = Object.entries({ ...Object.fromEntries(added.map((url) => [url, fresh])), ...before });
							return Object.fromEntries(all.slice(-WATCHED_KEPT));
						}, ctx);
					return null;
				},
				remember: async ({ line }, ctx) => {
					await memory.update((before) => {
						const kept = before.trimEnd();
						const after = `${kept}${kept === "" ? "" : "\n"}- ${line.trim()}`;
						if (after.length > MEMORY_MAX) throw invalid("args", MEMORY_FULL);
						return after;
					}, ctx);
					return null;
				},
				editMemory: async ({ old, new: text }, ctx) => {
					await memory.update((before) => {
						if (before.split(old).length !== 2)
							throw invalid("args", "projects: `old` must occur exactly once in the memory");
						const after = before.replace(old, () => text);
						if (after.length > MEMORY_MAX) throw invalid("args", MEMORY_FULL);
						return after;
					}, ctx);
					return null;
				},
				setMemory: async ({ memory: text, was }, ctx) => {
					await memory.update((before) => {
						const after = before.startsWith(was) ? text + before.slice(was.length) : undefined;
						if (after === undefined || after.length > MEMORY_MAX)
							throw forbidden("projects: the memory changed meanwhile", {
								message: messages.message("memoryChanged"),
							});
						return after;
					}, ctx);
					return null;
				},
				setPlace: async ({ machine, place }, ctx) => {
					if (place !== undefined && place.machine !== machine)
						throw invalid("args", "projects: a place is of the machine it is set for");
					await places.update((before) => {
						const at = before.findIndex((one) => one.machine === machine);
						if (place === undefined) return before.filter((one) => one.machine !== machine);
						return at === -1 ? [...before, place] : before.with(at, place);
					}, ctx);
					return null;
				},
				setReacts: async ({ reacts: on }, ctx) => {
					await reacts.update(() => on, ctx);
					return null;
				},
				setClassifierRouting: async ({ classifierRouting: on }, ctx) => {
					await classifierRouting.update(() => on, ctx);
					return null;
				},
				setUnavailableDefault: async ({ unavailableDefault: mode }, ctx) => {
					await unavailableDefault.update(() => mode, ctx);
					return null;
				},
				pullNews: async (_args, ctx) => {
					if (!reacts.value.value) return [];
					const open = Object.entries(watch.value.value).filter(([url]) => {
						const state = pulls.value.value[url]?.is.state;
						return state !== "merged" && state !== "closed";
					});
					if (open.length === 0) return [];
					const now = await readPulls(open.map(([url]) => url));
					const at = Date.now() as EpochMs;
					const read = Object.fromEntries([...now].map(([url, { is }]) => [url, { is, at }]));
					await pulls.update((before) => ({ ...before, ...read }), ctx);
					return open.flatMap(([url, before]) => {
						const is = now.get(url);
						return is === undefined ? [] : newsOf(url, before, is);
					});
				},
				newsTold: async ({ news }, ctx) => {
					await watch.update((before) => {
						const watched = before[news.url];
						return watched === undefined ? before : { ...before, [news.url]: told(watched, news) };
					}, ctx);
					return null;
				},
				refreshPulls: async (_args, ctx) => {
					const now = Date.now() as EpochMs;
					const named = new Set(Object.values(outputs.value.value).flatMap((output) => output.pulls));
					const due = [...named].filter((url) => {
						const known = pulls.value.value[url];
						return known === undefined || (known.is.state !== "merged" && now - known.at >= PULL_LASTS_MS);
					});
					if (due.length === 0) return null;
					const read = [...(await readPulls(due))].map(([url, { is }]) => [url, { is, at: now }] as const);
					await pulls.update((before) => {
						const kept = Object.entries(before).filter(([url]) => named.has(url));
						return { ...Object.fromEntries(kept), ...Object.fromEntries(read) };
					}, ctx);
					return null;
				},
				removeFile: async ({ file }, ctx) => {
					await files.update((before) => before.filter((one) => !sameFile(one, file)), ctx);
					await outputs.update(
						(all) =>
							Object.fromEntries(
								Object.entries(all).map(([key, output]) => [
									key,
									{ ...output, files: output.files.filter((one) => !sameFile(one, file)) },
								]),
							),
						ctx,
					);
					await pins.update((before) => before.filter((pin) => !samePin(pin, { kind: "file", file })), ctx);
					return null;
				},
				setPin: async ({ pin, pinned }, ctx) => {
					await pins.update((before) => {
						const others = before.filter((one) => !samePin(one, pin));
						return pinned ? [...others, pin].slice(-PINS_KEPT) : others;
					}, ctx);
					return null;
				},
				addView: async (_args, ctx) => {
					const id = newViewId();
					await views.update((before) => added(before, { id }), ctx);
					return { view: id };
				},
				setView: async ({ view: id, name, artifact }, ctx) => {
					await views.update((before) => {
						const at = before.findIndex((one) => one.id === id);
						if (at === -1) throw invalid("args", "projects: that custom view was removed");
						const { name: hadName, artifact: hadArtifact } = before[at]!;
						const named = name === undefined ? hadName : name.trim();
						const shows = artifact ?? hadArtifact;
						return before.with(at, {
							id,
							...(named === undefined || named === "" ? {} : { name: named }),
							...(shows === undefined ? {} : { artifact: shows }),
						});
					}, ctx);
					return null;
				},
				removeView: async ({ view: id }, ctx) => {
					await views.update((before) => before.filter((one) => one.id !== id), ctx);
					return null;
				},
				setProjectSkill: async ({ name, delivery }, ctx) => {
					await skills.update((before) => {
						const patched = patchProjectSkills(before, name, delivery as SkillDelivery | null);
						if (!patched.ok) throw invalid("args", patched.problem);
						return patched.changed ? [...patched.skills] : before;
					}, ctx);
					return null;
				},
				setRoles: async ({ roles: given }, ctx) => {
					// Each role keeps its delegation profile: trimmed, and absent when it is empty. Saving selects project
					// mode, even for an empty list (deliberately no roles).
					const normalised = normaliseRoles(given);
					const problem = roleProblem(normalised);
					if (problem !== undefined) throw invalid("args", problem);
					await roles.update(() => ({ source: "project" as const, roles: normalised }), ctx);
					// A role that was renamed or removed no longer names an active thread role.
					await (await ctx.get(ThreadRolesService, {})).prune(
						{ session: workspace as SessionId, names: normalised.map(({ name }) => name) },
						ctx,
					);
					return null;
				},
				usePiRoles: async (_args, ctx) => {
					await roles.update(() => ({ source: "pi" as const, roles: [] }), ctx);
					// Follow Pi's current defaults again: names they do not have are no longer active thread roles.
					await (await ctx.get(ThreadRolesService, {})).prune(
						{ session: workspace as SessionId, names: defaults.roles.value.map(({ name }) => name) },
						ctx,
					);
					return null;
				},
				showArtifact: async ({ artifact }, ctx) => {
					const id = newViewId();
					await views.update((before) => {
						if (before.some((one) => one.artifact?.thing === artifact.thing)) return before;
						const at = before.findIndex((one) => one.artifact === undefined);
						return at === -1 ? added(before, { id, artifact }) : before.with(at, { ...before[at]!, artifact });
					}, ctx);
					return null;
				},

				claimNotice: async ({ id }, ctx) => {
					let fresh = true;
					await noticed.update((before) => {
						if (before.includes(id)) {
							fresh = false;
							return before;
						}
						return [...before, id].slice(-200);
					}, ctx);
					return { fresh };
				},
				enqueueOutbox: async ({ id, kind, conversation, text, author, whenBusy, report }, ctx) => {
					const now = Date.now();
					let fresh = false;
					await outbox.update((before) => {
						const result = enqueueOutboxEntry(
							before,
							{
								id,
								kind,
								...(conversation === undefined ? {} : { conversation }),
								text,
								author,
								whenBusy,
							},
							now,
						);
						if (result.full)
							throw invalid(
								"args",
								`projects: the report outbox is full (${OUTBOX_PENDING_MAX} pending): the orchestrator could not be reached`,
							);
						fresh = result.fresh;
						return result.outbox;
					}, ctx);
					if (fresh) {
						// Historical dedupe only: the outbox row is the durable intent, not this bounded claim list.
						await noticed.update((before) => (before.includes(id) ? before : [...before, id].slice(-200)), ctx);
						if (report !== undefined && conversation !== undefined) {
							await reports.update((all) => {
								const { [conversation]: _, ...others } = all;
								return Object.fromEntries(
									[
										...Object.entries(others),
										[conversation, { kind: report.kind, summary: report.summary, at: now as EpochMs }],
									].slice(-NOTES_KEPT),
								);
							}, ctx);
						}
					}
					return { fresh };
				},
				outboxAck: async ({ id }, ctx) => {
					const now = Date.now() as EpochMs;
					const entry = outbox.value.value.find((one) => one.id === id);
					if (entry !== undefined) {
						await notices.update((before) => {
							if (before.some((notice) => notice.id === id)) return before;
							return [
								...before,
								{
									id,
									kind: entry.kind,
									...(entry.conversation === undefined ? {} : { conversation: entry.conversation }),
									text: noticeText(entry.text),
									at: now,
								},
							].slice(-50);
						}, ctx);
					}
					let acked = false;
					await outbox.update((before) => {
						const done = succeedOutbox(before, id, now);
						acked = done.changed;
						return done.outbox;
					}, ctx);
					if (entry !== undefined && acked)
						appendTrace(
							[
								noticeAttemptEvent({
									noticeId: entry.id,
									notice: entry.kind,
									attempt: entry.attempts + 1,
									outcome: "sent",
									at: now,
									...(entry.conversation === undefined ? {} : { conversation: entry.conversation }),
								}),
							],
							ctx,
						);
					return null;
				},
				outboxFail: async ({ id, error, permanent }, ctx) => {
					const now = Date.now();
					const entry = outbox.value.value.find((one) => one.id === id);
					let failed: ReturnType<typeof failOutbox> | undefined;
					await outbox.update((before) => {
						failed = failOutbox(before, id, { now, error, permanent });
						return failed.outbox;
					}, ctx);
					if (entry !== undefined && entry.state === "pending" && failed?.found === true) {
						const attempt = entry.attempts + 1;
						const outcome =
							failed.state === "dead" ? (permanent ? "permanent_failure" : "dead") : "transient_failure";
						appendTrace(
							[
								noticeAttemptEvent({
									noticeId: entry.id,
									notice: entry.kind,
									attempt,
									outcome,
									at: now,
									...(entry.conversation === undefined ? {} : { conversation: entry.conversation }),
								}),
							],
							ctx,
						);
					}
					return null;
				},
				nudgeTold: async ({ conversation, at }, ctx) => {
					await nudged.update((before) => {
						const next = {
							...before,
							[conversation]: Math.max(before[conversation] ?? 0, at) as EpochMs,
						};
						const entries = Object.entries(next);
						if (entries.length <= 200) return next;
						return Object.fromEntries(entries.slice(-200));
					}, ctx);
					return null;
				},
				setThreadLimit: async ({ limit }, ctx) => {
					await maxThreads.update(() => limit, ctx);
					return null;
				},
				setExecutingLimit: async ({ limit }, ctx) => {
					await maxExecuting.update(() => limit, ctx);
					return null;
				},
				admitSpawn: async (args, ctx) => {
					const now = Date.now();
					const live = await liveInventory(workspace as SessionId, ctx);
					const inventory: AdmissionInventory = live ?? {
						open: args.observedOpen,
						openNames: args.observedNames,
						busy: args.observedBusy,
						...(args.observedConversations === undefined
							? {}
							: { openConversations: args.observedConversations }),
					};
					const limits = {
						maxThreads: maxThreads.value.value,
						maxExecuting: maxExecuting.value.value,
					};
					const timing = admissionTiming();
					let result: AdmitResult | undefined;
					await admissions.update((before) => {
						const decision = decideAdmission(
							before,
							{
								id: args.id,
								name: args.name,
								caller: args.caller,
								task: args.task,
								context: args.context,
								...(args.role === undefined ? {} : { role: args.role }),
								...(args.model === undefined ? {} : { model: args.model }),
								...(args.location === undefined ? {} : { location: args.location }),
								...(args.tools === undefined ? {} : { tools: args.tools }),
								dependsOn: args.dependsOn,
								priority: args.priority,
								claim: args.claim ?? "spawn",
							},
							inventory,
							limits,
							now,
							timing,
						);
						result = decision.result;
						return decision.admissions;
					}, ctx);
					if (result === undefined) throw invalid("args", "projects: the admission decision did not run");
					return result;
				},
				attachAdmission: async ({ id, dispatchId, conversation }, ctx) => {
					const now = Date.now();
					let result: AttachResult = { attached: false };
					await admissions.update((before) => {
						const done = attachReservation(before, id, dispatchId, conversation, now);
						result = done.result;
						return done.admissions;
					}, ctx);
					return result;
				},
				failAdmission: async ({ id, dispatchId, reason }, ctx) => {
					const now = Date.now();
					let result = { failed: false };
					await admissions.update((before) => {
						const done = failReservation(before, id, dispatchId, reason, now);
						result = done.result;
						return done.admissions;
					}, ctx);
					return result;
				},
				releaseAdmission: async ({ id, dispatchId, reason }, ctx) => {
					const now = Date.now();
					let result = { released: false };
					await admissions.update((before) => {
						const done = releaseReservation(before, id, dispatchId, reason, now);
						result = done.result;
						return done.admissions;
					}, ctx);
					return result;
				},
				cancelIntent: async ({ id, dispatchId, reason }, ctx) => {
					const now = Date.now();
					let result: {
						cancelled: boolean;
						state?: "waiting" | "reserved" | "attached" | "failed" | "cancelled" | "released";
					} = {
						cancelled: false,
					};
					await admissions.update((before) => {
						const done = cancelIntentState(before, id, dispatchId, reason, now);
						result = done.result;
						return done.admissions;
					}, ctx);
					return result;
				},
				promoteQueued: async ({ snapshot, upTo }, ctx) => {
					const now = Date.now();
					const limits = {
						maxThreads: maxThreads.value.value,
						maxExecuting: maxExecuting.value.value,
					};
					const timing = admissionTiming();
					let result: PromoteResult = { promoted: [], failed: [], at: now as EpochMs };
					await admissions.update((before) => {
						const done = promoteIntents(before, snapshot, limits, timing, now, upTo ?? 20);
						result = {
							promoted: [...done.promoted],
							failed: [...done.failed],
							at: now as EpochMs,
						};
						return done.admissions;
					}, ctx);
					return result;
				},
				reconcileAdmission: async ({ snapshot }, ctx) => {
					const now = Date.now();
					const timing = admissionTiming();
					let result: ReconcileResult = { events: [], at: now as EpochMs };
					await admissions.update((before) => {
						const done = reconcileAdmissionState(before, snapshot, timing, now);
						result = { events: [...done.events], at: now as EpochMs };
						return done.admissions;
					}, ctx);
					return result;
				},
				claimStart: async ({ id }, ctx) => {
					const now = Date.now();
					let result: ClaimStartResult | undefined;
					await admissions.update((before) => {
						const done = claimStartState(before, id, now);
						result = done.result;
						return done.admissions;
					}, ctx);
					if (result === undefined) throw invalid("args", "projects: the start claim did not run");
					return result;
				},
				refuseThread: async ({ name, by }, ctx) => {
					const at = Date.now() as EpochMs;
					const id = `r:${at}:${crypto.randomUUID().slice(0, 8)}`;
					await refusals.update(
						(before) => [...before.filter((r) => r.name !== name), { id, name, at, by }].slice(-20),
						ctx,
					);
					return null;
				},
				clearRefusal: async ({ id }, ctx) => {
					await refusals.update((before) => before.filter((r) => r.id !== id), ctx);
					return null;
				},
				recordAsked: async ({ conversation, question, request }, ctx) => {
					const base = Date.now() as EpochMs;
					const id =
						request !== undefined
							? `req:${request}`
							: `q:${conversation}:${base}:${crypto.randomUUID().slice(0, 8)}`;
					let at = base;
					await asked.update((before) => {
						// A re-asked question with the same id is a new generation: its `at` fence is strictly newer.
						const prior = before[id];
						if (prior !== undefined && at <= prior.at) at = (prior.at + 1) as EpochMs;
						const next = {
							...before,
							[id]: {
								conversation,
								question,
								at,
								...(request === undefined ? {} : { request }),
							},
						};
						const entries = Object.entries(next);
						if (entries.length <= 100) return next;
						return Object.fromEntries(entries.sort(([, a], [, b]) => a.at - b.at).slice(-100));
					}, ctx);
					return { id };
				},
				questionSettled: async ({ id, at }, ctx) => {
					let removed = false;
					let settled: { readonly conversation: ConversationKey; readonly at: number } | undefined;
					await asked.update((before) => {
						const entry = before[id];
						if (entry === undefined || entry.at !== at) return before;
						removed = true;
						settled = { conversation: entry.conversation, at: entry.at };
						const { [id]: _, ...rest } = before;
						return rest;
					}, ctx);
					if (removed && settled !== undefined) {
						const now = Date.now();
						// The event id includes the exact fenced generation (`settled.at`): a newer generation of the same
						// request id settles as its own event and never overwrites an older generation's settled event.
						appendTrace(
							[
								questionSettledEvent({
									questionId: id,
									generation: settled.at,
									conversation: settled.conversation,
									at: now,
									askedAt: settled.at,
								}),
							],
							ctx,
						);
					}
					return { removed };
				},
				recordReceipt: async ({ conversation, dispatch }, ctx) => {
					const at = Date.now() as EpochMs;
					await receipts.update(
						(before) => keepReceipt(before, conversation, withDispatch(before[conversation], dispatch, at)),
						ctx,
					);
					return null;
				},
				setVerified: async ({ conversation, verdict, evidence, by, verifier, fingerprint }, ctx) => {
					if (ctx.principal?.kind !== "worker")
						throw forbidden("projects: only a session's agent records a verification verdict");
					if (verifier === conversation)
						throw forbidden(
							"projects: a thread cannot verify its own work: another thread or the orchestrator has to check its result and evidence",
						);
					const previous = verified.value.value[conversation];
					let at = Date.now() as EpochMs;
					await verified.update((before) => {
						// Monotonic per conversation: the verdict timestamp is its write identity, not just its fingerprint.
						at = Math.max(Date.now(), (before[conversation]?.at ?? 0) + 1) as EpochMs;
						return {
							...before,
							[conversation]: { verdict, evidence, by, verifier, fingerprint, at },
						};
					}, ctx);
					// A new verdict for a changed result revision invalidates an earlier pass bound to the old revision.
					if (
						previous !== undefined &&
						previous.verdict === "passed" &&
						previous.fingerprint !== undefined &&
						previous.fingerprint !== fingerprint
					)
						appendTrace(
							[
								{
									v: TRACE_SCHEMA_VERSION,
									id: traceRef(`verify_invalidated:${conversation}:${previous.at}`),
									at,
									kind: "verify_invalidated",
									conversation: verifier,
									subject: conversation,
									outcome: "stale",
								},
							],
							ctx,
						);
					return null;
				},
				learn: async ({ kind, text, evidence, by, from }, ctx) => {
					const author = knowledgeAgentSession(ctx.principal);
					const at = Date.now() as EpochMs;
					const fresh = crypto.randomUUID().slice(0, 8);
					const clean = text.trim();
					if (clean === "") throw invalid("args", "projects: a knowledge entry needs some text");
					const withEvidence = evidence?.trim() ?? "";
					let answer = fresh;
					await knowledge.update((before) => {
						const same = before.find(
							(entry) => entry.archivedAt === undefined && sameKnowledgeClaim(entry, { kind, text: clean }),
						);
						if (same !== undefined) {
							// The same claim again: one entry, its first evidence and source kept.
							answer = same.id;
							return before;
						}
						if (before.filter((entry) => entry.archivedAt === undefined).length >= KNOWLEDGE_ACTIVE_KEPT)
							throw invalid("args", KNOWLEDGE_FULL);
						const label = by.trim().slice(0, KNOWLEDGE_BY_MAX) || "Agent";
						const entry: KnowledgeEntry = {
							id: fresh,
							kind,
							text: clean,
							by: label,
							from,
							at,
							...(withEvidence === "" ? {} : { evidence: withEvidence }),
							revision: 1,
							updatedAt: at,
							author,
							source: { conversation: from },
						};
						return changedKnowledge(before, [...before, entry]);
					}, ctx);
					return { id: answer };
				},
				unlearn: async ({ id }, ctx) => {
					const { session } = knowledgeAgentSession(ctx.principal);
					const at = Date.now() as EpochMs;
					await knowledge.update((before) => {
						const at_index = before.findIndex((entry) => entry.id === id);
						if (at_index === -1) throw invalid("args", "projects: that knowledge entry was not found");
						const entry = before[at_index]!;
						if (!knowledgeOwnedBy(entry, session))
							throw forbidden("projects: an agent may only archive a knowledge entry it added itself");
						if (entry.archivedAt !== undefined) return before;
						if (before.filter((one) => one.archivedAt !== undefined).length >= KNOWLEDGE_ARCHIVED_KEPT)
							throw invalid("args", KNOWLEDGE_ARCHIVE_FULL);
						return changedKnowledge(
							before,
							before.with(at_index, {
								...entry,
								archivedAt: at,
								revision: entry.revision + 1,
								updatedAt: at,
							}),
						);
					}, ctx);
					return null;
				},
				addKnowledge: async ({ kind, text, evidence }, ctx) => {
					const author = knowledgeAuthorOf(ctx.principal);
					const name = author.kind === "person" ? author.name : "Person";
					const clean = text.trim();
					if (clean === "") throw invalid("args", "projects: a knowledge entry needs some text");
					const withEvidence = evidence?.trim() ?? "";
					const at = Date.now() as EpochMs;
					const fresh = crypto.randomUUID().slice(0, 8);
					let answer: { id: string; revision: number } = { id: fresh, revision: 1 };
					await knowledge.update((before) => {
						const same = before.find(
							(entry) => entry.archivedAt === undefined && sameKnowledgeClaim(entry, { kind, text: clean }),
						);
						if (same !== undefined) {
							answer = { id: same.id, revision: same.revision };
							return before;
						}
						if (before.filter((entry) => entry.archivedAt === undefined).length >= KNOWLEDGE_ACTIVE_KEPT)
							throw invalid("args", KNOWLEDGE_FULL);
						const entry: KnowledgeEntry = {
							id: fresh,
							kind,
							text: clean,
							by: name,
							at,
							...(withEvidence === "" ? {} : { evidence: withEvidence }),
							revision: 1,
							updatedAt: at,
							author,
						};
						return changedKnowledge(before, [...before, entry]);
					}, ctx);
					return answer;
				},
				correctKnowledge: async ({ id, revision, kind, text, evidence }, ctx) => {
					const author = knowledgeAuthorOf(ctx.principal);
					const at = Date.now() as EpochMs;
					let nextRevision = revision + 1;
					await knowledge.update((before) => {
						const at_index = before.findIndex((entry) => entry.id === id);
						if (at_index === -1) throw invalid("args", "projects: that knowledge entry was not found");
						const entry = before[at_index]!;
						if (entry.revision !== revision) throw knowledgeChanged();
						if (entry.archivedAt !== undefined)
							throw invalid("args", "projects: restore an archived knowledge entry before editing it");
						const nextKind = kind ?? entry.kind;
						const nextText = text === undefined ? entry.text : text.trim();
						if (nextText === "") throw invalid("args", "projects: a knowledge entry needs some text");
						const nextEvidence =
							evidence === undefined ? entry.evidence : evidence.trim() === "" ? undefined : evidence.trim();
						if (
							before.some(
								(other) =>
									other.id !== entry.id &&
									other.archivedAt === undefined &&
									sameKnowledgeClaim(other, { kind: nextKind, text: nextText }),
							)
						)
							throw invalid("args", KNOWLEDGE_DUPLICATE);
						const { evidence: _old, ...rest } = entry;
						nextRevision = entry.revision + 1;
						return changedKnowledge(
							before,
							before.with(at_index, {
								...rest,
								kind: nextKind,
								text: nextText,
								...(nextEvidence === undefined ? {} : { evidence: nextEvidence }),
								revision: nextRevision,
								updatedAt: at,
								editedBy: author,
							}),
						);
					}, ctx);
					return { revision: nextRevision };
				},
				archiveKnowledge: async ({ id, revision }, ctx) => {
					const at = Date.now() as EpochMs;
					let nextRevision = revision;
					await knowledge.update((before) => {
						const at_index = before.findIndex((entry) => entry.id === id);
						if (at_index === -1) throw invalid("args", "projects: that knowledge entry was not found");
						const entry = before[at_index]!;
						if (entry.revision !== revision) throw knowledgeChanged();
						if (entry.archivedAt !== undefined) {
							nextRevision = entry.revision;
							return before;
						}
						if (before.filter((one) => one.archivedAt !== undefined).length >= KNOWLEDGE_ARCHIVED_KEPT)
							throw invalid("args", KNOWLEDGE_ARCHIVE_FULL);
						nextRevision = entry.revision + 1;
						return changedKnowledge(
							before,
							before.with(at_index, {
								...entry,
								archivedAt: at,
								revision: nextRevision,
								updatedAt: at,
							}),
						);
					}, ctx);
					return { revision: nextRevision };
				},
				restoreKnowledge: async ({ id, revision }, ctx) => {
					const at = Date.now() as EpochMs;
					let nextRevision = revision;
					await knowledge.update((before) => {
						const at_index = before.findIndex((entry) => entry.id === id);
						if (at_index === -1) throw invalid("args", "projects: that knowledge entry was not found");
						const entry = before[at_index]!;
						if (entry.revision !== revision) throw knowledgeChanged();
						if (entry.archivedAt === undefined) {
							nextRevision = entry.revision;
							return before;
						}
						if (before.filter((one) => one.archivedAt === undefined).length >= KNOWLEDGE_ACTIVE_KEPT)
							throw invalid("args", KNOWLEDGE_FULL);
						const { archivedAt: _archived, ...rest } = entry;
						nextRevision = entry.revision + 1;
						return changedKnowledge(
							before,
							before.with(at_index, {
								...rest,
								revision: nextRevision,
								updatedAt: at,
							}),
						);
					}, ctx);
					return { revision: nextRevision };
				},
				setKnowledgeAlwaysInclude: async ({ id, revision, alwaysInclude }, ctx) => {
					const at = Date.now() as EpochMs;
					let nextRevision = revision;
					await knowledge.update((before) => {
						const at_index = before.findIndex((entry) => entry.id === id);
						if (at_index === -1) throw invalid("args", "projects: that knowledge entry was not found");
						const entry = before[at_index]!;
						if (entry.revision !== revision) throw knowledgeChanged();
						const { alwaysInclude: _old, ...rest } = entry;
						nextRevision = entry.revision + 1;
						return changedKnowledge(
							before,
							before.with(at_index, {
								...rest,
								...(alwaysInclude ? { alwaysInclude: true as const } : {}),
								revision: nextRevision,
								updatedAt: at,
							}),
						);
					}, ctx);
					return { revision: nextRevision };
				},
				notice: async ({ id, kind, conversation, text }, ctx) => {
					const at = Date.now() as EpochMs;
					await notices.update((before) => {
						if (before.some((n) => n.id === id)) return before;
						return [
							...before,
							{ id, kind, ...(conversation === undefined ? {} : { conversation }), text, at },
						].slice(-50);
					}, ctx);
					// The attempt number is one past the attempts already traced for this notice, so a retry after a
					// failed send records attempt 2 (or later) and never overwrites the earlier failure with the success.
					appendTrace(
						[
							noticeAttemptEvent({
								noticeId: id,
								notice: kind,
								attempt: 1,
								outcome: "sent",
								at,
								...(conversation === undefined ? {} : { conversation }),
							}),
						],
						ctx,
					);
					return null;
				},
				/**
				 * Records one metadata-only trace event in the project's ledger: idempotent on the event's stable id, bounded
				 * by time-to-live and cap with drop counters. A malformed event is counted as rejected and never stored, and no
				 * trace failure is ever thrown back to the caller. The project id is stamped by the server.
				 */
				recordTrace: async ({ event }, ctx) => {
					const now = Date.now();
					if (traceWriteFails()) throw new Error("projects: the trace write failed");
					try {
						await pauseForTrace(traceWriteDelayMs(), ctx);
					} catch {
						return { recorded: false };
					}
					// Every reference field is canonicalised first: a caller string that is not already a safe internal id
					// (a path, URL, word or secret-shaped value) is stored only as its opaque hash, never raw.
					const canonical = canonicalTraceEvent(event);
					if (traceEventProblem(canonical) !== undefined) {
						try {
							await trace.update((before) => rejectTraceEvent(before), ctx);
						} catch {
							// A failed counter update never turns a rejected trace event into a failed call.
						}
						return { recorded: false };
					}
					let recorded = false;
					try {
						await trace.update((before) => {
							const allocated = allocateNoticeAttempt(before, canonical);
							const done = recordTraceEvent(before, { ...allocated, project: thing as unknown as ThingId }, now);
							recorded = done.recorded;
							return done.ledger;
						}, ctx);
					} catch {
						recorded = false;
					}
					return { recorded };
				},
				reserveWorktree: async ({ worktree: wanted }, ctx) => {
					const now = Date.now() as EpochMs;
					let result!: { worktree: Worktree; existing: boolean };
					await worktrees.update((before) => {
						const active = before.filter((one) => one.state !== "released");
						const existing = active.find(
							(one) =>
								one.id === wanted.id ||
								sameFolder(one.folder, wanted.folder) ||
								(one.repo === wanted.repo && one.branch === wanted.branch),
						);
						if (existing !== undefined) {
							const exact =
								existing.id === wanted.id &&
								existing.repo === wanted.repo &&
								existing.branch === wanted.branch &&
								sameFolder(existing.folder, wanted.folder);
							if (!exact)
								throw invalid(
									"args",
									`projects: the branch ${wanted.branch} or folder ${wanted.folder} conflicts with worktree ${existing.id} (${existing.folder}, branch ${existing.branch})`,
								);
							if (existing.by !== wanted.by)
								throw forbidden(
									`projects: the worktree at ${existing.folder} was provisioned by another conversation`,
								);
							result = { worktree: cloneWorktree(existing), existing: true };
							return before;
						}
						const record: Worktree = {
							...wanted,
							state: "reserved",
							by: wanted.by,
							at: now,
						};
						const clean: Worktree = {
							id: record.id,
							...(record.machine === undefined ? {} : { machine: record.machine }),
							repo: record.repo,
							root: record.root,
							branch: record.branch,
							folder: record.folder,
							base: record.base,
							baseSha: record.baseSha,
							state: "reserved",
							by: record.by,
							at: record.at,
						};
						result = { worktree: cloneWorktree(clean), existing: false };
						const kept = before.filter(
							(one) =>
								!(one.id === wanted.id || (one.state === "released" && sameFolder(one.folder, wanted.folder))),
						);
						return keptWorktrees([...kept, clean]);
					}, ctx);
					return result;
				},
				provisionedWorktree: async ({ id, by }, ctx) => {
					const now = Date.now() as EpochMs;
					let result!: Worktree;
					await worktrees.update((before) => {
						const at = before.findIndex((one) => one.id === id && one.state !== "released");
						if (at === -1) throw invalid("args", `projects: no worktree ${id} to mark provisioned`);
						const record = before[at]!;
						if (record.by !== by)
							throw forbidden(
								`projects: the worktree at ${record.folder} was provisioned by another conversation`,
							);
						if (liveRemoval(record, now) !== undefined)
							throw invalid(
								"args",
								`projects: the worktree at ${record.folder} is being removed by another conversation`,
							);
						if (record.state === "bound") {
							result = cloneWorktree(record);
							return before;
						}
						const next: Worktree = cloneWorktree({ ...record, state: "provisioned" });
						result = next;
						return before.with(at, next);
					}, ctx);
					return result;
				},
				claimWorktree: async ({ id, claim, by, main }, ctx) => {
					const orchestrator = await orchestratorOf(workspace, main, ctx);
					const now = Date.now() as EpochMs;
					let result!: Worktree;
					await worktrees.update((before) => {
						const at = before.findIndex((one) => one.id === id && one.state !== "released");
						if (at === -1) throw invalid("args", `projects: no worktree ${id} to claim`);
						const record = before[at]!;
						if (!mayManageWorktree(record, by, orchestrator))
							throw forbidden(
								`projects: the worktree at ${record.folder} was provisioned by another conversation; ask the orchestrator for one`,
							);
						if (record.state === "reserved")
							throw invalid(
								"args",
								`projects: the worktree at ${record.folder} is still being provisioned; call make_worktree again`,
							);
						if (liveRemoval(record, now) !== undefined)
							throw invalid(
								"args",
								`projects: the worktree at ${record.folder} is being removed by another conversation; make a new worktree for this thread`,
							);
						if (record.state === "bound" || record.owner !== undefined)
							throw forbidden(
								`projects: the worktree at ${record.folder} is already bound to another thread; make a new worktree for this thread`,
							);
						const live = liveClaim(record, now);
						if (live !== undefined) {
							if (live.call === claim && live.by === by) {
								result = cloneWorktree(record);
								return before;
							}
							throw forbidden(
								`projects: the worktree at ${record.folder} is already being claimed by another spawn; make a new worktree for this thread`,
							);
						}
						const next: Worktree = cloneWorktree({
							...record,
							state: "provisioned",
							claim: { call: claim, by, at: now },
						});
						delete next.removal;
						result = next;
						return before.with(at, next);
					}, ctx);
					return result;
				},
				releaseWorktreeClaim: async ({ id, claim, by }, ctx) => {
					await worktrees.update((before) => {
						const at = before.findIndex((one) => one.id === id && one.state !== "released");
						if (at === -1) return before;
						const record = before[at]!;
						if (record.claim === undefined || record.claim.call !== claim || record.claim.by !== by)
							return before;
						const next: Worktree = cloneWorktree(record);
						delete next.claim;
						return before.with(at, next);
					}, ctx);
					return null;
				},
				beginWorktreeRemoval: async ({ id, by, main, token }, ctx) => {
					const orchestrator = await orchestratorOf(workspace, main, ctx);
					const now = Date.now() as EpochMs;
					let result!: Worktree;
					await worktrees.update((before) => {
						const at = before.findIndex((one) => one.id === id && one.state !== "released");
						if (at === -1) throw invalid("args", `projects: no worktree ${id} to remove`);
						const record = before[at]!;
						if (!mayManageWorktree(record, by, orchestrator))
							throw forbidden(
								`projects: the worktree at ${record.folder} was provisioned by another conversation`,
							);
						if (record.state === "reserved")
							throw invalid(
								"args",
								`projects: the worktree at ${record.folder} is not provisioned yet; call make_worktree again`,
							);
						const live = liveClaim(record, now);
						if (live !== undefined)
							throw forbidden(
								`projects: the worktree at ${record.folder} is being claimed by a starting thread; remove it after that spawn settles`,
							);
						const held = liveRemoval(record, now);
						if (held !== undefined) {
							// Only the exact same attempt (its own token) may resume; a duplicate attempt, even from the same
							// conversation, is refused rather than sharing the hold.
							if (held.by === by && held.token === token) {
								result = cloneWorktree(record);
								return before;
							}
							throw forbidden(
								`projects: the worktree at ${record.folder} is already being removed by another attempt; try again when it settles`,
							);
						}
						if (record.owner !== undefined && record.owner !== by && !(orchestrator && by === orchestrator))
							throw forbidden(
								`projects: the worktree at ${record.folder} belongs to another thread; only the orchestrator or its thread can remove it`,
							);
						const next: Worktree = cloneWorktree({ ...record, removal: { by, token, at: now } });
						delete next.claim;
						result = next;
						return before.with(at, next);
					}, ctx);
					return result;
				},
				cancelWorktreeRemoval: async ({ id, by, token }, ctx) => {
					await worktrees.update((before) => {
						const at = before.findIndex((one) => one.id === id && one.state !== "released");
						if (at === -1) return before;
						const record = before[at]!;
						if (record.removal === undefined || record.removal.by !== by || record.removal.token !== token)
							return before;
						const next: Worktree = cloneWorktree(record);
						delete next.removal;
						return before.with(at, next);
					}, ctx);
					return null;
				},
				renewWorktreeRemoval: async ({ id, by, token }, ctx) => {
					const now = Date.now() as EpochMs;
					await worktrees.update((before) => {
						const at = before.findIndex((one) => one.id === id && one.state !== "released");
						if (at === -1) return before;
						const record = before[at]!;
						if (record.removal === undefined || record.removal.by !== by || record.removal.token !== token)
							return before;
						// A slow git attempt renews its own hold, live or just expired: it stays alive until it settles.
						const next: Worktree = cloneWorktree({ ...record, removal: { by, token, at: now } });
						return before.with(at, next);
					}, ctx);
					return null;
				},
				bindWorktree: async ({ id, owner, by, claim, main }, ctx) => {
					const orchestrator = await orchestratorOf(workspace, main, ctx);
					const now = Date.now() as EpochMs;
					let result!: Worktree;
					await worktrees.update((before) => {
						const at = before.findIndex((one) => one.id === id && one.state !== "released");
						if (at === -1) throw invalid("args", `projects: no worktree ${id} to bind`);
						const record = before[at]!;
						if (!mayManageWorktree(record, by, orchestrator))
							throw forbidden(
								`projects: the worktree at ${record.folder} was provisioned by another conversation`,
							);
						if (record.state === "reserved")
							throw invalid(
								"args",
								`projects: the worktree at ${record.folder} is not provisioned yet; call make_worktree again`,
							);
						if (liveRemoval(record, now) !== undefined)
							throw invalid(
								"args",
								`projects: the worktree at ${record.folder} is being removed by another conversation; make a new worktree for this thread`,
							);
						const live = liveClaim(record, now);
						if (live !== undefined && (claim === undefined || live.call !== claim || live.by !== by))
							throw forbidden(
								`projects: the worktree at ${record.folder} is already being claimed by another spawn; make a new worktree for this thread`,
							);
						if (claim !== undefined && (record.claim?.call !== claim || record.claim.by !== by))
							throw forbidden(
								`projects: the worktree at ${record.folder} is not claimed by that spawn; make a new worktree for this thread`,
							);
						if (record.owner !== undefined && record.owner !== owner)
							throw forbidden(`projects: the worktree at ${record.folder} is bound to another thread`);
						if (record.owner === owner && record.state === "bound" && record.claim === undefined) {
							result = cloneWorktree(record);
							return before;
						}
						const next: Worktree = cloneWorktree({
							...record,
							state: "bound",
							owner,
							boundAt: now,
						});
						delete next.claim;
						result = next;
						return before.with(at, next);
					}, ctx);
					return result;
				},
				releasedWorktree: async ({ id, by, removal, main }, ctx) => {
					if (by === undefined || by === "")
						throw forbidden("projects: releasing a worktree needs the calling conversation (`by`)");
					const orchestrator = await orchestratorOf(workspace, main, ctx);
					const now = Date.now() as EpochMs;
					await worktrees.update((before) => {
						const at = before.findIndex((one) => one.id === id && one.state !== "released");
						if (at === -1) return before;
						const record = before[at]!;
						if (!mayManageWorktree(record, by, orchestrator))
							throw forbidden(
								`projects: the worktree at ${record.folder} was provisioned by another conversation`,
							);
						// A removal hold (live or not yet cleaned up) names the one attempt that may finish the removal: a
						// stale or wrong token, or another conversation without it, cannot complete someone else's removal.
						if (
							record.removal !== undefined &&
							(removal === undefined || record.removal.token !== removal || record.removal.by !== by)
						)
							throw forbidden(
								`projects: the worktree at ${record.folder} is being removed by another attempt; only that removal can release it`,
							);
						if (record.owner !== undefined && record.owner !== by && !(orchestrator && by === orchestrator))
							throw forbidden(
								`projects: the worktree at ${record.folder} belongs to another thread; only the orchestrator or its thread can release it`,
							);
						const next: Worktree = cloneWorktree({ ...record, state: "released", releasedAt: now });
						delete next.claim;
						delete next.removal;
						return before.with(at, next);
					}, ctx);
					return null;
				},
				setPulse: async ({ enabled }, ctx) => {
					const now = Date.now();
					await pulse.update((before) => withPulseEnabled(before, enabled, now), ctx);
					return null;
				},
				addPulseCard: async (fields, ctx) => {
					const problem = pulseCardProblem(fields);
					if (problem !== undefined) throw invalid("args", problem);
					const clean = normalisePulseCardFields(fields);
					const id = `c${crypto.randomUUID().replace(/-/g, "").slice(0, 11)}`;
					const now = Date.now();
					let outcome: ReturnType<typeof addPulseCardState> | undefined;
					await pulse.update((before) => {
						const decided = addPulseCardState(before, { id, ...clean }, now);
						outcome = decided;
						return decided.state;
					}, ctx);
					if (outcome === undefined) throw invalid("args", "projects: Pulse is not available");
					if (!outcome.ok) throw invalid("args", outcome.problem);
					return { id };
				},
				setPulseCard: async (input, ctx) => {
					const problem = pulseCardProblem(input);
					if (problem !== undefined) throw invalid("args", problem);
					const clean = normalisePulseCardFields(input);
					const now = Date.now();
					let outcome: ReturnType<typeof setPulseCardState> | undefined;
					await pulse.update((before) => {
						const decided = setPulseCardState(
							before,
							{ id: input.id.slice(0, PULSE_CARD_ID_MAX), ...clean },
							now,
						);
						outcome = decided;
						return decided.state;
					}, ctx);
					if (outcome === undefined) throw invalid("args", "projects: Pulse is not available");
					if (!outcome.ok) throw invalid("args", outcome.problem);
					return null;
				},
				removePulseCard: async ({ id }, ctx) => {
					let outcome: ReturnType<typeof removePulseCardState> | undefined;
					await pulse.update((before) => {
						const decided = removePulseCardState(before, { id });
						outcome = decided;
						return decided.state;
					}, ctx);
					if (outcome === undefined) throw invalid("args", "projects: Pulse is not available");
					if (!outcome.ok) throw invalid("args", outcome.problem);
					return null;
				},
				pausePulse: async ({ paused }, ctx) => {
					const now = Date.now();
					await pulse.update((before) => withPulsePaused(before, paused, now), ctx);
					return null;
				},
				runPulseNow: async ({ card, op }, ctx) => {
					const now = Date.now();
					const clean =
						op === undefined ? `now${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}` : sanitizePulseOp(op);
					if (clean === undefined)
						throw invalid("args", "projects: the check id must be letters, digits, dashes or underscores");
					let outcome: ReturnType<typeof runPulseNowState> | undefined;
					await pulse.update((before) => {
						// An older caller names no card: the first card stands for the single pulse it knew.
						const target = card ?? before.cards[0]?.id ?? "";
						const decided = runPulseNowState(
							before,
							{
								card: target,
								runId: `pulse:${thing}:${target === "" ? "pulse" : target}:manual:${clean}`,
								op: clean,
							},
							now,
						);
						outcome = decided;
						return decided.state;
					}, ctx);
					if (outcome === undefined) throw invalid("args", "projects: Pulse is not available");
					if (!outcome.ok) throw invalid("args", outcome.problem);
					return outcome.result;
				},
				claimPulseRun: async ({ card, now, runId, trigger, slot, plannedAt }, ctx) => {
					let claimed = false;
					await pulse.update((before) => {
						const target = card ?? pulseCardForClaim(before, { runId, trigger, slot, plannedAt });
						if (target === undefined) return before;
						const outcome = claimPulseState(before, { card: target, now, runId, trigger, slot, plannedAt });
						claimed = outcome.claimed;
						return outcome.state;
					}, ctx);
					return { claimed };
				},
				completePulseRun: async ({ card, now, runId, outcome, summary, changes, fingerprint, counts }, ctx) => {
					let recorded = false;
					await pulse.update((before) => {
						const target = card ?? pulseCardForRun(before, runId);
						if (target === undefined) return before;
						const done = completePulseState(before, {
							card: target,
							now,
							runId,
							outcome,
							summary,
							changes: [...changes],
							...(fingerprint === undefined ? {} : { fingerprint }),
							...(counts === undefined ? {} : { counts }),
						});
						recorded = done.recorded;
						return done.state;
					}, ctx);
					return { recorded };
				},
				failPulseRun: async ({ card, now, runId, reason }, ctx) => {
					let recorded = false;
					await pulse.update((before) => {
						const target = card ?? pulseCardForRun(before, runId);
						if (target === undefined) return before;
						const failed = failPulseState(before, { card: target, now, runId, reason });
						recorded = failed.recorded;
						return failed.state;
					}, ctx);
					return { recorded };
				},
				missPulseRun: async ({ card, now, runId, slot, plannedAt }, ctx) => {
					await pulse.update((before) => {
						const target = card ?? pulseCardForSlot(before, slot, plannedAt);
						if (target === undefined) return before;
						return missPulseState(before, { card: target, now, runId, slot, plannedAt });
					}, ctx);
					return null;
				},
				armPulse: async ({ card, now }, ctx) => {
					await pulse.update((before) => {
						const target = card ?? before.cards[0]?.id;
						if (target === undefined) return before;
						return armPulseState(before, target, now);
					}, ctx);
					return null;
				},
				setReviewState: async ({ conversation, expected, state }, ctx) => {
					if (ctx.principal?.kind !== "worker")
						throw forbidden("projects: only a session's agent records a thread's review state");
					let committed = false;
					const reason = state?.reason?.trim();
					await reviews.update((before) => {
						if (!sameReviewRecord(before[conversation], expected)) return before;
						committed = true;
						if (state === null) return withoutReview(before, conversation);
						// Monotonic per conversation: the record's at is its write identity (same-fingerprint holds differ).
						const record: ReviewRecord = {
							kind: state.kind,
							...(reason === undefined || reason === "" ? {} : { reason }),
							by: state.by.trim().slice(0, 200) || "Orchestrator",
							fingerprint: state.fingerprint,
							at: Math.max(Date.now(), (before[conversation]?.at ?? 0) + 1) as EpochMs,
						};
						return boundedReviews({ ...before, [conversation]: record });
					}, ctx);
					return { committed };
				},
				/**
				 * Guarded review commit: checks write-identity preconditions as close as possible to each scoped mutation,
				 * writes the review record and verdict (and clears a ready output status when asked), rolls back what it wrote
				 * if a later check fails, and never overwrites a later write. A same-fingerprint newer verdict or hold has a
				 * newer monotonic `at` identity, so the precondition fails and the later write is preserved.
				 */
				/** Writes the current verdict on the one `verified` value after checking expected verdict and review identities. */
				commitVerdict: async ({ conversation, expected, verdict }, ctx) => {
					if (ctx.principal?.kind !== "worker")
						throw forbidden("projects: only a session's agent commits a verdict");
					if (verdict.verifier === conversation)
						throw forbidden(
							"projects: a thread cannot verify its own work: another thread or the orchestrator has to check its result and evidence",
						);
					let reason: "verdict-changed" | "review-changed" | undefined;
					let priorVerified: VerifiedRecordV8 | undefined;
					let written: VerifiedRecordV8 | undefined;
					await verified.update((before) => {
						if (!sameVerifiedWrite(before[conversation], expected.verified)) {
							reason = "verdict-changed";
							return before;
						}
						if (!sameReviewRecord(reviews.value.value[conversation], expected.review)) {
							reason = "review-changed";
							return before;
						}
						priorVerified = before[conversation] === undefined ? undefined : { ...before[conversation] };
						const at = Math.max(Date.now(), (priorVerified?.at ?? 0) + 1) as EpochMs;
						const record: VerifiedRecordV8 = {
							verdict: verdict.verdict,
							evidence: verdict.evidence,
							by: verdict.by,
							verifier: verdict.verifier,
							fingerprint: verdict.fingerprint,
							...(verdict.workFingerprint === undefined ? {} : { workFingerprint: verdict.workFingerprint }),
							at,
						};
						written = record;
						return { ...before, [conversation]: record };
					}, ctx);
					if (reason !== undefined || written === undefined)
						return { committed: false, ...(reason === undefined ? {} : { reason }) };
					if (
						priorVerified !== undefined &&
						priorVerified.verdict === "passed" &&
						priorVerified.fingerprint !== undefined &&
						priorVerified.fingerprint !== verdict.fingerprint
					)
						appendTrace(
							[
								{
									v: TRACE_SCHEMA_VERSION,
									id: traceRef(`verify_invalidated:${conversation}:${priorVerified.at}`),
									at: written.at,
									kind: "verify_invalidated",
									conversation: verdict.verifier,
									subject: conversation,
									outcome: "stale",
								},
							],
							ctx,
						);
					return {
						committed: true,
						verified: {
							at: written.at,
							verdict: written.verdict,
							...(written.fingerprint === undefined ? {} : { fingerprint: written.fingerprint }),
							...(written.workFingerprint === undefined ? {} : { workFingerprint: written.workFingerprint }),
						},
					};
				},
				reviewThread: async ({ conversation, name }, ctx) => {
					const at = Date.now() as EpochMs;
					const id = `review:${conversation}:${at}:${crypto.randomUUID().slice(0, 8)}`;
					const text = reviewNotice(name);
					// As the server (SessionControl admits no one else): the person's click decided the send.
					await runtime.value.host.root(async (root) => {
						const control = await root.get(SessionControl, { session: workspace as SessionId });
						await control.send(
							{
								text,
								author: AUTHOR,
								requestId: `projects:${id}`,
								whenBusy: "followUp",
							},
							root,
						);
					}, ctx);
					await notices.update(
						(before) =>
							[...before, { id, kind: "review" as const, conversation, text: noticeText(text), at }].slice(-50),
						ctx,
					);
					// A person's review request is part of the thread's receipt, with the actor only when Pi proved one.
					const reviewer = ctx.principal?.kind === "person" ? knowledgeAuthorOf(ctx.principal) : undefined;
					await receipts.update(
						(before) =>
							keepReceipt(
								before,
								conversation,
								withReviewRequest(
									before[conversation],
									{ at, ...(reviewer === undefined ? {} : { by: reviewer }) },
									at,
								),
							),
						ctx,
					);
					return null;
				},
			};
		},
	});
	thingServer(host, ProjectSettingsKind, {
		values: [SettingsRoles, SettingsClassifierRouting],
		accepts: {
			1: {
				state: { roles: withoutRoleLevel },
				methods: { setRoles: { args: acceptedSetRoles } },
			},
			2: {
				state: { roles: withoutRoleLevel },
				methods: { setRoles: { args: acceptedSetRoles } },
			},
		},
		implement: ({ thing, self }) => {
			const roles = SettingsRoles.at(self, thing);
			const classifierRouting = SettingsClassifierRouting.at(self, thing);
			return {
				roles: () => roles.value,
				classifierRouting: () => classifierRouting.value,
				setRoles: async ({ roles: given }, ctx) => {
					const normalised = normaliseRoles(given);
					const problem = roleProblem(normalised);
					if (problem !== undefined) throw invalid("args", problem);
					await roles.update(() => normalised, ctx);
					return null;
				},
				setClassifierRouting: async ({ classifierRouting: on }, ctx) => {
					await classifierRouting.update(() => on, ctx);
					return null;
				},
			};
		},
		making: async ({ thing }, ctx) => {
			await SettingsRoles.start(thing, [], ctx);
			await SettingsClassifierRouting.start(thing, false, ctx);
		},
	});
});

/** How long the server waits for the session's agent thing before falling back to the worker's observation. */
const INVENTORY_WAIT_MS = 1_000;

/**
 * The session's live inventory for admission, read from its agent thing (the same source as the sweep): the open
 * subagent rows, their names, and the conversations busy now. `undefined` when the session's agent thing cannot be
 * read in time, so the caller falls back to the inventory the worker observed.
 */
async function liveInventory(session: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<AdmissionInventory | undefined> {
	const work = (async (): Promise<AdmissionInventory | undefined> => {
		try {
			const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
			try {
				const listed = await things.list.watch(ctx);
				try {
					const row = listed.value.rows.findLast((one) => !one.hidden);
					if (row === undefined) return undefined;
					const agentThing = idOf(AgentKind, row);
					if (agentThing === undefined) return undefined;
					const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: agentThing });
					try {
						const [main, subagents, conversations] = await Promise.all([
							until(agent.main, (value) => value !== undefined && value !== null, ctx),
							until(agent.subagents, (value) => value !== undefined, ctx),
							until(agent.conversations, (value) => value !== undefined, ctx),
						]);
						const open = subagents.rows.map((one) => one.name);
						const openConversations = subagents.rows.map((one) => one.conversation as string);
						const busy = conversations.rows
							.filter((one) => one.conversation !== main && one.run.kind === "busy")
							.map((one) => one.conversation as string);
						return { open: open.length, openNames: open, busy, openConversations };
					} finally {
						agent.release();
					}
				} finally {
					await listed.stop();
				}
			} finally {
				things.release();
			}
		} catch {
			return undefined;
		}
	})();
	work.catch(() => undefined);
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<undefined>((resolve) => {
		timer = setTimeout(() => resolve(undefined), INVENTORY_WAIT_MS);
	});
	try {
		return await Promise.race([work, timeout]);
	} finally {
		if (timer !== undefined) clearTimeout(timer);
	}
}

/** The instructions as stored: every field trimmed of surrounding whitespace. */
function trimmedInstructions(instructions: Instructions): Instructions {
	return {
		mainGoal: instructions.mainGoal.trim(),
		constraints: instructions.constraints.trim(),
		reviewGates: instructions.reviewGates.trim(),
		completionGates: instructions.completionGates.trim(),
	};
}

/** The refusal of a knowledge edit that started from another revision. */
function knowledgeChanged() {
	return forbidden("projects: the knowledge entry changed meanwhile", {
		message: messages.message("knowledgeChanged"),
	});
}

/**
 * The next knowledge list after a mutation, refused when the change would push the active always-included invariants
 * past their character budget. Every mutation that writes the knowledge value goes through here, so no path — pinning,
 * correcting an active pin's text, evidence or kind, restoring an archived pin, or any future edit — can widen the
 * rendered invariants past the budget by another route. The characters are the same ones the prompt selector accounts:
 * the `always included:` heading once plus each active pinned entry's whole rendered line (kind, statement, author
 * label, evidence and id). A change that does not widen the pinned set stays allowed even when older stored data
 * already passes the budget, so an overflow can still be unpinned, shortened or archived back into shape.
 */
function changedKnowledge(before: readonly KnowledgeEntry[], next: readonly KnowledgeEntry[]): KnowledgeEntry[] {
	const was = invariantsChars(before);
	const now = invariantsChars(next);
	if (now > CONTEXT_BUDGET.invariantsChars && now > was)
		throw invalid(
			"args",
			`projects: always-included knowledge is limited to ${CONTEXT_BUDGET.invariantsChars} characters as the prompt renders it (this change would need ${now}): unpin or shorten a pinned entry first`,
		);
	return next as KnowledgeEntry[];
}

/** A new custom view's id. */
function newViewId(): string {
	return crypto.randomUUID().slice(0, 8);
}

/** `views` and one more, refused when there are `VIEWS_KEPT`. */
function added(views: readonly View[], view: View): View[] {
	if (views.length >= VIEWS_KEPT) throw invalid("args", VIEWS_FULL);
	return [...views, view];
}

/** A plain copy of a worktree record, safe to return after a value transaction settled. */
function cloneWorktree(record: Worktree): Worktree {
	return {
		id: record.id,
		...(record.machine === undefined ? {} : { machine: record.machine }),
		repo: record.repo,
		root: record.root,
		branch: record.branch,
		folder: record.folder,
		base: record.base,
		baseSha: record.baseSha,
		state: record.state,
		...(record.owner === undefined ? {} : { owner: record.owner }),
		...(record.claim === undefined
			? {}
			: { claim: { call: record.claim.call, by: record.claim.by, at: record.claim.at } }),
		...(record.removal === undefined
			? {}
			: { removal: { by: record.removal.by, token: record.removal.token, at: record.removal.at } }),
		by: record.by,
		at: record.at,
		...(record.boundAt === undefined ? {} : { boundAt: record.boundAt }),
		...(record.releasedAt === undefined ? {} : { releasedAt: record.releasedAt }),
	};
}

/** Worktree records kept: every active one, and released ones for recovery up to `WORKTREES_KEPT`. */
function keptWorktrees(all: readonly Worktree[]): Worktree[] {
	if (all.length <= WORKTREES_KEPT) return [...all];
	const active = all.filter((one) => one.state !== "released");
	const released = all.filter((one) => one.state === "released").sort((a, b) => b.at - a.at);
	const keptActive = active.slice(-WORKTREES_KEPT);
	const room = Math.max(0, WORKTREES_KEPT - keptActive.length);
	return [...keptActive, ...released.slice(0, room)];
}

/** A review record's write identity: status schema fields exact, null for none. */
function sameReviewRecord(actual: ReviewRecord | undefined, expected: ReviewRecord | null | undefined): boolean {
	const a = actual ?? null;
	const b = expected ?? null;
	if (a === null || b === null) return a === b;
	return (
		a.kind === b.kind && a.reason === b.reason && a.by === b.by && a.fingerprint === b.fingerprint && a.at === b.at
	);
}

/** A verification verdict's write identity (at plus verdict and fingerprints), null for none. */
function sameVerifiedWrite(actual: VerifiedRecordV8 | undefined, expected: VerifiedWrite | null | undefined): boolean {
	const a = actual ?? null;
	const b = expected ?? null;
	if (a === null || b === null) return a === b;
	return (
		a.at === b.at &&
		a.verdict === b.verdict &&
		(a.fingerprint ?? undefined) === (b.fingerprint ?? undefined) &&
		(a.workFingerprint ?? undefined) === (b.workFingerprint ?? undefined)
	);
}

/** `reviews` without `conversation`'s record (the same object when it had none). */
function withoutReview(reviews: Reviews, conversation: ConversationKey): Reviews {
	if (reviews[conversation] === undefined) return reviews;
	const { [conversation]: _gone, ...rest } = reviews;
	return rest;
}

/** `reviews`, only the newest `REVIEWS_KEPT` (by record time). */
function boundedReviews(reviews: Reviews): Reviews {
	const entries = Object.entries(reviews);
	if (entries.length <= REVIEWS_KEPT) return reviews;
	entries.sort(([, a], [, b]) => a.at - b.at);
	return Object.fromEntries(entries.slice(-REVIEWS_KEPT));
}

/** `notes`, only the newest `NOTES_KEPT`. */
function newest(notes: Notes): Notes {
	const entries = Object.entries(notes);
	if (entries.length <= NOTES_KEPT) return notes;
	return Object.fromEntries(entries.sort(([, a], [, b]) => b.at - a.at).slice(0, NOTES_KEPT));
}
