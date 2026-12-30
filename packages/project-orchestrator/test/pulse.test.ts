// Pulse's pure rules: the local daily and anchored-interval schedule math (DST gaps and overlaps, active hours),
// the single-flight planner with catch-up and missed slots, the state transitions (enable, pause, check now, claim,
// complete, fail, miss) and the deterministic read-only project-state snapshot with its diff.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import type { AskedEntry, Outputs, Pulls, Worktree } from "../contract.ts";
import {
	armPulseState,
	claimPulseState,
	completePulseState,
	emptyPulseState,
	failPulseState,
	localDayKey,
	missPulseState,
	nextPulseSlot,
	PULSE_CHANGES_MAX,
	PULSE_EVERY_MAX_MINUTES,
	PULSE_EVERY_MIN_MINUTES,
	PULSE_GRACE_MS,
	PULSE_HISTORY_KEPT,
	PULSE_LEASE_MS,
	PULSE_ON_TIME_MS,
	type PulseConfig,
	planPulse,
	pulseConfigProblem,
	pulseDiff,
	pulseSnapshot,
	resolveLocal,
	runPulseNowState,
	sanitizePulseOp,
	withPulseConfig,
	withPulsePaused,
} from "../src/shared/pulse.ts";

const config = (over: Partial<PulseConfig> = {}): PulseConfig => ({
	mode: "daily",
	time: "09:00",
	everyMinutes: 30,
	activeFrom: "",
	activeTo: "",
	zone: "Europe/Sofia",
	payload: "",
	...over,
});

const SOFIA_09 = Date.UTC(2026, 0, 15, 7, 0); // 09:00 in Sofia (UTC+2 in January)

it("computes the next daily slot in the named zone and keys it by the nominal local slot", () => {
	const before = nextPulseSlot(config(), SOFIA_09, Date.UTC(2026, 0, 15, 5, 0));
	assert.deepEqual(before, { at: SOFIA_09, slot: "daily:2026-01-15T09:00@Europe/Sofia" });
	// At 09:30 local the same day's slot has passed: the next is tomorrow's 09:00 local.
	const after = nextPulseSlot(config(), SOFIA_09, SOFIA_09 + 30 * 60_000);
	assert.deepEqual(after, {
		at: Date.UTC(2026, 0, 16, 7, 0),
		slot: "daily:2026-01-16T09:00@Europe/Sofia",
	});
	// The same wall-clock time in summer is one hour earlier in UTC (UTC+3).
	const summer = nextPulseSlot(config(), SOFIA_09, Date.UTC(2026, 6, 1, 0, 0));
	assert.deepEqual(summer, { at: Date.UTC(2026, 6, 1, 6, 0), slot: "daily:2026-07-01T09:00@Europe/Sofia" });
	// A daily time that is exactly "now" does not repeat today: strictly after now.
	const exact = nextPulseSlot(config(), SOFIA_09, Date.UTC(2026, 0, 15, 7, 0));
	assert.equal(exact?.at, Date.UTC(2026, 0, 16, 7, 0));
	assert.equal(localDayKey("Europe/Sofia", SOFIA_09), "2026-01-15");
});

it("maps a daily time skipped by the spring-forward DST gap to the first valid local instant after it", () => {
	// Europe/Sofia springs forward on 2026-03-29: 03:00 local becomes 04:00 local (01:00 UTC).
	const gap = resolveLocal("Europe/Sofia", 2026, 3, 29, 3, 30);
	assert.equal(gap, Date.UTC(2026, 2, 29, 1, 0), "the gap's transition instant (04:00 local)");
	const slot = nextPulseSlot(config({ time: "03:30" }), 0, Date.UTC(2026, 2, 28, 12, 0));
	assert.deepEqual(slot, {
		at: Date.UTC(2026, 2, 29, 1, 0),
		slot: "daily:2026-03-29T03:30@Europe/Sofia",
	});
	const clock = new Intl.DateTimeFormat("en-US", {
		timeZone: "Europe/Sofia",
		hourCycle: "h23",
		hour: "2-digit",
		minute: "2-digit",
		day: "2-digit",
		month: "2-digit",
	})
		.formatToParts(new Date(slot!.at))
		.filter((part) => part.type === "hour" || part.type === "minute")
		.map((part) => part.value)
		.join(":");
	assert.equal(clock, "04:00", "the stored instant is a valid local time after the gap");
});

it("maps the repeated local time in the fall-back DST overlap to its first occurrence only", () => {
	// Europe/Sofia falls back on 2026-10-25: 04:00 local becomes 03:00 local; 03:30 happens twice.
	const first = resolveLocal("Europe/Sofia", 2026, 10, 25, 3, 30);
	assert.equal(first, Date.UTC(2026, 9, 25, 0, 30), "the first 03:30, still on summer time (UTC+3)");
	const slot = nextPulseSlot(config({ time: "03:30" }), 0, Date.UTC(2026, 9, 24, 12, 0));
	assert.deepEqual(slot, {
		at: Date.UTC(2026, 9, 25, 0, 30),
		slot: "daily:2026-10-25T03:30@Europe/Sofia",
	});
	// Just after the first occurrence, the next slot is the following day (the second 03:30 is not a second check).
	const next = nextPulseSlot(config({ time: "03:30" }), 0, first! + 60_000);
	assert.equal(next?.at, Date.UTC(2026, 9, 26, 1, 30));
	assert.equal(next?.slot, "daily:2026-10-26T03:30@Europe/Sofia");
});

it("anchors the interval to its start and never shifts the phase for a late run", () => {
	const anchor = Date.UTC(2026, 0, 15, 9, 0);
	const interval = config({ mode: "interval", everyMinutes: 30, zone: "UTC" });
	const first = nextPulseSlot(interval, anchor, anchor);
	assert.ok(first !== undefined);
	assert.equal(first.at, Date.UTC(2026, 0, 15, 9, 30));
	assert.match(first.slot, /^interval:1:[0-9a-f]{8}@UTC$/);
	// 09:10 (before the first slot) still targets the first slot; 09:40 skips to the second.
	assert.equal(nextPulseSlot(interval, anchor, anchor + 10 * 60_000)?.at, Date.UTC(2026, 0, 15, 9, 30));
	assert.equal(nextPulseSlot(interval, anchor, anchor + 40 * 60_000)?.at, Date.UTC(2026, 0, 15, 10, 0));
	// A long gap after many missed intervals yields one fresh slot (never a pile): the first anchored slot after now.
	const later = nextPulseSlot(interval, anchor, anchor + 24 * 60 * 60_000 + 5 * 60_000);
	assert.equal(later?.at, Date.UTC(2026, 0, 16, 9, 30));
	assert.match(later?.slot ?? "", /^interval:49:/);
});

it("clamps an interval slot that lands outside the active hours to the next opening (including overnight)", () => {
	const anchor = Date.UTC(2026, 0, 15, 8, 30);
	const daytime = config({ mode: "interval", everyMinutes: 60, activeFrom: "09:00", activeTo: "17:00", zone: "UTC" });
	// Anchored slots: 09:30, 10:30, ... 16:30, 17:30 (outside), 18:30 (outside)... The 16:45 look at 17:30 clamps to
	// the next opening: 09:00 the next day.
	const at1645 = nextPulseSlot(daytime, anchor, Date.UTC(2026, 0, 15, 16, 45));
	assert.equal(at1645?.at, Date.UTC(2026, 0, 16, 9, 0));
	assert.match(at1645?.slot ?? "", /^interval:9:/);
	// Inside the window the anchor holds.
	assert.equal(nextPulseSlot(daytime, anchor, Date.UTC(2026, 0, 15, 10, 0))?.at, Date.UTC(2026, 0, 15, 10, 30));
	// An overnight window 22:00–06:00: a 06:30 slot clamps to 22:00 the same day.
	const night = config({ mode: "interval", everyMinutes: 60, activeFrom: "22:00", activeTo: "06:00", zone: "UTC" });
	const nightAnchor = Date.UTC(2026, 0, 15, 23, 0);
	assert.equal(nextPulseSlot(night, nightAnchor, Date.UTC(2026, 0, 16, 0, 0))?.at, Date.UTC(2026, 0, 16, 1, 0));
	const clamped = nextPulseSlot(night, nightAnchor, Date.UTC(2026, 0, 16, 6, 10));
	assert.equal(clamped?.at, Date.UTC(2026, 0, 16, 22, 0));
});

it("refuses invalid configurations plainly", () => {
	assert.equal(pulseConfigProblem(config()), undefined);
	assert.equal(
		pulseConfigProblem(config({ mode: "interval", everyMinutes: 60, activeFrom: "09:00", activeTo: "17:00" })),
		undefined,
	);
	assert.match(pulseConfigProblem(config({ zone: "" })) ?? "", /time zone/);
	assert.match(pulseConfigProblem(config({ zone: "Mars/Olympus" })) ?? "", /not a known time zone/);
	assert.match(pulseConfigProblem(config({ time: "9:00" })) ?? "", /HH:MM/);
	assert.match(pulseConfigProblem(config({ time: "25:00" })) ?? "", /HH:MM/);
	assert.match(
		pulseConfigProblem(config({ mode: "interval", everyMinutes: PULSE_EVERY_MIN_MINUTES - 1 })) ?? "",
		/between 15 and 1440/,
	);
	assert.match(
		pulseConfigProblem(config({ mode: "interval", everyMinutes: PULSE_EVERY_MAX_MINUTES + 1 })) ?? "",
		/between 15 and 1440/,
	);
	assert.match(
		pulseConfigProblem(config({ mode: "interval", everyMinutes: 30, activeFrom: "09:00", activeTo: "" })) ?? "",
		/both a start and an end/,
	);
	assert.match(
		pulseConfigProblem(config({ mode: "interval", everyMinutes: 30, activeFrom: "9:00", activeTo: "17:00" })) ?? "",
		/HH:MM/,
	);
	assert.equal(sanitizePulseOp("op 12/ab"), "op12ab");
	assert.equal(sanitizePulseOp("  "), undefined);
});

it("enables into the future, changes schedule with a new revision, clears on disable and pauses without catch-up", () => {
	const now = SOFIA_09 - 60 * 60_000; // 08:00 local
	let state = withPulseConfig(emptyPulseState(), { enabled: true, config: config() }, now);
	assert.equal(state.enabled, true);
	assert.equal(state.runtime.nextAt, SOFIA_09, "the first check is the next slot, never immediate");
	assert.equal(state.runtime.nextSlot, "daily:2026-01-15T09:00@Europe/Sofia");
	assert.equal(state.runtime.revision, 1);
	assert.deepEqual(state.history, []);

	// A schedule change re-arms from now under a new revision; nothing runs immediately.
	state = withPulseConfig(state, { enabled: true, config: config({ time: "10:00" }) }, now);
	assert.equal(state.runtime.nextAt, SOFIA_09 + 60 * 60_000);
	assert.equal(state.runtime.revision, 2);

	// Pausing clears the due slot and any pending manual check; resuming starts fresh from now.
	const pending = runPulseNowState(state, { runId: "pulse:p:manual:a", op: "a" }, now);
	assert.equal(pending.ok, true);
	state = pending.ok ? pending.state : state;
	assert.ok(state.runtime.pending !== undefined);
	const paused = withPulsePaused(state, true, now + 1_000);
	assert.equal(paused.paused, true);
	assert.equal(paused.runtime.nextAt, undefined);
	assert.equal(paused.runtime.nextSlot, undefined);
	assert.equal(paused.runtime.pending, undefined, "pause cancels a waiting manual check");
	// Resuming at 11:30 local (after 10:00) starts fresh: tomorrow 10:00, no catch-up for the paused time.
	const resumed = withPulsePaused(paused, false, SOFIA_09 + 2.5 * 60 * 60_000);
	assert.equal(resumed.paused, false);
	assert.equal(resumed.runtime.nextAt, Date.UTC(2026, 0, 16, 8, 0));

	// Disabling clears the next slot; enabling again waits for the next slot.
	let off = withPulseConfig(resumed, { enabled: false, config: resumed.config }, now);
	assert.equal(off.enabled, false);
	assert.equal(off.runtime.nextAt, undefined);
	off = withPulseConfig(off, { enabled: true, config: off.config }, now);
	assert.equal(off.runtime.nextAt, SOFIA_09 + 60 * 60_000);
});

it("refuses check-now while off or paused and coalesces a repeated request onto one pending check", () => {
	const now = SOFIA_09 - 60 * 60_000;
	const off = emptyPulseState();
	const refusedOff = runPulseNowState(off, { runId: "pulse:p:manual:a", op: "a" }, now);
	assert.equal(refusedOff.ok, false);
	assert.match(!refusedOff.ok ? refusedOff.problem : "", /off/);

	let state = withPulseConfig(off, { enabled: true, config: config() }, now);
	const paused = withPulsePaused(state, true, now);
	const refusedPaused = runPulseNowState(paused, { runId: "pulse:p:manual:a", op: "a" }, now);
	assert.equal(refusedPaused.ok, false);
	assert.match(!refusedPaused.ok ? refusedPaused.problem : "", /paused/);

	const first = runPulseNowState(state, { runId: "pulse:p:manual:a", op: "a" }, now);
	assert.ok(first.ok);
	assert.deepEqual(first.result, { id: "pulse:p:manual:a", state: "pending", created: true });
	state = first.state;
	// A second request (even with another key) coalesces onto the waiting one: one check, no backlog.
	const second = runPulseNowState(state, { runId: "pulse:p:manual:b", op: "b" }, now + 1_000);
	assert.ok(second.ok);
	assert.deepEqual(second.result, { id: "pulse:p:manual:a", state: "pending", created: false });
	assert.equal(second.state.runtime.pending?.runId, "pulse:p:manual:a");
});

it("allows a single in-flight claim, advances the next slot at claim time, and refuses a second claim", () => {
	const now = SOFIA_09 - 60 * 60_000;
	let state = withPulseConfig(emptyPulseState(), { enabled: true, config: config() }, now);
	const due = state.runtime.nextAt!;
	const slot = state.runtime.nextSlot!;
	// Not due yet: the claim refuses.
	const early = claimPulseState(state, {
		now: due - 1_000,
		runId: `pulse:p:${slot}`,
		trigger: "scheduled",
		slot,
		plannedAt: due,
	});
	assert.equal(early.claimed, false);
	const claim = claimPulseState(state, {
		now: due + 1_000,
		runId: `pulse:p:${slot}`,
		trigger: "scheduled",
		slot,
		plannedAt: due,
	});
	assert.equal(claim.claimed, true);
	state = claim.state;
	assert.equal(state.runtime.inFlight?.runId, `pulse:p:${slot}`);
	assert.equal(
		state.runtime.nextAt,
		Date.UTC(2026, 0, 16, 7, 0),
		"advanced at claim, so a crash never replays the slot",
	);
	const second = claimPulseState(state, {
		now: due + 2_000,
		runId: "pulse:p:other",
		trigger: "scheduled",
		slot: state.runtime.nextSlot!,
		plannedAt: state.runtime.nextAt!,
	});
	assert.equal(second.claimed, false, "single flight: a second claim while one is in flight is refused");
});

it("claims a pending manual check only for its exact run id and leaves the schedule alone", () => {
	const now = SOFIA_09 - 60 * 60_000;
	let state = withPulseConfig(emptyPulseState(), { enabled: true, config: config() }, now);
	const due = state.runtime.nextAt!;
	const requested = runPulseNowState(state, { runId: "pulse:p:manual:op1", op: "op1" }, now);
	assert.ok(requested.ok);
	state = requested.state;
	const forged = claimPulseState(state, {
		now,
		runId: "pulse:p:manual:other",
		trigger: "manual",
		slot: "other",
		plannedAt: now,
	});
	assert.equal(forged.claimed, false);
	const claim = claimPulseState(state, {
		now,
		runId: "pulse:p:manual:op1",
		trigger: "manual",
		slot: "op1",
		plannedAt: now,
	});
	assert.equal(claim.claimed, true);
	assert.equal(claim.state.runtime.pending, undefined);
	assert.equal(claim.state.runtime.inFlight?.trigger, "manual");
	assert.equal(claim.state.runtime.inFlight?.slot, "op1");
	assert.equal(claim.state.runtime.nextAt, due, "check now does not shift the regular schedule");
});

it("records a completed check once, updates the observation, and ignores a late completion for another claim", () => {
	const now = SOFIA_09 - 60 * 60_000;
	let state = withPulseConfig(emptyPulseState(), { enabled: true, config: config() }, now);
	const due = state.runtime.nextAt!;
	const slot = state.runtime.nextSlot!;
	const runId = `pulse:p:${slot}`;
	state = claimPulseState(state, { now: due, runId, trigger: "scheduled", slot, plannedAt: due }).state;
	const early = completePulseState(state, {
		now: due + 500,
		runId: "pulse:p:someone-else",
		outcome: "quiet",
		summary: "nope",
		changes: [],
	});
	assert.equal(early.recorded, false);
	assert.equal(early.state.history.length, 0);

	const done = completePulseState(state, {
		now: due + 1_000,
		runId,
		outcome: "quiet",
		summary: "2 threads · 1 ready for review",
		changes: [],
		fingerprint: "fp-1",
		counts: {
			threads: 2,
			working: 0,
			failed: 0,
			reviewReady: 1,
			waiting: 0,
			archived: 0,
			questions: 0,
			worktrees: 0,
			pullsOpen: 0,
			pullsDraft: 0,
			pullsMerged: 0,
			pullsClosed: 0,
			checksFailed: 0,
		},
	});
	assert.equal(done.recorded, true);
	state = done.state;
	assert.equal(state.runtime.inFlight, undefined);
	assert.equal(state.runtime.lastCheckedAt, due + 1_000);
	assert.equal(state.runtime.lastFingerprint, "fp-1");
	assert.deepEqual(state.history, [
		{
			id: runId,
			trigger: "scheduled",
			slot,
			plannedAt: due,
			startedAt: due,
			finishedAt: due + 1_000,
			outcome: "quiet",
			summary: "2 threads · 1 ready for review",
			changes: [],
			fingerprint: "fp-1",
		},
	]);
	// A duplicate completion for the same claim is ignored (the in-flight marker is gone).
	const again = completePulseState(state, {
		now: due + 2_000,
		runId,
		outcome: "changed",
		summary: "late",
		changes: ["late"],
	});
	assert.equal(again.recorded, false);
	assert.equal(again.state.history.length, 1);
});

it("records a failed claim, clears it, and trims the ledger to its bound with stable ids", () => {
	const now = SOFIA_09 - 60 * 60_000;
	let state = withPulseConfig(
		emptyPulseState(),
		{ enabled: true, config: config({ mode: "interval", everyMinutes: 15, zone: "UTC" }) },
		now,
	);
	let at = now;
	for (let n = 0; n < PULSE_HISTORY_KEPT + 5; n++) {
		const slot = state.runtime.nextSlot!;
		const due = state.runtime.nextAt!;
		const runId = `pulse:p:${slot}`;
		const claimed = claimPulseState(state, { now: due, runId, trigger: "scheduled", slot, plannedAt: due });
		assert.equal(claimed.claimed, true, `claim ${n}`);
		state = claimed.state;
		if (n === 0) {
			const failed = failPulseState(state, { now: due + 500, runId, reason: "couldn't read the state" });
			assert.equal(failed.recorded, true);
			state = failed.state;
			assert.equal(state.runtime.inFlight, undefined);
			assert.equal(state.history.at(-1)?.outcome, "failed");
			assert.equal(state.history.at(-1)?.summary, "couldn't read the state");
			assert.equal(failPulseState(state, { now: due + 600, runId, reason: "again" }).recorded, false);
		} else {
			const done = completePulseState(state, {
				now: due + 500,
				runId,
				outcome: n % 2 === 0 ? "quiet" : "changed",
				summary: `run ${n}`,
				changes: n % 2 === 0 ? [] : [`Open threads: 1 → 2`],
				fingerprint: `fp-${n}`,
			});
			assert.equal(done.recorded, true);
			state = done.state;
		}
		at = due + 1_000;
	}
	assert.equal(state.history.length, PULSE_HISTORY_KEPT, "the ledger stays bounded");
	assert.equal(state.history.at(-1)?.summary, `run ${PULSE_HISTORY_KEPT + 4}`);
	assert.equal(
		new Set(state.history.map((run) => run.id)).size,
		PULSE_HISTORY_KEPT,
		"every row keeps its own stable id",
	);
	assert.ok(at > now);
});

it("plans at most one action per pass: single flight, catch-up inside grace, one missed row beyond it", () => {
	const now = SOFIA_09 - 60 * 60_000;
	const options = { prefix: "pulse:p" };
	const state = withPulseConfig(emptyPulseState(), { enabled: true, config: config() }, now);
	const due = state.runtime.nextAt!;
	const slot = state.runtime.nextSlot!;
	assert.equal(planPulse(state, due - 1_000, options).kind, "idle");
	// On time: scheduled.
	assert.deepEqual(planPulse(state, due + 1_000, options), {
		kind: "run",
		runId: `pulse:p:${slot}`,
		trigger: "scheduled",
		slot,
		plannedAt: due,
	});
	// Late beyond the on-time window, inside the grace: one catch-up.
	const catchup = planPulse(state, due + PULSE_ON_TIME_MS + 60_000, options);
	assert.equal(catchup.kind, "run");
	assert.equal(catchup.kind === "run" ? catchup.trigger : "", "catchup");
	// Beyond the grace window: one missed row (never replayed).
	const missed = planPulse(state, due + PULSE_GRACE_MS + 1_000, options);
	assert.deepEqual(missed, { kind: "missed", runId: `pulse:p:missed:${slot}`, slot, plannedAt: due });

	// A fresh in-flight claim blocks even a waiting manual check; a stale one is reported for recovery.
	const askedBefore = runPulseNowState(state, { runId: "pulse:p:manual:q", op: "q" }, now);
	assert.ok(askedBefore.ok);
	const flying = claimPulseState(askedBefore.state, {
		now: due,
		runId: `pulse:p:${slot}`,
		trigger: "scheduled",
		slot,
		plannedAt: due,
	}).state;
	assert.equal(flying.runtime.inFlight?.runId, `pulse:p:${slot}`);
	assert.equal(
		flying.runtime.pending?.runId,
		"pulse:p:manual:q",
		"a waiting manual check stays queued behind the running one",
	);
	// Check now while a check runs coalesces onto the running one: never a second queued check.
	const whileRunning = runPulseNowState(flying, { runId: "pulse:p:manual:z", op: "z" }, due);
	assert.ok(whileRunning.ok);
	assert.deepEqual(whileRunning.result, { id: `pulse:p:${slot}`, state: "running", created: false });
	assert.equal(whileRunning.state.runtime.pending?.runId, "pulse:p:manual:q");
	assert.equal(planPulse(flying, due + 1_000, options).kind, "idle");
	const stale = planPulse(flying, due + PULSE_LEASE_MS + 1_000, options);
	assert.equal(stale.kind, "stale");

	// Paused or off: nothing is planned.
	assert.equal(planPulse(withPulsePaused(state, true, now), due + 1_000, options).kind, "idle");
	assert.equal(planPulse({ ...state, enabled: false }, due + 1_000, options).kind, "idle");

	// A manual check waiting with no in-flight claim runs once with its pending id.
	const asked = runPulseNowState(state, { runId: "pulse:p:manual:r", op: "r" }, now);
	assert.ok(asked.ok);
	const manual = planPulse(asked.state, due + 1_000, options);
	assert.deepEqual(manual, {
		kind: "run",
		runId: "pulse:p:manual:r",
		trigger: "manual",
		slot: "r",
		plannedAt: now,
	});

	// Enabled without a next slot arms it rather than running.
	assert.equal(
		planPulse({ ...state, runtime: { ...state.runtime, nextAt: undefined, nextSlot: undefined } }, now, options).kind,
		"arm",
	);
	assert.equal(
		armPulseState({ ...state, runtime: { ...state.runtime, nextAt: undefined, nextSlot: undefined } }, now).runtime
			.nextAt,
		due,
	);
});

it("records one missed slot without replaying and moves on to the next future slot", () => {
	const now = SOFIA_09 - 60 * 60_000;
	let state = withPulseConfig(emptyPulseState(), { enabled: true, config: config() }, now);
	const due = state.runtime.nextAt!;
	const slot = state.runtime.nextSlot!;
	// Nine days later: one missed row, and the next slot is tomorrow (relative to now), not nine replays.
	const later = due + 9 * 24 * 60 * 60_000;
	const runId = `pulse:p:missed:${slot}`;
	state = missPulseState(state, { now: later, runId, slot, plannedAt: due });
	assert.equal(state.history.length, 1);
	assert.equal(state.history[0]?.outcome, "missed");
	assert.equal(state.history[0]?.trigger, "missed");
	assert.equal(state.history[0]?.plannedAt, due);
	assert.equal(state.runtime.inFlight, undefined);
	const next = state.runtime.nextAt!;
	assert.ok(next > later && next <= later + 24 * 60 * 60_000, "next slot is in the future");
	// The same missed slot cannot be recorded twice.
	const duplicate = missPulseState(state, { now: later + 1_000, runId, slot, plannedAt: due });
	assert.equal(duplicate.history.length, 1);
});

it("summarises the project state deterministically and diffs counts against the previous observation", () => {
	const row = (conversation: string, name: string, runKind: "busy" | "idle" | "failed"): SubagentRow =>
		({
			conversation,
			name,
			run: { kind: runKind },
			lastActivityAt: 1,
		}) as unknown as SubagentRow;
	const worktree = (id: string, state: "bound" | "released"): Worktree =>
		({ id, state, owner: "t-1" }) as unknown as Worktree;
	const outputs: Outputs = {
		"t-1": { status: "ready", files: [], pulls: ["https://github.com/o/r/pull/1"] },
		"t-2": { status: "waiting", files: [], pulls: [] },
	};
	const pulls = {
		"https://github.com/o/r/pull/1": {
			is: { state: "open", checks: "failed", title: "One" },
			at: 1,
		},
		"https://github.com/o/r/pull/2": {
			is: { state: "merged", checks: "passed", title: "Two" },
			at: 1,
		},
	} as unknown as Pulls;
	const asked = {
		"t-3": { conversation: "t-3", question: "Which way?", at: 1 },
	} as unknown as Record<string, AskedEntry>;
	const source = {
		open: [row("t-1", "Alpha", "idle"), row("t-2", "Beta", "busy"), row("t-3", "Gamma", "idle")],
		archived: [row("t-4", "Done", "idle")],
		outputs,
		pulls,
		asked,
		worktrees: [worktree("w1", "bound"), worktree("w2", "released")],
	};
	const snapshot = pulseSnapshot(source);
	assert.deepEqual(snapshot.counts, {
		threads: 3,
		working: 1,
		failed: 0,
		reviewReady: 1,
		waiting: 1,
		archived: 1,
		questions: 1,
		worktrees: 1,
		pullsOpen: 1,
		pullsDraft: 0,
		pullsMerged: 1,
		pullsClosed: 0,
		checksFailed: 1,
	});
	assert.match(snapshot.summary, /3 threads/);
	assert.match(snapshot.summary, /1 working/);
	assert.match(snapshot.summary, /1 ready for review/);
	assert.match(snapshot.summary, /1 waiting on you/);
	assert.match(snapshot.summary, /1 worktree/);
	assert.match(snapshot.summary, /2 pull requests \(1 open, 1 merged\)/);
	assert.match(snapshot.summary, /1 failing check/);
	// Metadata only: the question text and pull titles never enter the fingerprint or the summary.
	assert.equal(snapshot.fingerprint.includes("Which way"), false);
	assert.equal(snapshot.summary.includes("Which way"), false);
	// Same state, same fingerprint; a changed state changes it.
	assert.equal(pulseSnapshot(source).fingerprint, snapshot.fingerprint);
	const changed = pulseSnapshot({
		...source,
		open: [...source.open, row("t-5", "Delta", "idle")],
	});
	assert.notEqual(changed.fingerprint, snapshot.fingerprint);

	// First observation is a baseline: never reported as a change.
	assert.deepEqual(pulseDiff(undefined, snapshot), { changed: false, changes: [] });
	assert.deepEqual(pulseDiff({ fingerprint: snapshot.fingerprint, counts: snapshot.counts }, snapshot), {
		changed: false,
		changes: [],
	});
	const diff = pulseDiff({ fingerprint: snapshot.fingerprint, counts: snapshot.counts }, changed);
	assert.equal(diff.changed, true);
	assert.ok(diff.changes.includes("Open threads: 3 → 4"));
	// Different fingerprint with the same counts still reports a change (not silence).
	const sameCounts = pulseDiff({ fingerprint: "something-else", counts: snapshot.counts }, snapshot);
	assert.deepEqual(sameCounts, { changed: true, changes: ["Project state changed"] });
	assert.ok(diff.changes.length <= PULSE_CHANGES_MAX);
});
