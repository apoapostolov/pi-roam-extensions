// Pulse: a project's own gentle "check this project" clocks (cards) and their durable run ledgers. Pure functions only:
// the schedule math (daily local times, anchored intervals with active hours, and five-field cron; all in a named IANA
// zone with DST gaps and overlaps), the per-card single-flight planner, the state transitions the server methods run
// under the project's serialized value update, the version 1 to version 2 stored-state migration, and the deterministic
// read-only project-state summary a check reports. No clock, network, model or main-agent wake happens here; the
// server's Pulse pass (`src/pulse.ts`) reads state, asks `planPulses` what to do and records the outcome through the
// project kind's write tick.

import {
	arr,
	bool,
	type EpochMs,
	int,
	type JsonValue,
	obj,
	oneOf,
	opt,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import type { SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import type { AskedEntry, Outputs, Pulls, Worktree } from "../../contract.ts";
import { sha256Hex } from "./sha256.ts";

/** The longest Pulse instruction text a person may write on one pulse. */
export const PULSE_PAYLOAD_MAX = 2_000;
/** The longest name a pulse card may have. */
export const PULSE_NAME_MAX = 60;
/** The most pulse cards one project may have. */
export const PULSE_CARDS_MAX = 12;
/** How many finished checks (and missed rows) each card keeps, newest last. */
export const PULSE_HISTORY_KEPT = 40;
/** How many rows the tab's combined history shows, newest first. */
export const PULSE_HISTORY_SHOWN = 40;
export const PULSE_SUMMARY_MAX = 400;
export const PULSE_CHANGE_MAX = 200;
export const PULSE_CHANGES_MAX = 10;
export const PULSE_ZONE_MAX = 80;
export const PULSE_OP_MAX = 60;
export const PULSE_SLOT_MAX = 120;
export const PULSE_RUN_ID_MAX = 200;
export const PULSE_FINGERPRINT_MAX = 64;
/** The longest cron expression text a calendar pulse may store. */
export const PULSE_CRON_MAX = 120;
/** The stable id of the card a version 1 single pulse migrates into (and the card an old holder's setPulse edits). */
export const PULSE_LEGACY_CARD_ID = "pulse";
export const PULSE_LEGACY_CARD_NAME = "Pulse";
export const PULSE_CARD_ID_MAX = 32;
/** The shortest interval Pulse allows on the interval mode: no per-minute heartbeat. */
export const PULSE_EVERY_MIN_MINUTES = 15;
export const PULSE_EVERY_MAX_MINUTES = 1_440;
/** How many local days the cron search looks ahead: enough for every date that exists, 29 February included. */
export const PULSE_CRON_SEARCH_DAYS = 366 * 8;
/** A check that has been in flight longer than this is treated as lost (the process stopped mid-check). */
export const PULSE_LEASE_MS = 5 * 60_000;
/** How late a missed check may still run once (a catch-up); older slots are recorded missed and never replayed. */
export const PULSE_GRACE_MS = 2 * 60 * 60_000;
/** A due check started within this much lateness counts as on time, later as a catch-up. */
export const PULSE_ON_TIME_MS = 5 * 60_000;

/** How Pulse decides when to check: a daily local time, an anchored interval inside active hours, or five-field cron. */
export const PulseMode = oneOf("daily", "interval", "cron");
export type PulseMode = Static<typeof PulseMode>;

/** What a finished or missed ledger row was: a scheduled slot (on time), a catch-up of a late slot, a manual check, or a slot that was missed and not replayed. */
export const PulseTrigger = oneOf("scheduled", "catchup", "manual", "missed");
export type PulseTrigger = Static<typeof PulseTrigger>;

/** What the check is allowed to start (never a missed row). */
export const PulseRunTrigger = oneOf("scheduled", "catchup", "manual");
export type PulseRunTrigger = Static<typeof PulseRunTrigger>;

/** What a check found: quiet (no change), changed (a delta), missed (not replayed) or failed (the state couldn't be read). */
export const PulseOutcome = oneOf("quiet", "changed", "missed", "failed");
export type PulseOutcome = Static<typeof PulseOutcome>;

/**
 * When one pulse card checks: a daily local time, every N minutes inside active local hours, or a five-field cron
 * expression, always read in the named IANA zone. Fields of modes not in use are kept (switching back and forth in the
 * tab loses nothing); `cron` is `minute hour day-of-month month day-of-week` evaluated in `zone`.
 */
export const PulseSchedule = obj({
	mode: PulseMode,
	/** Daily local time: `HH:MM`. */
	time: str({ max: 5 }),
	everyMinutes: int({ min: 0, max: PULSE_EVERY_MAX_MINUTES }),
	/** Active hours for the interval mode, `HH:MM`, inclusive start, exclusive end; both empty means all day. */
	activeFrom: str({ max: 5 }),
	activeTo: str({ max: 5 }),
	/** Five-field cron text (`minute hour day month weekday`), used when `mode` is `cron`. */
	cron: str({ max: PULSE_CRON_MAX }),
	/** The IANA zone the local times are read in. */
	zone: str({ max: PULSE_ZONE_MAX }),
});
export type PulseSchedule = Static<typeof PulseSchedule>;

/** The fields a person saves for a pulse card (its name, when it checks and its optional instruction). */
export const PulseCardFields = obj({
	name: str({ max: PULSE_NAME_MAX }),
	schedule: PulseSchedule,
	instruction: str({ max: PULSE_PAYLOAD_MAX }),
});
export type PulseCardFields = Static<typeof PulseCardFields>;

/** The fields of editing an existing pulse card: its id and the same fields. */
export const PulseCardEdit = obj({
	id: str({ min: 1, max: PULSE_CARD_ID_MAX }),
	name: str({ max: PULSE_NAME_MAX }),
	schedule: PulseSchedule,
	instruction: str({ max: PULSE_PAYLOAD_MAX }),
});
export type PulseCardEdit = Static<typeof PulseCardEdit>;

/** What `addPulseCard` answers: the new card's stable id. */
export const PulseCardAdded = obj({ id: str({ min: 1, max: PULSE_CARD_ID_MAX }) });
export type PulseCardAdded = Static<typeof PulseCardAdded>;

/** A check currently claimed by the server's Pulse pass for one card (single flight per card; a lease frees a lost claim). */
export const PulseInFlight = obj({
	runId: str({ min: 1, max: PULSE_RUN_ID_MAX }),
	trigger: PulseRunTrigger,
	slot: str({ max: PULSE_SLOT_MAX }),
	plannedAt: int({ min: 0 }),
	startedAt: int({ min: 0 }),
	revision: int({ min: 0 }),
});
export type PulseInFlight = Static<typeof PulseInFlight>;

/** One manual "Check now" waiting for its single run on a card (coalesced: at most one pending per card). */
export const PulsePending = obj({
	runId: str({ min: 1, max: PULSE_RUN_ID_MAX }),
	op: str({ min: 1, max: PULSE_OP_MAX }),
	at: int({ min: 0 }),
});
export type PulsePending = Static<typeof PulsePending>;

/** The counts of one deterministic project-state snapshot (metadata only). */
export const PulseCountsSchema = obj({
	threads: int({ min: 0 }),
	working: int({ min: 0 }),
	failed: int({ min: 0 }),
	reviewReady: int({ min: 0 }),
	waiting: int({ min: 0 }),
	archived: int({ min: 0 }),
	questions: int({ min: 0 }),
	worktrees: int({ min: 0 }),
	pullsOpen: int({ min: 0 }),
	pullsDraft: int({ min: 0 }),
	pullsMerged: int({ min: 0 }),
	pullsClosed: int({ min: 0 }),
	checksFailed: int({ min: 0 }),
});
export type PulseCounts = Static<typeof PulseCountsSchema>;

/** The durable scheduling state of one card (next slot, in-flight claim, pending manual check and last observation). */
export const PulseRuntime = obj({
	revision: int({ min: 0, max: 1_000_000 }),
	anchorAt: opt(int({ min: 0 })),
	nextAt: opt(int({ min: 0 })),
	nextSlot: opt(str({ max: PULSE_SLOT_MAX })),
	inFlight: opt(PulseInFlight),
	pending: opt(PulsePending),
	lastFingerprint: opt(str({ max: PULSE_FINGERPRINT_MAX })),
	lastCounts: opt(PulseCountsSchema),
	lastCheckedAt: opt(int({ min: 0 })),
});
export type PulseRuntime = Static<typeof PulseRuntime>;

/** One durable ledger row: a finished check (quiet, changed, failed) or a missed slot that was not replayed. */
export const PulseRun = obj({
	id: str({ min: 1, max: PULSE_RUN_ID_MAX }),
	trigger: PulseTrigger,
	slot: str({ max: PULSE_SLOT_MAX }),
	plannedAt: int({ min: 0 }),
	startedAt: int({ min: 0 }),
	finishedAt: int({ min: 0 }),
	outcome: PulseOutcome,
	summary: str({ max: PULSE_SUMMARY_MAX }),
	changes: arr(str({ max: PULSE_CHANGE_MAX }), { max: PULSE_CHANGES_MAX }),
	fingerprint: opt(str({ max: PULSE_FINGERPRINT_MAX })),
});
export type PulseRun = Static<typeof PulseRun>;

/** One pulse a project checks: its name, its schedule, its optional instruction, its runtime and its own ledger. */
export const PulseCard = obj({
	id: str({ min: 1, max: PULSE_CARD_ID_MAX }),
	name: str({ max: PULSE_NAME_MAX }),
	schedule: PulseSchedule,
	/** The person's own note on what this pulse is for; Pulse stores and shows it but never sends it to a model. */
	instruction: str({ max: PULSE_PAYLOAD_MAX }),
	runtime: PulseRuntime,
	history: arr(PulseRun, { max: PULSE_HISTORY_KEPT }),
});
export type PulseCard = Static<typeof PulseCard>;

/** The project's whole Pulse value: whether Pulse is on, paused, and the pulse cards it runs (each with its ledger). */
export const PulseState = obj({
	enabled: bool(),
	paused: bool(),
	cards: arr(PulseCard, { max: PULSE_CARDS_MAX }),
});
export type PulseState = Static<typeof PulseState>;

/** The empty Pulse of a project that never turned it on: off, with no cards. */
export function emptyPulseState(): PulseState {
	return { enabled: false, paused: false, cards: [] };
}

/** A new card's schedule: daily at 09:00 in `zone`, with the interval fields ready for the tab. */
export function emptyPulseSchedule(zone = "UTC"): PulseSchedule {
	return {
		mode: "daily",
		time: "09:00",
		everyMinutes: 30,
		activeFrom: "",
		activeTo: "",
		cron: "",
		zone,
	};
}

/** A new pulse card as the tab starts one: named, daily at 09:00 in the zone, no instruction. */
export function newPulseCardFields(zone = "UTC"): PulseCardFields {
	return { name: "", schedule: emptyPulseSchedule(zone), instruction: "" };
}

// ---------------------------------------------------------------------------------------------------------------
// Version 1 of the Pulse value (ProjectKind version 8): one pulse for the whole project. Kept for the stored-value
// migration and for older holders' `accepts` mapping; nothing new writes it.

/** The version 1 schedule of the project's single pulse. */
export const PulseConfigV1 = obj({
	mode: oneOf("daily", "interval"),
	/** Daily local time: `HH:MM`. */
	time: str({ max: 5 }),
	everyMinutes: int({ min: 0, max: PULSE_EVERY_MAX_MINUTES }),
	/** Active hours for the interval mode, `HH:MM`, inclusive start, exclusive end; both empty means all day. */
	activeFrom: str({ max: 5 }),
	activeTo: str({ max: 5 }),
	/** The IANA zone the local times are read in. */
	zone: str({ max: PULSE_ZONE_MAX }),
	/** The person's own note on what the pulse is for. */
	payload: str({ max: PULSE_PAYLOAD_MAX }),
});
export type PulseConfigV1 = Static<typeof PulseConfigV1>;

/** The version 1 Pulse value (ProjectKind version 8): whether it is on, paused, what and when to check, runtime, ledger. */
export const PulseStateV1 = obj({
	enabled: bool(),
	paused: bool(),
	config: PulseConfigV1,
	runtime: PulseRuntime,
	history: arr(PulseRun, { max: PULSE_HISTORY_KEPT }),
});
export type PulseStateV1 = Static<typeof PulseStateV1>;

/** The default configuration of a version 1 pulse that was never touched. */
export function emptyPulseConfigV1(zone = "UTC"): PulseConfigV1 {
	return { mode: "daily", time: "09:00", everyMinutes: 30, activeFrom: "", activeTo: "", zone, payload: "" };
}

/** The empty version 1 Pulse value. */
export function emptyPulseStateV1(zone = "UTC"): PulseStateV1 {
	return {
		enabled: false,
		paused: false,
		config: emptyPulseConfigV1(zone),
		runtime: { revision: 0 },
		history: [],
	};
}

/** Whether two schedules choose the same moments (all fields compare, so switching back to the same mode re-arms). */
export function samePulseSchedule(a: PulseSchedule, b: PulseSchedule): boolean {
	return (
		a.mode === b.mode &&
		a.time === b.time &&
		a.everyMinutes === b.everyMinutes &&
		a.activeFrom === b.activeFrom &&
		a.activeTo === b.activeTo &&
		a.cron === b.cron &&
		a.zone === b.zone
	);
}

/**
 * A version 1 pulse's schedule and instruction as a card's schedule and instruction: the v1 zone, time, interval,
 * active hours and payload keep their values; the cron text is empty (version 1 had none) unless `base` carries one.
 */
export function scheduleFromPulseConfigV1(config: PulseConfigV1, base?: PulseSchedule): PulseSchedule {
	return {
		mode: config.mode === "interval" ? "interval" : "daily",
		time: config.time.slice(0, 5),
		everyMinutes: config.everyMinutes,
		activeFrom: config.activeFrom.slice(0, 5),
		activeTo: config.activeTo.slice(0, 5),
		cron: base === undefined ? "" : base.cron,
		zone: config.zone.slice(0, PULSE_ZONE_MAX) || "UTC",
	};
}

/** A card's schedule and instruction as the version 1 single pulse's configuration (first card; cron reads as daily). */
export function pulseConfigV1Of(card: PulseCard): PulseConfigV1 {
	return {
		mode: card.schedule.mode === "interval" ? "interval" : "daily",
		time: card.schedule.time,
		everyMinutes: card.schedule.everyMinutes,
		activeFrom: card.schedule.activeFrom,
		activeTo: card.schedule.activeTo,
		zone: card.schedule.zone,
		payload: card.instruction,
	};
}

/** What "Check now" answers: the stable run id and whether it is waiting or already running. */
export const PulseNowResult = obj({
	id: str({ min: 1, max: PULSE_RUN_ID_MAX }),
	state: oneOf("pending", "running"),
	created: bool(),
});
export type PulseNowResult = Static<typeof PulseNowResult>;

/** What `claimPulseRun` answers: whether this caller's claim won the card's single slot. */
export const PulseClaimResult = obj({ claimed: bool() });
export type PulseClaimResult = Static<typeof PulseClaimResult>;

/** What `completePulseRun` and `failPulseRun` answer: whether the finishing claim was still the card's in-flight one. */
export const PulseRecordResult = obj({ recorded: bool() });
export type PulseRecordResult = Static<typeof PulseRecordResult>;

// ---------------------------------------------------------------------------------------------------------------
// Local time in a named IANA zone (no dependencies; `Intl` only).

type ZoneClock = {
	readonly y: number;
	readonly mo: number;
	readonly d: number;
	readonly h: number;
	readonly mi: number;
	readonly s: number;
};

const formatters = new Map<string, Intl.DateTimeFormat | null>();

function formatterFor(zone: string): Intl.DateTimeFormat | undefined {
	const known = formatters.get(zone);
	if (known !== undefined) return known === null ? undefined : known;
	try {
		const fmt = new Intl.DateTimeFormat("en-US", {
			timeZone: zone,
			hourCycle: "h23",
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
			second: "2-digit",
		});
		formatters.set(zone, fmt);
		return fmt;
	} catch {
		formatters.set(zone, null);
		return undefined;
	}
}

/** Whether `zone` names an IANA time zone this runtime knows. */
export function pulseZoneValid(zone: string): boolean {
	return formatterFor(zone) !== undefined;
}

function clockIn(zone: string, at: number): ZoneClock | undefined {
	const fmt = formatterFor(zone);
	if (fmt === undefined) return undefined;
	const parts = fmt.formatToParts(new Date(at));
	let y = 0;
	let mo = 0;
	let d = 0;
	let h = 0;
	let mi = 0;
	let s = 0;
	for (const part of parts) {
		if (part.type === "year") y = Number(part.value);
		else if (part.type === "month") mo = Number(part.value);
		else if (part.type === "day") d = Number(part.value);
		else if (part.type === "hour") h = Number(part.value) % 24;
		else if (part.type === "minute") mi = Number(part.value);
		else if (part.type === "second") s = Number(part.value);
	}
	return { y, mo, d, h, mi, s };
}

/** The local wall-clock time at instant `at` (whole seconds) as milliseconds since the epoch, UTC-read. */
function localMsAt(zone: string, at: number): number | undefined {
	const whole = Math.floor(at / 1_000) * 1_000;
	const clock = clockIn(zone, whole);
	if (clock === undefined) return undefined;
	return Date.UTC(clock.y, clock.mo - 1, clock.d, clock.h, clock.mi, clock.s);
}

/** The zone's offset at `at` (its local wall clock minus UTC, in ms), or undefined for an unknown zone. */
function zoneOffsetAt(zone: string, at: number): number | undefined {
	const whole = Math.floor(at / 1_000) * 1_000;
	const local = localMsAt(zone, whole);
	return local === undefined ? undefined : local - whole;
}

/**
 * The earliest instant whose local wall-clock time in `zone` is at or after the requested local date and time.
 * For an ordinary local time that is the exact instant. For a local time repeated in a fall-back overlap it is the
 * first occurrence, never the second: each offset the zone carries around that time gives one candidate
 * `local - offset` whose wall clock is checked against the request, and the earliest exact one wins (bisecting on the
 * wall clock itself is unsafe there, because the wall clock jumps backwards inside an overlap). For a local time inside
 * a spring-forward gap it is the first valid local instant after the gap (the transition itself), where the wall clock
 * only jumps forward.
 */
export function resolveLocal(
	zone: string,
	y: number,
	mo: number,
	d: number,
	h: number,
	mi: number,
): number | undefined {
	if (formatterFor(zone) === undefined) return undefined;
	const local = Date.UTC(y, mo - 1, d, h, mi);
	// Real offsets are within ±14h of UTC, so this bracket always holds the answer, and its two ends with the middle
	// show every offset the zone uses around the requested time: a daylight-saving change flips one end against the
	// other.
	const lo = local - 15 * 3_600_000;
	const hi = local + 15 * 3_600_000;
	const offsets = new Set<number>();
	for (const at of [lo, local, hi]) {
		const offset = zoneOffsetAt(zone, at);
		if (offset === undefined) return undefined;
		offsets.add(offset);
	}
	const exact: number[] = [];
	for (const offset of offsets) {
		const at = local - offset;
		if (localMsAt(zone, at) === local) exact.push(at);
	}
	// An ordinary local time has one exact instant; an overlapped local time has two and the earlier one answers.
	if (exact.length > 0) return Math.min(...exact);
	// No instant has this wall clock: the requested local time fell inside a spring-forward gap. The answer is the
	// first instant at or after the gap's transition; inside this bracket the wall clock only jumps forward there.
	const atLeast = (t: number): boolean => (localMsAt(zone, t) ?? 0) >= local;
	if (atLeast(lo)) return lo;
	if (!atLeast(hi)) return undefined;
	let before = lo;
	let after = hi;
	while (after - before > 1_000) {
		const mid = before + Math.floor((after - before) / 2_000) * 1_000;
		if (atLeast(mid)) after = mid;
		else before = mid;
	}
	return after;
}

function addLocalDays(y: number, mo: number, d: number, add: number): { y: number; mo: number; d: number } {
	const dt = new Date(Date.UTC(y, mo - 1, d + add));
	return { y: dt.getUTCFullYear(), mo: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

const pad2 = (value: number): string => String(value).padStart(2, "0");

/** The local date of instant `at` in `zone` as `YYYY-MM-DD`. */
export function localDayKey(zone: string, at: number): string | undefined {
	const clock = clockIn(zone, at);
	if (clock === undefined) return undefined;
	return `${clock.y}-${pad2(clock.mo)}-${pad2(clock.d)}`;
}

/** `HH:MM` as minutes of the day, or undefined when it is not a 24-hour time. */
export function parseTimeOfDay(text: string): number | undefined {
	const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text);
	if (match === null) return undefined;
	return Number(match[1]) * 60 + Number(match[2]);
}

/** The earliest instant after `now` whose local time in `zone` is `h:mi`, looking up to eight days ahead. */
export function nextDailyInstant(zone: string, h: number, mi: number, now: number): number | undefined {
	const today = clockIn(zone, now);
	if (today === undefined) return undefined;
	for (let i = 0; i < 8; i++) {
		const day = addLocalDays(today.y, today.mo, today.d, i);
		const at = resolveLocal(zone, day.y, day.mo, day.d, h, mi);
		if (at !== undefined && at > now) return at;
	}
	return undefined;
}

function minuteOfDay(zone: string, at: number): number | undefined {
	const clock = clockIn(zone, at);
	if (clock === undefined) return undefined;
	return clock.h * 60 + clock.mi;
}

function withinActiveWindow(zone: string, fromMin: number, toMin: number, at: number): boolean {
	if (fromMin === toMin) return true;
	const atMin = minuteOfDay(zone, at);
	if (atMin === undefined) return true;
	if (fromMin < toMin) return atMin >= fromMin && atMin < toMin;
	// Overnight window, e.g. 22:00–06:00.
	return atMin >= fromMin || atMin < toMin;
}

/** Defer `at` to the next opening of the active window when it lands outside it. */
function clampToOpening(zone: string, fromMin: number, toMin: number, at: number): number {
	if (withinActiveWindow(zone, fromMin, toMin, at)) return at;
	const clock = clockIn(zone, at);
	if (clock === undefined) return at;
	const h = Math.floor(fromMin / 60);
	const mi = fromMin % 60;
	for (let i = 0; i < 3; i++) {
		const day = addLocalDays(clock.y, clock.mo, clock.d, i);
		const candidate = resolveLocal(zone, day.y, day.mo, day.d, h, mi);
		if (candidate !== undefined && candidate > at && withinActiveWindow(zone, fromMin, toMin, candidate))
			return candidate;
	}
	return at;
}

// ---------------------------------------------------------------------------------------------------------------
// Five-field cron (minute hour day-of-month month day-of-week), read in the card's named IANA zone.

type CronFieldSpec = {
	readonly name: string;
	readonly min: number;
	readonly max: number;
	readonly names?: Readonly<Record<string, number>>;
};

const CRON_MINUTE: CronFieldSpec = { name: "minute", min: 0, max: 59 };
const CRON_HOUR: CronFieldSpec = { name: "hour", min: 0, max: 23 };
const CRON_DAY: CronFieldSpec = { name: "day of month", min: 1, max: 31 };
const CRON_MONTH: CronFieldSpec = {
	name: "month",
	min: 1,
	max: 12,
	names: { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 },
};
const CRON_WEEKDAY: CronFieldSpec = {
	name: "weekday",
	min: 0,
	max: 7,
	names: { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 },
};

/** A parsed cron expression: the allowed minutes and hours, and the day sets (undefined: every day). */
export type PulseCron = {
	readonly minutes: readonly number[];
	readonly hours: readonly number[];
	/** Days of the month allowed, or undefined for every day. */
	readonly days?: ReadonlySet<number>;
	/** Months allowed, or undefined for every month. */
	readonly months?: ReadonlySet<number>;
	/** Weekdays allowed (0 is Sunday), or undefined for every weekday. */
	readonly weekdays?: ReadonlySet<number>;
};

/** Parses one cron field; `undefined` values is the plain `*`. */
function parseCronField(
	spec: CronFieldSpec,
	raw: string,
): { readonly values?: ReadonlySet<number> } | { readonly problem: string } {
	if (raw === "*") return {};
	const values = new Set<number>();
	for (const part of raw.split(",")) {
		if (part === "") return { problem: `projects: the cron ${spec.name} has an empty item` };
		const pieces = part.split("/");
		if (pieces.length > 2) return { problem: `projects: the cron ${spec.name} "${part}" has more than one step` };
		const base = pieces[0] ?? "";
		const stepText = pieces[1];
		let step = 1;
		if (stepText !== undefined) {
			if (!/^\d+$/.test(stepText))
				return { problem: `projects: the cron ${spec.name} step "${stepText}" is not a number` };
			step = Number(stepText);
			if (step < 1) return { problem: `projects: the cron ${spec.name} step must be 1 or more` };
		}
		let from: number;
		let to: number;
		if (base === "*") {
			from = spec.min;
			to = spec.max;
		} else {
			const dash = base.split("-");
			if (dash.length > 2) return { problem: `projects: the cron ${spec.name} "${base}" is not a value or a range` };
			const start = cronValue(spec, dash[0] ?? "");
			if (start === undefined) return { problem: cronValueProblem(spec, dash[0] ?? "") };
			if (dash.length === 1) {
				if (stepText === undefined) {
					values.add(start);
					continue;
				}
				from = start;
				to = spec.max;
			} else {
				const end = cronValue(spec, dash[1] ?? "");
				if (end === undefined) return { problem: cronValueProblem(spec, dash[1] ?? "") };
				if (end < start) return { problem: `projects: the cron ${spec.name} range "${base}" goes backwards` };
				from = start;
				to = end;
			}
		}
		for (let value = from; value <= to; value += step) values.add(value);
	}
	if (values.size === 0) return { problem: `projects: the cron ${spec.name} matches no value` };
	return { values };
}

function cronValue(spec: CronFieldSpec, token: string): number | undefined {
	if (/^\d+$/.test(token)) {
		const value = Number(token);
		return value >= spec.min && value <= spec.max ? value : undefined;
	}
	if (spec.names !== undefined) {
		const named = spec.names[token.toUpperCase()];
		if (named !== undefined) return named;
	}
	return undefined;
}

function cronValueProblem(spec: CronFieldSpec, token: string): string {
	if (/^\d+$/.test(token)) {
		return `projects: the cron ${spec.name} "${token}" is outside ${spec.min}–${spec.max}`;
	}
	const names = spec.names === undefined ? "" : " or a name";
	return `projects: the cron ${spec.name} "${token}" is not a number${names} (${spec.min}–${spec.max})`;
}

/** Parses a five-field cron expression: `minute hour day-of-month month day-of-week`. */
export function parsePulseCron(
	text: string,
): { readonly ok: true; readonly cron: PulseCron } | { readonly ok: false; readonly problem: string } {
	const fields = text
		.trim()
		.split(/\s+/)
		.filter((one) => one !== "");
	if (fields.length !== 5)
		return {
			ok: false,
			problem: "projects: the cron expression needs five fields: minute hour day month weekday",
		};
	const minute = parseCronField(CRON_MINUTE, fields[0] ?? "");
	if ("problem" in minute) return { ok: false, problem: minute.problem };
	const hour = parseCronField(CRON_HOUR, fields[1] ?? "");
	if ("problem" in hour) return { ok: false, problem: hour.problem };
	const day = parseCronField(CRON_DAY, fields[2] ?? "");
	if ("problem" in day) return { ok: false, problem: day.problem };
	const month = parseCronField(CRON_MONTH, fields[3] ?? "");
	if ("problem" in month) return { ok: false, problem: month.problem };
	const weekday = parseCronField(CRON_WEEKDAY, fields[4] ?? "");
	if ("problem" in weekday) return { ok: false, problem: weekday.problem };
	// Sunday is both 0 and 7 in cron; 7 is folded into 0.
	const weekdays =
		weekday.values === undefined ? undefined : new Set([...weekday.values].map((one) => (one === 7 ? 0 : one)));
	return {
		ok: true,
		cron: {
			minutes: minute.values === undefined ? rangeOf(0, 59) : [...minute.values].sort((a, b) => a - b),
			hours: hour.values === undefined ? rangeOf(0, 23) : [...hour.values].sort((a, b) => a - b),
			...(day.values === undefined ? {} : { days: day.values }),
			...(month.values === undefined ? {} : { months: month.values }),
			...(weekdays === undefined ? {} : { weekdays }),
		},
	};
}

function rangeOf(min: number, max: number): number[] {
	const all: number[] = [];
	for (let value = min; value <= max; value++) all.push(value);
	return all;
}

/** Whether a local calendar date matches the cron expression's month and day rules (day-of-month and weekday). */
function cronDayMatches(cron: PulseCron, y: number, mo: number, d: number): boolean {
	if (cron.months !== undefined && !cron.months.has(mo)) return false;
	const domMatch = cron.days === undefined || cron.days.has(d);
	const dowMatch = cron.weekdays === undefined || cron.weekdays.has(new Date(Date.UTC(y, mo - 1, d)).getUTCDay());
	// A restricted day-of-month and a restricted weekday are alternatives (standard cron: both must be `*` to mean every
	// day, and otherwise the day matches when either field matches).
	if (cron.days !== undefined && cron.weekdays !== undefined) return domMatch || dowMatch;
	return domMatch && dowMatch;
}

/** One cron match: the instant and the nominal local date and time the expression named. */
export type PulseCronMatch = { readonly at: number; readonly day: string; readonly time: string };

/**
 * The earliest instant after `now` matching `cron` in `zone`, with its nominal local date and time. Daylight saving
 * follows the daily mode: a nominal time inside a spring-forward gap runs at the first valid local instant after the
 * gap, and a nominal time repeated in a fall-back overlap runs once, at its first occurrence. Undefined when no
 * local day within eight years matches.
 */
export function nextCronMatch(zone: string, cron: PulseCron, now: number): PulseCronMatch | undefined {
	const clock = clockIn(zone, now);
	if (clock === undefined) return undefined;
	const nowLocal = Date.UTC(clock.y, clock.mo - 1, clock.d, clock.h, clock.mi, clock.s);
	for (let i = 0; i < PULSE_CRON_SEARCH_DAYS; i++) {
		const day = addLocalDays(clock.y, clock.mo, clock.d, i);
		if (!cronDayMatches(cron, day.y, day.mo, day.d)) continue;
		for (const h of cron.hours) {
			for (const mi of cron.minutes) {
				const nominal = Date.UTC(day.y, day.mo - 1, day.d, h, mi);
				if (nominal < nowLocal) continue;
				const at = resolveLocal(zone, day.y, day.mo, day.d, h, mi);
				if (at !== undefined && at > now)
					return {
						at,
						day: `${day.y}-${pad2(day.mo)}-${pad2(day.d)}`,
						time: `${pad2(h)}:${pad2(mi)}`,
					};
			}
		}
	}
	return undefined;
}

/** Why a cron expression is refused, or undefined when it is valid and matches at least one date. */
export function pulseCronProblem(text: string): string | undefined {
	const parsed = parsePulseCron(text);
	if (!parsed.ok) return parsed.problem;
	// Every date that exists recurs within eight years (29 February included); none within means never.
	if (nextCronMatch("UTC", parsed.cron, Date.UTC(2026, 0, 1)) === undefined)
		return "projects: this cron expression never matches a date";
	return undefined;
}

// ---------------------------------------------------------------------------------------------------------------
// Schedules: the next slot of one card's schedule, validation and normalisation.

/** A short stable fingerprint of a schedule's own fields (part of the interval slot key). */
function scheduleKey(schedule: PulseSchedule): string {
	return sha256Hex(
		`${schedule.mode}|${schedule.time}|${schedule.everyMinutes}|${schedule.activeFrom}|${schedule.activeTo}|${schedule.cron}|${schedule.zone}`,
	).slice(0, 8);
}

/** The next slot of the schedule strictly after `now`: its due instant and its stable slot key. */
export function nextPulseSlot(
	schedule: PulseSchedule,
	anchorAt: number,
	now: number,
): { readonly at: number; readonly slot: string } | undefined {
	const zone = schedule.zone;
	if (!pulseZoneValid(zone)) return undefined;
	if (schedule.mode === "daily") {
		const minutes = parseTimeOfDay(schedule.time);
		if (minutes === undefined) return undefined;
		const at = nextDailyInstant(zone, Math.floor(minutes / 60), minutes % 60, now);
		if (at === undefined) return undefined;
		const day = localDayKey(zone, at);
		if (day === undefined) return undefined;
		return { at, slot: `daily:${day}T${schedule.time}@${zone}` };
	}
	if (schedule.mode === "cron") {
		const parsed = parsePulseCron(schedule.cron);
		if (!parsed.ok) return undefined;
		const match = nextCronMatch(zone, parsed.cron, now);
		if (match === undefined) return undefined;
		return { at: match.at, slot: `cron:${match.day}T${match.time}@${zone}` };
	}
	if (schedule.everyMinutes <= 0) return undefined;
	const from = schedule.activeFrom === "" ? undefined : parseTimeOfDay(schedule.activeFrom);
	const to = schedule.activeTo === "" ? undefined : parseTimeOfDay(schedule.activeTo);
	if ((from === undefined) !== (to === undefined)) return undefined;
	const everyMs = schedule.everyMinutes * 60_000;
	const index = Math.max(1, Math.floor((now - anchorAt) / everyMs) + 1);
	const nominal = anchorAt + index * everyMs;
	const at = from === undefined || to === undefined ? nominal : clampToOpening(zone, from, to, nominal);
	return { at, slot: `interval:${index}:${scheduleKey(schedule)}@${zone}` };
}

/** Why a card's schedule is refused, or undefined when it is valid. */
export function pulseScheduleProblem(schedule: PulseSchedule): string | undefined {
	const zone = schedule.zone.trim();
	if (zone === "") return "projects: a Pulse needs a time zone";
	if (!pulseZoneValid(zone)) return `projects: "${zone}" is not a known time zone`;
	if (schedule.mode === "cron") {
		const problem = pulseCronProblem(schedule.cron);
		if (problem !== undefined) return problem;
	} else if (schedule.mode === "daily") {
		if (parseTimeOfDay(schedule.time) === undefined) return "projects: the daily time must be HH:MM (24-hour)";
	} else {
		if (schedule.everyMinutes < PULSE_EVERY_MIN_MINUTES || schedule.everyMinutes > PULSE_EVERY_MAX_MINUTES)
			return `projects: the interval must be between ${PULSE_EVERY_MIN_MINUTES} and ${PULSE_EVERY_MAX_MINUTES} minutes`;
		const from = schedule.activeFrom.trim();
		const to = schedule.activeTo.trim();
		if ((from === "") !== (to === ""))
			return "projects: active hours need both a start and an end (leave both empty for all day)";
		if (from !== "" && parseTimeOfDay(from) === undefined) return "projects: active hours must be HH:MM (24-hour)";
		if (to !== "" && parseTimeOfDay(to) === undefined) return "projects: active hours must be HH:MM (24-hour)";
	}
	return undefined;
}

/** Trims a schedule's text fields; the caller validates first. */
export function normalisePulseSchedule(schedule: PulseSchedule): PulseSchedule {
	return {
		mode: schedule.mode,
		time: schedule.time.trim(),
		everyMinutes: Math.round(schedule.everyMinutes),
		activeFrom: schedule.activeFrom.trim(),
		activeTo: schedule.activeTo.trim(),
		cron: schedule.cron.trim().replace(/\s+/g, " ").slice(0, PULSE_CRON_MAX),
		zone: schedule.zone.trim(),
	};
}

/** Why a pulse card's fields are refused, or undefined when they are valid. */
export function pulseCardProblem(fields: PulseCardFields): string | undefined {
	if (fields.name.trim() === "") return "projects: a Pulse needs a name";
	if (fields.name.length > PULSE_NAME_MAX)
		return `projects: the Pulse name is too long (max ${PULSE_NAME_MAX} characters)`;
	const problem = pulseScheduleProblem(fields.schedule);
	if (problem !== undefined) return problem;
	if (fields.instruction.length > PULSE_PAYLOAD_MAX)
		return `projects: the Pulse instructions are too long (max ${PULSE_PAYLOAD_MAX} characters)`;
	return undefined;
}

/** Trims a card's text fields; the caller validates first. */
export function normalisePulseCardFields(fields: PulseCardFields): PulseCardFields {
	return {
		name: fields.name.trim().slice(0, PULSE_NAME_MAX),
		schedule: normalisePulseSchedule(fields.schedule),
		instruction: fields.instruction.trim().slice(0, PULSE_PAYLOAD_MAX),
	};
}

/** `op` made safe as a stable manual-check key. */
export function sanitizePulseOp(raw: string): string | undefined {
	const clean = raw.trim().replace(/[^A-Za-z0-9_-]/g, "");
	return clean === "" ? undefined : clean.slice(0, PULSE_OP_MAX);
}

// ---------------------------------------------------------------------------------------------------------------
// Stored state migration: version 1 (one pulse for the project) to version 2 (pulse cards).

function textIn(value: unknown, max: number): string {
	return typeof value === "string" ? value.slice(0, max) : "";
}

function wholeNumber(value: unknown, min: number, max: number): number | undefined {
	return typeof value === "number" && Number.isFinite(value)
		? Math.min(max, Math.max(min, Math.round(value)))
		: undefined;
}

const COUNT_KEYS: readonly (readonly [keyof PulseCounts, string])[] = [
	["threads", "Open threads"],
	["working", "Working"],
	["reviewReady", "Ready for review"],
	["waiting", "On hold"],
	["failed", "Failed"],
	["archived", "Resolved threads"],
	["questions", "Waiting on you"],
	["worktrees", "Worktrees"],
	["pullsOpen", "Open pull requests"],
	["pullsDraft", "Draft pull requests"],
	["pullsMerged", "Merged pull requests"],
	["pullsClosed", "Closed pull requests"],
	["checksFailed", "Failing checks"],
];

function countsIn(raw: unknown): PulseCounts | undefined {
	if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
	const record = raw as { readonly [key: string]: unknown };
	const counts: Record<string, number> = {};
	for (const [key] of COUNT_KEYS) {
		const value = wholeNumber(record[key], 0, Number.MAX_SAFE_INTEGER);
		if (value === undefined) return undefined;
		counts[key] = value;
	}
	return counts as unknown as PulseCounts;
}

function runtimeIn(raw: unknown): PulseRuntime {
	const runtime: PulseRuntime = { revision: 0 };
	if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return runtime;
	const record = raw as { readonly [key: string]: unknown };
	const revision = wholeNumber(record.revision, 0, 1_000_000);
	if (revision !== undefined) runtime.revision = revision;
	const anchorAt = wholeNumber(record.anchorAt, 0, Number.MAX_SAFE_INTEGER);
	if (anchorAt !== undefined) runtime.anchorAt = anchorAt as EpochMs;
	const nextAt = wholeNumber(record.nextAt, 0, Number.MAX_SAFE_INTEGER);
	if (nextAt !== undefined) runtime.nextAt = nextAt as EpochMs;
	if (typeof record.nextSlot === "string" && record.nextSlot !== "")
		runtime.nextSlot = record.nextSlot.slice(0, PULSE_SLOT_MAX);
	if (typeof record.lastFingerprint === "string" && record.lastFingerprint !== "")
		runtime.lastFingerprint = record.lastFingerprint.slice(0, PULSE_FINGERPRINT_MAX);
	const lastCounts = countsIn(record.lastCounts);
	if (lastCounts !== undefined) runtime.lastCounts = lastCounts;
	const lastCheckedAt = wholeNumber(record.lastCheckedAt, 0, Number.MAX_SAFE_INTEGER);
	if (lastCheckedAt !== undefined) runtime.lastCheckedAt = lastCheckedAt as EpochMs;
	const flight = record.inFlight;
	if (typeof flight === "object" && flight !== null && !Array.isArray(flight)) {
		const one = flight as { readonly [key: string]: unknown };
		const trigger = one.trigger;
		const runId = typeof one.runId === "string" ? one.runId.slice(0, PULSE_RUN_ID_MAX) : "";
		const slot = textIn(one.slot, PULSE_SLOT_MAX);
		const plannedAt = wholeNumber(one.plannedAt, 0, Number.MAX_SAFE_INTEGER);
		const startedAt = wholeNumber(one.startedAt, 0, Number.MAX_SAFE_INTEGER);
		const revision = wholeNumber(one.revision, 0, 1_000_000);
		if (
			runId !== "" &&
			plannedAt !== undefined &&
			startedAt !== undefined &&
			revision !== undefined &&
			(trigger === "scheduled" || trigger === "catchup" || trigger === "manual")
		) {
			runtime.inFlight = {
				runId,
				trigger,
				slot,
				plannedAt: plannedAt as EpochMs,
				startedAt: startedAt as EpochMs,
				revision,
			};
		}
	}
	const pending = record.pending;
	if (typeof pending === "object" && pending !== null && !Array.isArray(pending)) {
		const one = pending as { readonly [key: string]: unknown };
		const runId = typeof one.runId === "string" ? one.runId.slice(0, PULSE_RUN_ID_MAX) : "";
		const op = typeof one.op === "string" ? one.op.slice(0, PULSE_OP_MAX) : "";
		const at = wholeNumber(one.at, 0, Number.MAX_SAFE_INTEGER);
		if (runId !== "" && op !== "" && at !== undefined) runtime.pending = { runId, op, at: at as EpochMs };
	}
	return runtime;
}

function outcomeOf(value: unknown): PulseOutcome | undefined {
	return value === "quiet" || value === "changed" || value === "missed" || value === "failed" ? value : undefined;
}

function triggerOf(value: unknown): PulseTrigger | undefined {
	return value === "scheduled" || value === "catchup" || value === "manual" || value === "missed" ? value : undefined;
}

function historyIn(raw: unknown): PulseRun[] {
	if (!Array.isArray(raw)) return [];
	const runs: PulseRun[] = [];
	for (const entry of raw) {
		if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
		const record = entry as { readonly [key: string]: unknown };
		const id = typeof record.id === "string" ? record.id.slice(0, PULSE_RUN_ID_MAX) : "";
		const trigger = triggerOf(record.trigger);
		const outcome = outcomeOf(record.outcome);
		const plannedAt = wholeNumber(record.plannedAt, 0, Number.MAX_SAFE_INTEGER);
		const startedAt = wholeNumber(record.startedAt, 0, Number.MAX_SAFE_INTEGER);
		const finishedAt = wholeNumber(record.finishedAt, 0, Number.MAX_SAFE_INTEGER);
		if (id === "" || trigger === undefined || outcome === undefined) continue;
		if (plannedAt === undefined || startedAt === undefined || finishedAt === undefined) continue;
		const changes = Array.isArray(record.changes)
			? record.changes
					.filter((one): one is string => typeof one === "string")
					.slice(0, PULSE_CHANGES_MAX)
					.map((line) => line.slice(0, PULSE_CHANGE_MAX))
			: [];
		const fingerprint =
			typeof record.fingerprint === "string" ? record.fingerprint.slice(0, PULSE_FINGERPRINT_MAX) : "";
		runs.push({
			id,
			trigger,
			slot: textIn(record.slot, PULSE_SLOT_MAX),
			plannedAt: plannedAt as EpochMs,
			startedAt: startedAt as EpochMs,
			finishedAt: finishedAt as EpochMs,
			outcome,
			summary: textIn(record.summary, PULSE_SUMMARY_MAX),
			changes,
			...(fingerprint === "" ? {} : { fingerprint }),
		});
	}
	return runs.slice(-PULSE_HISTORY_KEPT);
}

function v1ScheduleIn(raw: unknown): PulseSchedule {
	const config =
		typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
	const schedule: PulseSchedule = {
		mode: config.mode === "interval" ? "interval" : "daily",
		time: textIn(config.time, 5),
		everyMinutes: wholeNumber(config.everyMinutes, 0, PULSE_EVERY_MAX_MINUTES) ?? 30,
		activeFrom: textIn(config.activeFrom, 5),
		activeTo: textIn(config.activeTo, 5),
		cron: "",
		zone: textIn(config.zone, PULSE_ZONE_MAX),
	};
	// A stored version 1 value written by Pulse itself is always valid; a hand-damaged one falls back to the defaults
	// (keeping the zone when it names a real one) so the migrated card still reads and saves.
	if (pulseScheduleProblem(schedule) === undefined) return schedule;
	const zone = schedule.zone.trim();
	return emptyPulseSchedule(zone !== "" && pulseZoneValid(zone) ? zone : "UTC");
}

/**
 * The version 1 Pulse value (one pulse for the project) as version 2 (pulse cards): a project that was ever set up
 * (enabled, paused, configured, checked or holding a runtime) keeps its schedule, instruction, runtime and ledger as
 * one card named "Pulse" with id `pulse`; a pristine value (the untouched defaults) becomes off with no cards.
 */
export function migratePulseState(old: JsonValue, from: number): PulseState {
	const empty = emptyPulseState();
	if (from !== 1 || typeof old !== "object" || old === null || Array.isArray(old)) return empty;
	const record = old as { readonly [key: string]: unknown };
	const enabled = record.enabled === true;
	const paused = record.paused === true;
	const runtime = runtimeIn(record.runtime);
	const history = historyIn(record.history);
	const schedule = v1ScheduleIn(record.config);
	const config =
		typeof record.config === "object" && record.config !== null && !Array.isArray(record.config)
			? (record.config as { readonly [key: string]: unknown })
			: {};
	const instruction = textIn(config.payload, PULSE_PAYLOAD_MAX).trim();
	const touched =
		enabled ||
		paused ||
		runtime.revision > 0 ||
		history.length > 0 ||
		runtime.inFlight !== undefined ||
		runtime.pending !== undefined ||
		runtime.nextAt !== undefined ||
		runtime.lastCheckedAt !== undefined ||
		instruction !== "" ||
		schedule.mode !== "daily" ||
		schedule.time !== "09:00" ||
		schedule.everyMinutes !== 30 ||
		schedule.activeFrom !== "" ||
		schedule.activeTo !== "" ||
		(schedule.zone !== "" && schedule.zone !== "UTC");
	if (!touched) return empty;
	const card: PulseCard = {
		id: PULSE_LEGACY_CARD_ID,
		name: PULSE_LEGACY_CARD_NAME,
		schedule,
		instruction,
		runtime,
		history,
	};
	return { enabled, paused, cards: [card] };
}

// ---------------------------------------------------------------------------------------------------------------
// State transitions (pure): each takes the current state and returns a new one.

/** Trims a card's ledger to the newest `PULSE_HISTORY_KEPT` rows, replacing a row with the same id (idempotent upsert). */
function withRun(history: readonly PulseRun[], run: PulseRun): PulseRun[] {
	const rest = history.filter((one) => one.id !== run.id);
	return [...rest, run].slice(-PULSE_HISTORY_KEPT);
}

function replaceCard(state: PulseState, card: PulseCard): PulseState {
	return { ...state, cards: state.cards.map((one) => (one.id === card.id ? card : one)) };
}

/** Arms one card's next slot from `now` (the enable, resume, add or schedule-change instant) under a new revision. */
function rearmCard(card: PulseCard, now: number): PulseCard {
	const slot = nextPulseSlot(card.schedule, now, now);
	const runtime: PulseRuntime = { ...card.runtime, revision: card.runtime.revision + 1, anchorAt: now as EpochMs };
	delete runtime.nextAt;
	delete runtime.nextSlot;
	if (slot !== undefined) {
		runtime.nextAt = slot.at as EpochMs;
		runtime.nextSlot = slot.slot;
	}
	return { ...card, runtime };
}

/** Clears a card's next slot and waiting manual check (Pulse off, paused, or its schedule changed while off). */
function disarmCard(card: PulseCard, bump = false): PulseCard {
	const runtime: PulseRuntime = { ...card.runtime };
	const had = runtime.nextAt !== undefined || runtime.nextSlot !== undefined || runtime.pending !== undefined;
	delete runtime.nextAt;
	delete runtime.nextSlot;
	delete runtime.pending;
	if (bump || had) runtime.revision = card.runtime.revision + 1;
	return { ...card, runtime };
}

/**
 * Turns Pulse on or off for the project. Turning it on arms every card from `now` (no surprise immediate check);
 * turning it off clears every card's next slot and waiting manual check. Pausing is separate (`withPulsePaused`).
 */
export function withPulseEnabled(before: PulseState, enabled: boolean, now: number): PulseState {
	if (before.enabled === enabled) return before;
	if (!enabled) return { ...before, enabled: false, cards: before.cards.map((card) => disarmCard(card, true)) };
	const cards = before.paused
		? before.cards.map((card) => disarmCard(card, true))
		: before.cards.map((card) => rearmCard(card, now));
	return { ...before, enabled: true, cards };
}

/**
 * Pauses or resumes scheduling for every card. Pausing clears each card's next slot and waiting manual check; a check
 * already running finishes and is recorded factually. Resuming starts fresh from `now` (no catch-up for the paused
 * time).
 */
export function withPulsePaused(before: PulseState, paused: boolean, now: number): PulseState {
	if (before.paused === paused) return before;
	if (paused) return { ...before, paused: true, cards: before.cards.map((card) => disarmCard(card, true)) };
	const cards = before.enabled
		? before.cards.map((card) => rearmCard(card, now))
		: before.cards.map((card) => disarmCard(card, true));
	return { ...before, paused: false, cards };
}

/**
 * Adds a card with its stable id. While Pulse is on and not paused the new card arms its first slot in the future
 * from `now`; otherwise it waits unarmed until Pulse is turned on or resumed.
 */
export function addPulseCardState(
	before: PulseState,
	input: { readonly id: string } & PulseCardFields,
	now: number,
):
	| { readonly state: PulseState; readonly ok: true }
	| { readonly state: PulseState; readonly ok: false; readonly problem: string } {
	if (before.cards.length >= PULSE_CARDS_MAX)
		return {
			state: before,
			ok: false,
			problem: `projects: a project can have at most ${PULSE_CARDS_MAX} pulses`,
		};
	if (before.cards.some((one) => one.id === input.id))
		return { state: before, ok: false, problem: "projects: there is already a Pulse with that id" };
	let card: PulseCard = {
		id: input.id,
		name: input.name,
		schedule: input.schedule,
		instruction: input.instruction,
		runtime: { revision: 0 },
		history: [],
	};
	if (before.enabled && !before.paused) card = rearmCard(card, now);
	return { state: { ...before, cards: [...before.cards, card] }, ok: true };
}

/**
 * Saves an existing card's name, schedule and instruction. A schedule change re-arms that card from `now` (a new
 * revision, no immediate check) and leaves its ledger and any waiting manual check alone; a card that is off or
 * paused just keeps its new settings until it is armed.
 */
export function setPulseCardState(
	before: PulseState,
	input: PulseCardEdit,
	now: number,
):
	| { readonly state: PulseState; readonly ok: true }
	| { readonly state: PulseState; readonly ok: false; readonly problem: string } {
	const card = before.cards.find((one) => one.id === input.id);
	if (card === undefined) return { state: before, ok: false, problem: "projects: there is no Pulse with that id" };
	const scheduleChanged = !samePulseSchedule(card.schedule, input.schedule);
	const saved: PulseCard = { ...card, name: input.name, schedule: input.schedule, instruction: input.instruction };
	if (!scheduleChanged) return { state: replaceCard(before, saved), ok: true };
	const next =
		before.enabled && !before.paused
			? rearmCard(saved, now)
			: { ...saved, runtime: { ...saved.runtime, revision: saved.runtime.revision + 1 } };
	return { state: replaceCard(before, next), ok: true };
}

/** Removes a card with its runtime and ledger. */
export function removePulseCardState(
	before: PulseState,
	input: { readonly id: string },
):
	| { readonly state: PulseState; readonly ok: true }
	| { readonly state: PulseState; readonly ok: false; readonly problem: string } {
	if (!before.cards.some((one) => one.id === input.id))
		return { state: before, ok: false, problem: "projects: there is no Pulse with that id" };
	return { state: { ...before, cards: before.cards.filter((one) => one.id !== input.id) }, ok: true };
}

/**
 * Starts a manual "Check now" for one card. Refused while Pulse is off or paused. A second request on the same card
 * while one is waiting or running is coalesced onto the existing one (never a second queued check).
 */
export function runPulseNowState(
	before: PulseState,
	input: { readonly card: string; readonly runId: string; readonly op: string },
	now: number,
):
	| { readonly ok: true; readonly state: PulseState; readonly result: PulseNowResult }
	| { readonly ok: false; readonly problem: string; readonly state: PulseState } {
	if (!before.enabled)
		return { ok: false, problem: "projects: Pulse is off for this project: turn it on first", state: before };
	if (before.paused)
		return { ok: false, problem: "projects: Pulse is paused: resume it before checking now", state: before };
	const card = before.cards.find((one) => one.id === input.card);
	if (card === undefined)
		return {
			ok: false,
			problem:
				before.cards.length === 0
					? "projects: this project has no Pulse cards yet: add one first"
					: "projects: there is no Pulse with that id",
			state: before,
		};
	if (card.runtime.inFlight !== undefined)
		return {
			ok: true,
			state: before,
			result: { id: card.runtime.inFlight.runId, state: "running", created: false },
		};
	if (card.runtime.pending !== undefined)
		return {
			ok: true,
			state: before,
			result: { id: card.runtime.pending.runId, state: "pending", created: false },
		};
	const runtime: PulseRuntime = {
		...card.runtime,
		pending: { runId: input.runId, op: input.op, at: now as EpochMs },
	};
	return {
		ok: true,
		state: replaceCard(before, { ...card, runtime }),
		result: { id: input.runId, state: "pending", created: true },
	};
}

/**
 * Claims the single in-flight slot of one card. For a scheduled or catch-up run the proposed slot must still be the
 * card's next slot and due now, and the next slot is advanced at claim time (so a crash can never replay the same
 * slot). For a manual run the card's pending marker must name this exact run id; the next scheduled slot is left
 * alone.
 */
export function claimPulseState(
	before: PulseState,
	input: {
		readonly card: string;
		readonly now: number;
		readonly runId: string;
		readonly trigger: PulseRunTrigger;
		readonly slot: string;
		readonly plannedAt: number;
	},
): { readonly state: PulseState; readonly claimed: boolean } {
	const base = { state: before, claimed: false };
	if (!before.enabled || before.paused) return base;
	const card = before.cards.find((one) => one.id === input.card);
	if (card === undefined) return base;
	if (card.runtime.inFlight !== undefined) return base;
	const { now, runId, trigger, slot, plannedAt } = input;
	if (trigger === "manual") {
		const pending = card.runtime.pending;
		if (pending === undefined || pending.runId !== runId) return base;
		const runtime: PulseRuntime = {
			...card.runtime,
			inFlight: {
				runId,
				trigger: "manual",
				slot: pending.op,
				plannedAt: pending.at,
				startedAt: now as EpochMs,
				revision: card.runtime.revision,
			},
		};
		delete runtime.pending;
		return { state: replaceCard(before, { ...card, runtime }), claimed: true };
	}
	if (card.runtime.nextAt === undefined || card.runtime.nextSlot === undefined) return base;
	if (card.runtime.nextAt !== plannedAt || card.runtime.nextSlot !== slot) return base;
	if (now < plannedAt) return base;
	const anchor = card.runtime.anchorAt ?? now;
	const nextSlot = nextPulseSlot(card.schedule, anchor, now);
	const runtime: PulseRuntime = {
		...card.runtime,
		anchorAt: anchor as EpochMs,
		inFlight: {
			runId,
			trigger,
			slot,
			plannedAt,
			startedAt: now as EpochMs,
			revision: card.runtime.revision,
		},
	};
	delete runtime.nextAt;
	delete runtime.nextSlot;
	if (nextSlot !== undefined) {
		runtime.nextAt = nextSlot.at as EpochMs;
		runtime.nextSlot = nextSlot.slot;
	}
	return { state: replaceCard(before, { ...card, runtime }), claimed: true };
}

/** Records a finished check for a card's current in-flight claim. A late completion for another claim is ignored. */
export function completePulseState(
	before: PulseState,
	input: {
		readonly card: string;
		readonly now: number;
		readonly runId: string;
		readonly outcome: "quiet" | "changed" | "failed";
		readonly summary: string;
		readonly changes: readonly string[];
		readonly fingerprint?: string;
		readonly counts?: PulseCounts;
	},
): { readonly state: PulseState; readonly recorded: boolean } {
	const card = before.cards.find((one) => one.id === input.card);
	const flight = card?.runtime.inFlight;
	if (card === undefined || flight === undefined || flight.runId !== input.runId)
		return { state: before, recorded: false };
	const run: PulseRun = {
		id: flight.runId,
		trigger: flight.trigger,
		slot: flight.slot,
		plannedAt: flight.plannedAt,
		startedAt: flight.startedAt,
		finishedAt: input.now as EpochMs,
		outcome: input.outcome,
		summary: input.summary.slice(0, PULSE_SUMMARY_MAX),
		changes: input.changes.slice(0, PULSE_CHANGES_MAX).map((line) => line.slice(0, PULSE_CHANGE_MAX)),
		...(input.fingerprint === undefined ? {} : { fingerprint: input.fingerprint }),
	};
	const runtime: PulseRuntime = {
		...card.runtime,
		lastCheckedAt: input.now as EpochMs,
		...(input.outcome !== "failed" && input.fingerprint !== undefined
			? { lastFingerprint: input.fingerprint }
			: card.runtime.lastFingerprint === undefined
				? {}
				: { lastFingerprint: card.runtime.lastFingerprint }),
		...(input.outcome !== "failed" && input.counts !== undefined
			? { lastCounts: input.counts }
			: card.runtime.lastCounts === undefined
				? {}
				: { lastCounts: card.runtime.lastCounts }),
	};
	delete runtime.inFlight;
	return {
		state: replaceCard(before, { ...card, runtime, history: withRun(card.history, run) }),
		recorded: true,
	};
}

/** Records a failed (or lost) check for a card's current in-flight claim: a ledger row, the claim cleared, `lastCheckedAt` kept. */
export function failPulseState(
	before: PulseState,
	input: { readonly card: string; readonly now: number; readonly runId: string; readonly reason: string },
): { readonly state: PulseState; readonly recorded: boolean } {
	const card = before.cards.find((one) => one.id === input.card);
	const flight = card?.runtime.inFlight;
	if (card === undefined || flight === undefined || flight.runId !== input.runId)
		return { state: before, recorded: false };
	const run: PulseRun = {
		id: flight.runId,
		trigger: flight.trigger,
		slot: flight.slot,
		plannedAt: flight.plannedAt,
		startedAt: flight.startedAt,
		finishedAt: input.now as EpochMs,
		outcome: "failed",
		summary: input.reason.slice(0, PULSE_SUMMARY_MAX),
		changes: [],
	};
	const runtime: PulseRuntime = { ...card.runtime, lastCheckedAt: input.now as EpochMs };
	delete runtime.inFlight;
	return {
		state: replaceCard(before, { ...card, runtime, history: withRun(card.history, run) }),
		recorded: true,
	};
}

/**
 * Records one missed slot without replaying it for a card and moves that card to its next future slot. Ignored when
 * the slot is no longer the card's next one, Pulse is off or paused, or the card has a check in flight.
 */
export function missPulseState(
	before: PulseState,
	input: {
		readonly card: string;
		readonly now: number;
		readonly runId: string;
		readonly slot: string;
		readonly plannedAt: number;
	},
): PulseState {
	if (!before.enabled || before.paused) return before;
	const card = before.cards.find((one) => one.id === input.card);
	if (card === undefined || card.runtime.inFlight !== undefined) return before;
	if (card.runtime.nextAt !== input.plannedAt || card.runtime.nextSlot !== input.slot) return before;
	const run: PulseRun = {
		id: input.runId,
		trigger: "missed",
		slot: input.slot,
		plannedAt: input.plannedAt,
		startedAt: input.now as EpochMs,
		finishedAt: input.now as EpochMs,
		outcome: "missed",
		summary: "A scheduled check was missed while Pi was off or busy; it was not replayed.",
		changes: [],
	};
	const runtime: PulseRuntime = { ...card.runtime };
	const anchor = runtime.anchorAt ?? input.now;
	const next = nextPulseSlot(card.schedule, anchor, input.now);
	delete runtime.nextAt;
	delete runtime.nextSlot;
	if (next !== undefined) {
		runtime.nextAt = next.at as EpochMs;
		runtime.nextSlot = next.slot;
	}
	return replaceCard(before, { ...card, runtime, history: withRun(card.history, run) });
}

/** Arms a card's next slot when Pulse is on and scheduled but the card has none yet (defensive; run by the pass). */
export function armPulseState(before: PulseState, cardId: string, now: number): PulseState {
	if (!before.enabled || before.paused) return before;
	const card = before.cards.find((one) => one.id === cardId);
	if (card === undefined) return before;
	if (card.runtime.inFlight !== undefined) return before;
	if (card.runtime.nextAt !== undefined && card.runtime.nextSlot !== undefined) return before;
	const anchor = card.runtime.anchorAt ?? now;
	const slot = nextPulseSlot(card.schedule, anchor, now);
	if (slot === undefined) return before;
	const runtime: PulseRuntime = {
		...card.runtime,
		anchorAt: anchor as EpochMs,
		nextAt: slot.at as EpochMs,
		nextSlot: slot.slot,
	};
	return replaceCard(before, { ...card, runtime });
}

// ---------------------------------------------------------------------------------------------------------------
// The pass's planner: one decision per card per pass.

export type PulsePlan =
	| { readonly kind: "idle" }
	| { readonly kind: "arm"; readonly card: string }
	| { readonly kind: "stale"; readonly card: string; readonly runId: string }
	| {
			readonly kind: "missed";
			readonly card: string;
			readonly runId: string;
			readonly slot: string;
			readonly plannedAt: number;
	  }
	| {
			readonly kind: "run";
			readonly card: string;
			readonly runId: string;
			readonly trigger: PulseRunTrigger;
			readonly slot: string;
			readonly plannedAt: number;
	  };

export type PulsePlanOptions = {
	/** The run id prefix of this project: `pulse:<project thing id>`; each card's runs add its own id. */
	readonly prefix: string;
	readonly leaseMs?: number;
	readonly graceMs?: number;
	readonly onTimeMs?: number;
};

/**
 * What this pass should do for each card of a project at `now`: at most one action per card (a fresh in-flight claim
 * blocks that card; one waiting manual check runs once; a due slot runs when within the grace window — a catch-up when
 * late — and otherwise becomes one missed row; a missed pile is never replayed). Cards are independent: one card's
 * running check never blocks another card's due check. Idle cards are left out of the answer.
 */
export function planPulses(state: PulseState, now: number, options: PulsePlanOptions): PulsePlan[] {
	const leaseMs = options.leaseMs ?? PULSE_LEASE_MS;
	const graceMs = options.graceMs ?? PULSE_GRACE_MS;
	const onTimeMs = options.onTimeMs ?? PULSE_ON_TIME_MS;
	const plans: PulsePlan[] = [];
	if (!state.enabled) return plans;
	for (const card of state.cards) {
		const flight = card.runtime.inFlight;
		if (flight !== undefined) {
			if (now - flight.startedAt < leaseMs) continue;
			plans.push({ kind: "stale", card: card.id, runId: flight.runId });
			continue;
		}
		if (state.paused) continue;
		const pending = card.runtime.pending;
		if (pending !== undefined) {
			plans.push({
				kind: "run",
				card: card.id,
				runId: pending.runId,
				trigger: "manual",
				slot: pending.op,
				plannedAt: pending.at,
			});
			continue;
		}
		const nextAt = card.runtime.nextAt;
		const nextSlot = card.runtime.nextSlot;
		if (nextAt === undefined || nextSlot === undefined) {
			plans.push({ kind: "arm", card: card.id });
			continue;
		}
		if (now < nextAt) continue;
		const late = now - nextAt;
		if (late <= graceMs) {
			plans.push({
				kind: "run",
				card: card.id,
				runId: `${options.prefix}:${card.id}:${nextSlot}`,
				trigger: late > onTimeMs ? "catchup" : "scheduled",
				slot: nextSlot,
				plannedAt: nextAt,
			});
		} else {
			plans.push({
				kind: "missed",
				card: card.id,
				runId: `${options.prefix}:${card.id}:missed:${nextSlot}`,
				slot: nextSlot,
				plannedAt: nextAt,
			});
		}
	}
	return plans;
}

/** One row of the tab's combined history: a card and one of its checks. */
export type PulseHistoryRow = { readonly card: PulseCard; readonly run: PulseRun };

/** The newest checks across every card, newest first, at most `limit` rows. */
export function pulseHistory(cards: readonly PulseCard[], limit = PULSE_HISTORY_SHOWN): PulseHistoryRow[] {
	const rows: PulseHistoryRow[] = [];
	for (const card of cards) for (const run of card.history) rows.push({ card, run });
	rows.sort((a, b) => b.run.finishedAt - a.run.finishedAt || b.run.startedAt - a.run.startedAt);
	return rows.slice(0, limit);
}

// ---------------------------------------------------------------------------------------------------------------
// The deterministic read-only project-state snapshot and its diff.

export type PulseSnapshot = {
	readonly fingerprint: string;
	readonly counts: PulseCounts;
	readonly summary: string;
};

/** The local metadata sources of one snapshot: never task text, transcripts, prompts or file contents. */
export type PulseSnapshotSource = {
	readonly open: readonly SubagentRow[];
	readonly archived: readonly SubagentRow[];
	readonly outputs: Outputs;
	readonly pulls: Pulls;
	readonly asked: Readonly<Record<string, AskedEntry>>;
	readonly worktrees: readonly Worktree[];
};

const COUNT_ORDER: readonly (readonly [keyof PulseCounts, string])[] = COUNT_KEYS;

function plural(count: number, one: string, many: string): string {
	return `${count} ${count === 1 ? one : many}`;
}

/** The project-state snapshot: counts, a stable fingerprint and one plain summary line. */
export function pulseSnapshot(source: PulseSnapshotSource): PulseSnapshot {
	const counts = {
		threads: source.open.length,
		working: 0,
		failed: 0,
		reviewReady: 0,
		waiting: 0,
		archived: source.archived.length,
		questions: Object.keys(source.asked).length,
		worktrees: 0,
		pullsOpen: 0,
		pullsDraft: 0,
		pullsMerged: 0,
		pullsClosed: 0,
		checksFailed: 0,
	};
	const open = [...source.open].sort((a, b) => String(a.conversation).localeCompare(String(b.conversation)));
	for (const row of open) {
		if (row.run.kind === "busy") counts.working++;
		if (row.run.kind === "failed") counts.failed++;
		const output = source.outputs[row.conversation as string];
		const status = output?.status;
		if (status === "waiting") counts.waiting++;
		if (row.run.kind === "idle") {
			const openPull = (output?.pulls ?? []).some((url) => source.pulls[url]?.is.state === "open");
			if (status === "ready" || (status === undefined && openPull)) counts.reviewReady++;
		}
	}
	const liveWorktrees = source.worktrees.filter((one) => one.state !== "released");
	counts.worktrees = liveWorktrees.length;
	const pullUrls = Object.keys(source.pulls).sort();
	for (const url of pullUrls) {
		const state = source.pulls[url]?.is;
		if (state === undefined) continue;
		if (state.state === "open") counts.pullsOpen++;
		else if (state.state === "draft") counts.pullsDraft++;
		else if (state.state === "merged") counts.pullsMerged++;
		else if (state.state === "closed") counts.pullsClosed++;
		if (state.checks === "failed") counts.checksFailed++;
	}
	const lines: string[] = [
		`threads:${counts.threads}:${counts.working}:${counts.failed}:${counts.archived}`,
		`review:${counts.reviewReady}:${counts.waiting}:${counts.questions}`,
		`worktrees:${counts.worktrees}`,
		`pulls:${counts.pullsOpen}:${counts.pullsDraft}:${counts.pullsMerged}:${counts.pullsClosed}:${counts.checksFailed}`,
	];
	for (const row of open) {
		const status = source.outputs[row.conversation as string]?.status ?? "-";
		lines.push(`t:${row.conversation}:${row.run.kind}:${status}`);
	}
	for (const url of pullUrls) {
		const state = source.pulls[url]?.is;
		lines.push(`p:${url}:${state?.state ?? "unknown"}:${state?.checks ?? "none"}`);
	}
	for (const conversation of Object.keys(source.asked).sort()) lines.push(`q:${conversation}`);
	for (const record of [...liveWorktrees].sort((a, b) => a.id.localeCompare(b.id)))
		lines.push(`w:${record.id}:${record.state}:${record.owner ?? "-"}`);
	const fingerprint = sha256Hex(lines.join("\n")).slice(0, 32);

	const parts: string[] = [];
	parts.push(plural(counts.threads, "thread", "threads"));
	if (counts.working > 0) parts.push(`${counts.working} working`);
	if (counts.reviewReady > 0) parts.push(`${counts.reviewReady} ready for review`);
	if (counts.waiting > 0) parts.push(`${counts.waiting} on hold`);
	if (counts.failed > 0) parts.push(`${counts.failed} failed`);
	if (counts.questions > 0) parts.push(`${counts.questions} waiting on you`);
	if (counts.worktrees > 0) parts.push(plural(counts.worktrees, "worktree", "worktrees"));
	const pulls = counts.pullsOpen + counts.pullsDraft + counts.pullsMerged + counts.pullsClosed;
	if (pulls > 0) {
		const bits: string[] = [];
		if (counts.pullsOpen > 0) bits.push(`${counts.pullsOpen} open`);
		if (counts.pullsDraft > 0) bits.push(`${counts.pullsDraft} draft`);
		if (counts.pullsMerged > 0) bits.push(`${counts.pullsMerged} merged`);
		if (counts.pullsClosed > 0) bits.push(`${counts.pullsClosed} closed`);
		parts.push(`${plural(pulls, "pull request", "pull requests")} (${bits.join(", ")})`);
		if (counts.checksFailed > 0) parts.push(plural(counts.checksFailed, "failing check", "failing checks"));
	}
	const summary = parts.join(" · ").slice(0, PULSE_SUMMARY_MAX);
	return { fingerprint, counts, summary: summary === "" ? "Nothing to check yet" : summary };
}

/** What changed between the last observation's fingerprint and the current snapshot. */
export function pulseDiff(
	previous: { readonly fingerprint?: string; readonly counts?: PulseCounts } | undefined,
	next: PulseSnapshot,
): { readonly changed: boolean; readonly changes: string[] } {
	if (previous?.fingerprint === undefined) return { changed: false, changes: [] };
	if (previous.fingerprint === next.fingerprint) return { changed: false, changes: [] };
	const changes: string[] = [];
	if (previous.counts !== undefined) {
		for (const [key, label] of COUNT_ORDER) {
			const before = previous.counts[key];
			const after = next.counts[key];
			if (before !== after) changes.push(`${label}: ${before} → ${after}`);
		}
	}
	if (changes.length === 0) changes.push("Project state changed");
	return { changed: true, changes: changes.slice(0, PULSE_CHANGES_MAX) };
}
