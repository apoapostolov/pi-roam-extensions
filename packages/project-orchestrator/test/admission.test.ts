// Durable admission as pure functions: reservations, the open-thread and executing quotas, the bounded dispatch-intent
// queue with prerequisites, priority and aging, lease expiry with bounded requeues, and reconciliation against the
// session's conversations (rest, archive, gone, recovered attach).
import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	ADMISSION_DISPATCH_ID_MAX,
	ADMISSION_REASON_MAX,
	ADMISSION_TIMING,
	ADMISSION_WAITING_MAX,
	type AdmissionInventory,
	type AdmissionLimits,
	type AdmissionSnapshot,
	type AdmissionTiming,
	type AdmitRequest,
	admissionTiming,
	admit,
	attachReservation,
	attemptFence,
	cancelIntent,
	checkDependencies,
	claimStart,
	clampReason,
	counts,
	dispatchKeyOf,
	EMPTY_ADMISSIONS,
	effectivePriority,
	eligibleIntents,
	executingNow,
	failReservation,
	openNow,
	promote,
	reconcile,
	releaseReservation,
	startDispatchId,
} from "../src/shared/admission.ts";

const caller = "1" as ConversationKey;
const timing: AdmissionTiming = { leaseMs: 1_000, restMs: 100, goneMs: 500, ageMs: 100, ageStep: 3, maxAttempts: 3 };
const limits = (maxThreads = 0, maxExecuting = 0): AdmissionLimits => ({ maxThreads, maxExecuting });
const inventory = (over: Partial<AdmissionInventory> = {}): AdmissionInventory => ({
	open: 0,
	openNames: [],
	busy: [],
	...over,
});
const snapshot = (over: Partial<AdmissionSnapshot> = {}): AdmissionSnapshot => ({
	known: true,
	open: [],
	archived: [],
	busy: [],
	...over,
});
const request = (over: Partial<AdmitRequest> = {}): AdmitRequest => ({
	id: "op1",
	name: "Cut it",
	caller,
	task: "Cut the film.",
	context: "fresh",
	dependsOn: [],
	priority: 0,
	...over,
});
const conv = (value: string) => value as ConversationKey;

it("admits a spawn into a reserved slot with a durable intent, and attaches it to its thread", () => {
	const admitted = admit(
		EMPTY_ADMISSIONS,
		request({ role: "coding", priority: 2 }),
		inventory(),
		limits(2, 2),
		100,
		timing,
	);
	assert.equal(admitted.result.admitted, true);
	assert.equal(admitted.result.queued, false);
	assert.equal(admitted.result.state, "reserved");
	assert.equal(admitted.result.id, "op1");
	assert.equal(admitted.result.reason, "");
	assert.deepEqual(admitted.result.counts, { reserved: 1, attached: 0, executing: 1, waiting: 0, failed: 0 });
	const [reservation] = admitted.admissions.reservations;
	assert.equal(reservation?.state, "reserved");
	assert.equal(reservation?.id, "op1");
	assert.equal(reservation?.name, "Cut it");
	assert.equal(reservation?.at, 100);
	assert.equal(reservation?.leaseUntil, 1_100);
	assert.equal(reservation?.caller, caller);
	const [intent] = admitted.admissions.queue;
	assert.equal(intent?.state, "reserved");
	assert.equal(intent?.task, "Cut the film.");
	assert.equal(intent?.role, "coding");
	assert.equal(intent?.context, "fresh");
	assert.equal(intent?.priority, 2);
	assert.equal(intent?.queuedAt, 100);
	assert.equal(intent?.reservationAt, 100);
	assert.equal(intent?.attempts, 0);
	assert.equal(intent?.by, caller);

	const attached = attachReservation(
		admitted.admissions,
		"op1",
		attemptFence(admitted.admissions, "op1"),
		conv("t1"),
		150,
	);
	assert.equal(attached.result.attached, true);
	assert.equal(attached.admissions.reservations[0]?.state, "attached");
	assert.equal(attached.admissions.reservations[0]?.conversation, "t1");
	assert.equal(attached.admissions.reservations[0]?.attachedAt, 150);
	assert.equal(attached.admissions.queue[0]?.state, "attached");
	// Attaching the same reservation to the same conversation again is idempotent.
	assert.equal(
		attachReservation(attached.admissions, "op1", attemptFence(attached.admissions, "op1"), conv("t1"), 160).result
			.attached,
		true,
	);
	assert.equal(
		attachReservation(attached.admissions, "op1", attemptFence(attached.admissions, "op1"), conv("other"), 160).result
			.attached,
		false,
	);
});

it("claims the admitted attempt once: a second admission loses without touching it, and a terminal replay is refused", () => {
	const first = admit(EMPTY_ADMISSIONS, request(), inventory(), limits(1, 1), 100, timing);
	assert.equal(first.result.admitted, true);
	assert.equal(first.admissions.reservations[0]?.claimedAt, 100);
	assert.equal(first.admissions.reservations[0]?.claimedBy, "spawn");
	// The same operation id again is a loser: the attempt is already claimed, so it must not dispatch a second time.
	const replay = admit(first.admissions, request(), inventory(), limits(1, 1), 110, timing);
	assert.equal(replay.result.admitted, false);
	assert.equal(replay.result.replay, true);
	assert.equal(replay.result.state, "reserved");
	assert.equal(replay.result.dispatchId, "start:op1:1");
	assert.match(replay.result.reason, /already being started \(dispatch start:op1:1\)/);
	assert.deepEqual(replay.admissions, first.admissions, "the claimed attempt is untouched");
	assert.equal(replay.admissions.reservations.length, 1);
	assert.equal(replay.admissions.queue.length, 1);

	// A spawn whose admission already failed is refused with its state and reason (never queued again).
	const failed = failReservation(
		first.admissions,
		"op1",
		attemptFence(first.admissions, "op1"),
		"the spawn failed",
		120,
	);
	assert.equal(failed.result.failed, true);
	assert.equal(failed.admissions.reservations[0]?.state, "cancelled");
	assert.equal(failed.admissions.queue[0]?.state, "failed");
	const again = admit(failed.admissions, request(), inventory(), limits(1, 1), 130, timing);
	assert.equal(again.result.admitted, false);
	assert.equal(again.result.replay, true);
	assert.equal(again.result.state, "failed");
	assert.match(again.result.reason, /this spawn's admission failed: the spawn failed/);
	assert.equal(again.admissions.reservations.length, 1, "no second reservation");
});

it("queues a spawn past a full quota and reuses the waiting intent of the same name", () => {
	const queued = admit(
		EMPTY_ADMISSIONS,
		request({ id: "op1", name: "Cut it", task: "First task" }),
		inventory({ open: 1, openNames: ["Existing"] }),
		limits(1, 0),
		100,
		timing,
	);
	assert.equal(queued.result.admitted, false);
	assert.equal(queued.result.queued, true);
	assert.equal(queued.result.state, "waiting");
	assert.equal(queued.result.id, "op1");
	assert.match(queued.result.reason, /all 1 open thread slot is in use \(1 open\)/);
	assert.equal(queued.admissions.queue[0]?.state, "waiting");
	assert.equal(queued.admissions.queue[0]?.task, "First task");
	assert.deepEqual(queued.result.counts, { reserved: 0, attached: 0, executing: 0, waiting: 1, failed: 0 });
	assert.equal(queued.admissions.reservations.length, 0);

	// Another spawn of the same name (a new call id) reuses the waiting intent instead of duplicating it.
	const retry = admit(
		queued.admissions,
		request({ id: "op2", name: "Cut it", task: "Better task", priority: 3 }),
		inventory({ open: 1, openNames: ["Existing"] }),
		limits(1, 0),
		200,
		timing,
	);
	assert.equal(retry.result.queued, true);
	assert.equal(retry.result.id, "op1", "the existing waiting intent id is reused");
	assert.equal(retry.admissions.queue.length, 1);
	assert.equal(retry.admissions.queue[0]?.task, "Better task");
	assert.equal(retry.admissions.queue[0]?.priority, 3);
	assert.equal(retry.admissions.queue[0]?.queuedAt, 100, "the queue time is kept");

	// A reserved intent of the same name with another id is refused as already admitted.
	const admitted = admit(retry.admissions, request({ id: "op1" }), inventory({ open: 0 }), limits(1, 0), 300, timing);
	assert.equal(admitted.result.admitted, true);
	const clash = admit(
		admitted.admissions,
		request({ id: "op3", name: "Cut it" }),
		inventory({ open: 0 }),
		limits(1, 0),
		310,
		timing,
	);
	assert.equal(clash.result.admitted, false);
	assert.equal(clash.result.queued, false);
	assert.equal(clash.result.id, "op1");
	assert.match(clash.result.reason, /already admitted and about to start as intent op1; start it with start_intent/);
});

it("keeps open-thread inventory and executing slots as separate quotas, counting unmanaged busy threads", () => {
	// Executing capacity 1: the first spawn reserves the slot and attaches to its thread.
	const first = admit(
		EMPTY_ADMISSIONS,
		request({ id: "op1", name: "Cut it" }),
		inventory(),
		limits(5, 1),
		100,
		timing,
	);
	assert.equal(first.result.admitted, true);
	const running = attachReservation(
		first.admissions,
		"op1",
		attemptFence(first.admissions, "op1"),
		conv("t1"),
		110,
	).admissions;
	// The thread is busy: still one executing slot, and the open inventory holds t1.
	const busy = inventory({ open: 1, openNames: ["Cut it"], busy: ["t1"] });
	assert.equal(executingNow(running, busy), 1, "the attached busy thread is covered by its reservation");
	assert.equal(openNow(running, busy), 1);
	const second = admit(running, request({ id: "op2", name: "Trim it" }), busy, limits(5, 1), 200, timing);
	assert.equal(second.result.queued, true);
	assert.match(second.result.reason, /all 1 executing slot is in use \(1 executing\)/);
	// Open threads are not full: only the executing quota stopped it.
	assert.equal(openNow(second.admissions, busy), 1);

	// A thread started outside admission (a person's) is busy and unmanaged: it counts as an executing slot.
	const unmanaged = admit(
		EMPTY_ADMISSIONS,
		request({ id: "op3", name: "Other" }),
		inventory({ open: 1, openNames: ["Manual"], busy: ["t9"] }),
		limits(5, 1),
		200,
		timing,
	);
	assert.equal(unmanaged.result.queued, true);
	assert.match(unmanaged.result.reason, /executing slot/);
	assert.equal(executingNow(EMPTY_ADMISSIONS, inventory({ busy: ["t9"] })), 1);

	// An idle attached thread (rested past the rest grace) frees the slot: the sweep releases it, then promote admits op2.
	const rested = reconcile(
		second.admissions,
		snapshot({ open: [{ conversation: "t1", name: "Cut it", busy: false, lastActivityAt: 100 as EpochMs }] }),
		timing,
		200,
	);
	assert.equal(rested.events[0]?.kind, "released");
	const free = rested.admissions;
	const promoted = promote(free, snapshot(), limits(5, 1), timing, 210);
	assert.deepEqual(
		promoted.promoted.map((one) => one.id),
		["op2"],
	);
	assert.equal(counts(promoted.admissions).executing, 1);
	assert.equal(counts(promoted.admissions).waiting, 0);
	// The open-thread quota still counts the open inventory: two open threads at maxThreads 2 queues the next one.
	const fourth = admit(
		promoted.admissions,
		request({ id: "op4", name: "Colour" }),
		inventory({ open: 2, openNames: ["Cut it", "Trim it"] }),
		limits(2, 0),
		220,
		timing,
	);
	assert.equal(fourth.result.queued, true);
	// The promoted intent still holds a reserved (not yet attached) slot, so it counts toward the open quota too.
	assert.match(fourth.result.reason, /all 2 open thread slots are in use \(3 open\)/);
});

it("waits for prerequisites and fails when one fails or names nothing", () => {
	// Nothing named "Build": the intent fails at once with a clear reason.
	const unknown = admit(
		EMPTY_ADMISSIONS,
		request({ id: "op-b", name: "Test", dependsOn: ["Build"] }),
		inventory(),
		limits(0, 0),
		100,
		timing,
	);
	assert.equal(unknown.result.admitted, false);
	assert.equal(unknown.result.queued, false);
	assert.equal(unknown.result.state, "failed");
	assert.match(unknown.result.reason, /no thread or queued work is named "Build" \(after\)/);

	// "Build" is already an open thread: satisfied, so the dependent spawn is admitted right away.
	const openDep = admit(
		EMPTY_ADMISSIONS,
		request({ id: "op-b2", name: "Test", dependsOn: ["Build"] }),
		inventory({ open: 1, openNames: ["Build"] }),
		limits(0, 0),
		100,
		timing,
	);
	assert.equal(openDep.result.admitted, true);

	// "Build" is queued (waiting) in the same queue: the dependent waits for it to start.
	const waiting = admit(
		EMPTY_ADMISSIONS,
		request({ id: "op-build", name: "Build" }),
		inventory({ open: 1, openNames: ["Existing"] }),
		limits(1, 0),
		100,
		timing,
	);
	assert.equal(waiting.result.queued, true);
	const dep = admit(
		waiting.admissions,
		request({ id: "op-test", name: "Test", dependsOn: ["Build"] }),
		inventory({ open: 1, openNames: ["Existing"] }),
		limits(1, 0),
		110,
		timing,
	);
	assert.equal(dep.result.queued, true);
	assert.match(dep.result.reason, /waiting for "Build" to start/);
	assert.equal(dep.admissions.queue.find((one) => one.id === "op-test")?.state, "waiting");

	// A reserved prerequisite is not started yet: still pending.
	const reserved = admit(
		dep.admissions,
		request({ id: "op-build", name: "Build" }),
		inventory({ open: 0 }),
		limits(1, 0),
		200,
		timing,
	);
	assert.equal(reserved.result.admitted, true);
	assert.deepEqual(
		promote(reserved.admissions, snapshot(), limits(1, 0), timing, 210).promoted,
		[],
		"a dependent of a reserved (not yet attached) intent waits",
	);
	// Once attached it counts as started: promote admits the dependent.
	const started = attachReservation(
		reserved.admissions,
		"op-build",
		attemptFence(reserved.admissions, "op-build"),
		conv("b1"),
		220,
	).admissions;
	const promoted = promote(
		started,
		snapshot({ open: [{ conversation: "b1", name: "Build", busy: true, lastActivityAt: 220 as EpochMs }] }),
		limits(2, 0),
		timing,
		230,
	);
	assert.deepEqual(
		promoted.promoted.map((one) => one.id),
		["op-test"],
	);
	// A failed prerequisite fails the dependent when promotion runs.
	const failedBuild = failReservation(
		reserved.admissions,
		"op-build",
		attemptFence(reserved.admissions, "op-build"),
		"the spawn failed",
		230,
	).admissions;
	const afterFail = promote(failedBuild, snapshot(), limits(1, 0), timing, 240);
	assert.deepEqual(afterFail.promoted, []);
	assert.equal(afterFail.failed.length, 1);
	assert.equal(afterFail.failed[0]?.id, "op-test");
	assert.match(afterFail.failed[0]?.reason ?? "", /its prerequisite "Build" failed: the spawn failed/);
	assert.equal(afterFail.admissions.queue.find((one) => one.id === "op-test")?.state, "failed");
	// Direct admission of a dependent whose prerequisite failed is refused with the same reason.
	const direct = admit(
		failedBuild,
		request({ id: "op-test-2", name: "Test again", dependsOn: ["Build"] }),
		inventory(),
		limits(0, 0),
		250,
		timing,
	);
	assert.equal(direct.result.state, "failed");
	assert.match(direct.result.reason, /prerequisite "Build" failed/);
});

it("orders waiting intents by priority with deterministic aging, then queue time and id", () => {
	assert.equal(effectivePriority({ priority: 1, queuedAt: 0 } as never, 250, timing), 3);
	// Fill one executing slot with an unmanaged busy thread so every spawn queues.
	const busy = inventory({ busy: ["t9"] });
	let state = EMPTY_ADMISSIONS;
	const queue = (id: string, name: string, priority: number, at: number) => {
		const done = admit(state, request({ id, name, priority }), busy, limits(0, 1), at, timing);
		state = done.admissions;
		return done;
	};
	queue("op-low", "Low", -1, 0);
	queue("op-high", "High", 5, 10);
	queue("op-mid", "Mid", 0, 20);
	queue("op-high2", "High two", 5, 30);
	const ordered = eligibleIntents(state, snapshot({ busy: ["t9"] }), 1_000, timing);
	assert.deepEqual(
		ordered.map((one) => one.id),
		["op-high", "op-high2", "op-mid", "op-low"],
		"equal priorities keep queue order; aging caps at +3",
	);
	// With the unmanaged thread resting, capacity is free for two promotions in priority order.
	const promoted = promote(state, snapshot(), limits(0, 2), timing, 1_000);
	assert.deepEqual(
		promoted.promoted.map((one) => one.id),
		["op-high", "op-high2"],
	);
	assert.equal(counts(promoted.admissions).executing, 2);
	const more = promote(promoted.admissions, snapshot(), limits(0, 2), timing, 1_010);
	assert.deepEqual(more.promoted, [], "capacity full");
	assert.equal(counts(more.admissions).waiting, 2);
});

it("bounds the waiting queue and refuses the next spawn instead of dropping queued intents", () => {
	const busy = inventory({ busy: ["t9"] });
	let state = EMPTY_ADMISSIONS;
	for (let at = 0; at < ADMISSION_WAITING_MAX; at++) {
		const done = admit(state, request({ id: `op-${at}`, name: `Thread ${at}` }), busy, limits(0, 1), at, timing);
		assert.equal(done.result.queued, true);
		state = done.admissions;
	}
	assert.equal(counts(state).waiting, ADMISSION_WAITING_MAX);
	const full = admit(state, request({ id: "op-over", name: "One more" }), busy, limits(0, 1), 999, timing);
	assert.equal(full.result.admitted, false);
	assert.equal(full.result.queued, false);
	assert.match(full.result.reason, /the admission queue is full \(50 waiting intents\)/);
	assert.equal(counts(full.admissions).waiting, ADMISSION_WAITING_MAX, "no queued intent was dropped");
	assert.equal(
		full.admissions.queue.some((one) => one.id === "op-over"),
		false,
	);
});

it("expires a reserved lease, requeues the intent with bounded attempts, then fails it", () => {
	const admitted = admit(
		EMPTY_ADMISSIONS,
		request({ id: "op1", name: "Cut it" }),
		inventory(),
		limits(0, 0),
		0,
		timing,
	);
	const reserved = admitted.admissions;
	// The session inventory is unknown: the lease alone never expires a reservation.
	const unknown = reconcile(reserved, snapshot({ known: false }), timing, 5_000);
	assert.equal(unknown.events.length, 0);
	assert.equal(unknown.admissions.reservations[0]?.state, "reserved");
	// Before the lease ends nothing happens.
	assert.equal(reconcile(reserved, snapshot(), timing, 999).events.length, 0);

	// At expiry with no matching open thread: the reservation is cancelled and the intent requeued (attempt 1).
	const first = reconcile(reserved, snapshot(), timing, 1_000);
	assert.deepEqual(
		first.events.map((one) => one.kind),
		["requeued", "cancelled"],
	);
	assert.equal(first.admissions.reservations[0]?.state, "cancelled");
	assert.equal(first.admissions.queue[0]?.state, "waiting");
	assert.equal(first.admissions.queue[0]?.attempts, 1);
	assert.match(first.admissions.queue[0]?.reason ?? "", /retrying: the admission lease expired/);

	// The requeued intent can also be admitted again under its own operation id (start_intent's retry): the terminal
	// reservation is replaced, never duplicated.
	const readmitted = admit(
		first.admissions,
		request({ id: "op1", name: "Cut it" }),
		inventory(),
		limits(0, 0),
		1_005,
		timing,
	);
	assert.equal(readmitted.result.admitted, true);
	assert.deepEqual(
		readmitted.admissions.reservations.map((one) => [one.id, one.state]),
		[["op1", "reserved"]],
	);
	// Promotion gives it a fresh reservation; it expires again (attempt 2) and again (attempt 3 fails).
	const second = promote(first.admissions, snapshot(), limits(0, 0), timing, 1_010);
	assert.equal(second.promoted.length, 1);
	assert.deepEqual(
		second.admissions.reservations.map((one) => [one.id, one.state]),
		[["op1", "reserved"]],
	);
	const secondExpiry = reconcile(second.admissions, snapshot(), timing, 2_010);
	assert.equal(secondExpiry.admissions.queue[0]?.attempts, 2);
	assert.equal(secondExpiry.admissions.queue[0]?.state, "waiting");
	const third = promote(secondExpiry.admissions, snapshot(), limits(0, 0), timing, 2_020);
	assert.equal(third.promoted.length, 1);
	const last = reconcile(third.admissions, snapshot(), timing, 3_020);
	assert.equal(last.admissions.queue[0]?.state, "failed");
	assert.equal(last.admissions.queue[0]?.attempts, 3);
	assert.match(last.admissions.queue[0]?.reason ?? "", /gave up after 3 attempts: the admission lease expired/);
	assert.ok(last.events.some((one) => one.kind === "failed"));
	assert.equal(counts(last.admissions).waiting, 0);
});

it("recovers a restart between spawn and attach by matching an open thread of the same name", () => {
	const admitted = admit(
		EMPTY_ADMISSIONS,
		request({ id: "op1", name: "Cut it" }),
		inventory(),
		limits(0, 0),
		100,
		timing,
	);
	const found = reconcile(
		admitted.admissions,
		snapshot({ open: [{ conversation: "t5", name: "Cut it", busy: true, lastActivityAt: 120 as EpochMs }] }),
		timing,
		130,
	);
	assert.deepEqual(
		found.events.map((one) => one.kind),
		["attached"],
	);
	assert.equal(found.admissions.reservations[0]?.state, "attached");
	assert.equal(found.admissions.reservations[0]?.conversation, "t5");
	assert.equal(found.admissions.queue[0]?.state, "attached");
	// A thread active before the reservation was made is not a candidate (an older thread of the same name).
	const older = reconcile(
		admitted.admissions,
		snapshot({ open: [{ conversation: "old", name: "Cut it", busy: true, lastActivityAt: 50 as EpochMs }] }),
		timing,
		130,
	);
	assert.equal(older.events.length, 0);
	assert.equal(older.admissions.reservations[0]?.state, "reserved");
});

it("releases an attached slot after rest, archive or gone grace, only with session evidence", () => {
	const admitted = admit(
		EMPTY_ADMISSIONS,
		request({ id: "op1", name: "Cut it" }),
		inventory(),
		limits(0, 1),
		0,
		timing,
	);
	const attached = attachReservation(
		admitted.admissions,
		"op1",
		attemptFence(admitted.admissions, "op1"),
		conv("t1"),
		10,
	).admissions;

	// Busy: the slot stays.
	const busy = reconcile(
		attached,
		snapshot({
			open: [{ conversation: "t1", name: "Cut it", busy: true, lastActivityAt: 0 as EpochMs }],
			busy: ["t1"],
		}),
		timing,
		10_000,
	);
	assert.equal(busy.events.length, 0);
	assert.equal(busy.admissions.reservations[0]?.state, "attached");
	// Resting, within the grace (last activity 100, now 150, rest 100): stays.
	const resting = snapshot({
		open: [{ conversation: "t1", name: "Cut it", busy: false, lastActivityAt: 100 as EpochMs }],
	});
	assert.equal(reconcile(attached, resting, timing, 150).events.length, 0);
	// Resting past the grace: released as rested, the executing slot is free.
	const rested = reconcile(attached, resting, timing, 200);
	assert.equal(rested.events[0]?.kind, "released");
	assert.equal(rested.events[0]?.reason, "rested");
	assert.equal(rested.admissions.reservations[0]?.state, "released");
	assert.equal(executingNow(rested.admissions, inventory({ open: 1, openNames: ["Cut it"], busy: [] })), 0);

	// Archived: released only after the gone grace, counted from the archived row's last activity.
	const archived = snapshot({
		archived: [{ conversation: "t1", name: "Cut it", busy: false, lastActivityAt: 0 as EpochMs }],
	});
	assert.equal(reconcile(attached, archived, timing, 400).events.length, 0);
	const resolved = reconcile(attached, archived, timing, 500);
	assert.equal(resolved.events[0]?.reason, "archived");
	assert.equal(resolved.admissions.reservations[0]?.state, "released");

	// Gone entirely: released after the gone grace from its attach time.
	assert.equal(reconcile(attached, snapshot(), timing, 509).events.length, 0);
	const gone = reconcile(attached, snapshot(), timing, 510);
	assert.equal(gone.events[0]?.reason, "gone");
	// Without session evidence (known: false) nothing is released on time alone.
	assert.equal(reconcile(attached, snapshot({ known: false }), timing, 10_000).events.length, 0);
});

it("attaches late after a terminal reservation, and recreates a reservation from its intent", () => {
	// A spawn that reported failure cancelled its reservation, then the thread existed anyway: attached honestly.
	const admitted = admit(
		EMPTY_ADMISSIONS,
		request({ id: "op1", name: "Cut it" }),
		inventory(),
		limits(0, 1),
		100,
		timing,
	);
	const failed = failReservation(
		admitted.admissions,
		"op1",
		attemptFence(admitted.admissions, "op1"),
		"the spawn failed",
		110,
	).admissions;
	const late = attachReservation(failed, "op1", attemptFence(failed, "op1"), conv("t1"), 120);
	assert.equal(late.result.attached, true);
	assert.equal(late.admissions.reservations[0]?.state, "attached");
	assert.equal(late.admissions.reservations[0]?.conversation, "t1");
	assert.equal(late.admissions.queue[0]?.state, "attached");

	// A waiting intent whose reservation was never made attaches by creating its attached reservation.
	const waiting = admit(
		EMPTY_ADMISSIONS,
		request({ id: "op2", name: "Trim it" }),
		inventory({ busy: ["t9"] }),
		limits(0, 1),
		100,
		timing,
	).admissions;
	assert.equal(waiting.reservations.length, 0);
	const created = attachReservation(waiting, "op2", attemptFence(waiting, "op2"), conv("t2"), 130);
	assert.equal(created.result.attached, true);
	assert.equal(created.admissions.reservations[0]?.state, "attached");
	assert.equal(created.admissions.reservations[0]?.name, "Trim it");
	// An unknown id attaches nothing.
	assert.equal(
		attachReservation(EMPTY_ADMISSIONS, "nope", startDispatchId("nope"), conv("t3"), 130).result.attached,
		false,
	);
});

it("cancels waiting and reserved intents, releases reservations, but never marks a started thread cancelled", () => {
	const waiting = admit(
		EMPTY_ADMISSIONS,
		request({ id: "w1", name: "Wait" }),
		inventory({ busy: ["t9"] }),
		limits(0, 1),
		100,
		timing,
	).admissions;
	const cancelledWaiting = cancelIntent(waiting, "w1", attemptFence(waiting, "w1"), "not needed", 110);
	assert.equal(cancelledWaiting.result.cancelled, true);
	assert.equal(cancelledWaiting.admissions.queue[0]?.state, "cancelled");
	assert.equal(cancelledWaiting.admissions.queue[0]?.reason, "not needed");

	const admitted = admit(
		EMPTY_ADMISSIONS,
		request({ id: "r1", name: "Run" }),
		inventory(),
		limits(0, 1),
		100,
		timing,
	).admissions;
	const cancelledReserved = cancelIntent(admitted, "r1", attemptFence(admitted, "r1"), undefined, 110);
	assert.equal(cancelledReserved.result.cancelled, true);
	assert.equal(cancelledReserved.admissions.queue[0]?.state, "cancelled");
	assert.equal(cancelledReserved.admissions.reservations[0]?.state, "cancelled");
	assert.equal(counts(cancelledReserved.admissions).executing, 0);

	const started = attachReservation(admitted, "r1", attemptFence(admitted, "r1"), conv("t1"), 120).admissions;
	const refuse = cancelIntent(started, "r1", attemptFence(started, "r1"), "too late", 130);
	assert.equal(refuse.result.cancelled, false);
	assert.equal(refuse.result.state, "attached");
	assert.equal(refuse.admissions.queue[0]?.state, "attached");
	assert.equal(
		cancelIntent(EMPTY_ADMISSIONS, "unknown", startDispatchId("unknown"), undefined, 140).result.cancelled,
		false,
	);

	const released = releaseReservation(started, "r1", attemptFence(started, "r1"), "archived by a person", 150);
	assert.equal(released.result.released, true);
	assert.equal(released.admissions.reservations[0]?.state, "released");
	assert.equal(released.admissions.reservations[0]?.reason, "archived by a person");
	assert.equal(released.admissions.queue[0]?.state, "attached");
});

it("reads timings from the environment only with positive numbers", () => {
	assert.deepEqual(admissionTiming({}), ADMISSION_TIMING);
	const custom = admissionTiming({
		PROJECT_ORCHESTRATOR_ADMISSION_LEASE_MS: "250",
		PROJECT_ORCHESTRATOR_ADMISSION_REST_MS: "5",
		PROJECT_ORCHESTRATOR_ADMISSION_GONE_MS: "50",
		PROJECT_ORCHESTRATOR_ADMISSION_AGE_MS: "10",
	});
	assert.equal(custom.leaseMs, 250);
	assert.equal(custom.restMs, 5);
	assert.equal(custom.goneMs, 50);
	assert.equal(custom.ageMs, 10);
	assert.equal(custom.maxAttempts, ADMISSION_TIMING.maxAttempts);
	const junk = admissionTiming({
		PROJECT_ORCHESTRATOR_ADMISSION_LEASE_MS: "zero",
		PROJECT_ORCHESTRATOR_ADMISSION_REST_MS: "-3",
	});
	assert.equal(junk.leaseMs, ADMISSION_TIMING.leaseMs);
	assert.equal(junk.restMs, ADMISSION_TIMING.restMs);
});

it("counts attached reservations authoritatively when an open-thread observation is stale", () => {
	const admitted = admit(
		EMPTY_ADMISSIONS,
		request({ id: "op1", name: "Cut it" }),
		inventory(),
		limits(1, 0),
		100,
		timing,
	).admissions;
	const attached = attachReservation(admitted, "op1", attemptFence(admitted, "op1"), conv("t1"), 110).admissions;
	// Fresh observation: the attached thread is listed once; it is not counted twice.
	const fresh = inventory({ open: 1, openNames: ["Cut it"], openConversations: ["t1"] });
	assert.equal(openNow(attached, fresh), 1);
	const freshDecision = admit(attached, request({ id: "op2", name: "Trim it" }), fresh, limits(1, 0), 120, timing);
	assert.equal(freshDecision.result.admitted, false);
	assert.equal(freshDecision.result.queued, true);
	assert.match(freshDecision.result.reason, /all 1 open thread slot is in use \(1 open\)/);
	// A stale observation without conversation keys: the count is never less than the attached reservations.
	const staleCount = inventory({ open: 0, openNames: [] });
	assert.equal(openNow(attached, staleCount), 1);
	const staleCountDecision = admit(
		attached,
		request({ id: "op2", name: "Trim it" }),
		staleCount,
		limits(1, 0),
		120,
		timing,
	);
	assert.equal(staleCountDecision.result.queued, true);
	assert.match(staleCountDecision.result.reason, /all 1 open thread slot is in use \(1 open\)/);
	// A stale observation that dropped the attached thread (empty conversation list): the attached reservation counts,
	// so the spawn queues instead of overshooting the open-thread limit.
	const stale = inventory({ open: 0, openNames: [], openConversations: [] });
	assert.equal(openNow(attached, stale), 1);
	const staleDecision = admit(attached, request({ id: "op2", name: "Trim it" }), stale, limits(1, 0), 120, timing);
	assert.equal(staleDecision.result.admitted, false);
	assert.equal(staleDecision.result.queued, true);
	assert.match(staleDecision.result.reason, /all 1 open thread slot is in use \(1 open\)/);
	assert.equal(
		staleDecision.admissions.reservations.some((one) => one.id === "op2"),
		false,
		"no overshoot reservation",
	);
	// A stale list holding another open thread counts both it and the attached reservation.
	assert.equal(openNow(attached, inventory({ open: 1, openNames: ["Other"], openConversations: ["t9"] })), 2);
	// Promotion against a stale snapshot that dropped the attached thread cannot overshoot either.
	const queued = staleDecision.admissions;
	const promoted = promote(queued, snapshot({ open: [] }), limits(1, 0), timing, 130);
	assert.deepEqual(promoted.promoted, []);
	assert.equal(
		promoted.admissions.reservations.some((one) => one.id === "op2" && one.state === "reserved"),
		false,
	);
	assert.equal(promoted.admissions.queue.find((one) => one.id === "op2")?.state, "waiting");
	// With the attached thread rested and its slot released, a promotion can proceed again.
	const released = reconcile(
		attached,
		snapshot({ open: [{ conversation: "t1", name: "Cut it", busy: false, lastActivityAt: 0 as EpochMs }] }),
		timing,
		500,
	).admissions;
	const freed = promote(
		{ ...queued, reservations: released.reservations },
		snapshot({ open: [] }),
		limits(1, 0),
		timing,
		510,
	);
	assert.deepEqual(
		freed.promoted.map((one) => one.id),
		["op2"],
	);
});

it("clamps composed reasons to the stored 300-character bound", () => {
	const longName = "N".repeat(200);
	const longReason = "R".repeat(300);
	const base = admit(
		EMPTY_ADMISSIONS,
		request({ id: "long", name: longName }),
		inventory(),
		limits(0, 1),
		100,
		timing,
	).admissions;
	const failed = failReservation(base, "long", attemptFence(base, "long"), longReason, 110).admissions;
	assert.equal(failed.queue[0]?.reason?.length, 300);
	assert.equal(failed.reservations[0]?.reason?.length, 300);
	// A dependent after that failed prerequisite: the composed text would exceed 500 characters and is clamped.
	const dependent = admit(
		failed,
		request({ id: "dep", name: "Test", dependsOn: [longName] }),
		inventory(),
		limits(0, 0),
		120,
		timing,
	);
	assert.equal(dependent.result.state, "failed");
	assert.ok(dependent.result.reason.length <= ADMISSION_REASON_MAX);
	const stored = dependent.admissions.queue.find((one) => one.id === "dep");
	assert.ok((stored?.reason ?? "").length <= ADMISSION_REASON_MAX);
	assert.match(dependent.result.reason, /^its prerequisite "NNN/);
	assert.ok(dependent.result.reason.endsWith("…"));
	// A reserved same-name clash with a long name and id is clamped in the result too.
	const reserved = admit(
		EMPTY_ADMISSIONS,
		request({ id: longName, name: longName }),
		inventory(),
		limits(0, 0),
		100,
		timing,
	).admissions;
	const clash = admit(reserved, request({ id: "other", name: longName }), inventory(), limits(0, 0), 110, timing);
	assert.equal(clash.result.state, "reserved");
	assert.equal(clash.result.admitted, false);
	assert.ok(clash.result.reason.length <= ADMISSION_REASON_MAX);
	assert.equal(clash.result.reason, clampReason(clash.result.reason));
	// clampReason leaves short text alone and cuts long text to the bound.
	assert.equal(clampReason("short"), "short");
	assert.equal(clampReason("x".repeat(400)).length, ADMISSION_REASON_MAX);
	assert.ok(clampReason("x".repeat(400)).endsWith("…"));
});

it("claims a reserved start atomically once, and reports an attached start's conversation idempotently", () => {
	// A promoted attempt is unclaimed until one caller claims it.
	const waiting0 = admit(
		EMPTY_ADMISSIONS,
		request({ id: "op1", name: "Cut it" }),
		inventory({ busy: ["t9"] }),
		limits(0, 1),
		100,
		timing,
	).admissions;
	const reserved = promote(waiting0, snapshot(), limits(0, 1), timing, 150).admissions;
	assert.equal(reserved.reservations[0]?.state, "reserved");
	assert.equal(reserved.reservations[0]?.claimedAt, undefined);
	const first = claimStart(reserved, "op1", 200);
	assert.equal(first.result.claimed, true);
	assert.equal(first.result.id, "op1");
	assert.equal(first.result.name, "Cut it");
	assert.equal(first.result.state, "reserved");
	assert.equal(first.result.dispatchId, startDispatchId("op1", 1));
	assert.equal(first.result.dispatchId, "start:op1:1");
	assert.equal(first.admissions.reservations[0]?.dispatchId, "start:op1:1");
	assert.equal(first.admissions.queue[0]?.generation, 1);
	assert.equal(first.admissions.reservations[0]?.claimedAt, 200);
	assert.equal(first.admissions.reservations[0]?.claimedBy, "start");
	// A second concurrent claim loses: it never changes the reservation and names the existing dispatch.
	const second = claimStart(first.admissions, "op1", 210);
	assert.equal(second.result.claimed, false);
	assert.equal(second.result.state, "reserved");
	assert.equal(second.result.dispatchId, "start:op1:1");
	assert.match(second.result.reason, /already being started \(dispatch start:op1:1\)/);
	assert.deepEqual(second.admissions, first.admissions);
	// Once attached, a repeated start reports its conversation (idempotent) and never claims again.
	const attached = attachReservation(
		first.admissions,
		"op1",
		attemptFence(first.admissions, "op1"),
		conv("t1"),
		220,
	).admissions;
	const repeat = claimStart(attached, "op1", 230);
	assert.equal(repeat.result.claimed, false);
	assert.equal(repeat.result.state, "attached");
	assert.equal(repeat.result.conversation, "t1");
	assert.equal(repeat.result.dispatchId, "start:op1:1");
	assert.match(repeat.result.reason, /already started/);
	// An expired lease, a waiting intent and an unknown id cannot be claimed.
	const expired = claimStart(reserved, "op1", 1_200);
	assert.equal(expired.result.claimed, false);
	assert.match(expired.result.reason, /expired/);
	const waiting = admit(
		EMPTY_ADMISSIONS,
		request({ id: "w", name: "Wait" }),
		inventory({ busy: ["t9"] }),
		limits(0, 1),
		100,
		timing,
	).admissions;
	const notReserved = claimStart(waiting, "w", 110);
	assert.equal(notReserved.result.claimed, false);
	assert.equal(notReserved.result.state, "waiting");
	const unknown = claimStart(EMPTY_ADMISSIONS, "nope", 110);
	assert.equal(unknown.result.claimed, false);
	assert.equal(unknown.result.name, "");
	// The dispatch key never contains "/" and is stable for the intent; ids are bounded.
	assert.equal(dispatchKeyOf(startDispatchId("tool:1:abc/c2")), "start:tool:1:abc_c2:0");
	assert.equal(dispatchKeyOf(startDispatchId("tool:1:abc/c2")).includes("/"), false);
	assert.equal(startDispatchId("x".repeat(400)).length, ADMISSION_DISPATCH_ID_MAX);
});

it("keeps the started receipt after the slot is released, so a repeated start stays idempotent", () => {
	const reserved = admit(
		EMPTY_ADMISSIONS,
		request({ id: "op1", name: "Cut it" }),
		inventory(),
		limits(0, 1),
		100,
		timing,
	).admissions;
	const fence = attemptFence(reserved, "op1");
	const attached = attachReservation(reserved, "op1", fence, conv("t1"), 160).admissions;
	// The thread rests: the sweep releases its executing slot while the intent keeps its started state.
	const released = reconcile(
		attached,
		snapshot({ open: [{ conversation: "t1", name: "Cut it", busy: false, lastActivityAt: 0 as EpochMs }] }),
		timing,
		500,
	).admissions;
	assert.equal(released.reservations[0]?.state, "released");
	assert.equal(released.queue[0]?.state, "attached");
	// A repeated start_intent still answers the existing conversation without claiming or spawning again.
	const repeat = claimStart(released, "op1", 510);
	assert.equal(repeat.result.claimed, false);
	assert.equal(repeat.result.state, "attached");
	assert.equal(repeat.result.conversation, "t1");
	assert.equal(repeat.result.dispatchId, fence);
	assert.match(repeat.result.reason, /already started/);
	assert.deepEqual(repeat.admissions, released, "the repeat changed nothing");
});

it("fences attempts: an old attempt cannot attach, fail, release or cancel a newer one after lease expiry and re-promotion", () => {
	// Attempt 1: admitted, claimed, then the lease expires before its spawn settles; the intent requeues and is promoted
	// into a fresh attempt with a new dispatch id.
	const first = admit(EMPTY_ADMISSIONS, request({ id: "op1", name: "Cut it" }), inventory(), limits(0, 1), 0, timing);
	assert.equal(first.result.admitted, true);
	const oldFence = first.result.dispatchId;
	assert.equal(oldFence, "start:op1:1");
	const expired = reconcile(first.admissions, snapshot(), timing, 1_000).admissions;
	assert.equal(expired.queue[0]?.state, "waiting");
	const promoted = promote(expired, snapshot(), limits(0, 1), timing, 1_010);
	assert.deepEqual(
		promoted.promoted.map((one) => one.id),
		["op1"],
	);
	const fresh = promoted.admissions;
	const newFence = attemptFence(fresh, "op1");
	assert.equal(newFence, "start:op1:2");
	assert.notEqual(newFence, oldFence);
	assert.equal(fresh.reservations.find((one) => one.id === "op1")?.dispatchId, newFence);
	assert.equal(fresh.queue[0]?.generation, 2);
	// Every fenced call of the old attempt is refused and leaves the new attempt untouched.
	const staleAttach = attachReservation(fresh, "op1", oldFence, conv("old-thread"), 1_020);
	assert.equal(staleAttach.result.attached, false);
	assert.deepEqual(staleAttach.admissions, fresh, "a stale attach changed nothing");
	const staleFail = failReservation(fresh, "op1", oldFence, "old attempt failed", 1_021);
	assert.equal(staleFail.result.failed, false);
	assert.deepEqual(staleFail.admissions, fresh);
	const staleRelease = releaseReservation(fresh, "op1", oldFence, "old release", 1_022);
	assert.equal(staleRelease.result.released, false);
	assert.deepEqual(staleRelease.admissions, fresh);
	const staleCancel = cancelIntent(fresh, "op1", oldFence, "old cancel", 1_023);
	assert.equal(staleCancel.result.cancelled, false);
	assert.equal(staleCancel.result.state, "reserved");
	assert.deepEqual(staleCancel.admissions, fresh);
	// The new attempt's own calls work with its fence.
	const attached = attachReservation(fresh, "op1", newFence, conv("new-thread"), 1_030);
	assert.equal(attached.result.attached, true);
	assert.equal(attached.admissions.reservations.find((one) => one.id === "op1")?.conversation, "new-thread");
	// A stale fail arriving while the expired attempt waits for re-promotion does not kill the retried intent.
	const staleWaitingFail = failReservation(expired, "op1", oldFence, "old attempt failed", 1_005);
	assert.equal(staleWaitingFail.result.failed, false);
	assert.equal(staleWaitingFail.admissions.queue[0]?.state, "waiting");
	assert.equal(promote(staleWaitingFail.admissions, snapshot(), limits(0, 1), timing, 1_010).promoted.length, 1);
});

it("grants one claim per attempt: a direct retry and start_intent cannot both dispatch it", () => {
	// A promoted attempt is unclaimed; whichever of a direct admission and claimStart runs first claims it atomically.
	const waiting = admit(
		EMPTY_ADMISSIONS,
		request({ id: "op1", name: "Cut it" }),
		inventory({ busy: ["t9"] }),
		limits(0, 1),
		0,
		timing,
	).admissions;
	const reserved = promote(waiting, snapshot(), limits(0, 1), timing, 10).admissions;
	// Direct retry wins: it claims the promoted attempt.
	const direct = admit(
		reserved,
		request({ id: "op1", name: "Cut it", claim: "spawn" }),
		inventory(),
		limits(0, 1),
		20,
		timing,
	);
	assert.equal(direct.result.admitted, true);
	assert.equal(direct.result.replay, true);
	assert.equal(direct.admissions.reservations[0]?.claimedBy, "spawn");
	assert.equal(direct.admissions.reservations[0]?.claimedAt, 20);
	// start_intent now finds the claim and loses without changing or failing the winner.
	const lostStart = claimStart(direct.admissions, "op1", 21);
	assert.equal(lostStart.result.claimed, false);
	assert.match(lostStart.result.reason, /already being started \(dispatch start:op1:1\)/);
	assert.deepEqual(lostStart.admissions, direct.admissions);
	// The other order: start_intent claims first, and the direct retry loses without touching the winner.
	const waiting2 = admit(
		EMPTY_ADMISSIONS,
		request({ id: "op2", name: "Trim it" }),
		inventory({ busy: ["t9"] }),
		limits(0, 1),
		0,
		timing,
	).admissions;
	const reserved2 = promote(waiting2, snapshot(), limits(0, 1), timing, 10).admissions;
	const wonStart = claimStart(reserved2, "op2", 20);
	assert.equal(wonStart.result.claimed, true);
	assert.equal(wonStart.admissions.reservations[0]?.claimedBy, "start");
	const lostDirect = admit(
		wonStart.admissions,
		request({ id: "op2", name: "Trim it", claim: "spawn" }),
		inventory(),
		limits(0, 1),
		21,
		timing,
	);
	assert.equal(lostDirect.result.admitted, false);
	assert.equal(lostDirect.result.state, "reserved");
	assert.match(lostDirect.result.reason, /already being started \(dispatch start:op2:1\)/);
	assert.deepEqual(lostDirect.admissions, wonStart.admissions, "the loser leaves the winner's reservation untouched");
	// A waiting intent raced by both: the admission that runs first claims it for its side; the other is refused.
	const waiting3 = admit(
		EMPTY_ADMISSIONS,
		request({ id: "op3", name: "Build" }),
		inventory({ busy: ["t9"] }),
		limits(0, 1),
		0,
		timing,
	).admissions;
	const byStart = admit(
		waiting3,
		request({ id: "op3", name: "Build", claim: "start" }),
		inventory(),
		limits(0, 1),
		30,
		timing,
	);
	assert.equal(byStart.result.admitted, true);
	assert.equal(byStart.admissions.reservations[0]?.claimedBy, "start");
	const bySpawn = admit(
		byStart.admissions,
		request({ id: "op3", name: "Build", claim: "spawn" }),
		inventory(),
		limits(0, 1),
		31,
		timing,
	);
	assert.equal(bySpawn.result.admitted, false);
	assert.match(bySpawn.result.reason, /already being started/);
	assert.deepEqual(bySpawn.admissions, byStart.admissions);
	// An attached attempt answers its conversation idempotently to either side, never a second dispatch.
	const attached = attachReservation(byStart.admissions, "op3", byStart.result.dispatchId, conv("t3"), 40).admissions;
	const directAfterAttach = admit(
		attached,
		request({ id: "op3", name: "Build", claim: "spawn" }),
		inventory(),
		limits(0, 1),
		50,
		timing,
	);
	assert.equal(directAfterAttach.result.admitted, false);
	assert.equal(directAfterAttach.result.state, "attached");
	assert.equal(directAfterAttach.result.conversation, "t3");
	const startAfterAttach = claimStart(attached, "op3", 51);
	assert.equal(startAfterAttach.result.claimed, false);
	assert.equal(startAfterAttach.result.conversation, "t3");
});

it("checks prerequisites against the newest intent of each name", () => {
	const base = admit(
		EMPTY_ADMISSIONS,
		request({ id: "a1", name: "Build" }),
		inventory(),
		limits(0, 0),
		100,
		timing,
	).admissions;
	const failed = failReservation(base, "a1", attemptFence(base, "a1"), "first try failed", 110).admissions;
	// A newer attempt of the same name (waiting) is what a prerequisite now means: pending, not failed.
	const newer = admit(
		failed,
		request({ id: "a2", name: "Build" }),
		inventory({ busy: ["t9"] }),
		limits(0, 1),
		200,
		timing,
	).admissions;
	assert.equal(checkDependencies(newer.queue, [], ["Build"], "self").ok, false);
	assert.deepEqual(checkDependencies(newer.queue, [], ["Build"], "self"), { ok: false, pending: "Build" });
	assert.deepEqual(
		checkDependencies(newer.queue, ["Build"], ["Build"], "self"),
		{ ok: false, pending: "Build" },
		"the newest intent wins over an open name",
	);
	assert.deepEqual(checkDependencies([], ["Build"], ["Build"], "self"), { ok: true });
	assert.deepEqual(checkDependencies([], [], ["Build"], "self"), {
		ok: false,
		failed: 'no thread or queued work is named "Build" (after)',
	});
});
