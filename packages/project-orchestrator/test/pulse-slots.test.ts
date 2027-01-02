import assert from "node:assert/strict";
import { it } from "node:test";
import { planAfterScheduledCheck } from "../src/pulse/cadence.ts";
import { type FixedSchedule, nextFixedSlot } from "../src/pulse/fixed-slots.ts";

const minute = 60_000;
const anchor = Date.parse("2027-01-05T09:00:00Z");
const at = (offset: number) => anchor + offset * minute;
const interval = (minutes: number): FixedSchedule => ({ kind: "interval", anchorAt: anchor, minutes });

it("retains the anchor when looking up an interval's first future slot after downtime", () => {
	assert.equal(nextFixedSlot(interval(5), at(-1)), at(0));
	assert.equal(nextFixedSlot(interval(5), at(0)), at(5));
	assert.equal(nextFixedSlot(interval(5), at(18)), at(20));
	assert.equal(nextFixedSlot(interval(5), at(20)), at(25));
});

it("has no future slot after a one-off's appointed instant", () => {
	const schedule = { kind: "once", at: at(10) } as const;
	assert.equal(nextFixedSlot(schedule, at(9)), at(10));
	assert.equal(nextFixedSlot(schedule, at(10)), undefined);
	assert.equal(nextFixedSlot(schedule, at(11)), undefined);
});

it("rejects unsafe interval lengths instead of producing invalid due times", () => {
	for (const length of [0, 4, 5.5, Number.NaN, Number.POSITIVE_INFINITY, 366 * 24 * 60]) {
		assert.throws(() => nextFixedSlot(interval(length), at(0)), RangeError);
	}
});

const next = (after: number) => {
	const time = nextFixedSlot(interval(5), after);
	return time === undefined ? undefined : { at: time, window: "morning" };
};

it("progressively relaxes a quiet five-minute schedule on its original grid, saturates, and resets on Active", () => {
	let due = anchor;
	let silentStreak = 0;
	const waits: number[] = [];
	for (let run = 0; run < 10; run++) {
		const plan = planAfterScheduledCheck({
			mode: "smart",
			due,
			settledAt: due,
			silentStreak,
			outcome: "silent",
			next,
		});
		assert.notEqual(plan.nextAt, undefined);
		if (plan.nextAt === undefined) throw new Error("Expected a repeating slot");
		waits.push((plan.nextAt - due) / minute);
		silentStreak = plan.silentStreak;
		due = plan.nextAt;
	}
	assert.deepEqual(waits, [5, 10, 10, 15, 15, 15, 15, 20, 20, 20]);
	assert.deepEqual(
		planAfterScheduledCheck({ mode: "smart", due, settledAt: due, silentStreak, outcome: "active", next }),
		{ nextAt: due + 5 * minute, silentStreak: 0 },
	);
});

it("keeps Standard strict and resets Smart when the first base slot already passed", () => {
	assert.deepEqual(
		planAfterScheduledCheck({
			mode: "standard",
			due: at(0),
			settledAt: at(0),
			silentStreak: 3,
			outcome: "silent",
			next,
		}),
		{ nextAt: at(5), silentStreak: 0 },
	);
	assert.deepEqual(
		planAfterScheduledCheck({
			mode: "smart",
			due: at(0),
			settledAt: at(12),
			silentStreak: 3,
			outcome: "silent",
			next,
		}),
		{ nextAt: at(15), silentStreak: 0, catchUp: { from: at(5), through: at(12) } },
	);
});

it("limits relaxation to the first slot's window and the earlier relative and absolute caps", () => {
	const candidate =
		(slots: ReadonlyArray<{ readonly offset: number; readonly window: string }>) => (after: number) => {
			const slot = slots.find(({ offset }) => at(offset) > after);
			return slot === undefined ? undefined : { at: at(slot.offset), window: slot.window };
		};
	const choose = (
		slots: ReadonlyArray<{ readonly offset: number; readonly window: string }>,
		maxAddedWaitMs?: number,
	) =>
		planAfterScheduledCheck({
			mode: "smart",
			due: at(0),
			settledAt: at(0),
			silentStreak: 100,
			outcome: "silent",
			next: candidate(slots),
			...(maxAddedWaitMs === undefined ? {} : { maxAddedWaitMs }),
		}).nextAt;
	const sameWindow = (offsets: readonly number[]) => offsets.map((offset) => ({ offset, window: "morning" }));
	assert.equal(choose(sameWindow([5, 25, 30])), at(5));
	assert.equal(choose(sameWindow([15, 30, 45, 60, 75])), at(60));
	assert.equal(choose(sameWindow([60, 120, 180, 240])), at(180));
	assert.equal(choose(sameWindow([5, 10, 15, 20]), 7 * minute), at(10));
	assert.equal(choose(sameWindow([5, 10, 15, 20]), 0), at(5));
	// The deferred first slot after a closure doesn't justify skipping another long gap.
	assert.equal(choose(sameWindow([150, 195, 205, 215, 225, 235])), at(150));
	assert.equal(
		choose([
			{ offset: 5, window: "morning" },
			{ offset: 10, window: "afternoon" },
		]),
		at(5),
	);
});

it("never goes off-grid or exceeds the band across short and long schedules", () => {
	for (const length of [5, 7, 15, 37, 60, 120, 24 * 60]) {
		const schedule = interval(length);
		let previous = 0;
		for (const silentStreak of [0, 1, 2, 3, 5, 7, 9, 10_000]) {
			const plan = planAfterScheduledCheck({
				mode: "smart",
				due: anchor,
				settledAt: anchor,
				silentStreak,
				outcome: "silent",
				next(after) {
					const time = nextFixedSlot(schedule, after);
					return time === undefined ? undefined : { at: time, window: "continuous" };
				},
			});
			if (plan.nextAt === undefined) throw new Error("Expected a repeating slot");
			const wait = (plan.nextAt - anchor) / minute;
			assert.equal(wait % length, 0);
			assert.ok(wait >= Math.max(previous, length));
			assert.ok(wait <= length + Math.min(length * 3, 120));
			previous = wait;
		}
	}
});

it("does not treat a failed or inconclusive scheduled check as Silent", () => {
	for (const outcome of ["failed", "needs-input", "missed"] as const) {
		assert.deepEqual(
			planAfterScheduledCheck({ mode: "smart", due: at(0), settledAt: at(0), silentStreak: 3, outcome, next }),
			{ nextAt: at(5), silentStreak: 0 },
		);
	}
});
