// The schedule language routines are saved with: every example parses to the same meaning, a too-short interval and an
// unknown word are refused with the list of forms, "in 10m" settles to a fixed moment, and the next run after a time
// follows the schedule's anchor and the routine's own zone.

import assert from "node:assert/strict";
import { it } from "node:test";
import { EXAMPLES, nextRun, parseSchedule, settle } from "../schedule.ts";

const ZONE = "Europe/Berlin";
const MINUTE = 60_000;

it("parses every example the agent is given", () => {
	assert.equal(parseSchedule("every 30m", ZONE).kind, "every");
	assert.deepEqual(parseSchedule("every 2h", ZONE), { kind: "every", ms: 120 * MINUTE });
	assert.deepEqual(parseSchedule("every 1d", ZONE), { kind: "every", ms: 1440 * MINUTE });
	assert.deepEqual(parseSchedule("daily 09:00", ZONE), {
		kind: "days",
		days: [1, 2, 3, 4, 5, 6, 7],
		time: "09:00",
	});
	assert.deepEqual(parseSchedule("weekdays 09:00", ZONE), { kind: "days", days: [1, 2, 3, 4, 5], time: "09:00" });
	assert.deepEqual(parseSchedule("mon,thu 17:30", ZONE), { kind: "days", days: [1, 4], time: "17:30" });
	assert.equal(parseSchedule("at 2027-01-05T09:00", ZONE).kind, "once");
	for (const example of EXAMPLES.split(" | ").filter((one) => !one.startsWith("in "))) {
		assert.doesNotThrow(() => parseSchedule(example, ZONE), `"${example}" is one of the examples`);
	}
	// A relative time is settled to an absolute one before it is parsed.
	assert.equal(parseSchedule(settle("in 10m", "UTC", Date.UTC(2026, 11, 28, 10, 0)), "UTC").kind, "once");
});

it("refuses an unknown schedule with the list of forms", () => {
	assert.throws(() => parseSchedule("every other day", ZONE), /Unknown schedule "every other day". Write one of:/);
	assert.throws(() => parseSchedule("every 1m", ZONE), /A routine runs every 5m at most/);
	assert.throws(() => parseSchedule("mon,funday 09:00", ZONE), /Unknown day "funday"/);
});

it("settles a relative time to the moment it means in the routine's zone", () => {
	const now = Date.UTC(2026, 11, 28, 10, 0, 0);
	assert.equal(settle("in 10m", "UTC", now), "at 2026-12-28T10:10:00");
	assert.equal(settle("in 10m", ZONE, now), "at 2026-12-28T11:10:00");
	assert.equal(settle("every 30m", ZONE, now), "every 30m", "only a relative time is settled");
});

it("finds the next run from the anchor for an interval, and none after a passed moment", () => {
	const anchor = Date.UTC(2026, 11, 28, 10, 0, 0);
	assert.equal(nextRun({ kind: "every", ms: 30 * MINUTE }, ZONE, anchor + 1, anchor), anchor + 30 * MINUTE);
	assert.equal(nextRun({ kind: "every", ms: 30 * MINUTE }, ZONE, anchor + 30 * MINUTE, anchor), anchor + 60 * MINUTE);
	// Saved late: the intervals still count from the anchor.
	assert.equal(nextRun({ kind: "every", ms: 30 * MINUTE }, ZONE, anchor + 65 * MINUTE, anchor), anchor + 90 * MINUTE);
	assert.equal(nextRun({ kind: "once", at: anchor }, ZONE, anchor, anchor), undefined);
	assert.equal(nextRun({ kind: "once", at: anchor + 5 * MINUTE }, ZONE, anchor, anchor), anchor + 5 * MINUTE);
});

it("finds the next chosen weekday at its local time, across a day boundary", () => {
	// Sunday 2026-12-27 23:30 UTC is Monday 00:30 in Berlin: the next weekday 09:00 is Monday 09:00 Berlin time.
	const after = Date.UTC(2026, 11, 27, 23, 30);
	const monday = nextRun({ kind: "days", days: [1], time: "09:00" }, ZONE, after, after);
	assert.equal(monday, Date.UTC(2026, 11, 28, 8, 0));
	const later = nextRun({ kind: "days", days: [1], time: "09:00" }, ZONE, monday as number, after);
	assert.equal(later, Date.UTC(2027, 0, 4, 8, 0));
});
