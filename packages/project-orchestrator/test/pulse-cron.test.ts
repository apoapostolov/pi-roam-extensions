import assert from "node:assert/strict";
import { it } from "node:test";
import { type CronSchedule, parseCron } from "../src/pulse/cron.ts";
import { resolvePulseDate } from "../src/pulse/zoned-time.ts";

const time = (text: string) => Date.parse(text);
const year = time("2027-01-01T00:00Z");

function calendar(expression: string, zone = "UTC", from = year): CronSchedule {
	const parsed = parseCron(expression, zone, from);
	if (parsed.kind !== "cron") assert.fail(`Expected ${expression} in ${zone} to compile: ${parsed.reason}`);
	return parsed.schedule;
}

it("selects the next eligible original slot for ranges, lists and anchored steps", () => {
	const schedule = calendar("5-45/10,55 9-10 * * 1-5");
	assert.equal(schedule.next(time("2027-01-04T09:05Z"))?.at, time("2027-01-04T09:15Z"));
	assert.equal(schedule.next(time("2027-01-04T10:55Z"))?.at, time("2027-01-05T09:05Z"));
	assert.equal(schedule.next(time("2027-01-08T10:55Z"))?.at, time("2027-01-11T09:05Z"));
});

it("uses Vixie day-of-month OR weekday when both are restricted and treats 7 as Sunday", () => {
	const mondayOrFirst = calendar("0 9 1 * 1");
	assert.equal(mondayOrFirst.next(year)?.at, time("2027-01-01T09:00Z"));
	assert.equal(mondayOrFirst.next(time("2027-01-01T09:00Z"))?.at, time("2027-01-04T09:00Z"));
	assert.equal(calendar("0 9 * * 7").next(year)?.at, time("2027-01-03T09:00Z"));
	assert.equal(calendar("0 9 31 2 1").next(year)?.at, time("2027-02-01T09:00Z"));
});

it("finds the next leap day even when a non-leap century skips the usual four-year cycle", () => {
	const schedule = calendar("0 12 29 2 *", "UTC", time("2096-03-01T00:00Z"));
	assert.equal(schedule.next(time("2096-03-01T00:00Z"))?.at, time("2104-02-29T12:00Z"));
});

it("refuses invalid dates, fields, zones and repeating schedules with too little separation", () => {
	for (const expression of [
		"* * * * *",
		"59,0 0,23 * * *",
		"0 9 31 4 *",
		"0 9 * * 8",
		"0 9 * * * *",
		"*/0 * * * *",
		"10-5 * * * *",
		"0 9 * JAN *",
	]) {
		assert.equal(parseCron(expression, "UTC", year).kind, "refused", expression);
	}
	assert.equal(parseCron("0 9 * * *", "+02:00", year).kind, "refused");
	assert.equal(parseCron("0 9 * * *", "Mars/Olympus", year).kind, "refused");
	assert.equal(
		parseCron("0,59 0,23 * * 1", "UTC", year).kind,
		"cron",
		"Mondays do not run across midnight into Tuesday",
	);
	assert.equal(
		parseCron("0,59 1,3 * * *", "America/New_York", year).kind,
		"refused",
		"spring-forward makes 01:59 and 03:00 adjacent",
	);
});

it("skips a missing spring minute and uses only the first occurrence of a repeated fall minute", () => {
	const march = calendar("30 2 * * *", "America/New_York");
	assert.equal(march.next(time("2027-03-14T05:00Z"))?.at, time("2027-03-15T06:30Z"));
	const autumn = calendar("30 1 * * *", "America/New_York");
	const first = autumn.next(time("2027-11-07T04:00Z"));
	const next = autumn.next(time("2027-11-07T05:30Z"));
	assert.equal(first?.at, time("2027-11-07T05:30Z"));
	assert.equal(next?.at, time("2027-11-08T06:30Z"));
	assert.notEqual(first?.window, next?.window, "Smart must not relax across an offset change");
});

it("enforces the spacing floor at a transition that was outside the save-time check horizon", () => {
	// US DST still began in April in 2005 and 2006. Later rules can crowd a March-only schedule.
	const schedule = calendar("0,59 1,3 * 3 *", "America/New_York", time("2005-01-01T00:00Z"));
	assert.throws(() => schedule.next(time("2027-03-14T06:59Z")), /minimum spacing/);
});

it("does not assume DST moves by one hour", () => {
	const spring = calendar("15 2 * * *", "Australia/Lord_Howe");
	assert.equal(spring.next(time("2027-10-02T13:30Z"))?.at, time("2027-10-03T15:15Z"));
	const autumn = calendar("45 1 * * *", "Australia/Lord_Howe");
	assert.equal(autumn.next(time("2027-04-03T13:00Z"))?.at, time("2027-04-03T14:45Z"));
	assert.equal(autumn.next(time("2027-04-03T14:45Z"))?.at, time("2027-04-04T15:15Z"));
});

it("returns both offsets for an ambiguous dated run and rejects a missing or invalid local time", () => {
	assert.deepEqual(resolvePulseDate("2027-11-07T01:30", "America/New_York"), {
		kind: "ambiguous",
		earlier: { at: time("2027-11-07T05:30Z"), offset: "-04:00" },
		later: { at: time("2027-11-07T06:30Z"), offset: "-05:00" },
	});
	assert.deepEqual(resolvePulseDate("2027-03-14T02:30", "America/New_York"), { kind: "missing" });
	assert.deepEqual(resolvePulseDate("2027-02-29T09:00", "UTC"), { kind: "invalid" });
	assert.deepEqual(resolvePulseDate("2028-02-29T09:00", "Europe/London"), {
		kind: "exact",
		occurrence: { at: time("2028-02-29T09:00Z"), offset: "+00:00" },
	});
});
