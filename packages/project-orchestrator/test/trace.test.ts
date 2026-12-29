// The local metadata-only trace ledger as pure data: idempotent upsert by stable id, time-to-live and cap with drop
// counters, explicit unknown usage (never a zero), the bounded routing categories and the read-only summary.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { classifierVerdict } from "../src/shared/roles.ts";
import {
	EMPTY_TRACE,
	noticeAttemptEvent,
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
	return {
		v: TRACE_SCHEMA_VERSION,
		id,
		at: (at ?? 1_000) as EpochMs,
		kind: "spawn_requested",
		outcome: "requested",
		conversation,
		task: id,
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
	assert.deepEqual(
		two.ledger.events.map((one) => one.id),
		["spawn_requested:b", "spawn_requested:a"],
	);
});

it("drops events past their time-to-live and past the cap, counting every drop", () => {
	const old = requested("spawn_requested:old", { at: 0 });
	const base = recordTraceEvent(EMPTY_TRACE, old, 0).ledger;
	const later = recordTraceEvent(base, requested("spawn_requested:new", { at: TRACE_TTL_MS + 5 }), TRACE_TTL_MS + 10);
	assert.equal(later.ledger.events.length, 1);
	assert.equal(later.ledger.events[0]?.id, "spawn_requested:new");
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
		["spawn_requested:4", "spawn_requested:5", "spawn_requested:6"],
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
	assert.equal(over.ledger.events.at(-1)?.id, "spawn_requested:last");
	assert.equal(over.ledger.events[0]?.id, "spawn_requested:2");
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
	assert.match(
		traceEventProblem({
			...spawnRoutedEvent({
				callId: "c",
				conversation,
				at: 1,
				route: "explicit",
				outcome: "routed",
				fallback: "none",
			}),
			route: undefined,
		}) ?? "",
		/needs a route/,
	);
	const notice = noticeAttemptEvent({ noticeId: "n:1", notice: "report", attempt: 1, outcome: "sent", at: 1 });
	assert.equal(traceEventProblem(notice), undefined);
	assert.match(traceEventProblem({ ...notice, attempt: undefined }) ?? "", /attempt number/);
	const run = runSettledEvent({ taskId: "9", conversation, kind: "answered", at: 1, usage: { ...UNKNOWN_USAGE } });
	assert.equal(traceEventProblem(run), undefined);
	assert.match(traceEventProblem({ ...run, usage: undefined }) ?? "", /states its usage/);
});

it("keeps unknown usage explicit: no numbers are invented and a partial run is not reported as complete", () => {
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

it("summarises counts and usage without hiding unknown runs", () => {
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
		id: "stop_refused:c1",
		at: 8 as EpochMs,
		kind: "stop_refused",
		conversation,
		outcome: "stale",
		subject: "9" as ConversationKey,
	});
	const summary = summarizeTrace(ledger);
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
	assert.equal(summary.usage.costMicros, 0, "only measured cost is summed; the unknown run adds nothing invented");
	assert.equal(summary.usage.responses, 2);
	assert.deepEqual(summary.stopRefusals, { stale: 1 });
	assert.equal(summary.newestAt, 8);
	assert.deepEqual(summary.drops, { expired: 0, capped: 0, rejected: 0 });
});

it("keeps references bounded and free of whitespace, and shortens long internal ids distinctly", () => {
	assert.equal(validRef("spawn_requested:12"), true);
	assert.equal(validRef("two words"), false);
	assert.equal(validRef("line\nbreak"), false);
	assert.equal(validRef(""), false);
	assert.equal(validRef("x".repeat(201)), false);
	const long = `id:${"a".repeat(500)}`;
	const short = traceRef(long);
	assert.ok(short.length <= 200, "the shortened reference stays within the bound");
	assert.equal(traceRef(long), short, "shortening is deterministic");
	assert.notEqual(traceRef(`${long}b`), short, "different long ids keep distinct shortened forms");
	assert.equal(traceRef("plain"), "plain");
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
		category: "none",
	});
});
