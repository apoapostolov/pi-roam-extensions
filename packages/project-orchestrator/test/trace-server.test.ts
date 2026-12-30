// The trace ledger on the real server facet: metadata-only events written by the agents' (write) tick, canonical safe
// references (paths/URLs/secret-shaped caller ids hashed, never stored raw), idempotent upsert, drop counters, the
// project id stamped by the server, notice attempts that increment across retries, fenced question generations,
// verification invalidation, the role matrix, and trace writes that never delay or fail a transition.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type EpochMs, type SessionId, until } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { ProjectKind } from "../contract.ts";
import { projectsPlugin } from "../plugin.ts";
import server from "../server.ts";
import {
	EMPTY_TRACE,
	nextNoticeAttempt,
	noticeAttemptEvent,
	spawnRoutedEvent,
	TRACE_EVENT_MAX,
	TRACE_SCHEMA_VERSION,
	type TraceEvent,
	traceRef,
	validRef,
} from "../src/shared/trace.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof ProjectKind>;
beforeEach(async () => {
	k = await kindServer({ name: projectsPlugin.name, root: ROOT, server }, ProjectKind, context);
});
afterEach(() => {
	delete process.env.PROJECT_ORCHESTRATOR_TRACE_WRITE_MS;
	delete process.env.PROJECT_ORCHESTRATOR_TRACE_WRITE_FAIL;
	k.close();
});

/** A session's agents (worker principal) and its workspace, where they are Editor. */
async function agentOf(session: string): Promise<{
	readonly principal: { kind: "worker"; session: SessionId };
	readonly where: Awaited<ReturnType<typeof k.workspace>>;
}> {
	const id = session as SessionId;
	return { principal: { kind: "worker", session: id }, where: await k.workspace(id) };
}

const conversation = "9" as ConversationKey;

/** A small valid spawn_requested event at `at`, with canonical references derived from `id`. */
function requested(id: string, at: number, patch: Partial<Omit<TraceEvent, "at">> = {}): TraceEvent {
	const canonical = traceRef(id);
	return {
		v: TRACE_SCHEMA_VERSION,
		id: canonical,
		at: at as EpochMs,
		kind: "spawn_requested",
		outcome: "requested",
		conversation,
		task: canonical,
		...patch,
	};
}

it("records events idempotently, stamps the project id and rejects a malformed combination without throwing", async () => {
	const { principal, where } = await agentOf("01999999-0000-7000-8000-000000000201");
	const project = await k.thingIn(where);
	await k.holding(principal, where, project, async (ref, ctx) => {
		assert.deepEqual(ref.trace!.value, EMPTY_TRACE, "a fresh project has an empty ledger");
		const event = requested("spawn_requested:c1", Date.now());
		assert.deepEqual(await ref.recordTrace!({ event }, ctx), { recorded: true });
		await until(ref.trace!, (ledger) => ledger.events.length === 1, within("the first trace event", ctx));
		const stored = ref.trace!.value.events[0]!;
		assert.equal(stored.id, traceRef("spawn_requested:c1"));
		assert.equal(validRef(stored.id), true);
		assert.equal(stored.project, project, "the server stamped this project's id");
		assert.deepEqual(ref.trace!.value.drops, { expired: 0, capped: 0, rejected: 0 });

		// The same stable id again (a replay) updates in place: still one event.
		const replay = requested("spawn_requested:c1", Date.now(), { task: traceRef("c1b") });
		await ref.recordTrace!({ event: replay }, ctx);
		await until(ref.trace!, (ledger) => ledger.events[0]?.task === traceRef("c1b"), within("the upsert", ctx));
		assert.equal(ref.trace!.value.events.length, 1);

		// A schema-valid but semantically malformed event (a spawn_requested with the wrong outcome) is counted as
		// rejected, not stored, and the call answers instead of throwing.
		const bad: TraceEvent = { ...requested("spawn_requested:bad", Date.now()), outcome: "answered" };
		assert.deepEqual(await ref.recordTrace!({ event: bad }, ctx), { recorded: false });
		await until(ref.trace!, (ledger) => ledger.drops.rejected === 1, within("the rejected counter", ctx));
		assert.equal(ref.trace!.value.events.length, 1);

		// Unknown fields cannot enter through the method's schema: Chord refuses them before the method runs.
		await assert.rejects(
			ref.recordTrace!(
				{ event: { ...requested("spawn_requested:x", Date.now()), text: "free text" } as never },
				ctx,
			),
		);
		assert.equal(ref.trace!.value.events.length, 1);
	});
});

it("canonicalises every caller reference: paths, URLs and secret-shaped ids are hashed and never stored raw", async () => {
	const { principal, where } = await agentOf("01999999-0000-7000-8000-000000000207");
	const project = await k.thingIn(where);
	await k.holding(principal, where, project, async (ref, ctx) => {
		// A caller event whose reference fields are paths, URLs and secret-shaped strings.
		const raw: TraceEvent = {
			v: TRACE_SCHEMA_VERSION,
			id: "/Users/me/secret/event-id",
			at: Date.now() as EpochMs,
			kind: "spawn_requested",
			outcome: "requested",
			conversation,
			task: "https://example.com/task?token=SECRET-URL",
			cause: "ghp_1234567890abcdef1234567890abcdef",
			run: "sk-live-SECRET-abcdef123456",
		};
		assert.deepEqual(await ref.recordTrace!({ event: raw }, ctx), { recorded: true });
		await until(ref.trace!, (ledger) => ledger.events.length === 1, within("the hashed event", ctx));
		const stored = ref.trace!.value.events[0]!;
		for (const field of ["id", "task", "cause", "run"] as const) {
			assert.equal(validRef(stored[field]!), true, `${field} is a canonical safe reference`);
			assert.match(stored[field]!, /^h:[0-9a-f]{16}$/, `${field} was hashed`);
		}
		const serialized = JSON.stringify(ref.trace!.value);
		for (const piece of ["/Users/me", "https://example.com", "token=", "SECRET", "ghp_", "sk-live"])
			assert.equal(serialized.includes(piece), false, `a raw caller reference leaked into the ledger: ${piece}`);

		// A malformed conversation reference is refused (ConversationKey is numeric) and nothing is stored.
		await assert.rejects(
			ref.recordTrace!(
				{
					event: {
						...requested("spawn_requested:bad-conversation", Date.now()),
						conversation: "/Users/me" as never,
					},
				},
				ctx,
			),
		);
		assert.equal(ref.trace!.value.events.length, 1);
	});
});

it("caps the ledger at TRACE_EVENT_MAX and counts every dropped event", async () => {
	const { principal, where } = await agentOf("01999999-0000-7000-8000-000000000202");
	const project = await k.thingIn(where);
	await k.holding(principal, where, project, async (ref, ctx) => {
		const now = Date.now();
		for (let n = 0; n < TRACE_EVENT_MAX + 3; n++)
			await ref.recordTrace!({ event: requested(`spawn_requested:${n}`, now + n) }, ctx);
		await until(
			ref.trace!,
			(ledger) => ledger.events.length === TRACE_EVENT_MAX && ledger.drops.capped === 3,
			within("the capped ledger", ctx),
		);
		assert.equal(ref.trace!.value.events.at(-1)?.id, traceRef(`spawn_requested:${TRACE_EVENT_MAX + 2}`));
		assert.equal(ref.trace!.value.events[0]?.id, traceRef("spawn_requested:3"));
		assert.deepEqual(ref.trace!.value.drops, { expired: 0, capped: 3, rejected: 0 });
	});
});

it("records notice attempts, settled questions and verification invalidation from the transitions themselves", async () => {
	const { principal, where } = await agentOf("01999999-0000-7000-8000-000000000203");
	const project = await k.thingIn(where);
	await k.holding(principal, where, project, async (ref, ctx) => {
		// Outbox attempts: a transient failure, then a permanent one dead-letters; a second row is acknowledged.
		const author = { kind: "conversation" as const, conversation, name: "Cut it" };
		await ref.enqueueOutbox!(
			{
				id: "report:9:1",
				kind: "report",
				conversation,
				text: "Thread report (progress): CANARY-OUTBOX-TEXT",
				author,
				whenBusy: "steer",
			},
			ctx,
		);
		await ref.outboxFail!({ id: "report:9:1", error: "temporary CANARY-ERROR", permanent: false }, ctx);
		await ref.outboxFail!({ id: "report:9:1", error: "gone CANARY-ERROR", permanent: true }, ctx);
		await ref.enqueueOutbox!(
			{
				id: "report:9:2",
				kind: "report",
				conversation,
				text: "Thread report: CANARY-OUTBOX-TEXT",
				author,
				whenBusy: "steer",
			},
			ctx,
		);
		await ref.outboxAck!({ id: "report:9:2" }, ctx);

		// A non-outbox notice (the sweep's nudge) is one sent attempt; its caller id is hashed in the trace.
		await ref.notice!({ id: "nudge:9:5", kind: "nudge", conversation, text: "CANARY-NOTICE-TEXT" }, ctx);

		// A question is settled only by its exact id and generation: a wrong generation removes nothing and records nothing.
		const asked = await ref.recordAsked!({ conversation, question: "CANARY-QUESTION?", request: "req-canary" }, ctx);
		const entry = ref.asked!.value[asked.id]!;
		assert.deepEqual(await ref.questionSettled!({ id: asked.id, at: (entry.at + 1) as EpochMs }, ctx), {
			removed: false,
		});
		assert.deepEqual(await ref.questionSettled!({ id: asked.id, at: entry.at }, ctx), { removed: true });

		// A new verdict on a changed revision invalidates an earlier pass bound to the old one.
		await ref.setVerified!(
			{
				conversation,
				verdict: "passed",
				evidence: "CANARY-EVIDENCE",
				by: "Orchestrator",
				verifier: "1" as ConversationKey,
				fingerprint: "v1:first",
			},
			ctx,
		);
		await ref.setVerified!(
			{
				conversation,
				verdict: "passed",
				evidence: "CANARY-EVIDENCE",
				by: "Orchestrator",
				verifier: "1" as ConversationKey,
				fingerprint: "v1:second",
			},
			ctx,
		);
		// Self-verification is refused and records no invalidation.
		await assert.rejects(
			ref.setVerified!(
				{
					conversation,
					verdict: "passed",
					evidence: "x",
					by: "thread",
					verifier: conversation,
					fingerprint: "v1:third",
				},
				ctx,
			),
			/cannot verify its own work/,
		);

		await until(
			ref.trace!,
			(ledger) =>
				ledger.events.filter((one) => one.kind === "notice").length >= 4 &&
				ledger.events.some((one) => one.kind === "verify_invalidated"),
			within("the trace events", ctx),
		);
		const events = ref.trace!.value.events;

		const notices = events.filter((one) => one.kind === "notice");
		assert.deepEqual(
			notices
				.map((one) => [one.task, one.attempt, one.outcome, one.notice])
				.sort((a, b) => String(a[0]).localeCompare(String(b[0])) || Number(a[1]) - Number(b[1])),
			[
				["nudge:9:5", 1, "sent", "nudge"],
				["report:9:1", 1, "transient_failure", "report"],
				["report:9:1", 2, "permanent_failure", "report"],
				["report:9:2", 1, "sent", "report"],
			].map(([id, attempt, outcome, notice]) => [traceRef(id as string), attempt, outcome, notice]),
			"each notice attempt is one event, keyed by the canonical notice task and attempt",
		);
		assert.ok(notices.every((one) => one.conversation === conversation && typeof one.at === "number"));

		const questions = events.filter((one) => one.kind === "question_settled");
		assert.equal(questions.length, 1, "the wrong generation recorded nothing");
		assert.equal(questions[0]?.conversation, conversation);
		assert.equal(questions[0]?.task, traceRef(asked.id));
		assert.equal(questions[0]?.outcome, "settled");
		assert.ok((questions[0]?.durationMs ?? -1) >= 0, "the wait time is a bounded duration");

		const invalidated = events.filter((one) => one.kind === "verify_invalidated");
		assert.equal(invalidated.length, 1);
		assert.equal(invalidated[0]?.conversation, "1");
		assert.equal(invalidated[0]?.subject, conversation);
		assert.equal(invalidated[0]?.outcome, "stale");

		// No caller text or raw caller id ever entered the stored ledger: not the notice text or id, the outbox text
		// or id, the question, its request id, the evidence or the error message.
		const stored = JSON.stringify(ref.trace!.value);
		for (const canary of [
			"CANARY-OUTBOX-TEXT",
			"CANARY-ERROR",
			"CANARY-NOTICE-TEXT",
			"CANARY-QUESTION",
			"CANARY-EVIDENCE",
			"report:9:1",
			"report:9:2",
			"nudge:9:5",
			"req-canary",
		])
			assert.equal(stored.includes(canary), false, `the ledger leaked ${canary}`);
	});
});

it("keys settled questions by the exact fenced generation: a re-ask gets a newer fence and its own event", async () => {
	const { principal, where } = await agentOf("01999999-0000-7000-8000-000000000208");
	const project = await k.thingIn(where);
	await k.holding(principal, where, project, async (ref, ctx) => {
		await ref.recordAsked!({ conversation, question: "First ask?", request: "req-same" }, ctx);
		const first = ref.asked!.value["req:req-same"]!;
		const again = await ref.recordAsked!({ conversation, question: "Second ask?", request: "req-same" }, ctx);
		assert.equal(again.id, "req:req-same");
		const second = ref.asked!.value["req:req-same"]!;
		assert.ok(second.at > first.at, "a re-ask of the same request id is a strictly newer generation");
		assert.equal(second.question, "Second ask?");

		// The older generation's fence settles nothing and records nothing.
		assert.deepEqual(await ref.questionSettled!({ id: "req:req-same", at: first.at }, ctx), { removed: false });
		await new Promise((resolve) => setTimeout(resolve, 50));
		assert.equal(ref.trace!.value.events.filter((one) => one.kind === "question_settled").length, 0);
		// The exact newer generation settles and records its own event.
		assert.deepEqual(await ref.questionSettled!({ id: "req:req-same", at: second.at }, ctx), { removed: true });
		await until(
			ref.trace!,
			(ledger) => ledger.events.filter((one) => one.kind === "question_settled").length === 1,
			within("the settled generation", ctx),
		);
		const firstSettled = ref.trace!.value.events.find((one) => one.kind === "question_settled")!;

		// A third generation of the same request id settles as its own event and never overwrites the earlier one.
		await ref.recordAsked!({ conversation, question: "Third ask?", request: "req-same" }, ctx);
		const third = ref.asked!.value["req:req-same"]!;
		assert.ok(third.at > second.at);
		assert.deepEqual(await ref.questionSettled!({ id: "req:req-same", at: third.at }, ctx), { removed: true });
		await until(
			ref.trace!,
			(ledger) => ledger.events.filter((one) => one.kind === "question_settled").length === 2,
			within("both settled generations", ctx),
		);
		const settled = ref.trace!.value.events.filter((one) => one.kind === "question_settled");
		assert.equal(new Set(settled.map((one) => one.id)).size, 2, "one settled event per generation");
		assert.ok(
			settled.some((one) => one.id === firstSettled.id),
			"the first generation's event is kept",
		);
		assert.ok(settled.every((one) => one.task === traceRef("req:req-same")));
	});
});

it("increments notice attempts across retries and never overwrites an earlier failure with the later success", async () => {
	const { principal, where } = await agentOf("01999999-0000-7000-8000-000000000209");
	const project = await k.thingIn(where);
	await k.holding(principal, where, project, async (ref, ctx) => {
		const id = "nudge:9:retry";
		const task = traceRef(id);
		// Two sweep send attempts fail (the sweep records the next attempt number from the ledger each pass).
		for (let fails = 0; fails < 2; fails++) {
			const attempt = nextNoticeAttempt(ref.trace!.value, id);
			const event = noticeAttemptEvent({
				noticeId: id,
				notice: "nudge",
				attempt,
				outcome: "transient_failure",
				at: Date.now(),
				conversation,
			});
			assert.deepEqual(await ref.recordTrace!({ event }, ctx), { recorded: true });
			await until(
				ref.trace!,
				(ledger) => ledger.events.some((one) => one.kind === "notice" && one.attempt === attempt),
				within(`attempt ${attempt}`, ctx),
			);
		}
		// The next pass's send succeeds and records its notice: attempt 3, with attempts 1 and 2 preserved.
		await ref.notice!({ id, kind: "nudge", conversation, text: "Room is free" }, ctx);
		await until(
			ref.trace!,
			(ledger) => ledger.events.filter((one) => one.kind === "notice").length === 3,
			within("all three attempts", ctx),
		);
		const attempts = ref
			.trace!.value.events.filter((one) => one.kind === "notice")
			.sort((a, b) => (a.attempt ?? 0) - (b.attempt ?? 0));
		assert.deepEqual(
			attempts.map((one) => [one.task, one.attempt, one.outcome, one.notice]),
			[
				[task, 1, "transient_failure", "nudge"],
				[task, 2, "transient_failure", "nudge"],
				[task, 3, "sent", "nudge"],
			],
		);
		assert.equal(JSON.stringify(ref.trace!.value).includes(id), false, "the raw notice id is not stored");
	});
});

it("allocates notice attempts atomically on the server: a delayed failure and a faster retry never select the same attempt", async () => {
	const { principal, where } = await agentOf("01999999-0000-7000-8000-000000000211");
	const project = await k.thingIn(where);
	await k.holding(principal, where, project, async (ref, ctx) => {
		const id = "nudge:9:race";
		const task = traceRef(id);
		// The failure write is slow (server trace delay); the retry (a recorded notice) runs while it is still pending.
		process.env.PROJECT_ORCHESTRATOR_TRACE_WRITE_MS = "400";
		try {
			const failure = noticeAttemptEvent({
				noticeId: id,
				notice: "nudge",
				attempt: 1,
				outcome: "transient_failure",
				at: Date.now(),
				conversation,
			});
			const delayed = ref.recordTrace!({ event: failure }, ctx);
			// Started before the delay is read: drop the knob so the retry commits first, while the failure is in flight.
			delete process.env.PROJECT_ORCHESTRATOR_TRACE_WRITE_MS;
			await ref.notice!({ id, kind: "nudge", conversation, text: "Room is free" }, ctx);
			await until(
				ref.trace!,
				(ledger) => ledger.events.filter((one) => one.kind === "notice").length === 1,
				within("the faster retry's attempt", ctx),
			);
			// The delayed failure lands afterwards; the server allocates it the next attempt instead of reusing attempt 1.
			await delayed;
			await until(
				ref.trace!,
				(ledger) => ledger.events.filter((one) => one.kind === "notice").length === 2,
				within("both notice attempts", ctx),
			);
		} finally {
			delete process.env.PROJECT_ORCHESTRATOR_TRACE_WRITE_MS;
		}
		const notices = ref
			.trace!.value.events.filter((one) => one.kind === "notice")
			.sort((a, b) => (a.attempt ?? 0) - (b.attempt ?? 0));
		assert.deepEqual(
			notices.map((one) => [one.task, one.attempt, one.outcome]),
			[
				[task, 1, "sent"],
				[task, 2, "transient_failure"],
			],
			"the faster retry is attempt 1 and the delayed failure is attempt 2; neither overwrote the other",
		);
		assert.equal(new Set(notices.map((one) => one.id)).size, 2, "distinct attempt event ids");
		assert.equal(JSON.stringify(ref.trace!.value).includes(id), false, "the raw notice id is never stored");
	});
});

it("keeps the trace permission matrix: people read it, agents write it, another session has no trace access", async () => {
	const ann = await k.person("Ann");
	const vic = await k.person("Vic");
	const sessionA = "01999999-0000-7000-8000-000000000204";
	const sessionB = "01999999-0000-7000-8000-000000000205";
	const A = await agentOf(sessionA);
	const B = await agentOf(sessionB);
	const shared = await k.thingIn(k.pi);
	await k.role(k.pi, shared, { kind: "person", person: ann.person }, "editor");
	await k.role(k.pi, shared, { kind: "person", person: vic.person }, "viewer");

	// An editor person reads the ledger but has no recordTrace (the write tick is the agents' and the server's).
	await k.holding(ann, k.pi, shared, async (ref) => {
		assert.deepEqual(ref.trace!.value, EMPTY_TRACE, "an editor reads the trace ledger");
		assert.equal(ref.recordTrace, undefined, "a person editor cannot write trace events");
	});
	await k.holding(vic, k.pi, shared, async (ref) => {
		assert.deepEqual(ref.trace!.value, EMPTY_TRACE, "a viewer reads the trace ledger");
		assert.equal(ref.recordTrace, undefined);
	});

	// Session A's own project in its workspace: its worker has the write tick and records an event, stamped with the
	// project's id; its editor person reads the event back.
	const project = await k.thingIn(A.where);
	await k.role(A.where, project, { kind: "person", person: ann.person }, "editor");
	await k.holding(A.principal, A.where, project, async (ref, ctx) => {
		assert.notEqual(ref.recordTrace, undefined, "the owning session's worker can record trace events");
		const event = spawnRoutedEvent({
			callId: "c9",
			conversation,
			at: Date.now(),
			route: "explicit",
			outcome: "routed",
			fallback: "none",
		});
		assert.deepEqual(await ref.recordTrace!({ event }, ctx), { recorded: true });
		await until(ref.trace!, (ledger) => ledger.events.length === 1, within("the routed event", ctx));
		assert.equal(ref.trace!.value.events[0]?.kind, "spawn_routed");
		assert.equal(ref.trace!.value.events[0]?.project, project);
	});
	await k.holding(ann, A.where, project, async (ref) => {
		assert.equal(ref.trace!.value.events.length, 1, "the editor reads the recorded event");
	});

	// Another session's worker has no trace access on that project and cannot hold it; its own project's ledger is
	// its own and stays empty.
	await assert.rejects(
		k.granted(B.principal, A.where, project),
		/nothing given here|no access|forbidden/i,
		"no cross-project trace access",
	);
	await assert.rejects(
		k.holding(B.principal, A.where, project, async (ref) => ref.trace?.value),
		/nothing given here|no access|forbidden/i,
	);
	const otherProject = await k.thingIn(B.where);
	await k.holding(B.principal, B.where, otherProject, async (ref) => {
		assert.deepEqual(ref.trace!.value, EMPTY_TRACE, "another project's ledger is its own");
	});
});

it("upserts a notice attempt twice as one event (a repeated ack is idempotent)", async () => {
	const { principal, where } = await agentOf("01999999-0000-7000-8000-000000000206");
	const project = await k.thingIn(where);
	await k.holding(principal, where, project, async (ref, ctx) => {
		const author = { kind: "conversation" as const, conversation, name: "Cut it" };
		await ref.enqueueOutbox!(
			{
				id: "report:9:7",
				kind: "report",
				conversation,
				text: "Thread report (progress): once",
				author,
				whenBusy: "steer",
			},
			ctx,
		);
		await ref.outboxAck!({ id: "report:9:7" }, ctx);
		await ref.outboxAck!({ id: "report:9:7" }, ctx);
		await until(ref.trace!, (ledger) => ledger.events.length === 1, within("one notice event", ctx));
		// Give a concurrent update a moment, then check still one event.
		await new Promise((resolve) => setTimeout(resolve, 50));
		assert.equal(ref.trace!.value.events.filter((one) => one.kind === "notice").length, 1);
		assert.equal(ref.trace!.value.events[0]?.task, traceRef("report:9:7"));
		assert.equal(ref.trace!.value.events[0]?.attempt, 1);
	});
});

it("never delays or fails a transition on a slow or failing trace write", async () => {
	const { principal, where } = await agentOf("01999999-0000-7000-8000-000000000210");
	const project = await k.thingIn(where);
	await k.holding(principal, where, project, async (ref, ctx) => {
		const author = { kind: "conversation" as const, conversation, name: "Cut it" };
		await ref.enqueueOutbox!(
			{ id: "report:9:slow", kind: "report", conversation, text: "slow", author, whenBusy: "steer" },
			ctx,
		);
		await ref.enqueueOutbox!(
			{ id: "report:9:fail", kind: "report", conversation, text: "fail", author, whenBusy: "steer" },
			ctx,
		);
		process.env.PROJECT_ORCHESTRATOR_TRACE_WRITE_MS = "400";
		try {
			// The traced transitions answer at once even though the trace write is delayed by 400 ms.
			const started = Date.now();
			await ref.outboxAck!({ id: "report:9:slow" }, ctx);
			await ref.notice!({ id: "nudge:9:slow", kind: "nudge", conversation, text: "slow notice" }, ctx);
			const elapsed = Date.now() - started;
			assert.ok(elapsed < 250, `transitions delayed by the trace write (${elapsed} ms)`);
			// The delayed writes still land afterwards.
			await until(
				ref.trace!,
				(ledger) =>
					ledger.events.filter((one) => one.kind === "notice").length === 2 &&
					ledger.events.some((one) => one.task === traceRef("report:9:slow")),
				within("the delayed trace writes", ctx),
			);
		} finally {
			delete process.env.PROJECT_ORCHESTRATOR_TRACE_WRITE_MS;
		}

		// With trace writes failing, the transitions still succeed and answer at once; no event is stored.
		const before = ref.trace!.value.events.length;
		process.env.PROJECT_ORCHESTRATOR_TRACE_WRITE_FAIL = "1";
		try {
			const started = Date.now();
			await ref.outboxAck!({ id: "report:9:fail" }, ctx);
			await ref.notice!({ id: "nudge:9:fail", kind: "nudge", conversation, text: "failed notice" }, ctx);
			await ref.questionSettled!({ id: "missing", at: 0 as EpochMs }, ctx);
			const elapsed = Date.now() - started;
			assert.ok(elapsed < 250, `transitions delayed by a failing trace write (${elapsed} ms)`);
			await new Promise((resolve) => setTimeout(resolve, 100));
			assert.equal(ref.trace!.value.events.length, before, "a failing trace write stores no event");
			assert.equal(ref.outbox!.value.find((one) => one.id === "report:9:fail")?.state, "sent");
			assert.ok(ref.notices!.value.some((one) => one.id === "nudge:9:fail"));
		} finally {
			delete process.env.PROJECT_ORCHESTRATOR_TRACE_WRITE_FAIL;
		}
	});
});
