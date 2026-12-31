// The local metadata-only trace ledger as pure data: canonical safe references (hashes for arbitrary caller strings,
// never raw paths/URLs/secrets), idempotent upsert by stable id, time-to-live and cap with drop counters, explicit
// unknown usage (never a zero), per-attempt run aggregation (partial/resumed stays unknown), the bounded routing
// categories, notice attempts that never overwrite each other, fenced question-settled event ids and the summary.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { classifierVerdict } from "../src/shared/roles.ts";
import {
	aggregateRunUsage,
	allocateNoticeAttempt,
	canonicalTraceEvent,
	EMPTY_TRACE,
	nextNoticeAttempt,
	noticeAttemptEvent,
	noticeEventId,
	noticeTaskRef,
	questionSettledEvent,
	recordTraceEvent,
	runSettledEvent,
	spawnRoutedEvent,
	summarizeTrace,
	sumUsage,
	TRACE_EVENT_MAX,
	TRACE_SCHEMA_VERSION,
	TRACE_TTL_MS,
	type TraceEvent,
	traceEventProblem,
	traceRef,
	UNKNOWN_USAGE,
	usageOf,
	usageProblem,
	validRef,
} from "../src/shared/trace.ts";

const conversation = "7" as ConversationKey;

/** A small valid spawn_requested event, overridden by `patch`. */
function requested(id: string, patch: Partial<Omit<TraceEvent, "at">> & { readonly at?: number } = {}): TraceEvent {
	const { at, ...rest } = patch;
	const canonical = traceRef(id);
	return {
		v: TRACE_SCHEMA_VERSION,
		id: canonical,
		at: (at ?? 1_000) as EpochMs,
		kind: "spawn_requested",
		outcome: "requested",
		conversation,
		task: canonical,
		...rest,
	};
}

it("records an event idempotently: the same stable id replaces in place, never duplicates", () => {
	const first = recordTraceEvent(EMPTY_TRACE, requested("spawn_requested:a"), 1_000);
	assert.equal(first.recorded, true);
	assert.equal(first.ledger.events.length, 1);
	const again = recordTraceEvent(first.ledger, requested("spawn_requested:a", { at: 1_050 }), 1_100);
	assert.equal(again.recorded, true);
	assert.equal(again.ledger.events.length, 1, "one event per stable id");
	assert.equal(again.ledger.events[0]?.at, 1_050, "the upsert replaced the stored event");
	assert.deepEqual(again.ledger.drops, { expired: 0, capped: 0, rejected: 0 });

	// Two different ids are two events, ordered by time then id.
	const two = recordTraceEvent(again.ledger, requested("spawn_requested:b", { at: 900 }), 1_100);
	assert.equal(two.ledger.events.length, 2);
	assert.equal(two.ledger.events[0]?.at, 900, "events are ordered by time");
});

it("drops events past their time-to-live and past the cap, counting every drop", () => {
	const old = requested("spawn_requested:old", { at: 0 });
	const base = recordTraceEvent(EMPTY_TRACE, old, 0).ledger;
	const later = recordTraceEvent(base, requested("spawn_requested:new", { at: TRACE_TTL_MS + 5 }), TRACE_TTL_MS + 10);
	assert.equal(later.ledger.events.length, 1);
	assert.equal(later.ledger.events[0]?.id, traceRef("spawn_requested:new"));
	assert.equal(later.ledger.drops.expired, 1, "the expired event was counted, not silently dropped");

	// Recording an event that is already older than the ttl is refused and counted.
	const stale = recordTraceEvent(EMPTY_TRACE, requested("spawn_requested:stale", { at: 0 }), TRACE_TTL_MS + 1);
	assert.equal(stale.recorded, false);
	assert.equal(stale.dropped, "expired");
	assert.deepEqual(stale.ledger.events, []);
	assert.equal(stale.ledger.drops.expired, 1);

	// Past the cap, the oldest go and the newest `maxEvents` stay.
	let ledger = EMPTY_TRACE;
	for (let at = 1; at <= 5; at++)
		ledger = recordTraceEvent(ledger, requested(`spawn_requested:${at}`, { at }), at + 10).ledger;
	const capped = recordTraceEvent(ledger, requested("spawn_requested:6", { at: 6 }), 20, { maxEvents: 3 });
	assert.deepEqual(
		capped.ledger.events.map((one) => one.id),
		[4, 5, 6].map((at) => traceRef(`spawn_requested:${at}`)),
	);
	assert.equal(capped.ledger.drops.capped, 3);
	assert.equal(capped.ledger.events.length, 3);

	// The default cap is TRACE_EVENT_MAX: one event past it drops the oldest.
	let full = EMPTY_TRACE;
	for (let at = 1; at <= TRACE_EVENT_MAX; at++)
		full = recordTraceEvent(full, requested(`spawn_requested:${at}`, { at }), at + 1).ledger;
	assert.equal(full.events.length, TRACE_EVENT_MAX);
	const over = recordTraceEvent(
		full,
		requested("spawn_requested:last", { at: TRACE_EVENT_MAX + 1 }),
		TRACE_EVENT_MAX + 2,
	);
	assert.equal(over.ledger.events.length, TRACE_EVENT_MAX);
	assert.equal(over.ledger.events.at(-1)?.id, traceRef("spawn_requested:last"));
	assert.equal(over.ledger.events[0]?.id, traceRef("spawn_requested:2"));
	assert.equal(over.ledger.drops.capped, 1);
});

it("rejects a malformed event without storing it and counts it as rejected", () => {
	const bad: TraceEvent = { ...requested("spawn_requested:bad"), outcome: "answered" };
	assert.notEqual(traceEventProblem(bad), undefined);
	const result = recordTraceEvent(EMPTY_TRACE, bad, 1_000);
	assert.equal(result.recorded, false);
	assert.equal(result.dropped, "rejected");
	assert.deepEqual(result.ledger.events, []);
	assert.equal(result.ledger.drops.rejected, 1);

	// Routing fields belong only on a spawn_routed event; a notice needs its kind and attempt; a run states its usage.
	assert.match(traceEventProblem({ ...requested("x"), route: "explicit" }) ?? "", /routing fields/);
	const routed = spawnRoutedEvent({
		callId: "c",
		conversation,
		at: 1,
		route: "explicit",
		outcome: "routed",
		fallback: "none",
	});
	assert.equal(traceEventProblem(routed), undefined);
	assert.match(traceEventProblem({ ...routed, route: undefined }) ?? "", /needs a route/);
	const notice = noticeAttemptEvent({ noticeId: "n:1", notice: "report", attempt: 1, outcome: "sent", at: 1 });
	assert.equal(traceEventProblem(notice), undefined);
	assert.match(traceEventProblem({ ...notice, attempt: undefined }) ?? "", /attempt number/);
	const run = runSettledEvent({ taskId: "9", conversation, kind: "answered", at: 1, usage: { ...UNKNOWN_USAGE } });
	assert.equal(traceEventProblem(run), undefined);
	assert.match(traceEventProblem({ ...run, usage: undefined }) ?? "", /states its usage/);
});

it("stores only canonical safe references: paths, URLs, words and secret-shaped ids become opaque hashes", () => {
	const unsafe = [
		"/Users/me/secret/file.ts",
		"C:\\Users\\me\\secret.txt",
		"https://example.com/path?token=abc",
		"file:///tmp/secret",
		"two words",
		"line\nbreak",
		"ghp_1234567890abcdef1234567890abcdef",
		"sk-live-SECRET-abcdef123456",
		"AKIAIOSFODNN7EXAMPLE",
		"Bearer abc.def.ghi",
	];
	for (const raw of unsafe) {
		const ref = traceRef(raw);
		assert.notEqual(ref, raw, `raw string ${raw} was not hashed`);
		assert.equal(validRef(ref), true, `${ref} is a canonical safe reference`);
		assert.match(ref, /^h:[0-9a-f]{16}$/);
		assert.equal(traceRef(raw), ref, "hashing is deterministic");
		for (const piece of ["/", "\\", "?", "=", " ", "\n", "SECRET", "ghp_", "AKIA", "example.com"])
			assert.equal(ref.includes(piece), false, `the hash leaked ${piece}`);
	}
	// Distinct raw values hash distinctly.
	const refs = new Set(unsafe.map((raw) => traceRef(raw)));
	assert.equal(refs.size, unsafe.length);

	// Canonical internal ids are kept as they are: numeric ids, lowercase UUIDs and existing hashes.
	assert.equal(traceRef("12345"), "12345");
	const uuid = "01999999-0000-7000-8000-000000000201";
	assert.equal(traceRef(uuid), uuid);
	const hashed = traceRef("some raw caller string");
	assert.equal(traceRef(hashed), hashed);
	assert.equal(validRef("plain words"), false);
	assert.equal(validRef(""), false);
	assert.equal(validRef("x".repeat(201)), false);
	assert.equal(traceRef("x".repeat(500)).length, 18, "a long unsafe string is hashed to a bounded reference");

	// A caller event with raw reference fields is canonicalised (hashed) before it can be stored.
	const rawEvent: TraceEvent = {
		...requested("placeholder"),
		id: "/Users/me/secret/event-id",
		task: "https://example.com/task?secret=1",
		cause: "ghp_1234567890abcdef1234567890abcdef",
		run: "sk-live-SECRET-abcdef123456",
	};
	const canonical = canonicalTraceEvent(rawEvent);
	for (const field of ["id", "task", "cause", "run"] as const) {
		assert.equal(validRef(canonical[field]!), true, `${field} is canonical after canonicalising`);
	}
	const stored = JSON.stringify(canonical);
	for (const piece of ["/Users/me", "https://example.com", "ghp_", "sk-live", "SECRET"])
		assert.equal(stored.includes(piece), false, `a raw reference leaked into the canonical event: ${piece}`);
	// Pure recordTraceEvent refuses non-canonical references rather than storing them.
	const rejected = recordTraceEvent(EMPTY_TRACE, rawEvent, 1_000);
	assert.equal(rejected.recorded, false);
	assert.equal(rejected.dropped, "rejected");
	assert.deepEqual(rejected.ledger.events, []);
});

it("keeps unknown usage explicit: zero-filled error defaults, missing fields and partial runs are never measured zeros", () => {
	assert.deepEqual(usageOf(undefined), UNKNOWN_USAGE);
	assert.deepEqual(usageOf("nope"), UNKNOWN_USAGE);
	assert.deepEqual(
		usageOf({ input: 10, output: 5 }),
		UNKNOWN_USAGE,
		"missing token fields make the whole usage unknown",
	);
	assert.deepEqual(
		usageOf({ input: Number.NaN, output: 2, cacheRead: 0, cacheWrite: 0, totalTokens: 2 }),
		UNKNOWN_USAGE,
	);

	// A provider error/abort carrying an all-zero default is not a measured zero: it stays unknown.
	const zeroDefault = {
		input: 0,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
		totalTokens: 0,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	};
	assert.deepEqual(usageOf(zeroDefault, { stopReason: "error" }), UNKNOWN_USAGE);
	assert.deepEqual(usageOf(zeroDefault, { stopReason: "aborted" }), UNKNOWN_USAGE);
	assert.equal(usageOf(zeroDefault, { stopReason: "stop" }).known, true, "a stop response explicitly reporting zero");

	const measured = usageOf({
		input: 1_200,
		output: 300,
		cacheRead: 50,
		cacheWrite: 10,
		reasoning: 40,
		totalTokens: 1_560,
		cost: { input: 0.01, output: 0.02, cacheRead: 0.001, cacheWrite: 0.001, total: 0.035 },
	});
	assert.deepEqual(measured, {
		known: true,
		input: 1_200,
		output: 300,
		cacheRead: 50,
		cacheWrite: 10,
		reasoning: 40,
		total: 1_560,
		costBasis: "estimated",
		costMicros: 35_000,
	});
	assert.equal(usageProblem(measured), undefined);

	const billed = usageOf({
		input: 10,
		output: 5,
		cacheRead: 0,
		cacheWrite: 0,
		totalTokens: 15,
		cost: { total: 0.5, totalFromProvider: true },
	});
	assert.equal(billed.costBasis, "billed");
	assert.equal(billed.costMicros, 500_000);

	const noCost = usageOf({ input: 10, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 15 });
	assert.equal(noCost.known, true);
	assert.equal(noCost.costBasis, "unknown");
	assert.equal(noCost.costMicros, undefined, "an unreported cost is absent, not zero");

	// Summing: unknown absorbs, known sums, mixed cost bases stay estimated.
	const sum = sumUsage(measured, billed);
	assert.equal(sum.known, true);
	assert.equal(sum.input, 1_210);
	assert.equal(sum.output, 305);
	assert.equal(sum.total, 1_575);
	assert.equal(sum.costBasis, "estimated");
	assert.equal(sum.costMicros, 535_000);
	assert.deepEqual(sumUsage(measured, UNKNOWN_USAGE), UNKNOWN_USAGE);
	assert.notEqual(
		usageProblem({ known: false, costBasis: "unknown", input: 0 }),
		undefined,
		"unknown cannot carry numbers",
	);
	assert.notEqual(usageProblem({ ...measured, costMicros: 5, costBasis: "unknown" }), undefined);
});

it("aggregates per-attempt usage only when the run is complete; resumed or partial runs stay explicit unknown", () => {
	const a = usageOf({ input: 100, output: 20, cacheRead: 0, cacheWrite: 0, totalTokens: 120 });
	const b = usageOf({ input: 50, output: 10, cacheRead: 0, cacheWrite: 0, totalTokens: 60 });
	// Complete run: two generation attempts, two responses in the run's committed history.
	const complete = aggregateRunUsage(
		[
			{ usage: a, responses: 1 },
			{ usage: b, responses: 1 },
		],
		2,
	);
	assert.equal(complete.usage.known, true);
	assert.equal(complete.usage.input, 150);
	assert.equal(complete.usage.total, 180);
	assert.equal(complete.responses, 2);
	// Resumed run: the committed history has 3 assistant responses (one before the restart) but only 2 were observed.
	const resumed = aggregateRunUsage(
		[
			{ usage: a, responses: 1 },
			{ usage: b, responses: 1 },
		],
		3,
	);
	assert.deepEqual(resumed.usage, UNKNOWN_USAGE, "a resumed run's partial total is not presented as complete");
	assert.equal(resumed.responses, 2, "the responses actually measured are still counted");
	// Unknown run history (could not be read) stays unknown.
	assert.equal(aggregateRunUsage([{ usage: a, responses: 1 }], undefined).usage.known, false);
	// No measured attempts stays unknown even when the history had zero responses.
	assert.equal(aggregateRunUsage([], 0).usage.known, false);
	// One unmeasured attempt makes the aggregate unknown.
	assert.equal(
		aggregateRunUsage(
			[
				{ usage: a, responses: 1 },
				{ usage: UNKNOWN_USAGE, responses: 1 },
			],
			2,
		).usage.known,
		false,
	);
	// A replayed response counted once only when history agrees; more measured than committed is unknown.
	assert.equal(aggregateRunUsage([{ usage: a, responses: 2 }], 1).usage.known, false);
});

it("summarises counts and measured usage without presenting an unmeasured cost as a zero", () => {
	let ledger = EMPTY_TRACE;
	const add = (event: TraceEvent) => {
		ledger = recordTraceEvent(ledger, event, 10_000).ledger;
	};
	add(requested("spawn_requested:1", { at: 1 }));
	add(
		spawnRoutedEvent({
			callId: "1",
			conversation,
			at: 2,
			route: "classifier",
			outcome: "routed",
			backupIndex: 1,
			fallback: "role_primary_unoffered",
		}),
	);
	add({ ...requested("spawn_settled:1", { at: 3 }), kind: "spawn_settled", outcome: "started" });
	add(
		noticeAttemptEvent({ noticeId: "report:1:2", notice: "report", attempt: 1, outcome: "transient_failure", at: 4 }),
	);
	add(noticeAttemptEvent({ noticeId: "report:1:2", notice: "report", attempt: 2, outcome: "sent", at: 5 }));
	add(
		runSettledEvent({
			taskId: "11",
			conversation,
			kind: "answered",
			at: 6,
			usage: usageOf({ input: 10, output: 2, cacheRead: 0, cacheWrite: 0, totalTokens: 12 }),
			responses: 2,
		}),
	);
	add(
		runSettledEvent({
			taskId: "12",
			conversation,
			kind: "unanswered",
			reason: "model_error",
			at: 7,
			usage: UNKNOWN_USAGE,
		}),
	);
	add({
		v: TRACE_SCHEMA_VERSION,
		id: traceRef("stop_refused:c1"),
		at: 8 as EpochMs,
		kind: "stop_refused",
		conversation,
		outcome: "stale",
		subject: "9" as ConversationKey,
	});
	let summary = summarizeTrace(ledger);
	assert.equal(summary.v, TRACE_SCHEMA_VERSION);
	assert.equal(summary.total, 8);
	assert.equal(summary.byKind.spawn_requested, 1);
	assert.equal(summary.byKind.spawn_routed, 1);
	assert.equal(summary.byKind.spawn_settled, 1);
	assert.equal(summary.byKind.notice, 2);
	assert.equal(summary.byKind.run_settled, 2);
	assert.equal(summary.byRoute.classifier, 1);
	assert.equal(summary.byFallback.role_primary_unoffered, 1);
	assert.equal(summary.spawns.started, 1);
	assert.deepEqual(summary.notices, { attempts: 2, sent: 1, transientFailures: 1, permanentFailures: 0, dead: 0 });
	assert.equal(summary.usage.known, 1);
	assert.equal(summary.usage.unknown, 1, "the unmeasured run is counted as unknown, never as zero tokens");
	assert.equal(summary.usage.input, 10);
	assert.equal(summary.usage.total, 12);
	assert.equal(summary.usage.costMeasured, 0, "no run measured a cost");
	assert.equal(summary.usage.costUnknown, 1, "the known-usage run had no reported cost");
	assert.equal("costMicros" in summary.usage, false, "an unmeasured cost is absent, never a zero standing in for it");
	assert.equal(summary.usage.responses, 2);
	assert.deepEqual(summary.stopRefusals, { stale: 1 });
	assert.equal(summary.newestAt, 8);
	assert.deepEqual(summary.drops, { expired: 0, capped: 0, rejected: 0 });

	// A run with a measured cost contributes it and its coverage count.
	add({
		...runSettledEvent({
			taskId: "13",
			conversation,
			kind: "answered",
			at: 9,
			usage: usageOf({
				input: 5,
				output: 1,
				cacheRead: 0,
				cacheWrite: 0,
				totalTokens: 6,
				cost: { total: 0.00025, totalFromProvider: true },
			}),
			responses: 1,
		}),
	});
	summary = summarizeTrace(ledger);
	assert.equal(summary.usage.known, 2);
	assert.equal(summary.usage.unknown, 1);
	assert.equal(summary.usage.costMeasured, 1);
	assert.equal(summary.usage.costUnknown, 1);
	assert.equal(summary.usage.costBilled, 1);
	assert.equal(summary.usage.costEstimated, 0);
	assert.equal(summary.usage.costMicros, 250);
	assert.equal(summary.usage.costBilledMicros, 250);
	assert.equal("costEstimatedMicros" in summary.usage, false, "no estimated cost measured: absent, not zero");
});

it("allocates notice attempts from the committed ledger, so two attempts never share an id", () => {
	const failed = noticeAttemptEvent({
		noticeId: "nudge:race",
		notice: "nudge",
		attempt: 1,
		outcome: "transient_failure",
		at: 1,
	});
	const retried = noticeAttemptEvent({ noticeId: "nudge:race", notice: "nudge", attempt: 1, outcome: "sent", at: 2 });
	// Both callers handed in attempt 1 (e.g. one from a stale read); allocation from the committed ledger separates them.
	const first = allocateNoticeAttempt(EMPTY_TRACE, retried);
	assert.equal(first.attempt, 1);
	const afterFirst = recordTraceEvent(EMPTY_TRACE, first, 3).ledger;
	const second = allocateNoticeAttempt(afterFirst, failed);
	assert.equal(second.attempt, 2);
	assert.notEqual(second.id, first.id);
	const ledger = recordTraceEvent(afterFirst, second, 4).ledger;
	assert.equal(ledger.events.length, 2, "both attempts are kept, neither overwritten");
	assert.deepEqual(
		ledger.events
			.slice()
			.sort((a, b) => (a.attempt ?? 0) - (b.attempt ?? 0))
			.map((one) => [one.attempt, one.outcome]),
		[
			[1, "sent"],
			[2, "transient_failure"],
		],
	);
});

it("keeps notice attempt keys unique past 1000", () => {
	let ledger = EMPTY_TRACE;
	const now = 10_000;
	for (let want = 1; want <= 1005; want++) {
		const at = now + want;
		const event = allocateNoticeAttempt(
			ledger,
			noticeAttemptEvent({ noticeId: "nudge:many", notice: "nudge", attempt: 1, outcome: "sent", at }),
		);
		assert.equal(event.attempt, want, `attempt ${want} is allocated one past the ledger's highest`);
		ledger = recordTraceEvent(ledger, event, at).ledger;
	}
	assert.equal(ledger.events.length, TRACE_EVENT_MAX);
	assert.equal(
		new Set(ledger.events.map((one) => one.id)).size,
		TRACE_EVENT_MAX,
		"no attempt key is reused past 1000",
	);
	assert.equal(Math.max(...ledger.events.map((one) => one.attempt ?? 0)), 1005);
	assert.equal(
		ledger.events.some((one) => one.id === noticeEventId(noticeTaskRef("nudge:many"), 1005)),
		true,
	);
});

it("numbers notice attempts per notice and keeps earlier attempts when a retry succeeds", () => {
	let ledger = EMPTY_TRACE;
	assert.equal(nextNoticeAttempt(ledger, "nudge:9:5"), 1);
	const first = noticeAttemptEvent({
		noticeId: "nudge:9:5",
		notice: "nudge",
		attempt: 1,
		outcome: "transient_failure",
		at: 1,
	});
	ledger = recordTraceEvent(ledger, first, 2).ledger;
	assert.equal(nextNoticeAttempt(ledger, "nudge:9:5"), 2);
	assert.equal(nextNoticeAttempt(ledger, "another-notice"), 1, "attempts are per notice");
	const second = noticeAttemptEvent({ noticeId: "nudge:9:5", notice: "nudge", attempt: 2, outcome: "sent", at: 3 });
	ledger = recordTraceEvent(ledger, second, 4).ledger;
	assert.equal(ledger.events.length, 2, "both attempts are kept");
	assert.deepEqual(
		ledger.events
			.slice()
			.sort((a, b) => (a.attempt ?? 0) - (b.attempt ?? 0))
			.map((one) => [one.attempt, one.outcome]),
		[
			[1, "transient_failure"],
			[2, "sent"],
		],
	);
	assert.equal(first.task, second.task, "both attempts share the notice's canonical task reference");
	assert.equal(first.task, traceRef("nudge:9:5"), "the caller notice id is stored only as its canonical reference");
	assert.equal(JSON.stringify(ledger).includes("nudge:9:5"), false, "the raw notice id never appears in the trace");
});

it("keys a settled question's event by its exact fenced generation", () => {
	const one = questionSettledEvent({ questionId: "req:same", generation: 100, conversation, at: 200, askedAt: 100 });
	const two = questionSettledEvent({ questionId: "req:same", generation: 300, conversation, at: 400, askedAt: 300 });
	assert.notEqual(one.id, two.id, "two generations of the same question id have distinct settled event ids");
	assert.equal(one.task, two.task, "both share the canonical question task reference");
	assert.equal(one.task, traceRef("req:same"));
	const ledger = recordTraceEvent(recordTraceEvent(EMPTY_TRACE, one, 500).ledger, two, 500).ledger;
	assert.equal(ledger.events.length, 2, "the newer generation never overwrites the older generation's event");
	assert.deepEqual(summarizeTrace(ledger).questionsSettled, 2);
	const again = recordTraceEvent(ledger, one, 600);
	assert.equal(again.ledger.events.length, 2, "the same generation is idempotent");
	assert.equal(JSON.stringify(ledger).includes("req:same"), false, "the raw question id never appears in the trace");
});

it("classifies a classifier's failure as one bounded fallback category", () => {
	const roles = [{ name: "coding" }, { name: "research" }];
	const choice = (pick: string, confidence: number, probabilities: Record<string, number>) => ({
		stopReason: "stop",
		answers: { role: { type: "choice", choice: pick, confidence, probabilities } },
	});
	assert.deepEqual(classifierVerdict(undefined, roles), { category: "classifier_timeout" });
	assert.deepEqual(classifierVerdict({ stopReason: "aborted" }, roles), { category: "classifier_timeout" });
	assert.deepEqual(classifierVerdict({ stopReason: "error", errorKind: "timeout" }, roles), {
		category: "classifier_timeout",
	});
	assert.deepEqual(classifierVerdict({ stopReason: "error", errorKind: "no-model-selected" }, roles), {
		category: "classifier_unconfigured",
	});
	assert.deepEqual(classifierVerdict({ stopReason: "error", errorKind: "unauthorized" }, roles), {
		category: "classifier_error",
	});
	assert.deepEqual(classifierVerdict({ stopReason: "error", errorKind: "rate-limited" }, roles), {
		category: "classifier_error",
	});
	assert.deepEqual(classifierVerdict(choice("other", 0.9, { other: 0.9, coding: 0.05, research: 0.05 }), roles), {
		category: "classifier_other",
	});
	assert.deepEqual(classifierVerdict(choice("ghost", 0.9, { ghost: 0.9, coding: 0.05, research: 0.05 }), roles), {
		category: "classifier_unknown_role",
	});
	assert.deepEqual(classifierVerdict(choice("research", 0.4, { research: 0.5, coding: 0.4, other: 0.1 }), roles), {
		category: "classifier_uncertain",
	});
	assert.deepEqual(classifierVerdict(choice("research", 0.9, { research: 0.86, coding: 0.08, other: 0.06 }), roles), {
		role: "research",
		level: "standard",
		category: "none",
	});
});
