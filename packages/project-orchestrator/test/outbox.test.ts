// The durable notice outbox as a pure state machine: enqueue before send, idempotent replay, due selection,
// acknowledgement after send, transient backoff, permanent/max-attempt dead-lettering, bounded retention, error
// classification, and the request-id derivation shared with Pi's SessionControl.
import assert from "node:assert/strict";
import { it } from "node:test";
import { ChordError } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, InputAuthor } from "@earendil-works/pi-roam/v1/harness";
import {
	classifyOutboxError,
	dueOutbox,
	enqueueOutbox,
	failOutbox,
	OUTBOX_ATTEMPTS_MAX,
	OUTBOX_BACKOFF_BASE_MS,
	OUTBOX_ERROR_MAX,
	OUTBOX_PENDING_MAX,
	OUTBOX_RETENTION_MS,
	OUTBOX_SETTLED_KEPT,
	type OutboxEntry,
	outboxDelayMs,
	outboxErrorMessage,
	outboxSubmissionRequestId,
	outboxWireRequestId,
	succeedOutbox,
	trimOutbox,
} from "../src/shared/outbox.ts";

const key = (value: string) => value as ConversationKey;
const author: InputAuthor = { kind: "conversation", conversation: key("19"), name: "Cut it" };
const draft = {
	id: "report:19:1",
	kind: "report" as const,
	conversation: key("19"),
	text: "Thread report (progress): Half done",
	author,
	whenBusy: "steer" as const,
};

it("enqueues a pending row once per id and refuses past the pending cap instead of dropping", () => {
	const first = enqueueOutbox([], draft, 1_000);
	assert.equal(first.fresh, true);
	assert.equal(first.full, false);
	assert.deepEqual(first.outbox, [
		{
			id: draft.id,
			kind: "report",
			conversation: key("19"),
			text: draft.text,
			author,
			whenBusy: "steer",
			state: "pending",
			attempts: 0,
			dueAt: 1_000,
			createdAt: 1_000,
			updatedAt: 1_000,
		},
	]);
	const replay = enqueueOutbox(first.outbox, draft, 2_000);
	assert.equal(replay.fresh, false);
	assert.equal(replay.full, false);
	assert.deepEqual(replay.outbox, first.outbox, "a replay keeps the original row");

	let full: readonly OutboxEntry[] = first.outbox;
	for (let n = 2; n <= OUTBOX_PENDING_MAX; n++)
		full = enqueueOutbox(full, { ...draft, id: `report:19:${n}` }, 1_000).outbox;
	assert.equal(full.length, OUTBOX_PENDING_MAX);
	const refused = enqueueOutbox(full, { ...draft, id: "one-too-many" }, 1_000);
	assert.equal(refused.full, true);
	assert.equal(refused.fresh, false);
	assert.equal(refused.outbox.length, OUTBOX_PENDING_MAX, "nothing is silently evicted");
});

it("selects only pending rows due now, oldest first, bounded per pass", () => {
	const a = enqueueOutbox([], { ...draft, id: "a" }, 1_000).outbox;
	const b = enqueueOutbox(a, { ...draft, id: "b" }, 2_000).outbox;
	const c = enqueueOutbox(b, { ...draft, id: "c" }, 3_000).outbox;
	const delayed = failOutbox(c, "b", { now: 3_500, error: "offline", permanent: false, random: () => 1 }).outbox;
	assert.deepEqual(
		dueOutbox(delayed, 3_000).map(({ id }) => id),
		["a", "c"],
		"b is pending but not due yet",
	);
	assert.deepEqual(
		dueOutbox(delayed, 3_000, 1).map(({ id }) => id),
		["a"],
		"bounded per pass",
	);
	const sent = succeedOutbox(delayed, "a", 3_100).outbox;
	assert.deepEqual(
		dueOutbox(sent, 3_100).map(({ id }) => id),
		["c"],
		"a sent row is no longer due",
	);
});

it("acknowledges after send idempotently and keeps an unknown id unchanged", () => {
	const pending = enqueueOutbox([], draft, 1_000).outbox;
	const acked = succeedOutbox(pending, draft.id, 2_000);
	assert.deepEqual({ found: acked.found, changed: acked.changed }, { found: true, changed: true });
	const entry = acked.outbox[0]!;
	assert.equal(entry.state, "sent");
	assert.equal(entry.sentAt, 2_000);
	assert.equal(entry.updatedAt, 2_000);
	const again = succeedOutbox(acked.outbox, draft.id, 3_000);
	assert.deepEqual({ found: again.found, changed: again.changed }, { found: true, changed: false });
	assert.equal(again.outbox[0]?.sentAt, 2_000, "a second ack changes nothing");
	const missing = succeedOutbox(pending, "nope", 2_000);
	assert.equal(missing.found, false);
	assert.deepEqual(missing.outbox, pending);
});

it("backs off transient failures with full jitter, dead-letters permanent errors and the attempt cap", () => {
	const pending = enqueueOutbox([], draft, 1_000).outbox;
	const first = failOutbox(pending, draft.id, {
		now: 2_000,
		error: "timeout",
		permanent: false,
		random: () => 0.5,
	});
	assert.equal(first.state, "pending");
	assert.equal(first.found, true);
	const afterOne = first.outbox[0]!;
	assert.equal(afterOne.attempts, 1);
	assert.equal(afterOne.lastError, "timeout");
	assert.equal(afterOne.state, "pending");
	assert.equal(afterOne.dueAt, 2_000 + outboxDelayMs(1, () => 0.5));
	assert.equal(
		outboxDelayMs(1, () => 1),
		OUTBOX_BACKOFF_BASE_MS,
	);
	assert.equal(
		outboxDelayMs(2, () => 1),
		OUTBOX_BACKOFF_BASE_MS * 2,
	);
	assert.equal(
		outboxDelayMs(20, () => 1),
		5 * 60 * 1_000,
		"capped ceiling",
	);
	assert.equal(
		outboxDelayMs(1, () => 0),
		0,
		"full jitter can be zero",
	);

	// Permanent errors dead-letter at once and stay retained; nothing is due again.
	const permanent = failOutbox(pending, draft.id, {
		now: 2_000,
		error: "sessions: the session's work ended",
		permanent: true,
		random: () => 0.5,
	});
	assert.equal(permanent.state, "dead");
	assert.equal(permanent.outbox[0]?.state, "dead");
	assert.equal(permanent.outbox[0]?.attempts, 1);
	assert.deepEqual(dueOutbox(permanent.outbox, 10_000_000), []);

	// Transient failures dead-letter at the attempt cap.
	let rows = pending;
	for (let n = 1; n <= OUTBOX_ATTEMPTS_MAX; n++) {
		const result = failOutbox(rows, draft.id, {
			now: 2_000 + n,
			error: "offline",
			permanent: false,
			random: () => 1,
		});
		rows = result.outbox;
		assert.equal(result.state, n === OUTBOX_ATTEMPTS_MAX ? "dead" : "pending");
	}
	assert.equal(rows[0]?.attempts, OUTBOX_ATTEMPTS_MAX);
	assert.equal(rows[0]?.state, "dead");

	// An unknown row is untouched; an already sent row is not failed.
	const sent = succeedOutbox(pending, draft.id, 2_000).outbox;
	const afterSent = failOutbox(sent, draft.id, { now: 3_000, error: "late", permanent: true });
	assert.equal(afterSent.state, "sent");
	assert.equal(afterSent.outbox[0]?.state, "sent");
	assert.equal(failOutbox(pending, "missing", { now: 3_000, error: "x", permanent: false }).state, "missing");
});

it("bounds settled retention while always keeping pending rows", () => {
	let rows: readonly OutboxEntry[] = enqueueOutbox([], { ...draft, id: "pending" }, 1_000).outbox;
	for (let n = 0; n < OUTBOX_SETTLED_KEPT + 5; n++) {
		const id = `sent-${n}`;
		rows = enqueueOutbox(rows, { ...draft, id }, 1_000 + n).outbox;
		rows = succeedOutbox(rows, id, 2_000 + n).outbox;
	}
	const trimmed = trimOutbox(rows, 3_000);
	assert.equal(trimmed.filter((entry) => entry.state === "sent").length, OUTBOX_SETTLED_KEPT);
	assert.ok(
		trimmed.some((entry) => entry.id === "pending"),
		"pending is never trimmed",
	);
	assert.ok(!trimmed.some((entry) => entry.id === "sent-0"), "oldest sent dropped");
	// Settled rows older than retention are dropped too, pending stays.
	const later = trimOutbox(trimmed, 2_000 + OUTBOX_RETENTION_MS + 1_000);
	assert.deepEqual(
		later.map(({ id }) => id),
		["pending"],
	);
});

it("classifies permanent and transient send errors and bounds the stored message", () => {
	assert.equal(classifyOutboxError(new Error("sessions: the session's work ended")), "permanent");
	assert.equal(classifyOutboxError(new Error("harness: no conversation 9")), "permanent");
	assert.equal(classifyOutboxError(new Error("connection reset by peer")), "transient");
	assert.equal(classifyOutboxError(new Error("the request timed out")), "transient");
	const long = outboxErrorMessage(new Error("x".repeat(OUTBOX_ERROR_MAX + 20)));
	assert.equal(long.length, OUTBOX_ERROR_MAX);
	assert.ok(long.endsWith("…"));
});

it("retries interrupted links and uses structured codes before message text", () => {
	assert.equal(classifyOutboxError(new Error("the link closed during reload")), "transient");
	assert.equal(
		classifyOutboxError(new ChordError({ code: "unavailable", reason: "reload_cycle", message: "the hold ended" })),
		"transient",
	);
	assert.equal(classifyOutboxError(new ChordError({ code: "gone", message: "cannot deliver" })), "permanent");
});

it("derives the wire and durable request ids so the worker submit and server SessionControl retry dedupe together", () => {
	assert.equal(outboxWireRequestId("report:19:1"), "projects:report:19:1");
	assert.equal(outboxSubmissionRequestId(author, "report:19:1"), "inputs:conversation:19:projects:report:19:1");
	assert.equal(
		outboxSubmissionRequestId({ kind: "plugin", plugin: "apo.project-orchestrator" as never, name: "PO" }, "x"),
		"inputs:plugin:apo.project-orchestrator:projects:x",
	);
	assert.equal(
		outboxSubmissionRequestId({ kind: "person", person: "p1" as never, name: "Ann" }, "x"),
		"inputs:person:p1:projects:x",
	);
	assert.equal(
		outboxSubmissionRequestId({ kind: "agent", session: "s1" as never, name: "Agent" }, "x"),
		"inputs:agent:s1:projects:x",
	);
	assert.equal(
		outboxSubmissionRequestId({ kind: "subagent", conversation: key("7"), name: "Sub", outcome: "answered" }, "x"),
		"inputs:conversation:7:projects:x",
	);
});
