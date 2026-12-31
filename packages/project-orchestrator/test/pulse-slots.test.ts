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

it("relaxes five-minute Smart only after three Silent scheduled checks and resets after Active", () => {
	const first = planAfterScheduledCheck({
		mode: "smart",
		due: at(0),
		settledAt: at(0),
		silentStreak: 0,
		outcome: "silent",
		next,
	});
	const second = planAfterScheduledCheck({
		mode: "smart",
		due: at(5),
		settledAt: at(5),
		silentStreak: first.silentStreak,
		outcome: "silent",
		next,
	});
	const third = planAfterScheduledCheck({
		mode: "smart",
		due: at(10),
		settledAt: at(10),
		silentStreak: second.silentStreak,
		outcome: "silent",
		next,
	});
	assert.deepEqual([first.nextAt, second.nextAt, third.nextAt], [at(5), at(10), at(25)]);
	const active = planAfterScheduledCheck({
		mode: "smart",
		due: at(25),
		settledAt: at(25),
		silentStreak: third.silentStreak,
		outcome: "active",
		next,
	});
	assert.deepEqual(active, { nextAt: at(30), silentStreak: 0 });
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
		{ nextAt: at(15), silentStreak: 0 },
	);
});

it("limits relaxation to the first slot's window and the earlier relative and absolute caps", () => {
	const candidate =
		(slots: ReadonlyArray<{ readonly offset: number; readonly window: string }>) => (after: number) => {
			const slot = slots.find(({ offset }) => at(offset) > after);
			return slot === undefined ? undefined : { at: at(slot.offset), window: slot.window };
		};
	const choose = (slots: ReadonlyArray<{ readonly offset: number; readonly window: string }>) =>
		planAfterScheduledCheck({
			mode: "smart",
			due: at(0),
			settledAt: at(0),
			silentStreak: 2,
			outcome: "silent",
			next: candidate(slots),
		}).nextAt;
	const sameWindow = (offsets: readonly number[]) => offsets.map((offset) => ({ offset, window: "morning" }));
	assert.equal(choose(sameWindow([5, 20, 25])), at(5));
	assert.equal(choose(sameWindow([15, 30, 45])), at(45));
	assert.equal(choose(sameWindow([60, 120, 180])), at(60));
	assert.equal(
		choose([
			{ offset: 5, window: "morning" },
			{ offset: 10, window: "afternoon" },
		]),
		at(5),
	);
});

it("does not treat a failed or inconclusive scheduled check as Silent", () => {
	for (const outcome of ["failed", "needs-input", "missed"] as const) {
		assert.deepEqual(
			planAfterScheduledCheck({ mode: "smart", due: at(0), settledAt: at(0), silentStreak: 3, outcome, next }),
			{ nextAt: at(5), silentStreak: 0 },
		);
	}
});
