// Durable admission for a project's threads: which spawns hold one of the project's open-thread slots and executing
// slots, their reservations, and the bounded queue of dispatch intent preserved when a spawn has to wait.
//
// Pure data and functions: the server's thing values and methods, the worker's admission hooks and start_intent tool,
// the sweep's reconciliation and promotion, the Settings view and the tests all share this module. It touches no
// environment at import time (the page imports it through contract.ts); the server and worker pass timing values read
// from the environment at call time.

import {
	arr,
	bool,
	type EpochMs,
	int,
	nul,
	obj,
	oneOf,
	opt,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { FilePath } from "@earendil-works/pi-roam/v1/files";
import { ConversationKey, ModelChoice } from "@earendil-works/pi-roam/v1/harness";

/** How long a reservation or intent id may be (an operation/call id). */
export const ADMISSION_ID_MAX = 160;
/** How long a thread name kept on a reservation or intent may be. */
export const ADMISSION_NAME_MAX = 200;
/** The most task text a dispatch intent keeps. */
export const ADMISSION_TASK_MAX = 8_000;
/** How many prerequisites (after: names) an intent may name. */
export const ADMISSION_AFTER_MAX = 8;
/** The longest tool name, and how many tools, an intent keeps. */
export const ADMISSION_TOOL_MAX = 100;
export const ADMISSION_TOOLS_MAX = 60;
/** The longest role name an intent keeps. */
export const ADMISSION_ROLE_MAX = 60;
/** The longest reason text kept on a reservation, intent or event. */
export const ADMISSION_REASON_MAX = 300;
/** The longest stable dispatch operation id derived from an intent (`start:<intent id>`). */
export const ADMISSION_DISPATCH_ID_MAX = 200;
/** The bounds of a spawn's priority (higher starts first). */
export const ADMISSION_PRIORITY_MIN = -10;
export const ADMISSION_PRIORITY_MAX = 10;
/** How many reservations a project keeps (active ones always; recent terminal ones up to it). */
export const ADMISSION_RESERVATIONS_KEPT = 200;
/** How many queue entries a project keeps (all live ones; newest terminal ones up to it). */
export const ADMISSION_QUEUE_MAX = 200;
/** The most waiting intents a project keeps: one more is refused as queue full, never silently dropped. */
export const ADMISSION_WAITING_MAX = 50;
/** How many times a reservation may expire and be requeued before its intent fails. */
export const ADMISSION_ATTEMPTS_MAX = 3;

/** Default timing, overridden per environment (see `admissionTiming`). */
export const ADMISSION_TIMING = {
	/** How long a reserved submission waits for its thread to appear before the sweep expires it. */
	leaseMs: 120_000,
	/** How long an attached thread may rest (not busy) before its executing slot is released. */
	restMs: 10_000,
	/** How long an attached thread may be archived or gone before its executing slot is released. */
	goneMs: 300_000,
	/** One aging step: how long a queued intent waits for one priority boost. */
	ageMs: 60_000,
	/** The most priority aging adds. */
	ageStep: 3,
	/** How many reservation attempts an intent gets before it fails. */
	maxAttempts: ADMISSION_ATTEMPTS_MAX,
} as const;

/** Timing values the pure functions use. */
export type AdmissionTiming = {
	readonly leaseMs: number;
	readonly restMs: number;
	readonly goneMs: number;
	readonly ageMs: number;
	readonly ageStep: number;
	readonly maxAttempts: number;
};

/**
 * Timing from `env` (default `process.env` where one exists): `PROJECT_ORCHESTRATOR_ADMISSION_LEASE_MS`,
 * `..._REST_MS`, `..._GONE_MS` and `..._AGE_MS` override their defaults with a positive number (tests use small values).
 */
export function admissionTiming(
	env: Readonly<Record<string, string | undefined>> = typeof process !== "undefined" ? process.env : {},
): AdmissionTiming {
	const number = (name: string, fallback: number): number => {
		const raw = env[name];
		if (raw === undefined || raw === "") return fallback;
		const value = Number(raw);
		return Number.isFinite(value) && value > 0 ? value : fallback;
	};
	return {
		leaseMs: number("PROJECT_ORCHESTRATOR_ADMISSION_LEASE_MS", ADMISSION_TIMING.leaseMs),
		restMs: number("PROJECT_ORCHESTRATOR_ADMISSION_REST_MS", ADMISSION_TIMING.restMs),
		goneMs: number("PROJECT_ORCHESTRATOR_ADMISSION_GONE_MS", ADMISSION_TIMING.goneMs),
		ageMs: number("PROJECT_ORCHESTRATOR_ADMISSION_AGE_MS", ADMISSION_TIMING.ageMs),
		ageStep: ADMISSION_TIMING.ageStep,
		maxAttempts: ADMISSION_TIMING.maxAttempts,
	};
}

/** `text` clamped to what a reason field keeps (at most `ADMISSION_REASON_MAX` characters). */
export function clampReason(text: string): string {
	return text.length <= ADMISSION_REASON_MAX ? text : `${text.slice(0, ADMISSION_REASON_MAX - 1)}…`;
}

/** The dispatch operation id of attempt `generation` of intent `intentId`: `start:<intent id>:<generation>`, bounded. */
export function startDispatchId(intentId: string, generation = 0): string {
	return `start:${intentId}:${generation}`.slice(0, ADMISSION_DISPATCH_ID_MAX);
}

/** The attempt fence of intent `id` or its latest reservation: the dispatch id every fenced RPC compares against. */
export function attemptFence(state: Admissions, id: string): string {
	const intent = state.queue.find((one) => one.id === id);
	if (intent !== undefined) return intent.dispatchId;
	return state.reservations.filter((one) => one.id === id).at(-1)?.dispatchId ?? "";
}

/** The nested-call key of a dispatch: without "/" and bounded, so concurrent or replayed starts never collide on a key. */
export function dispatchKeyOf(dispatchId: string): string {
	const key = dispatchId.replace(/[^A-Za-z0-9_.:-]/g, "_").slice(0, 160);
	return key === "" ? "start" : key;
}

/** A reservation's lifecycle: `reserved` (a slot held for a spawn, not yet attached), `attached` (the thread exists),
 * `released` (an attached thread rested, was archived or is gone), `cancelled` (a reserved slot freed without a thread). */
export const ReservationState = oneOf("reserved", "attached", "released", "cancelled");
export type ReservationState = Static<typeof ReservationState>;

/** A dispatch intent's lifecycle: `waiting` (queued for capacity or a prerequisite), `reserved` (a slot held, waiting
 * for start_intent), `attached` (its thread started), `failed`, `cancelled`. */
export const IntentState = oneOf("waiting", "reserved", "attached", "failed", "cancelled");
export type IntentState = Static<typeof IntentState>;

/**
 * One reservation of an executing slot for a spawn operation: its stable id (the spawn's call id, or the id of the
 * queued intent it came from), the thread's name, the calling conversation, its state and times, the attached thread
 * conversation once its spawn attached, and a reason for terminal states.
 */
export const Reservation = obj({
	id: str({ min: 1, max: ADMISSION_ID_MAX }),
	name: str({ max: ADMISSION_NAME_MAX }),
	caller: ConversationKey,
	state: ReservationState,
	at: int<EpochMs>({ min: 0 }),
	leaseUntil: int<EpochMs>({ min: 0 }),
	conversation: opt(ConversationKey),
	attachedAt: opt(int<EpochMs>({ min: 0 })),
	releasedAt: opt(int<EpochMs>({ min: 0 })),
	reason: opt(str({ max: ADMISSION_REASON_MAX })),
	/** The attempt fence of this reservation (`start:<intent id>:<generation>`), set when the reservation is created. */
	dispatchId: opt(str({ max: ADMISSION_DISPATCH_ID_MAX })),
	/**
	 * When the attempt was claimed for dispatch; one claim (direct admission or claimStart) wins per attempt, and the
	 * loser dispatches nothing. Undefined only for a promoted attempt no one has claimed yet.
	 */
	claimedAt: opt(int<EpochMs>({ min: 0 })),
	/** Who holds the claim: `spawn` (a direct admission) or `start` (start_intent). */
	claimedBy: opt(str({ min: 1, max: 32 })),
});
export type Reservation = Static<typeof Reservation>;

/** Where a queued thread would start: a machine and folder on it, as a spawn's location resolves. */
export const IntentPlace = obj({ machine: MachineId, folder: FilePath });
export type IntentPlace = Static<typeof IntentPlace>;

/**
 * One durable dispatch intent: everything needed to start a thread again without the orchestrator's message — its
 * name, task, context (fresh or fork), role or model as the spawn gave them, location, tool allowlist, prerequisite
 * names (after), priority, state, times, attempts and the conversation key that queued it.
 */
export const DispatchIntent = obj({
	id: str({ min: 1, max: ADMISSION_ID_MAX }),
	name: str({ max: ADMISSION_NAME_MAX }),
	task: str({ max: ADMISSION_TASK_MAX }),
	context: oneOf("fresh", "fork"),
	role: opt(str({ min: 1, max: ADMISSION_ROLE_MAX })),
	model: opt(union([ModelChoice, nul()])),
	location: opt(IntentPlace),
	tools: opt(union([arr(str({ min: 1, max: ADMISSION_TOOL_MAX }), { max: ADMISSION_TOOLS_MAX }), nul()])),
	dependsOn: arr(str({ min: 1, max: ADMISSION_NAME_MAX }), { max: ADMISSION_AFTER_MAX }),
	priority: int({ min: ADMISSION_PRIORITY_MIN, max: ADMISSION_PRIORITY_MAX }),
	state: IntentState,
	queuedAt: int<EpochMs>({ min: 0 }),
	updatedAt: int<EpochMs>({ min: 0 }),
	attempts: int({ min: 0, max: 100 }),
	/** How many times this intent was granted a reserved attempt (0 until its first admission); fences stale attempts. */
	generation: int({ min: 0, max: 1_000 }),
	/** The fence of its current attempt: `start:<id>:<generation>`, compared by attach, fail, release and cancel. */
	dispatchId: str({ max: ADMISSION_DISPATCH_ID_MAX }),
	reservationAt: opt(int<EpochMs>({ min: 0 })),
	reason: opt(str({ max: ADMISSION_REASON_MAX })),
	by: ConversationKey,
});
export type DispatchIntent = Static<typeof DispatchIntent>;

/** A project's admission state: active and recent reservations, and the bounded dispatch-intent queue. */
export const Admissions = obj({
	reservations: arr(Reservation, { max: ADMISSION_RESERVATIONS_KEPT }),
	queue: arr(DispatchIntent, { max: ADMISSION_QUEUE_MAX }),
});
export type Admissions = Static<typeof Admissions>;

/** No reservations and an empty queue. */
export const EMPTY_ADMISSIONS: Admissions = { reservations: [], queue: [] };

/** What the server's admission methods observe of the session: open subagent rows, archived ones and busy conversations. */
export const ObservedConversation = obj({
	conversation: str({ min: 1, max: ADMISSION_ID_MAX }),
	name: str({ max: ADMISSION_NAME_MAX }),
	busy: bool(),
	lastActivityAt: int<EpochMs>({ min: 0 }),
});
export type ObservedConversation = Static<typeof ObservedConversation>;

/** The session inventory a decision or reconciliation reads (from the server's agent thing or the worker's rows). */
export const AdmissionSnapshot = obj({
	known: bool(),
	open: arr(ObservedConversation, { max: 200 }),
	archived: arr(ObservedConversation, { max: 200 }),
	busy: arr(str({ min: 1, max: ADMISSION_ID_MAX }), { max: 200 }),
});
export type AdmissionSnapshot = Static<typeof AdmissionSnapshot>;

/** Counts a decision, the worker and the Settings view show: reservations, executing slots (reserved + attached), waiting and failed intents. */
export const AdmissionCounts = obj({
	reserved: int({ min: 0 }),
	attached: int({ min: 0 }),
	executing: int({ min: 0 }),
	waiting: int({ min: 0 }),
	failed: int({ min: 0 }),
});
export type AdmissionCounts = Static<typeof AdmissionCounts>;

/** The state name a result reports: a reservation's or an intent's state. */
export const AdmissionStateName = oneOf("waiting", "reserved", "attached", "failed", "cancelled", "released");
export type AdmissionStateName = Static<typeof AdmissionStateName>;

/** The answer of `admitSpawn`: admitted (start it) or queued/failed/refused with the reason and the counts. */
export const AdmitResult = obj({
	admitted: bool(),
	queued: bool(),
	id: str({ min: 1, max: ADMISSION_ID_MAX }),
	state: AdmissionStateName,
	reason: str({ max: ADMISSION_REASON_MAX }),
	/** The attempt fence of the admission's reservation (or intent): attach and fail RPCs carry it back. */
	dispatchId: str({ max: ADMISSION_DISPATCH_ID_MAX }),
	/** The started thread when the answer is about an already attached attempt (idempotent, nothing to spawn). */
	conversation: opt(ConversationKey),
	replay: bool(),
	counts: AdmissionCounts,
});
export type AdmitResult = Static<typeof AdmitResult>;

/** The answer of `attachAdmission`: whether a reservation is now attached to the thread. */
export const AttachResult = obj({ attached: bool() });
export type AttachResult = Static<typeof AttachResult>;

/** The answer of `failAdmission`: whether anything changed. */
export const FailResult = obj({ failed: bool() });
export type FailResult = Static<typeof FailResult>;

/** The answer of `releaseAdmission`: whether anything changed. */
export const ReleaseResult = obj({ released: bool() });
export type ReleaseResult = Static<typeof ReleaseResult>;

/** The answer of `cancelIntent`: whether it was cancelled, and its state. */
export const CancelResult = obj({ cancelled: bool(), state: opt(AdmissionStateName) });
export type CancelResult = Static<typeof CancelResult>;

/**
 * The answer of `claimStart`: whether this call holds the atomic claim to dispatch the intent (true: spawn it), or
 * not, with its state and reason; an already attached intent names its conversation so a replay can answer it without
 * spawning again. `dispatchId` is the stable operation id of the start, scoped to the intent.
 */
export const ClaimStartResult = obj({
	claimed: bool(),
	id: str({ min: 1, max: ADMISSION_ID_MAX }),
	name: str({ max: ADMISSION_NAME_MAX }),
	state: opt(AdmissionStateName),
	dispatchId: str({ max: ADMISSION_DISPATCH_ID_MAX }),
	reason: str({ max: ADMISSION_REASON_MAX }),
	conversation: opt(ConversationKey),
});
export type ClaimStartResult = Static<typeof ClaimStartResult>;

/** One admission transition the sweep may announce: a release, cancellation, recovery attach, requeue, promotion or failure. */
export const AdmissionEvent = obj({
	kind: oneOf("reserved", "released", "cancelled", "attached", "requeued", "failed"),
	id: str({ min: 1, max: ADMISSION_ID_MAX }),
	name: str({ max: ADMISSION_NAME_MAX }),
	reason: str({ max: ADMISSION_REASON_MAX }),
	at: int<EpochMs>({ min: 0 }),
});
export type AdmissionEvent = Static<typeof AdmissionEvent>;

/** The answer of `reconcileAdmission`: the transitions made this pass. */
export const ReconcileResult = obj({ events: arr(AdmissionEvent, { max: 200 }), at: int<EpochMs>({ min: 0 }) });
export type ReconcileResult = Static<typeof ReconcileResult>;

/** The answer of `promoteQueued`: the intents promoted and those that failed, and when. */
export const PromoteResult = obj({
	promoted: arr(AdmissionEvent, { max: 100 }),
	failed: arr(AdmissionEvent, { max: 100 }),
	at: int<EpochMs>({ min: 0 }),
});
export type PromoteResult = Static<typeof PromoteResult>;

/** The arguments of `admitSpawn`: the operation and intent fields of one spawn, plus the worker's observed inventory as a fallback. */
export const AdmitSpawnArgs = obj({
	id: str({ min: 1, max: ADMISSION_ID_MAX }),
	name: str({ min: 1, max: ADMISSION_NAME_MAX }),
	caller: ConversationKey,
	task: str({ max: ADMISSION_TASK_MAX }),
	context: oneOf("fresh", "fork"),
	role: opt(str({ min: 1, max: ADMISSION_ROLE_MAX })),
	model: opt(union([ModelChoice, nul()])),
	location: opt(IntentPlace),
	tools: opt(union([arr(str({ min: 1, max: ADMISSION_TOOL_MAX }), { max: ADMISSION_TOOLS_MAX }), nul()])),
	dependsOn: arr(str({ min: 1, max: ADMISSION_NAME_MAX }), { max: ADMISSION_AFTER_MAX }),
	priority: int({ min: ADMISSION_PRIORITY_MIN, max: ADMISSION_PRIORITY_MAX }),
	observedOpen: int({ min: 0, max: 10_000 }),
	observedNames: arr(str({ min: 1, max: ADMISSION_NAME_MAX }), { max: 200 }),
	observedBusy: arr(str({ min: 1, max: ADMISSION_ID_MAX }), { max: 200 }),
	/** Conversation keys of the observed open threads, when the worker knows them (settings or agent rows). */
	observedConversations: opt(arr(str({ min: 1, max: ADMISSION_ID_MAX }), { max: 200 })),
	/** Who is asking for admission, and so who holds the claim when it is granted: a direct spawn (default) or start_intent. */
	claim: opt(oneOf("spawn", "start")),
});
export type AdmitSpawnArgs = Static<typeof AdmitSpawnArgs>;

/**
 * The inventory a decision reads: open thread count, the names of open threads (for prerequisites), busy
 * conversations, and (when known) the open threads' conversation keys. Attached reservations are authoritative:
 * their conversations count as open whether or not a possibly stale observation still lists them.
 */
export type AdmissionInventory = {
	readonly open: number;
	readonly openNames: readonly string[];
	readonly busy: readonly string[];
	readonly openConversations?: readonly string[];
};

/** The two quotas: open threads (inventory) and executing slots (reservations + unmanaged busy); 0 is unlimited. */
export type AdmissionLimits = {
	readonly maxThreads: number;
	readonly maxExecuting: number;
};

/** What one spawn asks admission for: its operation id and its intent fields. */
export type AdmitRequest = {
	readonly id: string;
	readonly name: string;
	readonly caller: ConversationKey;
	readonly task: string;
	readonly context: "fresh" | "fork";
	readonly role?: string;
	readonly model?: ModelChoice | null;
	readonly location?: IntentPlace;
	readonly tools?: readonly string[] | null;
	readonly dependsOn: readonly string[];
	readonly priority: number;
	/** Who is asking for admission, and so who holds the claim when it is granted: a direct spawn (default) or start_intent. */
	readonly claim?: "spawn" | "start";
};

/** The inventory of `snapshot`: open subagent rows, their names and conversation keys, and busy conversations. */
export function inventoryOf(snapshot: AdmissionSnapshot): AdmissionInventory {
	return {
		open: snapshot.open.length,
		openNames: snapshot.open.map((row) => row.name),
		busy: snapshot.busy,
		openConversations: snapshot.open.map((row) => row.conversation),
	};
}

/** Counts of the stored state: reservations, executing slots (reserved + attached), waiting and failed intents. */
export function counts(state: Admissions): AdmissionCounts {
	let reserved = 0;
	let attached = 0;
	let waiting = 0;
	let failed = 0;
	for (const one of state.reservations) {
		if (one.state === "reserved") reserved++;
		else if (one.state === "attached") attached++;
	}
	for (const one of state.queue) {
		if (one.state === "waiting") waiting++;
		else if (one.state === "failed") failed++;
	}
	return { reserved, attached, executing: reserved + attached, waiting, failed };
}

/**
 * Open threads against the inventory quota. Attached reservations are authoritative evidence that their thread is open:
 * their conversations count even when a stale observation no longer lists them (and are never counted twice when it
 * does). Without the observation's conversation keys, the count is never less than the attached reservations; reserved
 * (not yet attached) reservations count on top.
 */
export function openNow(state: Admissions, inventory: AdmissionInventory): number {
	const attached = new Set<string>();
	let reserved = 0;
	for (const one of state.reservations) {
		if (one.state === "reserved") reserved++;
		else if (one.state === "attached" && one.conversation !== undefined) attached.add(one.conversation);
	}
	if (inventory.openConversations === undefined) return Math.max(inventory.open, attached.size) + reserved;
	const observed = inventory.openConversations;
	const outside = observed.filter((key) => !attached.has(key)).length;
	const extra = Math.max(0, inventory.open - observed.length);
	return attached.size + outside + extra + reserved;
}

/**
 * Executing slots in use: active reservations (reserved + attached) plus busy conversations not covered by an attached
 * reservation (threads started outside admission — a person, another plugin, or one whose reservation was released).
 */
export function executingNow(state: Admissions, inventory: AdmissionInventory): number {
	const attached = new Set<string>();
	let active = 0;
	for (const one of state.reservations) {
		if (one.state === "reserved" || one.state === "attached") active++;
		if (one.state === "attached" && one.conversation !== undefined) attached.add(one.conversation);
	}
	return active + inventory.busy.filter((key) => !attached.has(key)).length;
}

/**
 * Why `state` cannot take one more spawn under `limits`, or none: 0 is no limit for that quota. Open threads count the
 * open inventory plus reserved reservations; executing slots count active reservations plus unmanaged busy threads.
 */
export function capacityProblem(
	limits: AdmissionLimits,
	state: Admissions,
	inventory: AdmissionInventory,
): string | undefined {
	if (limits.maxThreads > 0) {
		const open = openNow(state, inventory);
		if (open >= limits.maxThreads)
			return `all ${limits.maxThreads} open thread ${limits.maxThreads === 1 ? "slot is" : "slots are"} in use (${open} open)`;
	}
	if (limits.maxExecuting > 0) {
		const executing = executingNow(state, inventory);
		if (executing >= limits.maxExecuting)
			return `all ${limits.maxExecuting} executing ${limits.maxExecuting === 1 ? "slot is" : "slots are"} in use (${executing} executing)`;
	}
	return undefined;
}

/** The newest intent named `name` other than `selfId` (terminal history included: the newest name entry is what a prerequisite means). */
function newestNamed(queue: readonly DispatchIntent[], name: string, selfId: string): DispatchIntent | undefined {
	let best: DispatchIntent | undefined;
	for (const one of queue) {
		if (one.id === selfId || one.name !== name) continue;
		if (
			best === undefined ||
			one.updatedAt > best.updatedAt ||
			(one.updatedAt === best.updatedAt && one.queuedAt >= best.queuedAt)
		)
			best = one;
	}
	return best;
}

/** The answer of reading a spawn's prerequisites (after). */
export type DependencyCheck =
	| { readonly ok: true }
	| { readonly ok: false; readonly pending: string }
	| { readonly ok: false; readonly failed: string };

/**
 * Whether `dependsOn` are satisfied for intent `selfId`: each name is satisfied by the newest intent with that name
 * in state `attached` (started), or an open thread of that name; waiting or reserved intents are still pending;
 * failed or cancelled intents fail it; an unknown name fails it with a reason.
 */
export function checkDependencies(
	queue: readonly DispatchIntent[],
	openNames: readonly string[],
	dependsOn: readonly string[],
	selfId: string,
): DependencyCheck {
	let pending: string | undefined;
	for (const name of dependsOn) {
		const latest = newestNamed(queue, name, selfId);
		if (latest !== undefined) {
			if (latest.state === "failed" || latest.state === "cancelled")
				return {
					ok: false,
					failed: clampReason(
						`its prerequisite "${name}" ${latest.state}${latest.reason === undefined ? "" : `: ${latest.reason}`}`,
					),
				};
			if (latest.state === "waiting" || latest.state === "reserved") {
				pending ??= name;
				continue;
			}
			continue;
		}
		if (openNames.includes(name)) continue;
		return { ok: false, failed: clampReason(`no thread or queued work is named "${name}" (after)`) };
	}
	return pending === undefined ? { ok: true } : { ok: false, pending };
}

/** A queued intent's ordering priority now: its priority plus one point per aging step waited, up to `ageStep`. */
export function effectivePriority(
	intent: DispatchIntent,
	now: number,
	timing: AdmissionTiming = ADMISSION_TIMING,
): number {
	if (timing.ageMs <= 0) return intent.priority;
	const age = Math.max(0, Math.floor((now - intent.queuedAt) / timing.ageMs));
	return intent.priority + Math.min(timing.ageStep, age);
}

/** Waiting intents whose prerequisites are satisfied, in deterministic order: effective priority (high first), queued time, id. */
export function eligibleIntents(
	state: Admissions,
	snapshot: AdmissionSnapshot,
	now: number,
	timing: AdmissionTiming = ADMISSION_TIMING,
): DispatchIntent[] {
	const inventory = inventoryOf(snapshot);
	const waiting = state.queue.filter((one) => one.state === "waiting");
	waiting.sort(
		(a, b) =>
			effectivePriority(b, now, timing) - effectivePriority(a, now, timing) ||
			a.queuedAt - b.queuedAt ||
			a.id.localeCompare(b.id),
	);
	return waiting.filter(
		(one) => checkDependencies(state.queue, inventory.openNames, one.dependsOn, one.id).ok === true,
	);
}

/** The intent fields of a request (all optional intent fields built conditionally so absent stays absent). */
function fieldsOf(request: AdmitRequest): {
	readonly name: string;
	readonly task: string;
	readonly context: "fresh" | "fork";
	readonly role?: string;
	readonly model?: ModelChoice | null;
	readonly location?: IntentPlace;
	readonly tools?: string[] | null;
	readonly dependsOn: string[];
	readonly priority: number;
	readonly by: ConversationKey;
} {
	return {
		name: request.name,
		task: request.task,
		context: request.context,
		...(request.role === undefined ? {} : { role: request.role }),
		...(request.model === undefined ? {} : { model: request.model }),
		...(request.location === undefined
			? {}
			: { location: { machine: request.location.machine, folder: request.location.folder } }),
		...(request.tools === undefined ? {} : { tools: request.tools === null ? null : [...request.tools] }),
		dependsOn: [...request.dependsOn],
		priority: request.priority,
		by: request.caller,
	};
}

/** One intent built from a request and its state metadata. */
function makeIntent(
	id: string,
	request: AdmitRequest,
	state: IntentState,
	meta: {
		readonly queuedAt: number;
		readonly updatedAt: number;
		readonly attempts: number;
		readonly generation?: number;
		readonly dispatchId?: string;
		readonly reservationAt?: number;
		readonly reason?: string;
	},
): DispatchIntent {
	const generation = meta.generation ?? 0;
	return {
		id,
		...fieldsOf(request),
		state,
		queuedAt: meta.queuedAt as EpochMs,
		updatedAt: meta.updatedAt as EpochMs,
		attempts: meta.attempts,
		generation,
		dispatchId: meta.dispatchId ?? startDispatchId(id, generation),
		...(meta.reservationAt === undefined ? {} : { reservationAt: meta.reservationAt as EpochMs }),
		...(meta.reason === undefined ? {} : { reason: meta.reason }),
	};
}

/** `state` bounded: every active reservation kept and the newest terminal ones up to the cap; every waiting or reserved
 * intent kept and the newest terminal ones up to the cap. */
export function trimAdmissions(state: Admissions): Admissions {
	const activeRes = state.reservations.filter((one) => one.state === "reserved" || one.state === "attached");
	const roomRes = Math.max(0, ADMISSION_RESERVATIONS_KEPT - activeRes.length);
	const doneRes = state.reservations
		.filter((one) => one.state === "released" || one.state === "cancelled")
		.sort((a, b) => (b.releasedAt ?? b.at) - (a.releasedAt ?? a.at))
		.slice(0, roomRes);
	const liveQ = state.queue.filter((one) => one.state === "waiting" || one.state === "reserved");
	const roomQ = Math.max(0, ADMISSION_QUEUE_MAX - liveQ.length);
	const doneQ = state.queue
		.filter((one) => one.state === "attached" || one.state === "failed" || one.state === "cancelled")
		.sort((a, b) => b.updatedAt - a.updatedAt || b.id.localeCompare(a.id))
		.slice(0, roomQ);
	return { reservations: [...activeRes, ...doneRes], queue: [...liveQ, ...doneQ] };
}

/** What one admission decision did. */
export type AdmitOutcome = { readonly admissions: Admissions; readonly result: AdmitResult };

/**
 * The atomic admission decision for one spawn `request`:
 * - a reservation already holding `request.id` replays its answer (reserved/attached: admitted; terminal: refused with its state and reason);
 * - a live waiting intent of the same name is reused (its id becomes the operation id and its intent fields are refreshed);
 *   a reserved one is refused as already admitted;
 * - prerequisites that failed or name nothing fail the intent; pending ones queue it waiting;
 * - capacity (open threads and executing slots) that is full queues a waiting intent, or refuses as queue full when the
 *   waiting cap is reached (never dropping an older intent);
 * - otherwise a `reserved` reservation (lease `timing.leaseMs`) is added and the intent becomes `reserved`.
 */
export function admit(
	state: Admissions,
	request: AdmitRequest,
	inventory: AdmissionInventory,
	limits: AdmissionLimits,
	now: number,
	timing: AdmissionTiming = ADMISSION_TIMING,
): AdmitOutcome {
	let reservations = [...state.reservations];
	let queue = [...state.queue];
	const finish = (args: Omit<AdmitResult, "counts">): AdmitOutcome => {
		const trimmed = trimAdmissions({ reservations, queue });
		return {
			admissions: trimmed,
			result: { ...args, reason: clampReason(args.reason), counts: counts(trimmed) },
		};
	};
	const upsert = (intent: DispatchIntent): void => {
		const at = queue.findIndex((one) => one.id === intent.id);
		if (at === -1) queue = [...queue, intent];
		else queue = queue.map((one) => (one.id === intent.id ? intent : one));
	};

	// Replay by operation id: an active reservation or a live intent answers at once. A terminal reservation alone
	// (its intent trimmed away) is refused; a terminal intent is refused; a waiting intent of this id (a requeued
	// attempt) is decided again below.
	const sameRes = reservations.filter((one) => one.id === request.id);
	const activeRes = sameRes.find((one) => one.state === "reserved" || one.state === "attached");
	if (activeRes !== undefined) {
		if (activeRes.state === "reserved") {
			const fence = activeRes.dispatchId ?? "";
			if (activeRes.claimedAt !== undefined)
				return finish({
					admitted: false,
					queued: false,
					id: request.id,
					state: "reserved",
					reason: `the intent is already being started (dispatch ${fence})`,
					dispatchId: fence,
					replay: true,
				});
			// The attempt is unclaimed (a promoted reservation): this direct admission claims it atomically, so a
			// concurrent start_intent cannot also dispatch it.
			reservations = reservations.map((one) =>
				one.id === request.id && one.state === "reserved" && one.claimedAt === undefined
					? { ...one, claimedAt: now as EpochMs, claimedBy: request.claim ?? "spawn" }
					: one,
			);
			return finish({
				admitted: true,
				queued: false,
				id: request.id,
				state: "reserved",
				reason: "",
				dispatchId: fence,
				replay: true,
			});
		}
		const started = sameRes.filter((one) => one.conversation !== undefined).at(-1) ?? activeRes;
		return finish({
			admitted: false,
			queued: false,
			id: request.id,
			state: "attached",
			reason: "the thread was already started",
			dispatchId: activeRes.dispatchId ?? "",
			...(started.conversation === undefined ? {} : { conversation: started.conversation }),
			replay: true,
		});
	}
	let intent = queue.find((one) => one.id === request.id);
	if (intent !== undefined && (intent.state === "reserved" || intent.state === "attached")) {
		if (intent.state === "attached") {
			const started = reservations.filter((one) => one.id === request.id && one.conversation !== undefined).at(-1);
			return finish({
				admitted: false,
				queued: false,
				id: request.id,
				state: "attached",
				reason: "the thread was already started",
				dispatchId: intent.dispatchId,
				...(started?.conversation === undefined ? {} : { conversation: started.conversation }),
				replay: true,
			});
		}
		// A reserved intent with no reservation record: create its attempt and claim it for this admission.
		reservations = [
			...reservations,
			{
				id: request.id,
				name: intent.name,
				caller: request.caller,
				state: "reserved",
				at: now as EpochMs,
				leaseUntil: (now + timing.leaseMs) as EpochMs,
				dispatchId: intent.dispatchId,
				claimedAt: now as EpochMs,
				claimedBy: request.claim ?? "spawn",
			},
		];
		return finish({
			admitted: true,
			queued: false,
			id: request.id,
			state: "reserved",
			reason: "",
			dispatchId: intent.dispatchId,
			replay: true,
		});
	}
	if (intent !== undefined && (intent.state === "failed" || intent.state === "cancelled"))
		return finish({
			admitted: false,
			queued: false,
			id: request.id,
			state: intent.state,
			reason: `this spawn's admission ${intent.state === "failed" ? "failed" : "was cancelled"}${intent.reason === undefined ? "" : `: ${intent.reason}`}`,
			dispatchId: intent.dispatchId,
			replay: true,
		});
	if (intent === undefined && sameRes.length > 0) {
		const last = sameRes.at(-1)!;
		return finish({
			admitted: false,
			queued: false,
			id: request.id,
			state: last.state,
			reason: `this spawn's admission ${last.state === "cancelled" ? "was cancelled" : `was ${last.state}`}${last.reason === undefined ? "" : `: ${last.reason}`}`,
			dispatchId: last.dispatchId ?? "",
			replay: true,
		});
	}
	let opId = request.id;
	if (intent === undefined) {
		const live = queue.filter(
			(one) =>
				one.id !== request.id && one.name === request.name && (one.state === "waiting" || one.state === "reserved"),
		);
		const same = live.reduce<DispatchIntent | undefined>(
			(best, one) =>
				best === undefined ||
				one.updatedAt > best.updatedAt ||
				(one.updatedAt === best.updatedAt && one.queuedAt >= best.queuedAt)
					? one
					: best,
			undefined,
		);
		if (same !== undefined) {
			if (same.state === "reserved")
				return finish({
					admitted: false,
					queued: false,
					id: same.id,
					state: "reserved",
					reason: `"${request.name}" is already admitted and about to start as intent ${same.id}; start it with start_intent({ id: "${same.id}" })`,
					dispatchId: same.dispatchId,
					replay: false,
				});
			opId = same.id;
			intent = makeIntent(opId, request, "waiting", {
				queuedAt: same.queuedAt,
				updatedAt: now,
				attempts: same.attempts,
				generation: same.generation,
				dispatchId: same.dispatchId,
			});
		}
	}
	const candidate =
		intent ?? makeIntent(request.id, request, "waiting", { queuedAt: now, updatedAt: now, attempts: 0 });
	const dep = checkDependencies(queue, inventory.openNames, candidate.dependsOn, candidate.id);
	if (!dep.ok && "failed" in dep) {
		upsert({ ...candidate, state: "failed", updatedAt: now as EpochMs, reason: dep.failed });
		return finish({
			admitted: false,
			queued: false,
			id: candidate.id,
			state: "failed",
			reason: dep.failed,
			dispatchId: candidate.dispatchId,
			replay: false,
		});
	}
	const isNewWaiting = intent === undefined;
	const waitingCount = queue.filter((one) => one.state === "waiting" && one.id !== candidate.id).length;
	const queueFull = (): AdmitOutcome =>
		finish({
			admitted: false,
			queued: false,
			id: candidate.id,
			state: "waiting",
			reason: `the admission queue is full (${ADMISSION_WAITING_MAX} waiting intents)`,
			dispatchId: candidate.dispatchId,
			replay: false,
		});
	if (!dep.ok) {
		if (isNewWaiting && waitingCount >= ADMISSION_WAITING_MAX) return queueFull();
		const reason = clampReason(`waiting for "${dep.pending}" to start`);
		upsert({ ...candidate, state: "waiting", updatedAt: now as EpochMs, reason });
		return finish({
			admitted: false,
			queued: true,
			id: candidate.id,
			state: "waiting",
			reason,
			dispatchId: candidate.dispatchId,
			replay: false,
		});
	}
	const problem = capacityProblem(limits, { reservations, queue }, inventory);
	if (problem !== undefined) {
		if (isNewWaiting && waitingCount >= ADMISSION_WAITING_MAX) return queueFull();
		upsert({ ...candidate, state: "waiting", updatedAt: now as EpochMs, reason: problem });
		return finish({
			admitted: false,
			queued: true,
			id: candidate.id,
			state: "waiting",
			reason: problem,
			dispatchId: candidate.dispatchId,
			replay: false,
		});
	}
	const generation = candidate.generation + 1;
	const dispatchId = startDispatchId(candidate.id, generation);
	reservations = [
		// One reservation per operation id: an earlier terminal attempt of the same id is replaced by this one.
		...reservations.filter(
			(one) => one.id !== candidate.id || (one.state !== "released" && one.state !== "cancelled"),
		),
		{
			id: candidate.id,
			name: candidate.name,
			caller: request.caller,
			state: "reserved",
			at: now as EpochMs,
			leaseUntil: (now + timing.leaseMs) as EpochMs,
			dispatchId,
			claimedAt: now as EpochMs,
			claimedBy: request.claim ?? "spawn",
		},
	];
	upsert({
		...candidate,
		state: "reserved",
		updatedAt: now as EpochMs,
		reservationAt: now as EpochMs,
		generation,
		dispatchId,
	});
	return finish({
		admitted: true,
		queued: false,
		id: candidate.id,
		state: "reserved",
		reason: "",
		dispatchId,
		replay: false,
	});
}

/**
 * Attaches the reservation `id` of attempt fence `dispatchId` to the thread `conversation` its spawn created: a
 * reserved one becomes attached; an already attached one is idempotent for the same conversation; a cancelled one of
 * the same attempt becomes attached too (a delayed spawn that really exists is recorded honestly). A reservation or
 * intent of another attempt (a newer dispatch id after a requeue and re-promotion) is never touched: the call answers
 * `attached: false`. The matching intent (same fence) becomes attached too; a reservation missing for a known matching
 * intent is recreated attached.
 */
export function attachReservation(
	state: Admissions,
	id: string,
	dispatchId: string,
	conversation: ConversationKey,
	now: number,
): { readonly admissions: Admissions; readonly result: AttachResult } {
	const reservations = [...state.reservations];
	const queue = [...state.queue];
	const at = now as EpochMs;
	let attached = false;
	const ri = reservations.findIndex((one) => one.id === id && one.dispatchId === dispatchId);
	const qi = queue.findIndex((one) => one.id === id && one.dispatchId === dispatchId);
	if (ri !== -1) {
		const one = reservations[ri]!;
		if (one.state === "attached") {
			attached = one.conversation === conversation;
		} else if (one.state === "released" && one.conversation !== undefined) {
			// A duplicate attach of an already released attempt keeps it released (never revives its slot).
			attached = one.conversation === conversation;
		} else {
			const { reason: _reason, ...rest } = one;
			reservations[ri] = { ...rest, state: "attached", conversation, attachedAt: at };
			attached = true;
		}
	} else if (qi !== -1) {
		const intent = queue[qi]!;
		reservations.push({
			id,
			name: intent.name,
			caller: intent.by,
			state: "attached",
			at,
			leaseUntil: at,
			conversation,
			attachedAt: at,
			dispatchId,
		});
		attached = true;
	}
	if (qi !== -1 && queue[qi]!.state !== "attached") {
		queue[qi] = { ...queue[qi]!, state: "attached", updatedAt: at };
	}
	return { admissions: trimAdmissions({ reservations, queue }), result: { attached } };
}

/**
 * The spawn of attempt fence `dispatchId` of `id` failed: its reserved reservation is cancelled (its slot freed), an
 * attached one is released; its reserved intent becomes failed with `reason`. A call whose fence matches neither the
 * reservation nor the reserved intent (a stale attempt after requeue/re-promotion, or a late fail while the intent
 * waits for another attempt) changes nothing and answers `failed: false`.
 */
export function failReservation(
	state: Admissions,
	id: string,
	dispatchId: string,
	reason: string,
	now: number,
): { readonly admissions: Admissions; readonly result: FailResult } {
	const at = now as EpochMs;
	const why = clampReason(reason);
	let failed = false;
	const reservations = state.reservations.map((one) => {
		if (one.id !== id || one.dispatchId !== dispatchId || (one.state !== "reserved" && one.state !== "attached"))
			return one;
		failed = true;
		return {
			...one,
			state: one.state === "reserved" ? ("cancelled" as const) : ("released" as const),
			releasedAt: at,
			reason: why,
		};
	});
	const queue = state.queue.map((one) => {
		if (one.id !== id || one.dispatchId !== dispatchId || one.state !== "reserved") return one;
		failed = true;
		return { ...one, state: "failed" as const, updatedAt: at, reason: why };
	});
	return { admissions: trimAdmissions({ reservations, queue }), result: { failed } };
}

/**
 * Releases reservation `id` of attempt fence `dispatchId` (attached: released for `reason`; reserved: cancelled); its
 * reserved intent of the same fence fails. Another attempt's reservation (a different fence) is never touched.
 */
export function releaseReservation(
	state: Admissions,
	id: string,
	dispatchId: string,
	reason: string,
	now: number,
): { readonly admissions: Admissions; readonly result: ReleaseResult } {
	const at = now as EpochMs;
	const why = clampReason(reason);
	let released = false;
	const reservations = state.reservations.map((one) => {
		if (one.id !== id || one.dispatchId !== dispatchId || (one.state !== "reserved" && one.state !== "attached"))
			return one;
		released = true;
		return {
			...one,
			state: one.state === "attached" ? ("released" as const) : ("cancelled" as const),
			releasedAt: at,
			reason: why,
		};
	});
	const queue = state.queue.map((one) => {
		if (one.id !== id || one.dispatchId !== dispatchId || one.state !== "reserved") return one;
		return { ...one, state: "failed" as const, updatedAt: at, reason: why };
	});
	return { admissions: trimAdmissions({ reservations, queue }), result: { released } };
}

/**
 * Cancels intent `id` of attempt fence `dispatchId`: a waiting intent becomes cancelled; a reserved one is cancelled
 * together with its reserved reservation of the same fence; an attached, failed or cancelled one is left as it is
 * (never fakes a running thread as cancelled). A different fence (a stale attempt after requeue and re-promotion)
 * cancels nothing.
 */
export function cancelIntent(
	state: Admissions,
	id: string,
	dispatchId: string,
	reason: string | undefined,
	now: number,
): { readonly admissions: Admissions; readonly result: CancelResult } {
	const at = now as EpochMs;
	const found = state.queue.find((one) => one.id === id);
	if (found === undefined) return { admissions: state, result: { cancelled: false } };
	if (found.dispatchId !== dispatchId) return { admissions: state, result: { cancelled: false, state: found.state } };
	if (found.state === "attached" || found.state === "failed" || found.state === "cancelled")
		return { admissions: state, result: { cancelled: false, state: found.state } };
	const why = clampReason(reason?.trim() || "cancelled");
	const queue = state.queue.map((one) =>
		one.id === id ? { ...one, state: "cancelled" as const, updatedAt: at, reason: why } : one,
	);
	const reservations = state.reservations.map((one) =>
		one.id === id && one.dispatchId === dispatchId && one.state === "reserved"
			? { ...one, state: "cancelled" as const, releasedAt: at, reason: why }
			: one,
	);
	return {
		admissions: trimAdmissions({ reservations, queue }),
		result: { cancelled: true, state: "cancelled" },
	};
}

/**
 * Atomically claims intent `id`'s current reserved attempt for exactly one start dispatch: the attempt's fence
 * (`start:<id>:<generation>`, fresh for every admission or promotion) is returned and `claimedAt` is recorded on its
 * reservation. A concurrent or repeated call finds the claim ("already being started", never touching the winner's
 * reservation) or, when the intent is attached, answers `claimed: false`, state `attached` and the started thread's
 * conversation (from its reservation, which stays the receipt after the slot is released) so a repeated start stays
 * idempotent. Any other state, a mismatched fence, an expired lease or an unknown id answers `claimed: false` with a
 * reason. A losing call never releases the winner's slot.
 */
export function claimStart(
	state: Admissions,
	id: string,
	now: number,
): { readonly admissions: Admissions; readonly result: ClaimStartResult } {
	const intent = state.queue.find((one) => one.id === id);
	if (intent === undefined)
		return {
			admissions: state,
			result: {
				claimed: false,
				id,
				name: "",
				dispatchId: startDispatchId(id),
				reason: "no queued intent with that id",
			},
		};
	const base = { claimed: false, id, name: intent.name, dispatchId: intent.dispatchId };
	if (intent.state === "attached") {
		// The started receipt survives the slot being released (rest, archive, gone): any reservation of the intent
		// that carries a conversation answers it.
		const started = state.reservations.filter((one) => one.id === id && one.conversation !== undefined).at(-1);
		return {
			admissions: state,
			result: {
				...base,
				state: "attached",
				dispatchId: started?.dispatchId ?? intent.dispatchId,
				reason: "the intent was already started",
				...(started?.conversation === undefined ? {} : { conversation: started.conversation }),
			},
		};
	}
	if (intent.state !== "reserved")
		return {
			admissions: state,
			result: { ...base, state: intent.state, reason: `the intent is ${intent.state}, not reserved for a start` },
		};
	const reservation = state.reservations.find((one) => one.id === id && one.state === "reserved");
	if (reservation === undefined)
		return {
			admissions: state,
			result: { ...base, state: "reserved", reason: "the intent has no reserved slot" },
		};
	const fence = reservation.dispatchId ?? intent.dispatchId;
	if (fence !== intent.dispatchId)
		return {
			admissions: state,
			result: {
				...base,
				dispatchId: fence,
				state: "reserved",
				reason: "the reserved attempt changed; try again",
			},
		};
	if (reservation.leaseUntil <= now)
		return {
			admissions: state,
			result: {
				...base,
				dispatchId: fence,
				state: "reserved",
				reason: "the reserved slot expired; wait for the sweep to requeue it",
			},
		};
	if (reservation.claimedAt !== undefined)
		return {
			admissions: state,
			result: {
				...base,
				dispatchId: fence,
				state: "reserved",
				reason: `the intent is already being started (dispatch ${fence})`,
			},
		};
	const reservations = state.reservations.map((one) =>
		one.id === id && one.state === "reserved" && (one.dispatchId ?? fence) === fence
			? { ...one, dispatchId: fence, claimedAt: now as EpochMs, claimedBy: "start" }
			: one,
	);
	return {
		admissions: trimAdmissions({ reservations, queue: [...state.queue] }),
		result: { ...base, claimed: true, dispatchId: fence, state: "reserved", reason: "" },
	};
}
/**
 * Reconciles reservations against the session's `snapshot` with the passage of time:
 * - attached: busy threads keep their slot; an open thread that rested at least `timing.restMs` (since its last
 *   activity) releases it; with `snapshot.known`, an archived thread releases it after `timing.goneMs` and a conversation
 *   that is gone entirely after `timing.goneMs` from its attach;
 * - reserved: an open thread with the same name, active at or after the reservation was made and not attached elsewhere,
 *   is attached (recovery of a spawn that succeeded before its attach was recorded); otherwise once the lease is over the
 *   reservation is cancelled and its intent is requeued for another attempt (up to `timing.maxAttempts`, then failed);
 * - without `snapshot.known` nothing expires on time alone (only a recovered thread attaches).
 */
export function reconcile(
	state: Admissions,
	snapshot: AdmissionSnapshot,
	timing: AdmissionTiming,
	now: number,
): { readonly admissions: Admissions; readonly events: AdmissionEvent[] } {
	const at = now as EpochMs;
	const events: AdmissionEvent[] = [];
	const reservations = [...state.reservations];
	const queue = [...state.queue];
	const openBy = new Map(snapshot.open.map((row) => [row.conversation, row]));
	const archivedBy = new Map(snapshot.archived.map((row) => [row.conversation, row]));
	const busy = new Set(snapshot.busy);
	for (const row of snapshot.open) if (row.busy) busy.add(row.conversation);
	const attachedConversations = new Set<string>();
	for (const one of reservations)
		if (one.state === "attached" && one.conversation !== undefined) attachedConversations.add(one.conversation);
	const moveIntent = (
		id: string,
		patch: { readonly state: IntentState; readonly attempts?: number; readonly reason?: string },
	): void => {
		const qi = queue.findIndex((one) => one.id === id);
		if (qi === -1) return;
		const { reason: _old, ...rest } = queue[qi]!;
		queue[qi] = {
			...rest,
			...patch,
			...(patch.reason === undefined ? {} : { reason: patch.reason }),
			updatedAt: at,
		};
	};
	for (let i = 0; i < reservations.length; i++) {
		const one = reservations[i]!;
		if (one.state === "attached" && one.conversation !== undefined) {
			if (busy.has(one.conversation)) continue;
			const open = openBy.get(one.conversation);
			if (open !== undefined) {
				if (now - open.lastActivityAt >= timing.restMs) {
					const { reason: _old, ...rest } = one;
					reservations[i] = { ...rest, state: "released", releasedAt: at, reason: "the thread rested" };
					events.push({ kind: "released", id: one.id, name: one.name, reason: "rested", at });
				}
				continue;
			}
			if (!snapshot.known) continue;
			const archived = archivedBy.get(one.conversation);
			if (archived !== undefined) {
				if (now - archived.lastActivityAt >= timing.goneMs) {
					reservations[i] = {
						...one,
						state: "released",
						releasedAt: at,
						reason: "the thread was resolved (archived)",
					};
					events.push({ kind: "released", id: one.id, name: one.name, reason: "archived", at });
				}
				continue;
			}
			const since = one.attachedAt ?? one.at;
			if (now - since >= timing.goneMs) {
				reservations[i] = { ...one, state: "released", releasedAt: at, reason: "the thread is gone" };
				events.push({ kind: "released", id: one.id, name: one.name, reason: "gone", at });
			}
			continue;
		}
		if (one.state !== "reserved" || !snapshot.known) continue;
		// A row reporting no activity (0) counts as unknown, not as older: the name is unique among open subagents.
		const candidate = snapshot.open.find(
			(row) =>
				row.name === one.name &&
				(row.lastActivityAt === 0 || row.lastActivityAt >= one.at) &&
				!attachedConversations.has(row.conversation),
		);
		if (candidate !== undefined) {
			const { reason: _old, ...rest } = one;
			reservations[i] = {
				...rest,
				state: "attached",
				conversation: candidate.conversation as ConversationKey,
				attachedAt: at,
			};
			attachedConversations.add(candidate.conversation);
			moveIntent(one.id, { state: "attached" });
			events.push({
				kind: "attached",
				id: one.id,
				name: one.name,
				reason: clampReason(`recovered the started thread "${candidate.name}"`),
				at,
			});
			continue;
		}
		if (one.leaseUntil <= now) {
			const expiry = "the admission lease expired before the thread started";
			reservations[i] = { ...one, state: "cancelled", releasedAt: at, reason: expiry };
			const intent = queue.find((q) => q.id === one.id);
			if (intent !== undefined && intent.state === "reserved") {
				const attempts = intent.attempts + 1;
				if (attempts < timing.maxAttempts) {
					const reason = clampReason(`retrying: ${expiry}`);
					moveIntent(one.id, { state: "waiting", attempts, reason });
					events.push({ kind: "requeued", id: one.id, name: one.name, reason, at });
				} else {
					const reason = clampReason(`gave up after ${attempts} attempts: ${expiry}`);
					moveIntent(one.id, { state: "failed", attempts, reason });
					events.push({ kind: "failed", id: one.id, name: one.name, reason, at });
				}
			}
			events.push({ kind: "cancelled", id: one.id, name: one.name, reason: expiry, at });
		}
	}
	return { admissions: trimAdmissions({ reservations, queue }), events };
}

/**
 * Promotes waiting intents whose prerequisites are met while capacity allows, in deterministic order (effective
 * priority descending, then queued time, then id), up to `upTo` promotions: each gets a `reserved` reservation (lease
 * `timing.leaseMs`) and becomes `reserved`. Waiting intents whose prerequisite failed are marked failed. Waiting ones
 * still blocked keep their reason current.
 */
export function promote(
	state: Admissions,
	snapshot: AdmissionSnapshot,
	limits: AdmissionLimits,
	timing: AdmissionTiming,
	now: number,
	upTo = 20,
): { readonly admissions: Admissions; readonly promoted: AdmissionEvent[]; readonly failed: AdmissionEvent[] } {
	const at = now as EpochMs;
	const inventory = inventoryOf(snapshot);
	let admissions: Admissions = { reservations: [...state.reservations], queue: [...state.queue] };
	const promoted: AdmissionEvent[] = [];
	const failed: AdmissionEvent[] = [];
	const setQueue = (id: string, next: DispatchIntent): void => {
		admissions = { ...admissions, queue: admissions.queue.map((one) => (one.id === id ? next : one)) };
	};
	const order = admissions.queue
		.filter((one) => one.state === "waiting")
		.sort(
			(a, b) =>
				effectivePriority(b, now, timing) - effectivePriority(a, now, timing) ||
				a.queuedAt - b.queuedAt ||
				a.id.localeCompare(b.id),
		);
	for (const candidate of order) {
		if (promoted.length >= upTo) break;
		const one = admissions.queue.find((q) => q.id === candidate.id);
		if (one === undefined || one.state !== "waiting") continue;
		const dep = checkDependencies(admissions.queue, inventory.openNames, one.dependsOn, one.id);
		if (!dep.ok && "failed" in dep) {
			setQueue(one.id, { ...one, state: "failed", updatedAt: at, reason: dep.failed });
			failed.push({ kind: "failed", id: one.id, name: one.name, reason: dep.failed, at });
			continue;
		}
		if (!dep.ok) {
			const reason = clampReason(`waiting for "${dep.pending}" to start`);
			if (one.reason !== reason) setQueue(one.id, { ...one, updatedAt: at, reason });
			continue;
		}
		const problem = capacityProblem(limits, admissions, inventory);
		if (problem !== undefined) {
			if (one.reason !== problem) setQueue(one.id, { ...one, updatedAt: at, reason: problem });
			continue;
		}
		const { reason: _old, ...rest } = one;
		// Every promotion is a fresh attempt with its own fence; a stale attempt's attach/fail/release/cancel (carrying an
		// older dispatch id) can never touch it.
		const generation = one.generation + 1;
		const dispatchId = startDispatchId(one.id, generation);
		admissions = {
			reservations: [
				// One reservation per operation id: an earlier terminal attempt of this intent is replaced.
				...admissions.reservations.filter(
					(r) => r.id !== one.id || (r.state !== "released" && r.state !== "cancelled"),
				),
				{
					id: one.id,
					name: one.name,
					caller: one.by,
					state: "reserved",
					at,
					leaseUntil: (now + timing.leaseMs) as EpochMs,
					dispatchId,
				},
			],
			queue: admissions.queue.map((q) =>
				q.id === one.id
					? {
							...rest,
							state: "reserved" as const,
							updatedAt: at,
							reservationAt: at,
							generation,
							dispatchId,
						}
					: q,
			),
		};
		promoted.push({ kind: "reserved", id: one.id, name: one.name, reason: "", at });
	}
	return { admissions: trimAdmissions(admissions), promoted, failed };
}
