import type { BaseSlot } from "./cadence.ts";
import { PULSE_MIN_INTERVAL_MINUTES } from "./fixed-slots.ts";
import { firstPulseInstant, pulseZone } from "./zoned-time.ts";

const MINUTE_MS = 60_000;
const MIN_SPACING_MS = PULSE_MIN_INTERVAL_MINUTES * MINUTE_MS;
const DAY_MS = 86_400_000;
const EXPRESSION_MAX = 128;
const FIELD = /^(\*|\d{1,2}(?:-\d{1,2})?)(?:\/(\d{1,2}))?$/;

export type CronSchedule = {
	readonly zone: string;
	readonly next: (after: number) => BaseSlot | undefined;
};

type ParseResult =
	| { readonly kind: "cron"; readonly schedule: CronSchedule }
	| { readonly kind: "refused"; readonly reason: "fields" | "zone" | "impossible" | "too-frequent" };

type DayRules = {
	readonly months: readonly number[];
	readonly dates: readonly number[];
	readonly weekdays: readonly number[];
	readonly dateWildcard: boolean;
	readonly weekdayWildcard: boolean;
};

/** Compile a numeric five-field cron expression and check the cadence against the product floor. */
export function parseCron(expression: string, timeZone: string, asOf: number): ParseResult {
	const text = expression.trim();
	const fields = text.split(/\s+/);
	if (text.length > EXPRESSION_MAX || fields.length !== 5) return { kind: "refused", reason: "fields" };
	const [minute = "", hour = "", date = "", month = "", weekday = ""] = fields;
	const minutes = valuesOf(minute, 0, 59);
	const hours = valuesOf(hour, 0, 23);
	const dates = valuesOf(date, 1, 31);
	const months = valuesOf(month, 1, 12);
	const week = valuesOf(weekday, 0, 7);
	if (!minutes || !hours || !dates || !months || !week) return { kind: "refused", reason: "fields" };
	const zone = pulseZone(timeZone);
	if (zone === undefined) return { kind: "refused", reason: "zone" };

	const rules = {
		months,
		dates,
		weekdays: week.map((day) => day % 7),
		dateWildcard: date.startsWith("*"),
		weekdayWildcard: weekday.startsWith("*"),
	};
	const possibleDate = months.some((m) =>
		dates.some((d) => Temporal.PlainDate.from({ year: 2000, month: m, day: 1 }).daysInMonth >= d),
	);
	if (!possibleDate && (rules.dateWildcard || rules.weekdayWildcard)) return { kind: "refused", reason: "impossible" };
	const times = hours.flatMap((h) => minutes.map((m) => h * 60 + m));
	const first = times[0];
	const last = times.at(-1);
	if (first === undefined || last === undefined) return { kind: "refused", reason: "fields" };
	if (
		times.some((at, index) => at - (times[index - 1] ?? -Infinity) < PULSE_MIN_INTERVAL_MINUTES) ||
		(24 * 60 + first - last < PULSE_MIN_INTERVAL_MINUTES && matchesAdjacentDays(rules))
	) {
		return { kind: "refused", reason: "too-frequent" };
	}

	const rawNext = (after: number) => nextZonedCron(after, zone, rules, times);
	if (hasCrowdedTransition(rawNext, zone, asOf)) return { kind: "refused", reason: "too-frequent" };
	return {
		kind: "cron",
		schedule: {
			zone,
			next(after) {
				const slot = rawNext(after);
				if (slot === undefined) return undefined;
				const at = slot.epochMilliseconds;
				const previousChange = slot.add({ milliseconds: 1 }).getTimeZoneTransition("previous")?.epochMilliseconds;
				if (previousChange !== undefined && at - previousChange < MIN_SPACING_MS) {
					const neighbor = rawNext(at - MIN_SPACING_MS);
					if (neighbor !== undefined && neighbor.epochMilliseconds < at) {
						throw new RangeError("Pulse cron slots fall below the minimum spacing across a time-zone transition");
					}
				}
				return { at, window: `${zone}:${previousChange ?? "origin"}` };
			},
		},
	};
}

function valuesOf(field: string, minimum: number, maximum: number): readonly number[] | undefined {
	const set = new Set<number>();
	for (const part of field.split(",")) {
		const match = FIELD.exec(part);
		const range = match?.[1];
		if (range === undefined) return undefined;
		const [from, to] = range.split("-");
		const start = range === "*" ? minimum : Number(from);
		const end = range === "*" ? maximum : Number(to ?? from);
		const by = Number(match?.[2] ?? "1");
		if (
			start < minimum ||
			end > maximum ||
			start > end ||
			by < 1 ||
			(match?.[2] && to === undefined && range !== "*")
		) {
			return undefined;
		}
		for (let value = start; value <= end; value += by) set.add(value);
	}
	return [...set].sort((a, b) => a - b);
}

function matchesDay(rules: DayRules, month: number, date: number, weekday: number): boolean {
	if (!rules.months.includes(month)) return false;
	const byDate = rules.dates.includes(date);
	const byWeekday = rules.weekdays.includes(weekday);
	// Vixie cron bases the wildcard flag on a leading star, including a stepped wildcard.
	return rules.dateWildcard || rules.weekdayWildcard ? byDate && byWeekday : byDate || byWeekday;
}

/** Needed only when the last and first wall slots would be too close on consecutive matching dates. */
function matchesAdjacentDays(rules: DayRules): boolean {
	let previous = false;
	// Gregorian dates and weekdays recur over 400 years. Include one more day to test the cycle seam.
	const stop = Date.UTC(2400, 0, 1);
	for (let at = Date.UTC(2000, 0, 1); at <= stop; at += DAY_MS) {
		const date = new Date(at);
		const matches = matchesDay(rules, date.getUTCMonth() + 1, date.getUTCDate(), date.getUTCDay());
		if (previous && matches) return true;
		previous = matches;
	}
	return false;
}

function nextZonedCron(
	after: number,
	zone: string,
	rules: DayRules,
	times: readonly number[],
): Temporal.ZonedDateTime | undefined {
	const start = Temporal.Instant.fromEpochMilliseconds(after).toZonedDateTimeISO(zone);
	let date = start.toPlainDate();
	// This covers even leap day across a skipped century leap year, without scanning wall minutes.
	const horizon = date.add({ years: 8, days: 1 });
	const firstMinute = start.hour * 60 + start.minute;
	let firstDay = true;
	while (Temporal.PlainDate.compare(date, horizon) <= 0) {
		if (matchesDay(rules, date.month, date.day, date.dayOfWeek % 7)) {
			for (const time of times) {
				if (firstDay && time <= firstMinute) continue;
				const candidate = firstPulseInstant(
					date.toPlainDateTime({ hour: Math.floor(time / 60), minute: time % 60 }),
					zone,
				);
				if (candidate !== undefined && candidate.epochMilliseconds > after) return candidate;
			}
		}
		firstDay = false;
		date = date.add({ days: 1 });
	}
	return undefined;
}

/** UTC spacing can shrink across a DST gap even though the same wall times are valid on other days. */
function hasCrowdedTransition(
	next: (after: number) => Temporal.ZonedDateTime | undefined,
	zone: string,
	asOf: number,
): boolean {
	const start = Temporal.Instant.fromEpochMilliseconds(asOf).toZonedDateTimeISO(zone);
	const stop = start.add({ years: 2 }).epochMilliseconds;
	for (
		let change = start.getTimeZoneTransition("next");
		change !== null && change.epochMilliseconds < stop;
		change = change.getTimeZoneTransition("next")
	) {
		const at = change.epochMilliseconds;
		const before = next(at - MIN_SPACING_MS);
		if (before === undefined || before.epochMilliseconds >= at) continue;
		const after = next(before.epochMilliseconds);
		if (after !== undefined && after.epochMilliseconds - before.epochMilliseconds < MIN_SPACING_MS) return true;
	}
	return false;
}
