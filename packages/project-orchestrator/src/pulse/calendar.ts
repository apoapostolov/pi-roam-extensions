import { int, obj, oneOf, opt, type Static, str, union } from "@earendil-works/pi-roam/v1";
import type { BaseSlot } from "./cadence.ts";
import { parseCron } from "./cron.ts";
import { nextFixedSlot, PULSE_MAX_INTERVAL_MINUTES, PULSE_MIN_INTERVAL_MINUTES } from "./fixed-slots.ts";
import { pulseOffsetWindow, pulseZone, resolvePulseDate } from "./zoned-time.ts";

const MAX_WALL_TIME = Date.UTC(9999, 11, 31, 23, 59, 59, 999);
const EpochTime = int({ min: 1, max: MAX_WALL_TIME });
const Zone = str({ min: 1, max: 100 });
const WallTime = obj({ local: str({ min: 16, max: 16 }), offset: opt(str({ min: 6, max: 9 })) });
type WallTime = Static<typeof WallTime>;
const mode = oneOf("standard", "smart");
const expression = str({ min: 1, max: 128 });
const period = { amount: int({ min: 1, max: PULSE_MAX_INTERVAL_MINUTES }), unit: oneOf("minute", "hour", "day") };
const inputWindow = { zone: Zone, mode, starts: opt(WallTime), ends: opt(WallTime) };
const storedWindow = { zone: Zone, mode, startsAt: opt(EpochTime), endsAt: opt(EpochTime) };

export const PulseScheduleInput = union([
	obj({ kind: oneOf("repeat"), ...inputWindow, ...period }),
	obj({ kind: oneOf("cron"), ...inputWindow, expression }),
	obj({ kind: oneOf("once"), zone: Zone, date: WallTime }),
]);
export type PulseScheduleInput = Static<typeof PulseScheduleInput>;

/** Store the selected period or cron expression, the zone and the resolved UTC bounds, not a cursor. */
export const PulseCalendarRule = union([
	obj({ kind: oneOf("repeat"), ...storedWindow, ...period, anchorAt: EpochTime }),
	obj({ kind: oneOf("cron"), ...storedWindow, expression }),
	obj({ kind: oneOf("once"), zone: Zone, at: EpochTime }),
]);
export type PulseCalendarRule = Static<typeof PulseCalendarRule>;

export type PulseCalendar = {
	readonly kind: "ready";
	readonly rule: PulseCalendarRule;
	readonly next: (after: number) => BaseSlot | undefined;
};
type DateField = "date" | "starts" | "ends";
type Refusal =
	| {
			readonly kind: "refused";
			readonly field: DateField;
			readonly reason: "ambiguous";
			readonly offsets: readonly [string, string];
	  }
	| { readonly kind: "refused"; readonly field: DateField; readonly reason: "invalid" | "missing" | "offset" }
	| { readonly kind: "refused"; readonly field: "ends"; readonly reason: "order" }
	| {
			readonly kind: "refused";
			readonly field: "expression";
			readonly reason: "fields" | "impossible" | "too-frequent";
	  }
	| { readonly kind: "refused"; readonly field: "zone"; readonly reason: "zone" }
	| { readonly kind: "refused"; readonly field: "amount"; readonly reason: "interval" };

function isEpoch(at: number): boolean {
	return Number.isSafeInteger(at) && at > 0 && at <= MAX_WALL_TIME;
}

function resolveWall(input: WallTime, zone: string, field: DateField): number | Refusal {
	const resolved = resolvePulseDate(input.local, zone);
	if (resolved.kind === "ambiguous") {
		const { earlier, later } = resolved;
		if (input.offset === undefined) {
			return { kind: "refused", field, reason: "ambiguous", offsets: [earlier.offset, later.offset] };
		}
		const chosen = [earlier, later].find(({ offset }) => offset === input.offset);
		if (chosen === undefined) return { kind: "refused", field, reason: "offset" };
		return isEpoch(chosen.at) ? chosen.at : { kind: "refused", field, reason: "invalid" };
	}
	if (resolved.kind !== "exact") return { kind: "refused", field, reason: resolved.kind };
	const { at, offset } = resolved.occurrence;
	if (input.offset !== undefined && input.offset !== offset) return { kind: "refused", field, reason: "offset" };
	return isEpoch(at) ? at : { kind: "refused", field, reason: "invalid" };
}

/** Resolve editor wall times once. A repeat without Starts is anchored when the rule is created. */
export function preparePulseCalendar(input: PulseScheduleInput, asOf: number): PulseCalendar | Refusal {
	if (!isEpoch(asOf)) throw new RangeError("Pulse calendar requires a valid epoch time");
	const zone = pulseZone(input.zone);
	if (zone === undefined) return { kind: "refused", field: "zone", reason: "zone" };
	if (input.kind === "once") {
		const at = resolveWall(input.date, zone, "date");
		return typeof at === "number" ? openPulseCalendar({ kind: "once", at, zone }) : at;
	}
	const startsAt = input.starts === undefined ? undefined : resolveWall(input.starts, zone, "starts");
	if (typeof startsAt === "object") return startsAt;
	const endsAt = input.ends === undefined ? undefined : resolveWall(input.ends, zone, "ends");
	if (typeof endsAt === "object") return endsAt;
	const window = {
		zone,
		mode: input.mode,
		...(startsAt === undefined ? {} : { startsAt }),
		...(endsAt === undefined ? {} : { endsAt }),
	};
	const rule =
		input.kind === "repeat"
			? { kind: "repeat" as const, ...window, amount: input.amount, unit: input.unit, anchorAt: startsAt ?? asOf }
			: { kind: "cron" as const, ...window, expression: input.expression.trim() };
	return compileCalendar(rule, Math.max(asOf, startsAt ?? asOf));
}

const MINUTES_IN = { minute: 1, hour: 60, day: 24 * 60 } as const;

/** Rehydrate on the saved grid without moving the save-time validation horizon on every reload. */
export function openPulseCalendar(rule: PulseCalendarRule): PulseCalendar | Refusal {
	return compileCalendar(rule);
}

function compileCalendar(rule: PulseCalendarRule, validateCronFrom?: number): PulseCalendar | Refusal {
	const zone = pulseZone(rule.zone);
	if (zone === undefined) return { kind: "refused", field: "zone", reason: "zone" };
	const normalized = { ...rule, zone };
	if (rule.kind === "once") {
		if (!isEpoch(rule.at)) return { kind: "refused", field: "date", reason: "invalid" };
		return { kind: "ready", rule: normalized, next: fixedLookup({ kind: "once", at: rule.at }, zone) };
	}
	const { startsAt, endsAt } = rule;
	if (startsAt !== undefined && !isEpoch(startsAt)) return { kind: "refused", field: "starts", reason: "invalid" };
	if (endsAt !== undefined && !isEpoch(endsAt)) return { kind: "refused", field: "ends", reason: "invalid" };
	if (startsAt !== undefined && endsAt !== undefined && endsAt <= startsAt) {
		return { kind: "refused", field: "ends", reason: "order" };
	}
	let next: PulseCalendar["next"];
	if (rule.kind === "repeat") {
		const minutes = rule.amount * MINUTES_IN[rule.unit];
		if (
			!Number.isSafeInteger(rule.amount) ||
			!isEpoch(rule.anchorAt) ||
			!Number.isSafeInteger(minutes) ||
			minutes < PULSE_MIN_INTERVAL_MINUTES ||
			minutes > PULSE_MAX_INTERVAL_MINUTES
		) {
			return { kind: "refused", field: "amount", reason: "interval" };
		}
		next = fixedLookup({ kind: "interval", anchorAt: rule.anchorAt, minutes }, zone);
	} else {
		const parsed = parseCron(rule.expression, zone, validateCronFrom);
		if (parsed.kind === "refused") {
			return parsed.reason === "zone"
				? { ...parsed, field: "zone", reason: "zone" }
				: { ...parsed, field: "expression", reason: parsed.reason };
		}
		next = parsed.schedule.next;
	}
	return {
		kind: "ready",
		rule: normalized,
		next(after) {
			const cursor = startsAt === undefined ? after : Math.max(after, startsAt - 1);
			if (endsAt !== undefined && cursor >= endsAt) return undefined;
			const slot = next(cursor);
			return slot !== undefined && isEpoch(slot.at) && (endsAt === undefined || slot.at < endsAt) ? slot : undefined;
		},
	};
}

function fixedLookup(schedule: Parameters<typeof nextFixedSlot>[0], zone: string): PulseCalendar["next"] {
	return (after) => {
		const at = nextFixedSlot(schedule, after);
		if (at === undefined || !isEpoch(at)) return undefined;
		const local = Temporal.Instant.fromEpochMilliseconds(at).toZonedDateTimeISO(zone);
		return { at, window: pulseOffsetWindow(local).id };
	};
}
