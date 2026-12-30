// Pulse's pure rules: the per-card schedule math (daily and anchored-interval, five-field cron, DST gaps and overlaps,
// active hours), the per-card single-flight planner with catch-up and missed slots, the state transitions (enable,
// pause, add/edit/remove cards, check now, claim, complete, fail, miss), the version 1 to version 2 migration and the
// deterministic read-only project-state snapshot with its diff.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import type { AskedEntry, Outputs, Pulls, Worktree } from "../contract.ts";
import {
	addPulseCardState,
	armPulseState,
	claimPulseState,
	completePulseState,
	emptyPulseState,
	emptyPulseStateV1,
	failPulseState,
	localDayKey,
	migratePulseState,
	missPulseState,
	nextCronMatch,
	nextPulseSlot,
	PULSE_CARDS_MAX,
	PULSE_CHANGES_MAX,
	PULSE_CRON_SEARCH_DAYS,
	PULSE_EVERY_MAX_MINUTES,
	PULSE_EVERY_MIN_MINUTES,
	PULSE_GRACE_MS,
	PULSE_HISTORY_KEPT,
	PULSE_LEASE_MS,
	PULSE_ON_TIME_MS,
	PULSE_PAYLOAD_MAX,
	type PulseCard,
	type PulseCardFields,
	type PulseConfigV1,
	type PulseRun,
	type PulseSchedule,
	type PulseState,
	type PulseStateV1,
	parsePulseCron,
	planPulses,
	pulseCardProblem,
	pulseCronProblem,
	pulseDiff,
	pulseHistory,
	pulseScheduleProblem,
	pulseSnapshot,
	removePulseCardState,
	resolveLocal,
	runPulseNowState,
	sanitizePulseOp,
	setPulseCardState,
	withPulseEnabled,
	withPulsePaused,
} from "../src/shared/pulse.ts";

const schedule = (over: Partial<PulseSchedule> = {}): PulseSchedule => ({
	mode: "daily",
	time: "09:00",
	everyMinutes: 30,
	activeFrom: "",
	activeTo: "",
	cron: "",
	zone: "Europe/Sofia",
	...over,
});

const fields = (over: Partial<PulseCardFields> = {}): PulseCardFields => ({
	name: "Morning",
	schedule: schedule(),
	instruction: "",
	...over,
});

/** A state with the given cards, Pulse on and armed at `now`. */
function stateWith(
	cards: readonly { readonly id: string; readonly over?: Partial<PulseCardFields> }[],
	now: number,
): PulseState {
	let state = withPulseEnabled(emptyPulseState(), true, now);
	for (const { id, over } of cards) {
		const added = addPulseCardState(state, { id, ...fields(over) }, now);
		assert.ok(added.ok);
		state = added.state;
	}
	return state;
}

function cardOf(state: PulseState, id: string): PulseCard {
	const card = state.cards.find((one) => one.id === id);
	assert.ok(card !== undefined, `card ${id} exists`);
	return card;
}

const SOFIA_09 = Date.UTC(2026, 0, 15, 7, 0); // 09:00 in Sofia (UTC+2 in January)

it("computes the next daily slot in the named zone and keys it by the nominal local slot", () => {
	const daily = schedule();
	const before = nextPulseSlot(daily, SOFIA_09, Date.UTC(2026, 0, 15, 5, 0));
	assert.deepEqual(before, { at: SOFIA_09, slot: "daily:2026-01-15T09:00@Europe/Sofia" });
	// At 09:30 local the same day's slot has passed: the next is tomorrow's 09:00 local.
	const after = nextPulseSlot(daily, SOFIA_09, SOFIA_09 + 30 * 60_000);
	assert.deepEqual(after, {
		at: Date.UTC(2026, 0, 16, 7, 0),
		slot: "daily:2026-01-16T09:00@Europe/Sofia",
	});
	// The same wall-clock time in summer is one hour earlier in UTC (UTC+3).
	const summer = nextPulseSlot(daily, SOFIA_09, Date.UTC(2026, 6, 1, 0, 0));
	assert.deepEqual(summer, { at: Date.UTC(2026, 6, 1, 6, 0), slot: "daily:2026-07-01T09:00@Europe/Sofia" });
	// A daily time that is exactly "now" does not repeat today: strictly after now.
	const exact = nextPulseSlot(daily, SOFIA_09, Date.UTC(2026, 0, 15, 7, 0));
	assert.equal(exact?.at, Date.UTC(2026, 0, 16, 7, 0));
	assert.equal(localDayKey("Europe/Sofia", SOFIA_09), "2026-01-15");
});

it("maps a daily time skipped by the spring-forward DST gap to the first valid local instant after it", () => {
	// Europe/Sofia springs forward on 2026-03-29: 03:00 local becomes 04:00 local (01:00 UTC).
	const gap = resolveLocal("Europe/Sofia", 2026, 3, 29, 3, 30);
	assert.equal(gap, Date.UTC(2026, 2, 29, 1, 0), "the gap's transition instant (04:00 local)");
	const slot = nextPulseSlot(schedule({ time: "03:30" }), 0, Date.UTC(2026, 2, 28, 12, 0));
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
	const slot = nextPulseSlot(schedule({ time: "03:30" }), 0, Date.UTC(2026, 9, 24, 12, 0));
	assert.deepEqual(slot, {
		at: Date.UTC(2026, 9, 25, 0, 30),
		slot: "daily:2026-10-25T03:30@Europe/Sofia",
	});
	// Just after the first occurrence, the next slot is the following day (the second 03:30 is not a second check).
	const next = nextPulseSlot(schedule({ time: "03:30" }), 0, first! + 60_000);
	assert.equal(next?.at, Date.UTC(2026, 9, 26, 1, 30));
	assert.equal(next?.slot, "daily:2026-10-26T03:30@Europe/Sofia");
});

it("resolves every minute of a fall-back overlap to its first occurrence in any zone, for daily and cron", () => {
	// America/New_York falls back on 2026-11-01: 02:00 EDT becomes 01:00 EST (transition at 06:00 UTC). Every minute
	// of 01:00–01:59 happens twice; the first is still on EDT (UTC-4), so 01:30 is 05:30 UTC, never 06:30 UTC (EST).
	for (let mi = 0; mi < 60; mi++) {
		assert.equal(
			resolveLocal("America/New_York", 2026, 11, 1, 1, mi),
			Date.UTC(2026, 10, 1, 5, mi),
			`New York 01:${String(mi).padStart(2, "0")} is its first occurrence`,
		);
	}
	assert.equal(resolveLocal("America/New_York", 2026, 11, 1, 1, 30), Date.UTC(2026, 10, 1, 5, 30));
	assert.equal(resolveLocal("America/New_York", 2026, 11, 1, 1, 20), Date.UTC(2026, 10, 1, 5, 20));
	// Europe/Sofia falls back on 2026-10-25 at 01:00 UTC; 03:00–03:59 repeats, the first on EEST (UTC+3): 03:50 is
	// 00:50 UTC, never 01:50 UTC (EET).
	for (let mi = 0; mi < 60; mi++) {
		assert.equal(
			resolveLocal("Europe/Sofia", 2026, 10, 25, 3, mi),
			Date.UTC(2026, 9, 25, 0, mi),
			`Sofia 03:${String(mi).padStart(2, "0")} is its first occurrence`,
		);
	}
	assert.equal(resolveLocal("Europe/Sofia", 2026, 10, 25, 3, 50), Date.UTC(2026, 9, 25, 0, 50));
	assert.equal(resolveLocal("Europe/Sofia", 2026, 10, 25, 3, 30), Date.UTC(2026, 9, 25, 0, 30));
	// Ordinary times on either side of the overlap are exact.
	assert.equal(resolveLocal("America/New_York", 2026, 11, 1, 0, 59), Date.UTC(2026, 10, 1, 4, 59));
	assert.equal(resolveLocal("America/New_York", 2026, 11, 1, 2, 0), Date.UTC(2026, 10, 1, 7, 0));

	// Daily: 01:30 in New York runs at the first 01:30 (05:30 UTC); just after it the next is the following day (06:30
	// UTC on EST, UTC-5).
	const newYorkDaily = schedule({ time: "01:30", zone: "America/New_York" });
	assert.deepEqual(nextPulseSlot(newYorkDaily, 0, Date.UTC(2026, 9, 31, 12, 0)), {
		at: Date.UTC(2026, 10, 1, 5, 30),
		slot: "daily:2026-11-01T01:30@America/New_York",
	});
	assert.deepEqual(nextPulseSlot(newYorkDaily, 0, Date.UTC(2026, 10, 1, 5, 31)), {
		at: Date.UTC(2026, 10, 2, 6, 30),
		slot: "daily:2026-11-02T01:30@America/New_York",
	});
	// Daily: Sofia 03:50 runs at 00:50 UTC, and the next day's 03:50 is 01:50 UTC on EET (UTC+2).
	const sofiaDaily = schedule({ time: "03:50" });
	assert.deepEqual(nextPulseSlot(sofiaDaily, 0, Date.UTC(2026, 9, 24, 12, 0)), {
		at: Date.UTC(2026, 9, 25, 0, 50),
		slot: "daily:2026-10-25T03:50@Europe/Sofia",
	});
	assert.deepEqual(nextPulseSlot(sofiaDaily, 0, Date.UTC(2026, 9, 25, 0, 51)), {
		at: Date.UTC(2026, 9, 26, 1, 50),
		slot: "daily:2026-10-26T03:50@Europe/Sofia",
	});

	// Cron reads the same: 01:30 in New York once, at 05:30 UTC, never a second run at 06:30 UTC.
	const newYorkCron = parsePulseCron("30 1 * * *");
	assert.ok(newYorkCron.ok);
	const newYorkFirst = nextCronMatch("America/New_York", newYorkCron.cron, Date.UTC(2026, 9, 31, 12, 0));
	assert.deepEqual(newYorkFirst, {
		at: Date.UTC(2026, 10, 1, 5, 30),
		day: "2026-11-01",
		time: "01:30",
	});
	assert.deepEqual(nextCronMatch("America/New_York", newYorkCron.cron, Date.UTC(2026, 10, 1, 5, 0)), newYorkFirst);
	assert.deepEqual(nextCronMatch("America/New_York", newYorkCron.cron, Date.UTC(2026, 10, 1, 5, 31)), {
		at: Date.UTC(2026, 10, 2, 6, 30),
		day: "2026-11-02",
		time: "01:30",
	});
	assert.deepEqual(
		nextPulseSlot(
			schedule({ mode: "cron", cron: "30 1 * * *", zone: "America/New_York" }),
			0,
			Date.UTC(2026, 9, 31, 12, 0),
		),
		{
			at: Date.UTC(2026, 10, 1, 5, 30),
			slot: "cron:2026-11-01T01:30@America/New_York",
		},
	);
	// Cron at Sofia 03:50 runs at 00:50 UTC, and the next day at 01:50 UTC.
	const sofiaCron = parsePulseCron("50 3 * * *");
	assert.ok(sofiaCron.ok);
	assert.deepEqual(nextCronMatch("Europe/Sofia", sofiaCron.cron, Date.UTC(2026, 9, 24, 12, 0)), {
		at: Date.UTC(2026, 9, 25, 0, 50),
		day: "2026-10-25",
		time: "03:50",
	});
	assert.deepEqual(nextPulseSlot(schedule({ mode: "cron", cron: "50 3 * * *" }), 0, Date.UTC(2026, 9, 25, 0, 51)), {
		at: Date.UTC(2026, 9, 26, 1, 50),
		slot: "cron:2026-10-26T03:50@Europe/Sofia",
	});
	// A spring-forward gap still maps to the transition instant, in a negative-offset zone too: New York 2026-03-08
	// 02:00–02:59 does not exist, so every one of those times is the transition at 07:00 UTC (03:00 EDT).
	assert.equal(resolveLocal("America/New_York", 2026, 3, 8, 2, 30), Date.UTC(2026, 2, 8, 7, 0));
	assert.deepEqual(
		nextPulseSlot(schedule({ time: "02:30", zone: "America/New_York" }), 0, Date.UTC(2026, 2, 7, 12, 0)),
		{
			at: Date.UTC(2026, 2, 8, 7, 0),
			slot: "daily:2026-03-08T02:30@America/New_York",
		},
	);
	// Half- and quarter-hour offsets resolve exactly too.
	assert.equal(resolveLocal("Asia/Kathmandu", 2026, 6, 1, 12, 0), Date.UTC(2026, 5, 1, 6, 15));
});

it("anchors the interval to its start and never shifts the phase for a late run", () => {
	const anchor = Date.UTC(2026, 0, 15, 9, 0);
	const interval = schedule({ mode: "interval", everyMinutes: 30, zone: "UTC" });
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
	const daytime = schedule({
		mode: "interval",
		everyMinutes: 60,
		activeFrom: "09:00",
		activeTo: "17:00",
		zone: "UTC",
	});
	// Anchored slots: 09:30, 10:30, ... 16:30, 17:30 (outside), 18:30 (outside)... The 16:45 look at 17:30 clamps to
	// the next opening: 09:00 the next day.
	const at1645 = nextPulseSlot(daytime, anchor, Date.UTC(2026, 0, 15, 16, 45));
	assert.equal(at1645?.at, Date.UTC(2026, 0, 16, 9, 0));
	assert.match(at1645?.slot ?? "", /^interval:9:/);
	// Inside the window the anchor holds.
	assert.equal(nextPulseSlot(daytime, anchor, Date.UTC(2026, 0, 15, 10, 0))?.at, Date.UTC(2026, 0, 15, 10, 30));
	// An overnight window 22:00–06:00: a 06:30 slot clamps to 22:00 the same day.
	const night = schedule({ mode: "interval", everyMinutes: 60, activeFrom: "22:00", activeTo: "06:00", zone: "UTC" });
	const nightAnchor = Date.UTC(2026, 0, 15, 23, 0);
	assert.equal(nextPulseSlot(night, nightAnchor, Date.UTC(2026, 0, 16, 0, 0))?.at, Date.UTC(2026, 0, 16, 1, 0));
	const clamped = nextPulseSlot(night, nightAnchor, Date.UTC(2026, 0, 16, 6, 10));
	assert.equal(clamped?.at, Date.UTC(2026, 0, 16, 22, 0));
});

it("parses five-field cron expressions and refuses malformed or impossible ones plainly", () => {
	assert.equal(pulseCronProblem("*/15 9-17 * * 1-5"), undefined);
	assert.equal(pulseCronProblem("0 9 * * MON-FRI"), undefined, "month and weekday names are read");
	assert.equal(pulseCronProblem("0 0 1 JAN,jul *"), undefined);
	assert.equal(pulseCronProblem("5/15 * * * *"), undefined, "a single number with a step runs to the field's end");
	assert.equal(pulseCronProblem("0 0 29 2 *"), undefined, "29 February exists within eight years");
	assert.match(pulseCronProblem("* * * *") ?? "", /five fields/);
	assert.match(pulseCronProblem("") ?? "", /five fields/);
	assert.match(pulseCronProblem("60 * * * *") ?? "", /minute "60" is outside 0–59/);
	assert.match(pulseCronProblem("* 24 * * *") ?? "", /hour "24" is outside 0–23/);
	assert.match(pulseCronProblem("0 0 32 * *") ?? "", /day of month "32"/);
	assert.match(pulseCronProblem("0 0 * 13 *") ?? "", /month "13"/);
	assert.match(pulseCronProblem("0 0 * * 8") ?? "", /weekday "8"/);
	assert.match(pulseCronProblem("*/0 * * * *") ?? "", /step must be 1 or more/);
	assert.match(pulseCronProblem("10-5 * * * *") ?? "", /range "10-5" goes backwards/);
	assert.match(pulseCronProblem("0 0 * * FUNDAY") ?? "", /weekday "FUNDAY"/);
	assert.match(pulseCronProblem("1,,2 * * * *") ?? "", /empty item/);
	// A date that never exists (31 April) matches no day within the search bound and is refused.
	assert.match(pulseCronProblem("0 0 31 4 *") ?? "", /never matches a date/);
	assert.match(pulseCronProblem("0 0 30 2 *") ?? "", /never matches a date/);
	assert.ok(PULSE_CRON_SEARCH_DAYS >= 366 * 8);

	const parsed = parsePulseCron("*/15 9-17 * * 1-5");
	assert.ok(parsed.ok);
	if (parsed.ok) {
		assert.deepEqual(parsed.cron.minutes, [0, 15, 30, 45]);
		assert.deepEqual(parsed.cron.hours, [9, 10, 11, 12, 13, 14, 15, 16, 17]);
		assert.equal(parsed.cron.days, undefined, "* day of month is any day");
		assert.equal(parsed.cron.months, undefined);
		assert.deepEqual(
			[...(parsed.cron.weekdays ?? [])].sort((a, b) => a - b),
			[1, 2, 3, 4, 5],
		);
	}
	const sunday = parsePulseCron("0 12 * * 7");
	assert.ok(sunday.ok && sunday.cron.weekdays?.has(0) === true, "7 is Sunday too");
});

it("finds the next cron match in the named zone (steps, lists, weekday, month and the day OR rule)", () => {
	const next = (text: string, zone: string, now: number) => {
		const parsed = parsePulseCron(text);
		assert.ok(parsed.ok, text);
		const match = nextCronMatch(zone, parsed.cron, now);
		return match === undefined ? undefined : { ...match, iso: new Date(match.at).toISOString() };
	};
	// 2026-01-12 is a Monday. Every 15 minutes inside 09:00–17:59 on weekdays.
	assert.equal(next("*/15 9-17 * * 1-5", "UTC", Date.UTC(2026, 0, 12, 9, 7))?.iso, "2026-01-12T09:15:00.000Z");
	// The slot key is the nominal local date and time.
	assert.deepEqual(next("*/15 9-17 * * 1-5", "UTC", Date.UTC(2026, 0, 12, 9, 7)), {
		at: Date.UTC(2026, 0, 12, 9, 15),
		day: "2026-01-12",
		time: "09:15",
		iso: "2026-01-12T09:15:00.000Z",
	});
	// After the window closes on Friday it waits for Monday morning.
	assert.equal(next("*/15 9-17 * * 1-5", "UTC", Date.UTC(2026, 0, 16, 18, 0))?.iso, "2026-01-19T09:00:00.000Z");
	// Every minute is every minute.
	assert.equal(next("* * * * *", "UTC", Date.UTC(2026, 0, 12, 9, 7, 30))?.iso, "2026-01-12T09:08:00.000Z");
	// Sunday as 0 and as 7.
	assert.equal(next("0 12 * * 0", "UTC", Date.UTC(2026, 0, 12, 13, 0))?.iso, "2026-01-18T12:00:00.000Z");
	assert.equal(next("0 12 * * 7", "UTC", Date.UTC(2026, 0, 12, 13, 0))?.iso, "2026-01-18T12:00:00.000Z");
	// Names.
	assert.equal(next("0 9 * * MON-FRI", "UTC", Date.UTC(2026, 0, 17, 10, 0))?.iso, "2026-01-19T09:00:00.000Z");
	// A month restriction: 1 March only.
	assert.equal(next("0 0 1 3 *", "UTC", Date.UTC(2026, 1, 1, 12, 0))?.iso, "2026-03-01T00:00:00.000Z");
	// The standard day rule: a restricted day of month and a restricted weekday are alternatives.
	// "The 13th, or a Monday": from 10 February (Tuesday) the 13th comes before the next Monday (16 February).
	assert.equal(next("0 0 13 * 1", "UTC", Date.UTC(2026, 1, 10, 0, 0))?.iso, "2026-02-13T00:00:00.000Z");
	// From 7 February (Saturday) the next Monday (9 February) comes before the 13th.
	assert.equal(next("0 0 13 * 1", "UTC", Date.UTC(2026, 1, 7, 0, 0))?.iso, "2026-02-09T00:00:00.000Z");
	// With the day of month `*` only the weekday counts.
	assert.equal(next("0 0 * * 1", "UTC", Date.UTC(2026, 1, 10, 0, 0))?.iso, "2026-02-16T00:00:00.000Z");
	// Lists and mixed ranges: minutes 5, 20, 35, 50 at hours 8 and 12.
	assert.equal(next("5/15 8,12 * * *", "UTC", Date.UTC(2026, 0, 12, 8, 6))?.iso, "2026-01-12T08:20:00.000Z");
	assert.equal(next("5/15 8,12 * * *", "UTC", Date.UTC(2026, 0, 12, 8, 55))?.iso, "2026-01-12T12:05:00.000Z");
	// The expression is read in the card's zone: 09:00 in Sofia is 07:00 UTC in January.
	assert.equal(next("0 9 * * *", "Europe/Sofia", Date.UTC(2026, 0, 12, 12, 0))?.iso, "2026-01-13T07:00:00.000Z");
});

it("reads cron daylight saving like the daily mode: a gap maps forward, an overlap runs once at its first time", () => {
	const gapCron = parsePulseCron("30 3 * * *");
	const overlapCron = parsePulseCron("30 3 * * *");
	assert.ok(gapCron.ok && overlapCron.ok);
	// Europe/Sofia springs forward on 2026-03-29: 03:30 does not exist; the check runs at the transition (04:00 local).
	const gap = nextCronMatch("Europe/Sofia", gapCron.cron, Date.UTC(2026, 2, 28, 12, 0));
	assert.equal(gap?.at, Date.UTC(2026, 2, 29, 1, 0));
	assert.equal(gap?.day, "2026-03-29");
	assert.equal(gap?.time, "03:30", "the slot keeps the nominal time the expression named");
	assert.deepEqual(nextPulseSlot(schedule({ mode: "cron", cron: "30 3 * * *" }), 0, Date.UTC(2026, 2, 28, 12, 0)), {
		at: Date.UTC(2026, 2, 29, 1, 0),
		slot: "cron:2026-03-29T03:30@Europe/Sofia",
	});
	// Europe/Sofia falls back on 2026-10-25: 03:30 happens twice and runs once, at its first occurrence.
	const first = nextCronMatch("Europe/Sofia", overlapCron.cron, Date.UTC(2026, 9, 24, 12, 0));
	assert.equal(first?.at, Date.UTC(2026, 9, 25, 0, 30));
	const after = nextCronMatch("Europe/Sofia", overlapCron.cron, first!.at + 60_000);
	assert.equal(after?.at, Date.UTC(2026, 9, 26, 1, 30), "the next day, on winter time");
});

it("refuses invalid schedules and cards plainly", () => {
	assert.equal(pulseScheduleProblem(schedule()), undefined);
	assert.equal(
		pulseScheduleProblem(schedule({ mode: "interval", everyMinutes: 60, activeFrom: "09:00", activeTo: "17:00" })),
		undefined,
	);
	assert.equal(pulseScheduleProblem(schedule({ mode: "cron", cron: "*/15 9-17 * * 1-5" })), undefined);
	assert.match(pulseScheduleProblem(schedule({ zone: "" })) ?? "", /time zone/);
	assert.match(pulseScheduleProblem(schedule({ zone: "Mars/Olympus" })) ?? "", /not a known time zone/);
	assert.match(pulseScheduleProblem(schedule({ time: "9:00" })) ?? "", /HH:MM/);
	assert.match(pulseScheduleProblem(schedule({ time: "25:00" })) ?? "", /HH:MM/);
	assert.match(
		pulseScheduleProblem(schedule({ mode: "interval", everyMinutes: PULSE_EVERY_MIN_MINUTES - 1 })) ?? "",
		/between 15 and 1440/,
	);
	assert.match(
		pulseScheduleProblem(schedule({ mode: "interval", everyMinutes: PULSE_EVERY_MAX_MINUTES + 1 })) ?? "",
		/between 15 and 1440/,
	);
	assert.match(
		pulseScheduleProblem(schedule({ mode: "interval", everyMinutes: 30, activeFrom: "09:00", activeTo: "" })) ?? "",
		/both a start and an end/,
	);
	assert.match(
		pulseScheduleProblem(schedule({ mode: "interval", everyMinutes: 30, activeFrom: "9:00", activeTo: "17:00" })) ??
			"",
		/HH:MM/,
	);
	assert.match(pulseScheduleProblem(schedule({ mode: "cron", cron: "* * * *" })) ?? "", /five fields/);
	assert.match(pulseCardProblem(fields({ name: "  " })) ?? "", /needs a name/);
	assert.match(pulseCardProblem(fields({ instruction: "x".repeat(PULSE_PAYLOAD_MAX + 1) })) ?? "", /too long/);
	assert.equal(pulseCardProblem(fields({ name: "Morning", instruction: "x".repeat(PULSE_PAYLOAD_MAX) })), undefined);
	assert.equal(sanitizePulseOp("op 12/ab"), "op12ab");
	assert.equal(sanitizePulseOp("  "), undefined);
});

it("turns cards on into the future, re-arms on schedule changes, clears on disable and pauses without catch-up", () => {
	const now = SOFIA_09 - 60 * 60_000; // 08:00 local
	// Pulse on with no cards arms nothing; adding a card while on arms it from now.
	let state = withPulseEnabled(emptyPulseState(), true, now);
	assert.equal(state.enabled, true);
	assert.deepEqual(state.cards, []);
	const added = addPulseCardState(state, { id: "c1", ...fields() }, now);
	assert.ok(added.ok);
	state = added.state;
	let card = cardOf(state, "c1");
	assert.equal(card.runtime.nextAt, SOFIA_09, "the first check is the next slot, never immediate");
	assert.equal(card.runtime.nextSlot, "daily:2026-01-15T09:00@Europe/Sofia");
	assert.equal(card.runtime.revision, 1);
	assert.deepEqual(card.history, []);

	// A schedule change re-arms that card from now under a new revision; nothing runs immediately.
	const edited = setPulseCardState(
		state,
		{ id: "c1", name: "Morning", schedule: schedule({ time: "10:00" }), instruction: "" },
		now + 60_000,
	);
	assert.ok(edited.ok);
	state = edited.state;
	card = cardOf(state, "c1");
	assert.equal(card.runtime.nextAt, SOFIA_09 + 60 * 60_000);
	assert.equal(card.runtime.revision, 2);
	// A name or instruction change alone leaves the schedule alone.
	const renamed = setPulseCardState(
		state,
		{ id: "c1", name: "Renamed", schedule: card.schedule, instruction: "Watch reviews" },
		now + 90_000,
	);
	assert.ok(renamed.ok);
	state = renamed.state;
	card = cardOf(state, "c1");
	assert.equal(card.name, "Renamed");
	assert.equal(card.instruction, "Watch reviews");
	assert.equal(card.runtime.nextAt, SOFIA_09 + 60 * 60_000);
	assert.equal(card.runtime.revision, 2);

	// Pausing clears the due slot and any pending manual check; resuming starts fresh from now.
	const pending = runPulseNowState(state, { card: "c1", runId: "pulse:p:c1:manual:a", op: "a" }, now + 100_000);
	assert.ok(pending.ok);
	state = pending.ok ? pending.state : state;
	assert.ok(cardOf(state, "c1").runtime.pending !== undefined);
	const paused = withPulsePaused(state, true, now + 1_000);
	assert.equal(paused.paused, true);
	card = cardOf(paused, "c1");
	assert.equal(card.runtime.nextAt, undefined);
	assert.equal(card.runtime.nextSlot, undefined);
	assert.equal(card.runtime.pending, undefined, "pause cancels a waiting manual check");
	// Resuming at 11:30 local (after 10:00) starts fresh: tomorrow 10:00, no catch-up for the paused time.
	const resumed = withPulsePaused(paused, false, SOFIA_09 + 2.5 * 60 * 60_000);
	assert.equal(resumed.paused, false);
	assert.equal(cardOf(resumed, "c1").runtime.nextAt, Date.UTC(2026, 0, 16, 8, 0));

	// Disabling clears the next slot; enabling again waits for the next slot.
	let off = withPulseEnabled(resumed, false, now);
	assert.equal(off.enabled, false);
	assert.equal(cardOf(off, "c1").runtime.nextAt, undefined);
	off = withPulseEnabled(off, true, now);
	assert.equal(cardOf(off, "c1").runtime.nextAt, SOFIA_09 + 60 * 60_000);
});

it("adds, edits and removes cards independently, with their own runtime and ledger", () => {
	const now = SOFIA_09 - 60 * 60_000;
	let state = stateWith([{ id: "a", over: { name: "Daily" } }], now);
	// A second card with a cron schedule arms on its own schedule.
	const added = addPulseCardState(
		state,
		{
			id: "b",
			name: "Workdays",
			schedule: schedule({ mode: "cron", cron: "0 9 * * 1-5", zone: "UTC" }),
			instruction: "Standup",
		},
		now,
	);
	assert.ok(added.ok);
	state = added.state;
	assert.equal(state.cards.length, 2);
	assert.equal(cardOf(state, "b").runtime.nextSlot, "cron:2026-01-15T09:00@UTC");
	// Removing one card leaves the other untouched.
	const removed = removePulseCardState(state, { id: "a" });
	assert.ok(removed.ok);
	state = removed.state;
	assert.deepEqual(
		state.cards.map((one) => one.id),
		["b"],
	);
	assert.equal(removePulseCardState(state, { id: "gone" }).ok, false);
	assert.equal(removePulseCardState(state, { id: "gone" }).ok, false);
	const missing = setPulseCardState(state, { id: "gone", name: "x", schedule: schedule(), instruction: "" }, now);
	assert.equal(missing.ok, false);
	if (!missing.ok) assert.match(missing.problem, /no Pulse with that id/);
	// The card limit is enforced.
	let full = state;
	for (let n = state.cards.length; n < PULSE_CARDS_MAX; n++) {
		const one = addPulseCardState(full, { id: `c${n}`, ...fields() }, now);
		assert.ok(one.ok);
		full = one.state;
	}
	const over = addPulseCardState(full, { id: "one-too-many", ...fields() }, now);
	assert.equal(over.ok, false);
	if (!over.ok) assert.match(over.problem, /at most 12 pulses/);
	// A card added while Pulse is off waits unarmed; enabling later arms it.
	let off = withPulseEnabled(emptyPulseState(), false, now);
	const addedOff = addPulseCardState(off, { id: "x", ...fields() }, now);
	assert.ok(addedOff.ok);
	off = addedOff.state;
	assert.equal(off.cards[0]?.runtime.nextAt, undefined);
	off = withPulseEnabled(off, true, now);
	assert.equal(off.cards[0]?.runtime.nextAt, SOFIA_09);
});

it("refuses check-now while off or paused and coalesces a repeated request per card onto one pending check", () => {
	const now = SOFIA_09 - 60 * 60_000;
	const off = emptyPulseState();
	const refusedOff = runPulseNowState(off, { card: "c1", runId: "pulse:p:c1:manual:a", op: "a" }, now);
	assert.equal(refusedOff.ok, false);
	assert.match(!refusedOff.ok ? refusedOff.problem : "", /off/);

	const state = stateWith([{ id: "c1" }, { id: "c2" }], now);
	const paused = withPulsePaused(state, true, now);
	const refusedPaused = runPulseNowState(paused, { card: "c1", runId: "pulse:p:c1:manual:a", op: "a" }, now);
	assert.equal(refusedPaused.ok, false);
	assert.match(!refusedPaused.ok ? refusedPaused.problem : "", /paused/);
	const unknown = runPulseNowState(state, { card: "nope", runId: "pulse:p:nope:manual:a", op: "a" }, now);
	assert.equal(unknown.ok, false);
	assert.match(!unknown.ok ? unknown.problem : "", /no Pulse with that id/);

	const first = runPulseNowState(state, { card: "c1", runId: "pulse:p:c1:manual:a", op: "a" }, now);
	assert.ok(first.ok);
	assert.deepEqual(first.result, { id: "pulse:p:c1:manual:a", state: "pending", created: true });
	const afterFirst = first.state;
	// A second request on the same card (even with another key) coalesces onto the waiting one.
	const second = runPulseNowState(afterFirst, { card: "c1", runId: "pulse:p:c1:manual:b", op: "b" }, now + 1_000);
	assert.ok(second.ok);
	assert.deepEqual(second.result, { id: "pulse:p:c1:manual:a", state: "pending", created: false });
	assert.equal(cardOf(second.state, "c1").runtime.pending?.runId, "pulse:p:c1:manual:a");
	// Another card has its own pending check: one card waiting never blocks or coalesces another.
	const other = runPulseNowState(afterFirst, { card: "c2", runId: "pulse:p:c2:manual:c", op: "c" }, now + 1_000);
	assert.ok(other.ok);
	assert.deepEqual(other.result, { id: "pulse:p:c2:manual:c", state: "pending", created: true });
});

it("allows a single in-flight claim per card, advances the next slot at claim time, and refuses a second claim", () => {
	const now = SOFIA_09 - 60 * 60_000;
	let state = stateWith([{ id: "c1" }, { id: "c2" }], now);
	const due = cardOf(state, "c1").runtime.nextAt!;
	const slot = cardOf(state, "c1").runtime.nextSlot!;
	// Not due yet: the claim refuses.
	const early = claimPulseState(state, {
		card: "c1",
		now: due - 1_000,
		runId: `pulse:p:c1:${slot}`,
		trigger: "scheduled",
		slot,
		plannedAt: due,
	});
	assert.equal(early.claimed, false);
	const claim = claimPulseState(state, {
		card: "c1",
		now: due + 1_000,
		runId: `pulse:p:c1:${slot}`,
		trigger: "scheduled",
		slot,
		plannedAt: due,
	});
	assert.equal(claim.claimed, true);
	state = claim.state;
	assert.equal(cardOf(state, "c1").runtime.inFlight?.runId, `pulse:p:c1:${slot}`);
	assert.equal(
		cardOf(state, "c1").runtime.nextAt,
		Date.UTC(2026, 0, 16, 7, 0),
		"advanced at claim, so a crash never replays the slot",
	);
	const second = claimPulseState(state, {
		card: "c1",
		now: due + 2_000,
		runId: "pulse:p:c1:other",
		trigger: "scheduled",
		slot: cardOf(state, "c1").runtime.nextSlot!,
		plannedAt: cardOf(state, "c1").runtime.nextAt!,
	});
	assert.equal(second.claimed, false, "single flight: a second claim on the same card is refused");
	// The other card is independent: its due slot still claims while the first card's check is in flight.
	const otherSlot = cardOf(state, "c2").runtime.nextSlot!;
	const otherDue = cardOf(state, "c2").runtime.nextAt!;
	const other = claimPulseState(state, {
		card: "c2",
		now: otherDue + 1_000,
		runId: `pulse:p:c2:${otherSlot}`,
		trigger: "scheduled",
		slot: otherSlot,
		plannedAt: otherDue,
	});
	assert.equal(other.claimed, true);
});

it("claims a pending manual check only for its exact run id and leaves the schedule alone", () => {
	const now = SOFIA_09 - 60 * 60_000;
	let state = stateWith([{ id: "c1" }], now);
	const due = cardOf(state, "c1").runtime.nextAt!;
	const requested = runPulseNowState(state, { card: "c1", runId: "pulse:p:c1:manual:op1", op: "op1" }, now);
	assert.ok(requested.ok);
	state = requested.state;
	const forged = claimPulseState(state, {
		card: "c1",
		now,
		runId: "pulse:p:c1:manual:other",
		trigger: "manual",
		slot: "other",
		plannedAt: now,
	});
	assert.equal(forged.claimed, false);
	const claim = claimPulseState(state, {
		card: "c1",
		now,
		runId: "pulse:p:c1:manual:op1",
		trigger: "manual",
		slot: "op1",
		plannedAt: now,
	});
	assert.equal(claim.claimed, true);
	const card = cardOf(claim.state, "c1");
	assert.equal(card.runtime.pending, undefined);
	assert.equal(card.runtime.inFlight?.trigger, "manual");
	assert.equal(card.runtime.inFlight?.slot, "op1");
	assert.equal(card.runtime.nextAt, due, "check now does not shift the regular schedule");
});

it("records a completed check once on its card, updates that card's observation, and ignores a late completion", () => {
	const now = SOFIA_09 - 60 * 60_000;
	let state = stateWith([{ id: "c1" }, { id: "c2" }], now);
	const due = cardOf(state, "c1").runtime.nextAt!;
	const slot = cardOf(state, "c1").runtime.nextSlot!;
	const runId = `pulse:p:c1:${slot}`;
	state = claimPulseState(state, { card: "c1", now: due, runId, trigger: "scheduled", slot, plannedAt: due }).state;
	const early = completePulseState(state, {
		card: "c1",
		now: due + 500,
		runId: "pulse:p:c1:someone-else",
		outcome: "quiet",
		summary: "nope",
		changes: [],
	});
	assert.equal(early.recorded, false);
	assert.equal(cardOf(early.state, "c1").history.length, 0);
	// A completion naming another card is ignored too.
	assert.equal(
		completePulseState(state, { card: "c2", now: due + 500, runId, outcome: "quiet", summary: "x", changes: [] })
			.recorded,
		false,
	);

	const done = completePulseState(state, {
		card: "c1",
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
	const card = cardOf(state, "c1");
	assert.equal(card.runtime.inFlight, undefined);
	assert.equal(card.runtime.lastCheckedAt, due + 1_000);
	assert.equal(card.runtime.lastFingerprint, "fp-1");
	assert.deepEqual(card.history, [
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
	// The other card's ledger and observation are untouched.
	const other = cardOf(state, "c2");
	assert.deepEqual(other.history, []);
	assert.equal(other.runtime.lastFingerprint, undefined);
	// A duplicate completion for the same claim is ignored (the in-flight marker is gone).
	const again = completePulseState(state, {
		card: "c1",
		now: due + 2_000,
		runId,
		outcome: "changed",
		summary: "late",
		changes: ["late"],
	});
	assert.equal(again.recorded, false);
	assert.equal(cardOf(again.state, "c1").history.length, 1);
});

it("records a failed claim, clears it, and trims each card's ledger to its bound with stable ids", () => {
	const now = SOFIA_09 - 60 * 60_000;
	let state = stateWith(
		[{ id: "c1", over: { schedule: schedule({ mode: "interval", everyMinutes: 15, zone: "UTC" }) } }],
		now,
	);
	let at = now;
	for (let n = 0; n < PULSE_HISTORY_KEPT + 5; n++) {
		const slot = cardOf(state, "c1").runtime.nextSlot!;
		const due = cardOf(state, "c1").runtime.nextAt!;
		const runId = `pulse:p:c1:${slot}`;
		const claimed = claimPulseState(state, {
			card: "c1",
			now: due,
			runId,
			trigger: "scheduled",
			slot,
			plannedAt: due,
		});
		assert.equal(claimed.claimed, true, `claim ${n}`);
		state = claimed.state;
		if (n === 0) {
			const failed = failPulseState(state, {
				card: "c1",
				now: due + 500,
				runId,
				reason: "couldn't read the state",
			});
			assert.equal(failed.recorded, true);
			state = failed.state;
			assert.equal(cardOf(state, "c1").runtime.inFlight, undefined);
			assert.equal(cardOf(state, "c1").history.at(-1)?.outcome, "failed");
			assert.equal(cardOf(state, "c1").history.at(-1)?.summary, "couldn't read the state");
			assert.equal(failPulseState(state, { card: "c1", now: due + 600, runId, reason: "again" }).recorded, false);
		} else {
			const done = completePulseState(state, {
				card: "c1",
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
	const history = cardOf(state, "c1").history;
	assert.equal(history.length, PULSE_HISTORY_KEPT, "each card's ledger stays bounded");
	assert.equal(history.at(-1)?.summary, `run ${PULSE_HISTORY_KEPT + 4}`);
	assert.equal(new Set(history.map((run) => run.id)).size, PULSE_HISTORY_KEPT, "every row keeps its own stable id");
	assert.ok(at > now);
});

it("plans every due card in one pass: single flight, catch-up inside grace, one missed row beyond it", () => {
	const now = SOFIA_09 - 60 * 60_000;
	const options = { prefix: "pulse:p" };
	const state = stateWith([{ id: "c1" }, { id: "c2", over: { name: "Second" } }], now);
	const due = cardOf(state, "c1").runtime.nextAt!;
	const slot = cardOf(state, "c1").runtime.nextSlot!;
	assert.deepEqual(planPulses(state, due - 1_000, options), []);
	// On time: both due cards plan a scheduled run, each under its own card and run id.
	const plans = planPulses(state, due + 1_000, options);
	assert.deepEqual(plans, [
		{ kind: "run", card: "c1", runId: `pulse:p:c1:${slot}`, trigger: "scheduled", slot, plannedAt: due },
		{ kind: "run", card: "c2", runId: `pulse:p:c2:${slot}`, trigger: "scheduled", slot, plannedAt: due },
	]);
	// Late beyond the on-time window, inside the grace: one catch-up.
	const catchup = planPulses(state, due + PULSE_ON_TIME_MS + 60_000, options)[0];
	assert.equal(catchup?.kind, "run");
	assert.equal(catchup?.kind === "run" ? catchup.trigger : "", "catchup");
	// Beyond the grace window: one missed row per card (never replayed).
	const missed = planPulses(state, due + PULSE_GRACE_MS + 1_000, options)[0];
	assert.deepEqual(missed, {
		kind: "missed",
		card: "c1",
		runId: `pulse:p:c1:missed:${slot}`,
		slot,
		plannedAt: due,
	});

	// A fresh in-flight claim blocks that card; another card's due slot is still planned.
	const askedBefore = runPulseNowState(state, { card: "c1", runId: "pulse:p:c1:manual:q", op: "q" }, now);
	assert.ok(askedBefore.ok);
	const flying = claimPulseState(askedBefore.state, {
		card: "c1",
		now: due,
		runId: `pulse:p:c1:${slot}`,
		trigger: "scheduled",
		slot,
		plannedAt: due,
	}).state;
	assert.equal(cardOf(flying, "c1").runtime.inFlight?.runId, `pulse:p:c1:${slot}`);
	assert.equal(
		cardOf(flying, "c1").runtime.pending?.runId,
		"pulse:p:c1:manual:q",
		"a waiting manual check stays queued behind the running one",
	);
	// Check now while a check runs coalesces onto the running one: never a second queued check.
	const whileRunning = runPulseNowState(flying, { card: "c1", runId: "pulse:p:c1:manual:z", op: "z" }, due);
	assert.ok(whileRunning.ok);
	assert.deepEqual(whileRunning.result, { id: `pulse:p:c1:${slot}`, state: "running", created: false });
	assert.equal(cardOf(whileRunning.state, "c1").runtime.pending?.runId, "pulse:p:c1:manual:q");
	// Only c2 is planned while c1's check is in flight and none is due yet.
	assert.deepEqual(
		planPulses(flying, due + 1_000, { prefix: "pulse:p", onTimeMs: 10 * 60_000 }).filter(
			(plan) => plan.kind !== "idle" && plan.card === "c1",
		),
		[],
	);
	// Past the lease the lost claim of c1 is stale; c2 keeps its own plan.
	const plansLate = planPulses(flying, due + PULSE_LEASE_MS + 1_000, options);
	const stale = plansLate.find((plan) => plan.kind !== "idle" && plan.card === "c1");
	assert.deepEqual(stale, { kind: "stale", card: "c1", runId: `pulse:p:c1:${slot}` });
	assert.ok(plansLate.some((plan) => plan.kind !== "idle" && plan.card === "c2"));

	// Paused or off: nothing is planned (a stale claim is still reported while paused, as before).
	assert.deepEqual(planPulses(withPulsePaused(state, true, now), due + 1_000, options), []);
	assert.deepEqual(planPulses({ ...state, enabled: false }, due + 1_000, options), []);
	assert.equal(
		planPulses(withPulsePaused(flying, true, now), due + PULSE_LEASE_MS + 1_000, options).some(
			(plan) => plan.kind === "stale" && plan.card === "c1",
		),
		true,
	);

	// A manual check waiting with no in-flight claim runs once with its pending id.
	const asked = runPulseNowState(state, { card: "c1", runId: "pulse:p:c1:manual:r", op: "r" }, now);
	assert.ok(asked.ok);
	const manual = planPulses(asked.state, now, options);
	assert.deepEqual(manual, [
		{ kind: "run", card: "c1", runId: "pulse:p:c1:manual:r", trigger: "manual", slot: "r", plannedAt: now },
	]);

	// Enabled without a next slot arms it rather than running.
	const unarmed: PulseState = {
		...state,
		cards: state.cards.map((one) => ({
			...one,
			runtime: { ...one.runtime, nextAt: undefined, nextSlot: undefined },
		})),
	};
	const armPlans = planPulses(unarmed, now, options);
	assert.deepEqual(armPlans, [
		{ kind: "arm", card: "c1" },
		{ kind: "arm", card: "c2" },
	]);
	assert.equal(cardOf(armPulseState(unarmed, "c1", now), "c1").runtime.nextAt, due);
});

it("records one missed slot without replaying and moves on to the next future slot", () => {
	const now = SOFIA_09 - 60 * 60_000;
	let state = stateWith([{ id: "c1" }], now);
	const due = cardOf(state, "c1").runtime.nextAt!;
	const slot = cardOf(state, "c1").runtime.nextSlot!;
	// Nine days later: one missed row, and the next slot is tomorrow (relative to now), not nine replays.
	const later = due + 9 * 24 * 60 * 60_000;
	const runId = `pulse:p:c1:missed:${slot}`;
	state = missPulseState(state, { card: "c1", now: later, runId, slot, plannedAt: due });
	const card = cardOf(state, "c1");
	assert.equal(card.history.length, 1);
	assert.equal(card.history[0]?.outcome, "missed");
	assert.equal(card.history[0]?.trigger, "missed");
	assert.equal(card.history[0]?.plannedAt, due);
	assert.equal(card.runtime.inFlight, undefined);
	const next = card.runtime.nextAt!;
	assert.ok(next > later && next <= later + 24 * 60 * 60_000, "next slot is in the future");
	// The same missed slot cannot be recorded twice.
	const duplicate = missPulseState(state, { card: "c1", now: later + 1_000, runId, slot, plannedAt: due });
	assert.equal(cardOf(duplicate, "c1").history.length, 1);
	// A missed slot for a card whose slot already moved on is ignored.
	const moved = missPulseState(duplicate, { card: "c1", now: later + 2_000, runId: "other", slot: "x", plannedAt: 5 });
	assert.equal(cardOf(moved, "c1").history.length, 1);
});

it("migrates a version 1 single pulse into one card, keeping its schedule, instruction, runtime and ledger", () => {
	// A pristine value (never touched) becomes off with no cards.
	assert.deepEqual(migratePulseState(emptyPulseStateV1() as never, 1), { enabled: false, paused: false, cards: [] });
	// Garbage becomes the empty state rather than a broken card.
	assert.deepEqual(migratePulseState("not a pulse" as never, 1), { enabled: false, paused: false, cards: [] });
	assert.deepEqual(migratePulseState({ enabled: true } as never, 2), { enabled: false, paused: false, cards: [] });

	const config: PulseConfigV1 = {
		mode: "interval",
		time: "09:30",
		everyMinutes: 45,
		activeFrom: "08:00",
		activeTo: "18:00",
		zone: "Europe/Sofia",
		payload: "  Keep an eye on reviews  ",
	};
	const run: PulseRun = {
		id: "pulse:thing:manual:a",
		trigger: "manual",
		slot: "a",
		plannedAt: 1_000,
		startedAt: 1_000,
		finishedAt: 1_500,
		outcome: "changed",
		summary: "1 waiting on you (changed)",
		changes: ["Waiting on you: 0 → 1"],
		fingerprint: "fp-1",
	};
	const old: PulseStateV1 = {
		enabled: true,
		paused: false,
		config,
		runtime: {
			revision: 3,
			anchorAt: 100,
			nextAt: 2_000,
			nextSlot: "interval:5:abcd1234@Europe/Sofia",
			lastFingerprint: "fp-1",
			lastCheckedAt: 1_500,
		},
		history: [run],
	};
	const migrated = migratePulseState(old as never, 1);
	assert.equal(migrated.enabled, true);
	assert.equal(migrated.paused, false);
	assert.equal(migrated.cards.length, 1);
	const card = migrated.cards[0]!;
	assert.equal(card.id, "pulse", "the legacy card keeps a stable, readable id");
	assert.equal(card.name, "Pulse");
	assert.deepEqual(card.schedule, {
		mode: "interval",
		time: "09:30",
		everyMinutes: 45,
		activeFrom: "08:00",
		activeTo: "18:00",
		cron: "",
		zone: "Europe/Sofia",
	});
	assert.equal(card.instruction, "Keep an eye on reviews");
	assert.deepEqual(card.runtime, old.runtime);
	assert.deepEqual(card.history, [run]);

	// A value that was only saved (schedule changed while off) still becomes a card.
	const saved: PulseStateV1 = {
		enabled: false,
		paused: false,
		config: { ...config, mode: "daily", time: "07:15", payload: "" },
		runtime: { revision: 1 },
		history: [],
	};
	const migratedSaved = migratePulseState(saved as never, 1);
	assert.equal(migratedSaved.enabled, false);
	assert.equal(migratedSaved.cards.length, 1);
	assert.equal(migratedSaved.cards[0]?.schedule.time, "07:15");

	// Damaged rows and fields are dropped or defaulted so the migrated value is always schema-valid.
	const damaged = migratePulseState(
		{
			enabled: true,
			paused: "yes",
			config: { mode: "daily", time: "not-a-time", everyMinutes: 99999, zone: "Mars/Olympus", payload: 7 },
			runtime: { revision: "x", nextAt: "soon", inFlight: { runId: "", trigger: "weird" }, pending: null },
			history: [null, { id: "a", outcome: "changed" }, { ...run, id: "" }, run],
		} as never,
		1,
	);
	assert.equal(damaged.paused, false);
	assert.equal(damaged.cards.length, 1);
	const repaired = damaged.cards[0]!;
	assert.equal(repaired.schedule.mode, "daily");
	assert.equal(repaired.schedule.time, "09:00");
	assert.equal(repaired.schedule.zone, "UTC");
	assert.equal(repaired.instruction, "");
	assert.deepEqual(repaired.runtime, { revision: 0 });
	assert.equal(repaired.history.length, 1, "only the complete ledger row survives");
	assert.equal(repaired.history[0]?.id, "pulse:thing:manual:a");
});

it("lists the combined history newest first across cards, with each row's card", () => {
	const now = SOFIA_09 - 60 * 60_000;
	let state = stateWith(
		[
			{ id: "a", over: { name: "Morning" } },
			{ id: "b", over: { name: "Weekly" } },
		],
		now,
	);
	const runOn = (cardId: string, n: number, at: number) => {
		const card = cardOf(state, cardId);
		const runId = `pulse:p:${cardId}:manual:${n}`;
		const asked = runPulseNowState(state, { card: cardId, runId, op: `op${n}` }, at);
		assert.ok(asked.ok);
		state = asked.state;
		const claimed = claimPulseState(state, {
			card: cardId,
			now: at + 10,
			runId,
			trigger: "manual",
			slot: `op${n}`,
			plannedAt: card.runtime.pending?.at ?? at,
		});
		assert.ok(claimed.claimed);
		state = claimed.state;
		const done = completePulseState(state, {
			card: cardId,
			now: at + 20,
			runId,
			outcome: "quiet",
			summary: `summary ${cardId} ${n}`,
			changes: [],
		});
		assert.ok(done.recorded);
		state = done.state;
	};
	runOn("a", 1, 1_000);
	runOn("b", 1, 2_000);
	runOn("a", 2, 3_000);
	const rows = pulseHistory(state.cards);
	assert.deepEqual(
		rows.map(({ card, run }) => `${card.name}:${run.summary}`),
		["Morning:summary a 2", "Weekly:summary b 1", "Morning:summary a 1"],
	);
	assert.equal(pulseHistory(state.cards, 2).length, 2);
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
