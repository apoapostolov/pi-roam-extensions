import assert from "node:assert/strict";
import { it } from "node:test";
import { planAfterScheduledCheck } from "../src/pulse/cadence.ts";
import { openPulseCalendar, preparePulseCalendar } from "../src/pulse/calendar.ts";

const minute = 60_000;
const hour = 60 * minute;
const now = Date.parse("2026-03-07T14:00:00Z");
const zone = "America/New_York";

it("keeps a repeat grid anchored through a restart without translating to cron", () => {
	const saved = preparePulseCalendar({ kind: "repeat", zone, mode: "standard", amount: 7, unit: "minute" }, now);
	assert.equal(saved.kind, "ready");
	assert.equal(saved.next(now)?.at, now + 7 * minute);
	const afterReload = now + 62 * minute;
	const opened = openPulseCalendar(saved.rule);
	assert.equal(opened.kind, "ready");
	assert.equal(opened.next(afterReload)?.at, now + 63 * minute);
	assert.equal(opened.next(now + 63 * minute)?.at, now + 70 * minute);
});

it("uses the optional start as the repeat anchor and prevents both Repeat and Cron from running at the end", () => {
	const bounds = { starts: { local: "2026-03-07T12:15" }, ends: { local: "2026-03-07T14:15" } };
	const start = Date.parse("2026-03-07T17:15:00Z");
	const repeat = preparePulseCalendar(
		{ kind: "repeat", zone, mode: "standard", amount: 1, unit: "hour", ...bounds },
		now,
	);
	const cron = preparePulseCalendar(
		{ kind: "cron", zone, mode: "standard", expression: "15 * * * *", ...bounds },
		now,
	);
	for (const calendar of [repeat, cron]) {
		assert.equal(calendar.kind, "ready");
		assert.equal(calendar.next(now)?.at, start);
		assert.equal(calendar.next(start)?.at, start + hour);
		assert.equal(calendar.next(start + hour), undefined);
	}
});

it("uses elapsed 24-hour days for Repeat and keeps Smart inside an offset window", () => {
	const calendar = preparePulseCalendar({ kind: "repeat", zone, mode: "smart", amount: 1, unit: "day" }, now);
	assert.equal(calendar.kind, "ready");
	assert.equal(calendar.next(now)?.at, now + 24 * hour);
	assert.notEqual(calendar.next(now - 1)?.window, calendar.next(now)?.window);
	const timed = preparePulseCalendar(
		{ kind: "cron", zone, mode: "smart", expression: "*/5 * * * *", ends: { local: "2026-03-07T09:10" } },
		now,
	);
	assert.equal(timed.kind, "ready");
	assert.equal(
		planAfterScheduledCheck({
			mode: "smart",
			due: now,
			settledAt: now,
			silentStreak: 8,
			outcome: "silent",
			next: timed.next,
		}).nextAt,
		now + 5 * minute,
	);
});

it("asks for the DST offset on a dated overlap and rejects a spring gap rather than shifting", () => {
	const ambiguous = { kind: "once", zone, date: { local: "2026-11-01T01:15" } } as const;
	assert.deepEqual(preparePulseCalendar(ambiguous, now), {
		kind: "refused",
		field: "date",
		reason: "ambiguous",
		offsets: ["-04:00", "-05:00"],
	});
	const later = preparePulseCalendar({ ...ambiguous, date: { ...ambiguous.date, offset: "-05:00" } }, now);
	assert.equal(later.kind, "ready");
	const at = Date.parse("2026-11-01T06:15:00Z");
	assert.equal(later.next(now)?.at, at);
	assert.equal(later.next(at), undefined);
	assert.deepEqual(preparePulseCalendar({ ...ambiguous, date: { ...ambiguous.date, offset: "+00:00" } }, now), {
		kind: "refused",
		field: "date",
		reason: "offset",
	});
	const interval = { kind: "repeat", zone, mode: "standard", amount: 5, unit: "minute" } as const;
	assert.deepEqual(preparePulseCalendar({ ...interval, starts: { local: "2026-03-08T02:15" } }, now), {
		kind: "refused",
		field: "starts",
		reason: "missing",
	});
	assert.deepEqual(preparePulseCalendar({ ...interval, ends: ambiguous.date }, now), {
		kind: "refused",
		field: "ends",
		reason: "ambiguous",
		offsets: ["-04:00", "-05:00"],
	});
});

it("rehydrates previously validated cron without bypassing the runtime DST spacing check", () => {
	const saved = preparePulseCalendar(
		{ kind: "cron", zone, mode: "standard", expression: "0,59 1,3 * 3 *" },
		Date.parse("2005-01-01T00:00:00Z"),
	);
	assert.equal(saved.kind, "ready");
	const reopened = openPulseCalendar(saved.rule);
	assert.equal(reopened.kind, "ready");
	assert.throws(() => reopened.next(Date.parse("2027-03-14T06:59:00Z")), /minimum spacing/);
});

it("reports invalid zones, intervals, cron expressions and inverted bounds by field", () => {
	const interval = { kind: "repeat", zone, mode: "standard", amount: 5, unit: "minute" } as const;
	for (const amount of [0, 4, 5.5, 600_000]) {
		assert.deepEqual(preparePulseCalendar({ ...interval, amount }, now), {
			kind: "refused",
			field: "amount",
			reason: "interval",
		});
	}
	assert.deepEqual(preparePulseCalendar({ ...interval, zone: "+02:00" }, now), {
		kind: "refused",
		field: "zone",
		reason: "zone",
	});
	assert.deepEqual(preparePulseCalendar({ kind: "cron", zone, mode: "standard", expression: "*/2 * * * *" }, now), {
		kind: "refused",
		field: "expression",
		reason: "too-frequent",
	});
	assert.deepEqual(
		preparePulseCalendar(
			{ ...interval, starts: { local: "2026-03-07T12:00" }, ends: { local: "2026-03-07T12:00" } },
			now,
		),
		{ kind: "refused", field: "ends", reason: "order" },
	);
});
