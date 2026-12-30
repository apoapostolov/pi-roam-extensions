// The project's local, metadata-only trace ledger: a bounded, versioned list of what the orchestrator decided and
// what happened to it (spawn routing, notice attempts, settled questions, invalidated verifications, refused stops,
// ended runs with their measured usage). Pure: the server's stored value, the worker's hooks and the tests share it.
//
// Privacy by construction, not by masking: an event holds only internal ids, bounded enums, counts, durations and
// timestamps (plus provider token/cost numbers when a response reported them). It has no field for prompt text, task
// text, file paths, tool arguments or results, headers, shell traces, error messages or secrets, and every string
// field is bounded and validated by `traceRef` so a caller cannot smuggle free text into one.
//
// Retention is bounded in two directions: at most `TRACE_EVENT_MAX` events (the oldest go first) and events older
// than `TRACE_TTL_MS` are dropped when the next event is recorded (an idle project's last events stay until one is
// recorded or the project is deleted). Each drop increments a counter in `TraceLedger.drops`; nothing is dropped
// silently. Usage and charge that a response did not report stay explicit (`usage.known: false`, `costBasis:
// "unknown"`), never zero and never invented.

import {
	arr,
	bool,
	type EpochMs,
	int,
	lit,
	obj,
	oneOf,
	opt,
	type Static,
	str,
	ThingId,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";

/** The trace event schema's version, carried on the ledger and every event (`v`). */
export const TRACE_SCHEMA_VERSION = 1;

/** The role complexity levels a spawn_routed event records (the contract's `Complexity`). */
const TraceComplexity = oneOf("minimal", "standard", "high");
type TraceComplexity = Static<typeof TraceComplexity>;

/** The most events a project keeps in its ledger, newest by time and id; older ones are dropped and counted. */
export const TRACE_EVENT_MAX = 400;

/** How long an event is kept: seven days from its `at`, pruned when the next event is recorded. */
export const TRACE_TTL_MS = 7 * 24 * 60 * 60 * 1_000;

/** The longest id, task, run or cause reference: bounded; stored references are canonical safe ids or hashes. */
export const TRACE_REF_MAX = 200;

/** The largest notice attempt number: far past any real retry count so an attempt key never reuses another. */
export const TRACE_ATTEMPT_MAX = 1_000_000_000;

/** The largest token count or cost a numeric metric may hold (clamped; a larger number is not trusted). */
export const TRACE_METRIC_MAX = 1_000_000_000_000;

/** The bytes of a JSON event are bounded by its closed schema; this is only a sanity ceiling for a stored ledger. */
export const TRACE_DROPS_MAX = 1_000_000_000;

/**
 * A stored reference must be a canonical safe internal id: an opaque hash (`h:` + 16 hex digits), a short numeric
 * id (up to 20 digits, as conversations and task ids are) or a lowercase UUID. Raw words, paths, URLs, tokens and
 * secret-shaped strings are never canonical: builders map arbitrary caller strings through `traceRef`, which hashes
 * them, and `traceEventProblem` rejects anything else before storage.
 */
const HASH_REF = /^h:[0-9a-f]{16}$/;
const NUMERIC_REF = /^[0-9]{1,20}$/;
const UUID_REF = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CONVERSATION_REF = /^[1-9][0-9]{0,19}$/;

/** The schema pattern of a canonical stored reference (hash, short numeric id or UUID). */
export const TRACE_REF_PATTERN =
	"^(?:h:[0-9a-f]{16}|[0-9]{1,20}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$";

/**
 * A reference field as the method schema accepts it: bounded text, never stored raw. The server's `recordTrace` and
 * `canonicalTraceEvent` hash any caller string that is not already a canonical safe reference before storage, and
 * `traceEventProblem` refuses a non-canonical reference; so paths, URLs, text and secret-shaped values never enter
 * the ledger.
 */
export const TraceRef = str({ min: 1, max: TRACE_REF_MAX });

/** What happened. One event is one bounded kind; fields not meaningful for it stay absent. */
export const TraceKind = oneOf(
	"spawn_requested",
	"spawn_routed",
	"spawn_settled",
	"run_settled",
	"notice",
	"question_settled",
	"verify_invalidated",
	"stop_refused",
);
export type TraceKind = Static<typeof TraceKind>;

/** Every bounded outcome any kind may carry; each kind uses only its own subset (see `traceEventProblem`). */
export const TraceOutcome = oneOf(
	"requested",
	"routed",
	"refused",
	"none",
	"started",
	"queued",
	"blocked",
	"failed",
	"answered",
	"unanswered",
	"sent",
	"transient_failure",
	"permanent_failure",
	"dead",
	"settled",
	"stale",
	"waiting",
);
export type TraceOutcome = Static<typeof TraceOutcome>;

/** How a spawn's model was decided: an explicit choice, the classifier, the default role, a cheaper model, or inherit. */
export const TraceRoute = oneOf("explicit", "classifier", "default", "cheap", "inherit");
export type TraceRoute = Static<typeof TraceRoute>;

/**
 * Why a route needed a fallback (or why a routing attempt was refused): bounded categories. `none` when the primary
 * choice was used as asked.
 */
export const TraceFallback = oneOf(
	"none",
	"unknown_role",
	"model_object_refused",
	"role_primary_unoffered",
	"classifier_unavailable",
	"classifier_unconfigured",
	"classifier_error",
	"classifier_timeout",
	"classifier_uncertain",
	"classifier_other",
	"classifier_unknown_role",
	"classifier_role_unoffered",
	"default_unoffered",
	"default_refused",
	"cheap_none",
);
export type TraceFallback = Static<typeof TraceFallback>;

/** Why a run ended without an answer: Durable's bounded `RunFailureReason` values. */
export const TraceRunReason = oneOf(
	"model_error",
	"no_model",
	"aborted",
	"reset",
	"faulted",
	"orphaned",
	"interrupted",
	"restart_limit",
	"nothing_to_answer",
	"turn_limit",
);
export type TraceRunReason = Static<typeof TraceRunReason>;

/** What a notice event is about: the notice kinds Project Orchestrator sends (mirrors `NoticeKind`, kept here to avoid a cycle). */
export const TraceNoticeKind = oneOf("report", "nudge", "room", "question", "verify", "review");
export type TraceNoticeKind = Static<typeof TraceNoticeKind>;

/** Where a cost number came from: billed by the provider, estimated from the catalog, or unknown. */
export const TraceCostBasis = oneOf("billed", "estimated", "unknown");
export type TraceCostBasis = Static<typeof TraceCostBasis>;

/**
 * Usage of a run as the provider reported it. `known: false` means the run ended without a measured response (for
 * example a crash or a failure before any response): no token or cost number is present and none is inferred.
 * `costBasis: "unknown"` means tokens were measured but no cost was reported; `costMicros` is then absent.
 */
export const TraceUsage = obj({
	known: bool(),
	input: opt(int({ min: 0, max: TRACE_METRIC_MAX })),
	output: opt(int({ min: 0, max: TRACE_METRIC_MAX })),
	cacheRead: opt(int({ min: 0, max: TRACE_METRIC_MAX })),
	cacheWrite: opt(int({ min: 0, max: TRACE_METRIC_MAX })),
	reasoning: opt(int({ min: 0, max: TRACE_METRIC_MAX })),
	total: opt(int({ min: 0, max: TRACE_METRIC_MAX })),
	costBasis: TraceCostBasis,
	/** Cost in millionths of the provider's currency (USD), rounded; absent when the cost is unknown. */
	costMicros: opt(int({ min: 0, max: TRACE_METRIC_MAX })),
});
export type TraceUsage = Static<typeof TraceUsage>;

/** The usage of a run nobody measured: explicit unknown, with no numbers to mistake for zero. */
export const UNKNOWN_USAGE: TraceUsage = { known: false, costBasis: "unknown" };

/**
 * One trace event as version 7 of the project kind carried it, frozen for its contract fingerprint: the same as
 * `TraceEvent` below without the complexity level fields.
 */
export const TraceEventLegacy = obj({
	v: lit(TRACE_SCHEMA_VERSION),
	id: TraceRef,
	at: int<EpochMs>({ min: 0 }),
	kind: TraceKind,
	project: opt(ThingId),
	conversation: opt(ConversationKey),
	subject: opt(ConversationKey),
	task: opt(TraceRef),
	run: opt(TraceRef),
	attempt: opt(int({ min: 0, max: TRACE_ATTEMPT_MAX })),
	cause: opt(TraceRef),
	outcome: opt(TraceOutcome),
	route: opt(TraceRoute),
	backupIndex: opt(int({ min: 0, max: 5 })),
	fallback: opt(TraceFallback),
	reason: opt(TraceRunReason),
	notice: opt(TraceNoticeKind),
	/** How many provider responses a run had, when known (a run's usage is their sum). */
	responses: opt(int({ min: 0, max: 10_000 })),
	durationMs: opt(int({ min: 0, max: 86_400_000 })),
	usage: opt(TraceUsage),
});
export type TraceEventLegacy = Static<typeof TraceEventLegacy>;

/**
 * One trace event. `id` is stable for the thing it records (a call id, a run's task id, a notice attempt) so
 * recording it again is an idempotent upsert. `conversation` is the primary conversation the event concerns (the one
 * that acted, or the thread it is about); `subject` is the other side when two conversations meet (a spawned thread, a
 * verified thread). `cause` links to the id of the event or operation that caused this one. On a `spawn_routed`
 * event, `requestedLevel` and `resolvedLevel` name the role complexity asked for and the one that ran, and
 * `levelFallback` says the same family answered on another level.
 */
export const TraceEvent = obj({
	v: lit(TRACE_SCHEMA_VERSION),
	id: TraceRef,
	at: int<EpochMs>({ min: 0 }),
	kind: TraceKind,
	project: opt(ThingId),
	conversation: opt(ConversationKey),
	subject: opt(ConversationKey),
	task: opt(TraceRef),
	run: opt(TraceRef),
	attempt: opt(int({ min: 0, max: TRACE_ATTEMPT_MAX })),
	cause: opt(TraceRef),
	outcome: opt(TraceOutcome),
	route: opt(TraceRoute),
	backupIndex: opt(int({ min: 0, max: 5 })),
	fallback: opt(TraceFallback),
	requestedLevel: opt(TraceComplexity),
	resolvedLevel: opt(TraceComplexity),
	levelFallback: opt(bool()),
	reason: opt(TraceRunReason),
	notice: opt(TraceNoticeKind),
	/** How many provider responses a run had, when known (a run's usage is their sum). */
	responses: opt(int({ min: 0, max: 10_000 })),
	durationMs: opt(int({ min: 0, max: 86_400_000 })),
	usage: opt(TraceUsage),
});
export type TraceEvent = Static<typeof TraceEvent>;

/** How many events were dropped, by cause: past the time-to-live, past the cap, or rejected as malformed. */
export const TraceDrops = obj({
	expired: int({ min: 0, max: TRACE_DROPS_MAX }),
	capped: int({ min: 0, max: TRACE_DROPS_MAX }),
	rejected: int({ min: 0, max: TRACE_DROPS_MAX }),
});
export type TraceDrops = Static<typeof TraceDrops>;

/** A project's whole local trace ledger as version 7 of the project kind carried it, frozen for its fingerprint. */
export const TraceLedgerLegacy = obj({
	v: lit(TRACE_SCHEMA_VERSION),
	events: arr(TraceEventLegacy, { max: TRACE_EVENT_MAX }),
	drops: TraceDrops,
});
export type TraceLedgerLegacy = Static<typeof TraceLedgerLegacy>;

/** A project's whole local trace ledger: bounded events, its schema version and the drop counters. */
export const TraceLedger = obj({
	v: lit(TRACE_SCHEMA_VERSION),
	events: arr(TraceEvent, { max: TRACE_EVENT_MAX }),
	drops: TraceDrops,
});
export type TraceLedger = Static<typeof TraceLedger>;

/** A project's empty trace ledger. */
export const EMPTY_TRACE: TraceLedger = {
	v: TRACE_SCHEMA_VERSION,
	events: [],
	drops: { expired: 0, capped: 0, rejected: 0 },
};

/** What recording one event did to the ledger. */
export type TraceUpsert = {
	readonly ledger: TraceLedger;
	readonly recorded: boolean;
	readonly dropped: "expired" | "rejected" | undefined;
};

/**
 * The canonical safe reference for an internal or caller-provided string: a canonical safe id/hash is kept as is;
 * anything else (paths, URLs, raw words, secret-shaped strings, control characters, ...) becomes an opaque
 * `h:<16 hex>` hash of the whole text. Never returns raw text that is not already a canonical safe reference.
 * Deterministic and browser-safe.
 */
export function traceRef(text: string, max = TRACE_REF_MAX): string {
	if (isCanonicalRef(text) && text.length <= max) return text;
	const hash = `h:${hash16(text)}`;
	return hash.length <= max ? hash : hash.slice(0, Math.max(1, max));
}

/** A 64-bit-ish non-cryptographic hash as 16 hex digits (two independently seeded 32-bit FNV-1a lanes). */
function hash16(text: string): string {
	return `${fnv1a(text, 0x811c9dc5).toString(16).padStart(8, "0")}${fnv1a(text, 0x9e3779b1).toString(16).padStart(8, "0")}`;
}

/** One 32-bit FNV-1a lane, seeded, as an unsigned integer. */
function fnv1a(text: string, seed: number): number {
	let hash = seed >>> 0;
	for (let at = 0; at < text.length; at++) {
		hash ^= text.charCodeAt(at);
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	return hash >>> 0;
}

/** Whether `text` is a canonical stored reference: opaque hash, short numeric id or lowercase UUID. */
export function isCanonicalRef(text: string): boolean {
	return (
		text.length > 0 &&
		text.length <= TRACE_REF_MAX &&
		(HASH_REF.test(text) || NUMERIC_REF.test(text) || UUID_REF.test(text))
	);
}

/** A canonical copy of `event`: every reference field is mapped through `traceRef`, so no caller string is stored raw. */
export function canonicalTraceEvent(event: TraceEvent): TraceEvent {
	return {
		...event,
		id: traceRef(event.id),
		...(event.task === undefined ? {} : { task: traceRef(event.task) }),
		...(event.run === undefined ? {} : { run: traceRef(event.run) }),
		...(event.cause === undefined ? {} : { cause: traceRef(event.cause) }),
	};
}

/** A finite non-negative number from an unknown value, or undefined (never NaN/Infinity, never negative). */
function metric(value: unknown, max = TRACE_METRIC_MAX): number | undefined {
	if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
	return Math.min(Math.round(value), max);
}

/**
 * The trace usage of one provider message's `usage` object. Missing or malformed token fields make the whole usage
 * unknown (no partial guess, no zero invented); a zero-filled usage on an `error` or `aborted` response is a provider
 * default, not a measurement, and stays unknown; a missing or malformed cost leaves tokens measured with `costBasis:
 * "unknown"`. A cost is `billed` only when the provider reported it (`totalFromProvider: true`), else `estimated`.
 */
export function usageOf(value: unknown, options: { readonly stopReason?: string } = {}): TraceUsage {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return { ...UNKNOWN_USAGE };
	const usage = value as { readonly [key: string]: unknown };
	const input = metric(usage.input);
	const output = metric(usage.output);
	const cacheRead = metric(usage.cacheRead);
	const cacheWrite = metric(usage.cacheWrite);
	const total = metric(usage.totalTokens);
	if (
		input === undefined ||
		output === undefined ||
		cacheRead === undefined ||
		cacheWrite === undefined ||
		total === undefined
	)
		return { ...UNKNOWN_USAGE };
	// A provider error or abort without usage often carries an all-zero default; it is not a measured zero.
	const zeroFilledError =
		(options.stopReason === "error" || options.stopReason === "aborted") &&
		input === 0 &&
		output === 0 &&
		cacheRead === 0 &&
		cacheWrite === 0 &&
		total === 0;
	if (zeroFilledError) return { ...UNKNOWN_USAGE };
	const reasoning = metric(usage.reasoning);
	const cost =
		typeof usage.cost === "object" && usage.cost !== null && !Array.isArray(usage.cost)
			? (usage.cost as { readonly [key: string]: unknown })
			: undefined;
	const totalCost = cost === undefined ? undefined : (cost.total as number | undefined);
	const costMicros =
		typeof totalCost === "number" && Number.isFinite(totalCost) && totalCost >= 0
			? Math.min(Math.round(totalCost * 1_000_000), TRACE_METRIC_MAX)
			: undefined;
	return {
		known: true,
		input,
		output,
		cacheRead,
		cacheWrite,
		...(reasoning === undefined ? {} : { reasoning }),
		total,
		costBasis: costMicros === undefined ? "unknown" : cost?.totalFromProvider === true ? "billed" : "estimated",
		...(costMicros === undefined ? {} : { costMicros }),
	};
}

/**
 * `left` and `right` summed as one run's usage: known when both are known, unknown when either is unknown (a
 * partially measured run is not reported as if it were complete, and its known half is not reported as the total).
 * The cost basis is `billed` when both costs are billed, `estimated` when any known cost is estimated, else `unknown`.
 */
export function sumUsage(left: TraceUsage, right: TraceUsage): TraceUsage {
	if (!left.known || !right.known) return { ...UNKNOWN_USAGE };
	const add = (a: number | undefined, b: number | undefined): number | undefined =>
		a === undefined || b === undefined ? undefined : Math.min(a + b, TRACE_METRIC_MAX);
	const costMicros = add(left.costMicros, right.costMicros);
	const bothBilled = left.costBasis === "billed" && right.costBasis === "billed";
	const anyEstimated = left.costBasis === "estimated" || right.costBasis === "estimated";
	const costBasis: TraceUsage["costBasis"] =
		costMicros === undefined ? "unknown" : bothBilled ? "billed" : anyEstimated ? "estimated" : "unknown";
	const reasoning = add(left.reasoning, right.reasoning);
	return {
		known: true,
		input: add(left.input, right.input),
		output: add(left.output, right.output),
		cacheRead: add(left.cacheRead, right.cacheRead),
		cacheWrite: add(left.cacheWrite, right.cacheWrite),
		...(reasoning === undefined ? {} : { reasoning }),
		total: add(left.total, right.total),
		costBasis,
		...(costMicros === undefined ? {} : { costMicros }),
	};
}

/** One generation attempt's measured responses (tracked per attempt so retries never blend silently). */
export type UsageAttempt = {
	readonly usage: TraceUsage;
	readonly responses: number;
};

/**
 * Aggregates per-attempt usage for one run only when it is complete: every attempt is known and the number of
 * measured responses equals the number of responses the run's committed history says it had (`responsesInRun`,
 * `undefined` when the run history could not be read). A resumed run whose earlier attempts were not observed, a
 * partial run, or a run with more responses than were measured stays explicit unknown (never a fabricated complete
 * total); `responses` is the count actually measured.
 */
export function aggregateRunUsage(
	attempts: readonly UsageAttempt[],
	responsesInRun: number | undefined,
): { readonly usage: TraceUsage; readonly responses: number } {
	const responses = attempts.reduce((total, attempt) => total + Math.max(0, attempt.responses), 0);
	if (attempts.length === 0 || responsesInRun === undefined || responsesInRun !== responses)
		return { usage: { ...UNKNOWN_USAGE }, responses };
	let usage: TraceUsage = attempts[0]!.usage;
	for (let at = 1; at < attempts.length; at++) usage = sumUsage(usage, attempts[at]!.usage);
	return { usage, responses };
}

/** Whether a usage object is internally consistent: known usage carries numbers; unknown carries none. */
export function usageProblem(usage: TraceUsage): string | undefined {
	if (!usage.known) {
		if (
			usage.input !== undefined ||
			usage.output !== undefined ||
			usage.cacheRead !== undefined ||
			usage.cacheWrite !== undefined ||
			usage.total !== undefined ||
			usage.costMicros !== undefined
		)
			return "an unknown usage must not carry numbers";
		if (usage.costBasis !== "unknown") return "an unknown usage must have costBasis unknown";
		return undefined;
	}
	if (
		usage.input === undefined ||
		usage.output === undefined ||
		usage.cacheRead === undefined ||
		usage.cacheWrite === undefined ||
		usage.total === undefined
	)
		return "a known usage needs input, output, cacheRead, cacheWrite and total tokens";
	if ((usage.costBasis === "unknown") !== (usage.costMicros === undefined))
		return "costMicros and costBasis unknown must agree";
	return undefined;
}

/** The bounded outcome each event kind may carry (undefined: the kind accepts any outcome enum value). */
const OUTCOMES_BY_KIND: Readonly<Record<TraceKind, readonly TraceOutcome[]>> = {
	spawn_requested: ["requested"],
	spawn_routed: ["routed", "refused", "none"],
	spawn_settled: ["started", "queued", "blocked", "failed"],
	run_settled: ["answered", "unanswered"],
	notice: ["sent", "transient_failure", "permanent_failure", "dead"],
	question_settled: ["settled"],
	verify_invalidated: ["stale"],
	stop_refused: ["none", "stale", "failed", "waiting"],
};

/**
 * Why `event` is not a valid metadata-only trace event, or undefined when it is. The Chord schema already bounds
 * every field; this checks the combinations the schema cannot state (a kind's allowed outcomes, routing fields only
 * on routed events, usage consistency) so a malformed event is rejected (and counted) rather than stored.
 */
export function traceEventProblem(event: TraceEvent): string | undefined {
	if (event.v !== TRACE_SCHEMA_VERSION) return `unsupported trace schema version ${String(event.v)}`;
	if (!validRef(event.id)) return "the event id is not a canonical safe reference";
	for (const field of ["task", "run", "cause"] as const) {
		const value = event[field];
		if (value !== undefined && !validRef(value)) return `the event ${field} is not a canonical safe reference`;
	}
	for (const field of ["conversation", "subject"] as const) {
		const value = event[field];
		if (value !== undefined && !CONVERSATION_REF.test(value)) return `the event ${field} is not a conversation key`;
	}
	if (event.outcome === undefined) return `a ${event.kind} event needs an outcome`;
	const allowed = OUTCOMES_BY_KIND[event.kind];
	if (!allowed.includes(event.outcome)) return `a ${event.kind} event cannot have outcome ${event.outcome}`;
	if (
		event.kind !== "spawn_routed" &&
		(event.route !== undefined ||
			event.backupIndex !== undefined ||
			event.fallback !== undefined ||
			event.requestedLevel !== undefined ||
			event.resolvedLevel !== undefined ||
			event.levelFallback !== undefined)
	)
		return "routing fields belong only on a spawn_routed event";
	if (event.kind === "spawn_routed" && event.route === undefined) return "a spawn_routed event needs a route";
	if (event.kind !== "notice" && event.notice !== undefined) return "a notice kind belongs only on a notice event";
	if (event.kind === "notice" && event.notice === undefined) return "a notice event needs its notice kind";
	if (event.kind !== "run_settled" && event.usage !== undefined) return "usage belongs only on a run_settled event";
	if (event.usage !== undefined) {
		const problem = usageProblem(event.usage);
		if (problem !== undefined) return problem;
	}
	if (event.kind === "run_settled" && event.usage === undefined)
		return "a run_settled event states its usage explicitly (known or unknown)";
	if (event.reason !== undefined && event.kind !== "run_settled")
		return "a run reason belongs only on a run_settled event";
	if (event.attempt !== undefined && event.kind !== "notice")
		return "an attempt number belongs only on a notice event";
	if (event.kind === "notice" && event.attempt === undefined) return "a notice event needs its attempt number";
	if (event.backupIndex !== undefined && event.backupIndex < 0) return "a backup index cannot be negative";
	return undefined;
}

/** Whether `text` is a bounded canonical reference: an opaque hash, a short numeric id or a lowercase UUID. */
export function validRef(text: string): boolean {
	return isCanonicalRef(text);
}

/** `ledger` with one rejected (malformed) event counted, its events and timestamps unchanged. */
export function rejectTraceEvent(ledger: TraceLedger): TraceLedger {
	return { ...ledger, drops: { ...ledger.drops, rejected: Math.min(ledger.drops.rejected + 1, TRACE_DROPS_MAX) } };
}

/** The order two events keep: by time, then by id, so a pruned ledger is deterministic. */
function before(a: TraceEvent, b: TraceEvent): boolean {
	return a.at < b.at || (a.at === b.at && a.id.localeCompare(b.id) < 0);
}

/**
 * Records `event` in `ledger` at time `now` (milliseconds):
 * - events past `ttlMs` (default `TRACE_TTL_MS`) are dropped first and counted as `expired`;
 * - a malformed event (see `traceEventProblem`) is not stored and counts as `rejected`;
 * - an event with an id already present replaces it in place (idempotent upsert: one event per stable id);
 * - an event already past the ttl when recorded is dropped and counted as `expired`;
 * - past `maxEvents` (default `TRACE_EVENT_MAX`) the oldest are dropped and counted as `capped`.
 * Pure: the input ledger is not changed. `recorded` says the event is in the returned ledger.
 */
export function recordTraceEvent(
	ledger: TraceLedger,
	event: TraceEvent,
	now: number,
	options: { readonly maxEvents?: number; readonly ttlMs?: number } = {},
): TraceUpsert {
	const maxEvents = options.maxEvents ?? TRACE_EVENT_MAX;
	const ttlMs = options.ttlMs ?? TRACE_TTL_MS;
	const drops = { ...ledger.drops };
	if (traceEventProblem(event) !== undefined) {
		return { ledger: rejectTraceEvent(ledger), recorded: false, dropped: "rejected" };
	}
	const kept: TraceEvent[] = [];
	for (const one of ledger.events) {
		if (now - one.at >= ttlMs) drops.expired = Math.min(drops.expired + 1, TRACE_DROPS_MAX);
		else if (one.id !== event.id) kept.push(one);
	}
	if (now - event.at >= ttlMs) {
		drops.expired = Math.min(drops.expired + 1, TRACE_DROPS_MAX);
		return { ledger: { ...ledger, events: kept, drops }, recorded: false, dropped: "expired" };
	}
	kept.push(event);
	kept.sort((a, b) => (before(a, b) ? -1 : before(b, a) ? 1 : 0));
	let overflow = kept.length - maxEvents;
	while (overflow > 0 && kept.length > 0) {
		kept.shift();
		drops.capped = Math.min(drops.capped + 1, TRACE_DROPS_MAX);
		overflow--;
	}
	return { ledger: { v: TRACE_SCHEMA_VERSION, events: kept, drops }, recorded: true, dropped: undefined };
}

/** The events of `kind` in `ledger`, in ledger order. */
export function traceEventsOf<K extends TraceKind>(ledger: TraceLedger, kind: K): TraceEvent[] {
	return ledger.events.filter((one) => one.kind === kind);
}

/** A read-only summary of a ledger for diagnostics (never raw events' extra fields, never text). */
export type TraceSummary = {
	readonly v: number;
	readonly total: number;
	readonly newestAt?: number;
	readonly byKind: Readonly<Record<string, number>>;
	readonly byOutcome: Readonly<Record<string, number>>;
	readonly byRoute: Readonly<Record<string, number>>;
	readonly byFallback: Readonly<Record<string, number>>;
	readonly spawns: {
		readonly requested: number;
		readonly routed: number;
		readonly started: number;
		readonly queued: number;
		readonly blocked: number;
		readonly failed: number;
		readonly refused: number;
	};
	readonly notices: {
		readonly attempts: number;
		readonly sent: number;
		readonly transientFailures: number;
		readonly permanentFailures: number;
		readonly dead: number;
	};
	readonly questionsSettled: number;
	readonly verifyInvalidated: number;
	readonly stopRefusals: Readonly<Record<string, number>>;
	/** Usage summed over runs that reported it; `unknown` counts runs that did not (their numbers are never zero-filled). */
	readonly usage: {
		readonly known: number;
		readonly unknown: number;
		readonly responses: number;
		readonly input: number;
		readonly output: number;
		readonly cacheRead: number;
		readonly cacheWrite: number;
		readonly total: number;
		/** Known-usage runs whose cost was measured (billed or estimated); zero with none: no cost is presented as measured. */
		readonly costMeasured: number;
		/** Known-usage runs whose tokens were measured but whose cost was not reported. */
		readonly costUnknown: number;
		readonly costBilled: number;
		readonly costEstimated: number;
		/** Sum of measured costs; absent when no run measured a cost (never a zero standing in for "none measured"). */
		readonly costMicros?: number;
		readonly costBilledMicros?: number;
		readonly costEstimatedMicros?: number;
	};
	readonly drops: TraceDrops;
};

/** Counts `list` by `keyOf`, omitting undefined keys. */
function countBy<T>(list: readonly T[], keyOf: (one: T) => string | undefined): Record<string, number> {
	const out: Record<string, number> = {};
	for (const one of list) {
		const key = keyOf(one);
		if (key === undefined) continue;
		out[key] = (out[key] ?? 0) + 1;
	}
	return out;
}

/**
 * Summarises `ledger` (optionally naming the project) for diagnostics: counts by kind, outcome, route, fallback and
 * stop refusal, spawn and notice counts, and the measured usage with its unknown count kept apart. Computed from
 * the stored events only; nothing here reveals more than the ledger already holds.
 */
export function summarizeTrace(ledger: TraceLedger): TraceSummary {
	const events = ledger.events;
	const spawnSettled = events.filter((one) => one.kind === "spawn_settled");
	const notices = events.filter((one) => one.kind === "notice");
	const runs = events.filter((one) => one.kind === "run_settled");
	const usage = {
		known: 0,
		unknown: 0,
		responses: 0,
		input: 0,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
		total: 0,
		costMeasured: 0,
		costUnknown: 0,
		costBilled: 0,
		costEstimated: 0,
		costMicros: 0,
		costBilledMicros: 0,
		costEstimatedMicros: 0,
	};
	for (const run of runs) {
		if (run.responses !== undefined) usage.responses += run.responses;
		const measured = run.usage;
		if (measured === undefined || !measured.known) {
			usage.unknown++;
			continue;
		}
		usage.known++;
		usage.input += measured.input ?? 0;
		usage.output += measured.output ?? 0;
		usage.cacheRead += measured.cacheRead ?? 0;
		usage.cacheWrite += measured.cacheWrite ?? 0;
		usage.total += measured.total ?? 0;
		if (measured.costMicros !== undefined) {
			usage.costMeasured++;
			usage.costMicros += measured.costMicros;
			if (measured.costBasis === "billed") {
				usage.costBilled++;
				usage.costBilledMicros += measured.costMicros;
			} else {
				usage.costEstimated++;
				usage.costEstimatedMicros += measured.costMicros;
			}
		} else {
			usage.costUnknown++;
		}
	}
	const newest = events.reduce<number | undefined>(
		(last, one) => (last === undefined || one.at > last ? one.at : last),
		undefined,
	);
	const { costMicros, costBilledMicros, costEstimatedMicros, ...counters } = usage;
	const usageSummary = {
		...counters,
		...(usage.costMeasured === 0 ? {} : { costMicros }),
		...(usage.costBilled === 0 ? {} : { costBilledMicros }),
		...(usage.costEstimated === 0 ? {} : { costEstimatedMicros }),
	};
	return {
		v: ledger.v,
		total: events.length,
		...(newest === undefined ? {} : { newestAt: newest }),
		byKind: countBy(events, (one) => one.kind),
		byOutcome: countBy(events, (one) => one.outcome),
		byRoute: countBy(events, (one) => one.route),
		byFallback: countBy(events, (one) => one.fallback),
		spawns: {
			requested: events.filter((one) => one.kind === "spawn_requested").length,
			routed: events.filter((one) => one.kind === "spawn_routed").length,
			started: spawnSettled.filter((one) => one.outcome === "started").length,
			queued: spawnSettled.filter((one) => one.outcome === "queued").length,
			blocked: spawnSettled.filter((one) => one.outcome === "blocked").length,
			failed: spawnSettled.filter((one) => one.outcome === "failed").length,
			refused: events.filter((one) => one.kind === "spawn_routed" && one.outcome === "refused").length,
		},
		notices: {
			attempts: notices.length,
			sent: notices.filter((one) => one.outcome === "sent").length,
			transientFailures: notices.filter((one) => one.outcome === "transient_failure").length,
			permanentFailures: notices.filter((one) => one.outcome === "permanent_failure").length,
			dead: notices.filter((one) => one.outcome === "dead").length,
		},
		questionsSettled: events.filter((one) => one.kind === "question_settled").length,
		verifyInvalidated: events.filter((one) => one.kind === "verify_invalidated").length,
		stopRefusals: countBy(
			events.filter((one) => one.kind === "stop_refused"),
			(one) => one.outcome,
		),
		usage: usageSummary,
		drops: ledger.drops,
	};
}

/** A spawn's route event: its id, kind and routing fields, at `at`. */
export function spawnRoutedEvent(args: {
	readonly callId: string;
	readonly conversation: ConversationKey;
	readonly at: number;
	readonly route: TraceRoute;
	readonly outcome: "routed" | "refused" | "none";
	readonly backupIndex?: number;
	readonly fallback: TraceFallback;
	readonly requestedLevel?: TraceComplexity;
	readonly resolvedLevel?: TraceComplexity;
	readonly levelFallback?: boolean;
}): TraceEvent {
	const call = traceRef(args.callId);
	return {
		v: TRACE_SCHEMA_VERSION,
		id: traceRef(`spawn_routed:${args.callId}`),
		at: args.at as EpochMs,
		kind: "spawn_routed",
		conversation: args.conversation,
		task: call,
		outcome: args.outcome,
		route: args.route,
		fallback: args.fallback,
		...(args.backupIndex === undefined
			? {}
			: { backupIndex: Math.max(0, Math.min(5, Math.round(args.backupIndex))) }),
		...(args.requestedLevel === undefined ? {} : { requestedLevel: args.requestedLevel }),
		...(args.resolvedLevel === undefined ? {} : { resolvedLevel: args.resolvedLevel }),
		...(args.levelFallback === true ? { levelFallback: true } : {}),
		cause: traceRef(`spawn_requested:${args.callId}`),
	};
}

/**
 * A notice delivery attempt event: its stable id per row (or notice) and attempt, at `at`. The caller-provided notice
 * id is never stored raw: `task` is its canonical reference (a hash when it is not a canonical safe id).
 */
export function noticeAttemptEvent(args: {
	readonly noticeId: string;
	readonly notice: TraceNoticeKind;
	readonly attempt: number;
	readonly outcome: "sent" | "transient_failure" | "permanent_failure" | "dead";
	readonly at: number;
	readonly conversation?: ConversationKey;
}): TraceEvent {
	const task = noticeTaskRef(args.noticeId);
	const attempt = Math.max(0, Math.min(TRACE_ATTEMPT_MAX, Math.round(args.attempt)));
	return {
		v: TRACE_SCHEMA_VERSION,
		id: noticeEventId(task, attempt),
		at: args.at as EpochMs,
		kind: "notice",
		notice: args.notice,
		...(args.conversation === undefined ? {} : { conversation: args.conversation }),
		task,
		attempt,
		outcome: args.outcome,
	};
}

/** The canonical task reference of notice/outbox id `noticeId` (never the raw caller string). */
export function noticeTaskRef(noticeId: string): string {
	return traceRef(noticeId);
}

/** The stable event id of notice `task`'s `attempt`: one event per notice and attempt, never an overwrite of another. */
export function noticeEventId(task: string, attempt: number): string {
	return traceRef(`notice:${task}:${Math.round(attempt)}`);
}

/**
 * The next 1-based attempt number for a notice's canonical `task` reference in `ledger`: one past the highest attempt
 * already recorded for that notice (1 when none). Pure: the server allocates every attempt inside one serialized
 * ledger update from this, so concurrent or delayed senders never select the same attempt.
 */
export function nextNoticeAttemptForTask(ledger: TraceLedger, task: string): number {
	let max = 0;
	for (const event of ledger.events) {
		if (event.kind !== "notice" || event.task !== task) continue;
		max = Math.max(max, event.attempt ?? 0);
	}
	return Math.min(TRACE_ATTEMPT_MAX, max + 1);
}

/** The next 1-based attempt number for notice id `noticeId` in `ledger` (see `nextNoticeAttemptForTask`). */
export function nextNoticeAttempt(ledger: TraceLedger, noticeId: string): number {
	return nextNoticeAttemptForTask(ledger, noticeTaskRef(noticeId));
}

/**
 * `event` as it is stored for a notice: its attempt is allocated from `ledger` atomically (one past the attempts
 * already committed for its canonical task) and its id is rebuilt from that task and attempt, so a delayed failure and
 * a faster retry always get distinct attempts and neither can overwrite the other. Other event kinds are returned as
 * they are.
 */
export function allocateNoticeAttempt(ledger: TraceLedger, event: TraceEvent): TraceEvent {
	if (event.kind !== "notice" || event.task === undefined) return event;
	const attempt = nextNoticeAttemptForTask(ledger, event.task);
	return { ...event, attempt, id: noticeEventId(event.task, attempt) };
}

/** A run's settled event: its generation task id is the stable id, `usage` its measured or unknown usage. */
export function runSettledEvent(args: {
	readonly taskId: string;
	readonly conversation: ConversationKey;
	readonly kind: "answered" | "unanswered";
	readonly reason?: TraceRunReason;
	readonly at: number;
	readonly usage: TraceUsage;
	readonly responses?: number;
	readonly durationMs?: number;
}): TraceEvent {
	const run = traceRef(String(args.taskId));
	const responses =
		args.responses === undefined ? undefined : Math.max(0, Math.min(10_000, Math.round(args.responses)));
	const durationMs =
		args.durationMs === undefined ? undefined : Math.max(0, Math.min(86_400_000, Math.round(args.durationMs)));
	return {
		v: TRACE_SCHEMA_VERSION,
		id: traceRef(`run_settled:${String(args.taskId)}`),
		at: args.at as EpochMs,
		kind: "run_settled",
		conversation: args.conversation,
		task: run,
		run,
		outcome: args.kind,
		...(args.kind === "unanswered" && args.reason !== undefined ? { reason: args.reason } : {}),
		usage: args.usage,
		...(responses === undefined ? {} : { responses }),
		...(durationMs === undefined ? {} : { durationMs }),
	};
}

/**
 * A settled question's event. Its id includes the exact fenced generation (`generation`, the asked entry's `at`), so
 * the same request id asked again at a newer generation settles as its own event and never overwrites an older
 * generation's settled event; `task` stays the canonical question id shared by the generations.
 */
export function questionSettledEvent(args: {
	readonly questionId: string;
	readonly generation: number;
	readonly conversation: ConversationKey;
	readonly at: number;
	readonly askedAt: number;
}): TraceEvent {
	return {
		v: TRACE_SCHEMA_VERSION,
		id: traceRef(`question_settled:${args.questionId}:${Math.round(args.generation)}`),
		at: args.at as EpochMs,
		kind: "question_settled",
		conversation: args.conversation,
		task: traceRef(args.questionId),
		outcome: "settled",
		durationMs: Math.max(0, Math.min(86_400_000, Math.round(args.at - args.askedAt))),
	};
}

/**
 * How a classifier call ended, as a bounded fallback category and the role when it chose one. `unavailable` is a
 * classifier that could not be reached at all (the Decision plugin is missing or refused the call); `unknown`
 * results and results without a stop reason are treated as errors.
 */
export type ClassifierVerdict = {
	readonly role?: string;
	readonly category: TraceFallback;
};
