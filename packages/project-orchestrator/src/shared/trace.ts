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

/** The most events a project keeps in its ledger, newest by time and id; older ones are dropped and counted. */
export const TRACE_EVENT_MAX = 400;

/** How long an event is kept: seven days from its `at`, pruned when the next event is recorded. */
export const TRACE_TTL_MS = 7 * 24 * 60 * 60 * 1_000;

/** The longest id, task, run or cause reference: bounded, printable, no whitespace. */
export const TRACE_REF_MAX = 200;

/** The largest token count or cost a numeric metric may hold (clamped; a larger number is not trusted). */
export const TRACE_METRIC_MAX = 1_000_000_000_000;

/** The bytes of a JSON event are bounded by its closed schema; this is only a sanity ceiling for a stored ledger. */
export const TRACE_DROPS_MAX = 1_000_000_000;

/** An internal reference (event id, task/run/attempt/cause ref): bounded, no whitespace or control characters. */
export const TraceRef = str({ min: 1, max: TRACE_REF_MAX, pattern: "^[^\\s\\u0000-\\u001f]+$" });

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
 * One trace event. `id` is stable for the thing it records (a call id, a run's task id, a notice attempt) so
 * recording it again is an idempotent upsert. `conversation` is the primary conversation the event concerns (the one
 * that acted, or the thread it is about); `subject` is the other side when two conversations meet (a spawned thread, a
 * verified thread). `cause` links to the id of the event or operation that caused this one.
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
	attempt: opt(int({ min: 0, max: 1_000 })),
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
export type TraceEvent = Static<typeof TraceEvent>;

/** How many events were dropped, by cause: past the time-to-live, past the cap, or rejected as malformed. */
export const TraceDrops = obj({
	expired: int({ min: 0, max: TRACE_DROPS_MAX }),
	capped: int({ min: 0, max: TRACE_DROPS_MAX }),
	rejected: int({ min: 0, max: TRACE_DROPS_MAX }),
});
export type TraceDrops = Static<typeof TraceDrops>;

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

/** The longest reference a string may hold; longer internal ids keep a stable hash suffix so they stay distinct. */
export function traceRef(text: string, max = TRACE_REF_MAX): string {
	if (text.length <= max) return text;
	const head = text.slice(0, max - 17);
	return `${head}:${fnv1a(text)}`;
}

/** A tiny non-cryptographic 32-bit hash as 8 hex digits, for shortening too-long internal ids only. */
function fnv1a(text: string): string {
	let hash = 0x811c9dc5;
	for (let at = 0; at < text.length; at++) {
		hash ^= text.charCodeAt(at);
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	return hash.toString(16).padStart(8, "0");
}

/** A finite non-negative number from an unknown value, or undefined (never NaN/Infinity, never negative). */
function metric(value: unknown, max = TRACE_METRIC_MAX): number | undefined {
	if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
	return Math.min(Math.round(value), max);
}

/**
 * The trace usage of one provider message's `usage` object. Missing or malformed token fields make the whole usage
 * unknown (no partial guess, no zero invented); a missing or malformed cost leaves the tokens measured with `costBasis:
 * "unknown"`. A cost is `billed` only when the provider reported it (`totalFromProvider: true`), else `estimated`.
 */
export function usageOf(value: unknown): TraceUsage {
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
	if (!validRef(event.id)) return "the event id is not a bounded reference";
	if (event.outcome === undefined) return `a ${event.kind} event needs an outcome`;
	const allowed = OUTCOMES_BY_KIND[event.kind];
	if (!allowed.includes(event.outcome)) return `a ${event.kind} event cannot have outcome ${event.outcome}`;
	if (
		event.kind !== "spawn_routed" &&
		(event.route !== undefined || event.backupIndex !== undefined || event.fallback !== undefined)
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

/** Whether `text` is a bounded reference: not empty, at most `TRACE_REF_MAX`, and no whitespace or control characters. */
export function validRef(text: string): boolean {
	if (text.length === 0 || text.length > TRACE_REF_MAX) return false;
	for (let at = 0; at < text.length; at++) {
		const code = text.charCodeAt(at);
		if (code <= 0x20 || code === 0x7f) return false;
	}
	return true;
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
		readonly costMicros: number;
		readonly costBilledMicros: number;
		readonly costEstimatedMicros: number;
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
			usage.costMicros += measured.costMicros;
			if (measured.costBasis === "billed") usage.costBilledMicros += measured.costMicros;
			else usage.costEstimatedMicros += measured.costMicros;
		}
	}
	const newest = events.reduce<number | undefined>(
		(last, one) => (last === undefined || one.at > last ? one.at : last),
		undefined,
	);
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
		usage,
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
}): TraceEvent {
	const call = traceRef(args.callId);
	return {
		v: TRACE_SCHEMA_VERSION,
		id: traceRef(`spawn_routed:${call}`),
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
		cause: traceRef(`spawn_requested:${call}`),
	};
}

/** A notice delivery attempt event: its stable id per row (or notice) and attempt, at `at`. */
export function noticeAttemptEvent(args: {
	readonly noticeId: string;
	readonly notice: TraceNoticeKind;
	readonly attempt: number;
	readonly outcome: "sent" | "transient_failure" | "permanent_failure" | "dead";
	readonly at: number;
	readonly conversation?: ConversationKey;
}): TraceEvent {
	const id = traceRef(args.noticeId);
	const attempt = Math.max(0, Math.min(1_000, Math.round(args.attempt)));
	return {
		v: TRACE_SCHEMA_VERSION,
		id: traceRef(`notice:${id}:${attempt}`),
		at: args.at as EpochMs,
		kind: "notice",
		notice: args.notice,
		...(args.conversation === undefined ? {} : { conversation: args.conversation }),
		task: id,
		attempt,
		outcome: args.outcome,
	};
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
		id: traceRef(`run_settled:${run}`),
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
 * How a classifier call ended, as a bounded fallback category and the role when it chose one. `unavailable` is a
 * classifier that could not be reached at all (the Decision plugin is missing or refused the call); `unknown`
 * results and results without a stop reason are treated as errors.
 */
export type ClassifierVerdict = {
	readonly role?: string;
	readonly category: TraceFallback;
};
