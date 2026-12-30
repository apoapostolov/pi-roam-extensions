// Pulse: a project's own gentle "check this project" clock and its durable run ledger. Pure functions only: the
// schedule math (local daily time and anchored intervals with active hours, DST gaps and overlaps), the single-flight
// planner, the state transitions the server method runs under the project's serialized value update, and the
// deterministic read-only project-state summary the first Pulse check reports. No clock, network, model or main-agent
// wake happens here; the server's Pulse pass (`src/pulse.ts`) reads state, asks `planPulse` what to do and records the
// outcome through the project kind's write tick.

import { arr, bool, type EpochMs, int, obj, oneOf, opt, type Static, str } from "@earendil-works/pi-roam/v1";
import type { SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import type { AskedEntry, Outputs, Pulls, Worktree } from "../../contract.ts";
import { sha256Hex } from "./sha256.ts";

/** The longest Pulse instruction text a person may write for the project. */
export const PULSE_PAYLOAD_MAX = 2_000;
/** How many finished checks (and missed rows) the project keeps, newest last. */
export const PULSE_HISTORY_KEPT = 40;
export const PULSE_SUMMARY_MAX = 400;
export const PULSE_CHANGE_MAX = 200;
export const PULSE_CHANGES_MAX = 10;
export const PULSE_ZONE_MAX = 80;
export const PULSE_OP_MAX = 60;
export const PULSE_SLOT_MAX = 120;
export const PULSE_RUN_ID_MAX = 200;
export const PULSE_FINGERPRINT_MAX = 64;
/** The shortest interval Pulse allows: no per-minute heartbeat. */
export const PULSE_EVERY_MIN_MINUTES = 15;
export const PULSE_EVERY_MAX_MINUTES = 1_440;
/** A check that has been in flight longer than this is treated as lost (the process stopped mid-check). */
export const PULSE_LEASE_MS = 5 * 60_000;
/** How late a missed check may still run once (a catch-up); older slots are recorded missed and never replayed. */
export const PULSE_GRACE_MS = 2 * 60 * 60_000;
/** A due check started within this much lateness counts as on time, later as a catch-up. */
export const PULSE_ON_TIME_MS = 5 * 60_000;

/** How Pulse decides when to check. */
export const PulseMode = oneOf("daily", "interval");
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

/** What to check and when: one daily local time, or every N minutes inside active local hours. */
export const PulseConfig = obj({
	mode: PulseMode,
	/** Daily local time: `HH:MM`. */
	time: str({ max: 5 }),
	everyMinutes: int({ min: 0, max: PULSE_EVERY_MAX_MINUTES }),
	/** Active hours for the interval mode, `HH:MM`, inclusive start, exclusive end; both empty means all day. */
	activeFrom: str({ max: 5 }),
	activeTo: str({ max: 5 }),
	/** The IANA zone the local times are read in. */
	zone: str({ max: PULSE_ZONE_MAX }),
	/** The person's own note on what this Pulse is for; Pulse v1 stores and shows it but never sends it to a model. */
	payload: str({ max: PULSE_PAYLOAD_MAX }),
});
export type PulseConfig = Static<typeof PulseConfig>;

/** The default configuration of a project whose Pulse was never touched (off until a person turns it on). */
export function emptyPulseConfig(zone = "UTC"): PulseConfig {
	return { mode: "daily", time: "09:00", everyMinutes: 30, activeFrom: "", activeTo: "", zone, payload: "" };
}

/** A check currently claimed by the server's Pulse pass (single flight; a lease frees a lost claim). */
export const PulseInFlight = obj({
	runId: str({ min: 1, max: PULSE_RUN_ID_MAX }),
	trigger: PulseRunTrigger,
	slot: str({ max: PULSE_SLOT_MAX }),
	plannedAt: int({ min: 0 }),
	startedAt: int({ min: 0 }),
	revision: int({ min: 0 }),
});
export type PulseInFlight = Static<typeof PulseInFlight>;

/** One manual "Check now" waiting for its single run (coalesced: at most one pending). */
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

/** The durable scheduling state of one project's Pulse (next slot, in-flight claim, pending manual check and last observation). */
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

/** The project's whole Pulse value: whether it is on, paused, what and when to check, the runtime and the ledger. */
export const PulseState = obj({
	enabled: bool(),
	paused: bool(),
	config: PulseConfig,
	runtime: PulseRuntime,
	history: arr(PulseRun, { max: PULSE_HISTORY_KEPT }),
});
export type PulseState = Static<typeof PulseState>;

/** The empty Pulse of a project that never turned it on. */
export function emptyPulseState(zone = "UTC"): PulseState {
	return {
		enabled: false,
		paused: false,
		config: emptyPulseConfig(zone),
		runtime: { revision: 0 },
		history: [],
	};
}

/** What "Check now" answers: the stable run id and whether it is waiting or already running. */
export const PulseNowResult = obj({
	id: str({ min: 1, max: PULSE_RUN_ID_MAX }),
	state: oneOf("pending", "running"),
	created: bool(),
});
export type PulseNowResult = Static<typeof PulseNowResult>;

/** What `claimPulseRun` answers: whether this caller's claim won the single slot. */
export const PulseClaimResult = obj({ claimed: bool() });
export type PulseClaimResult = Static<typeof PulseClaimResult>;

/** What `completePulseRun` and `failPulseRun` answer: whether the finishing claim was still the current in-flight one. */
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

/**
 * The earliest instant whose local wall-clock time in `zone` is at or after the requested local date and time.
 * For an ordinary local time that is the exact instant; for the second occurrence in a fall-back overlap it is the
 * first occurrence; for a local time inside a spring-forward gap it is the first valid local instant after the gap
 * (the transition itself).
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
	// Real offsets are within ±14h of UTC, so this bracket always holds the answer.
	let lo = local - 15 * 3_600_000;
	let hi = local + 15 * 3_600_000;
	const atLeast = (t: number): boolean => (localMsAt(zone, t) ?? 0) >= local;
	if (atLeast(lo)) return lo;
	if (!atLeast(hi)) return undefined;
	while (hi - lo > 1_000) {
		const mid = lo + Math.floor((hi - lo) / 2_000) * 1_000;
		if (atLeast(mid)) hi = mid;
		else lo = mid;
	}
	return hi;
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

/** A short stable fingerprint of a schedule's own fields (part of the interval slot key). */
function scheduleKey(config: PulseConfig): string {
	return sha256Hex(
		`${config.mode}|${config.time}|${config.everyMinutes}|${config.activeFrom}|${config.activeTo}|${config.zone}`,
	).slice(0, 8);
}

/** The next slot of the schedule strictly after `now`: its due instant and its stable slot key. */
export function nextPulseSlot(
	config: PulseConfig,
	anchorAt: number,
	now: number,
): { readonly at: number; readonly slot: string } | undefined {
	if (!pulseZoneValid(config.zone)) return undefined;
	if (config.mode === "daily") {
		const minutes = parseTimeOfDay(config.time);
		if (minutes === undefined) return undefined;
		const at = nextDailyInstant(config.zone, Math.floor(minutes / 60), minutes % 60, now);
		if (at === undefined) return undefined;
		const day = localDayKey(config.zone, at);
		if (day === undefined) return undefined;
		return { at, slot: `daily:${day}T${config.time}@${config.zone}` };
	}
	if (config.everyMinutes <= 0) return undefined;
	const from = config.activeFrom === "" ? undefined : parseTimeOfDay(config.activeFrom);
	const to = config.activeTo === "" ? undefined : parseTimeOfDay(config.activeTo);
	if ((from === undefined) !== (to === undefined)) return undefined;
	const everyMs = config.everyMinutes * 60_000;
	const index = Math.max(1, Math.floor((now - anchorAt) / everyMs) + 1);
	const nominal = anchorAt + index * everyMs;
	const at = from === undefined || to === undefined ? nominal : clampToOpening(config.zone, from, to, nominal);
	return { at, slot: `interval:${index}:${scheduleKey(config)}@${config.zone}` };
}

/** Why a configuration is refused, or undefined when it is valid. */
export function pulseConfigProblem(config: PulseConfig): string | undefined {
	if (config.zone.trim() === "") return "projects: a Pulse needs a time zone";
	if (!pulseZoneValid(config.zone.trim())) return `projects: "${config.zone.trim()}" is not a known time zone`;
	if (config.mode === "daily") {
		if (parseTimeOfDay(config.time) === undefined) return "projects: the daily time must be HH:MM (24-hour)";
	} else {
		if (config.everyMinutes < PULSE_EVERY_MIN_MINUTES || config.everyMinutes > PULSE_EVERY_MAX_MINUTES)
			return `projects: the interval must be between ${PULSE_EVERY_MIN_MINUTES} and ${PULSE_EVERY_MAX_MINUTES} minutes`;
		const from = config.activeFrom.trim();
		const to = config.activeTo.trim();
		if ((from === "") !== (to === ""))
			return "projects: active hours need both a start and an end (leave both empty for all day)";
		if (from !== "" && parseTimeOfDay(from) === undefined) return "projects: active hours must be HH:MM (24-hour)";
		if (to !== "" && parseTimeOfDay(to) === undefined) return "projects: active hours must be HH:MM (24-hour)";
	}
	if (config.payload.length > PULSE_PAYLOAD_MAX)
		return `projects: the Pulse instructions are too long (max ${PULSE_PAYLOAD_MAX} characters)`;
	return undefined;
}

/** Trims the configuration's text fields; the caller validates first. */
export function normalisePulseConfig(config: PulseConfig): PulseConfig {
	return {
		mode: config.mode,
		time: config.time.trim(),
		everyMinutes: Math.round(config.everyMinutes),
		activeFrom: config.activeFrom.trim(),
		activeTo: config.activeTo.trim(),
		zone: config.zone.trim(),
		payload: config.payload.trim().slice(0, PULSE_PAYLOAD_MAX),
	};
}

/** `op` made safe as a stable manual-check key. */
export function sanitizePulseOp(raw: string): string | undefined {
	const clean = raw.trim().replace(/[^A-Za-z0-9_-]/g, "");
	return clean === "" ? undefined : clean.slice(0, PULSE_OP_MAX);
}

// ---------------------------------------------------------------------------------------------------------------
// State transitions (pure): each takes the current state and returns a new one.

function sameSchedule(a: PulseConfig, b: PulseConfig): boolean {
	return (
		a.mode === b.mode &&
		a.time === b.time &&
		a.everyMinutes === b.everyMinutes &&
		a.activeFrom === b.activeFrom &&
		a.activeTo === b.activeTo &&
		a.zone === b.zone
	);
}

/** Trims a ledger to the newest `PULSE_HISTORY_KEPT` rows, replacing a row with the same id (idempotent upsert). */
function withRun(history: readonly PulseRun[], run: PulseRun): PulseRun[] {
	const rest = history.filter((one) => one.id !== run.id);
	return [...rest, run].slice(-PULSE_HISTORY_KEPT);
}

/** The next slot strictly after `now`, anchored at `anchor` (the enable or schedule-change instant for intervals). */
function slotAfter(config: PulseConfig, anchor: number | undefined, now: number) {
	return nextPulseSlot(config, anchor ?? now, now);
}

/**
 * Saves `enabled` and the configuration. Enabling or changing when to check re-arms from `now` (no surprise immediate
 * check); turning it off cancels the next slot and any waiting manual check. Pausing is separate (`withPulsePaused`).
 */
export function withPulseConfig(
	before: PulseState,
	input: { readonly enabled: boolean; readonly config: PulseConfig },
	now: number,
): PulseState {
	const config = input.config;
	const enabled = input.enabled;
	const scheduleChanged = !sameSchedule(before.config, config);
	const turningOn = enabled && !before.enabled;
	const rearm = scheduleChanged || turningOn;
	const revision = rearm || enabled !== before.enabled ? before.runtime.revision + 1 : before.runtime.revision;
	const runtime: PulseRuntime = { ...before.runtime, revision };
	const next: PulseState = { ...before, enabled, config, runtime };

	if (!enabled) {
		delete runtime.nextAt;
		delete runtime.nextSlot;
		delete runtime.pending;
		return next;
	}
	if (before.paused) {
		// Paused stays paused: no due slot until resumed.
		delete runtime.nextAt;
		delete runtime.nextSlot;
		delete runtime.pending;
		return next;
	}
	if (rearm || runtime.nextAt === undefined || runtime.nextSlot === undefined) {
		const anchor = rearm ? now : (runtime.anchorAt ?? now);
		runtime.anchorAt = anchor as EpochMs;
		const slot = slotAfter(config, anchor, now);
		if (slot === undefined) {
			delete runtime.nextAt;
			delete runtime.nextSlot;
		} else {
			runtime.nextAt = slot.at as EpochMs;
			runtime.nextSlot = slot.slot;
		}
	}
	return next;
}

/**
 * Pauses or resumes scheduling. Pausing clears the next slot and any waiting manual check; a check already running
 * finishes and is recorded factually. Resuming starts fresh from `now` (no catch-up for the paused time).
 */
export function withPulsePaused(before: PulseState, paused: boolean, now: number): PulseState {
	if (before.paused === paused) return before;
	const revision = before.runtime.revision + 1;
	const runtime: PulseRuntime = {
		...before.runtime,
		revision,
		...(before.runtime.inFlight === undefined ? {} : { inFlight: before.runtime.inFlight }),
		...(before.runtime.lastFingerprint === undefined ? {} : { lastFingerprint: before.runtime.lastFingerprint }),
		...(before.runtime.lastCheckedAt === undefined ? {} : { lastCheckedAt: before.runtime.lastCheckedAt }),
		...(before.runtime.anchorAt === undefined ? {} : { anchorAt: before.runtime.anchorAt }),
	};
	const next: PulseState = { ...before, paused, runtime };
	if (paused) {
		delete runtime.nextAt;
		delete runtime.nextSlot;
		delete runtime.pending;
		return next;
	}
	if (!before.enabled) return next;
	// Resuming: fresh from now, with a fresh anchor for the interval schedule.
	runtime.anchorAt = now as EpochMs;
	const slot = slotAfter(before.config, now, now);
	if (slot !== undefined) {
		runtime.nextAt = slot.at as EpochMs;
		runtime.nextSlot = slot.slot;
	}
	return next;
}

/** Marks the next slot when the project is on and scheduled but has none yet (defensive; run by the pass). */
export function armPulseState(before: PulseState, now: number): PulseState {
	if (!before.enabled || before.paused) return before;
	if (before.runtime.inFlight !== undefined) return before;
	if (before.runtime.nextAt !== undefined && before.runtime.nextSlot !== undefined) return before;
	const runtime: PulseRuntime = { ...before.runtime };
	const anchor = runtime.anchorAt ?? now;
	const slot = slotAfter(before.config, anchor, now);
	if (slot === undefined) return before;
	runtime.anchorAt = anchor as EpochMs;
	runtime.nextAt = slot.at as EpochMs;
	runtime.nextSlot = slot.slot;
	return { ...before, runtime };
}

/**
 * Starts a manual "Check now". Refused while Pulse is off or paused. A second request while one is waiting or running
 * is coalesced onto the existing one (never a second queued check).
 */
export function runPulseNowState(
	before: PulseState,
	input: { readonly runId: string; readonly op: string },
	now: number,
):
	| { readonly ok: true; readonly state: PulseState; readonly result: PulseNowResult }
	| { readonly ok: false; readonly problem: string; readonly state: PulseState } {
	if (!before.enabled)
		return { ok: false, problem: "projects: Pulse is off for this project: turn it on first", state: before };
	if (before.paused)
		return { ok: false, problem: "projects: Pulse is paused: resume it before checking now", state: before };
	if (before.runtime.inFlight !== undefined)
		return {
			ok: true,
			state: before,
			result: { id: before.runtime.inFlight.runId, state: "running", created: false },
		};
	if (before.runtime.pending !== undefined)
		return {
			ok: true,
			state: before,
			result: { id: before.runtime.pending.runId, state: "pending", created: false },
		};
	const runtime: PulseRuntime = {
		...before.runtime,
		pending: { runId: input.runId, op: input.op, at: now as EpochMs },
	};
	return {
		ok: true,
		state: { ...before, runtime },
		result: { id: input.runId, state: "pending", created: true },
	};
}

/**
 * Claims the single in-flight slot. For a scheduled or catch-up run the proposed slot must still be the runtime's next
 * slot and due now, and the next slot is advanced at claim time (so a crash can never replay the same slot). For a
 * manual run the pending marker must name this exact run id; the next scheduled slot is left alone.
 */
export function claimPulseState(
	before: PulseState,
	input: {
		readonly now: number;
		readonly runId: string;
		readonly trigger: PulseRunTrigger;
		readonly slot: string;
		readonly plannedAt: number;
	},
): { readonly state: PulseState; readonly claimed: boolean } {
	if (!before.enabled) return { state: before, claimed: false };
	if (before.paused) return { state: before, claimed: false };
	if (before.runtime.inFlight !== undefined) return { state: before, claimed: false };
	const { now, runId, trigger, slot, plannedAt } = input;
	const runtime: PulseRuntime = { ...before.runtime };
	if (trigger === "manual") {
		const pending = before.runtime.pending;
		if (pending === undefined || pending.runId !== runId) return { state: before, claimed: false };
		delete runtime.pending;
		runtime.inFlight = {
			runId,
			trigger: "manual",
			slot: pending.op,
			plannedAt: pending.at,
			startedAt: now as EpochMs,
			revision: runtime.revision,
		};
		return { state: { ...before, runtime }, claimed: true };
	}
	if (before.runtime.nextAt === undefined || before.runtime.nextSlot === undefined)
		return { state: before, claimed: false };
	if (before.runtime.nextAt !== plannedAt || before.runtime.nextSlot !== slot)
		return { state: before, claimed: false };
	if (now < plannedAt) return { state: before, claimed: false };
	const anchor = runtime.anchorAt ?? now;
	runtime.anchorAt = anchor as EpochMs;
	const nextSlot = slotAfter(before.config, anchor, now);
	if (nextSlot === undefined) {
		delete runtime.nextAt;
		delete runtime.nextSlot;
	} else {
		runtime.nextAt = nextSlot.at as EpochMs;
		runtime.nextSlot = nextSlot.slot;
	}
	runtime.inFlight = {
		runId,
		trigger,
		slot,
		plannedAt,
		startedAt: now as EpochMs,
		revision: runtime.revision,
	};
	return { state: { ...before, runtime }, claimed: true };
}

/** Records a finished check for the current in-flight claim. A late completion for another claim is ignored. */
export function completePulseState(
	before: PulseState,
	input: {
		readonly now: number;
		readonly runId: string;
		readonly outcome: "quiet" | "changed" | "failed";
		readonly summary: string;
		readonly changes: readonly string[];
		readonly fingerprint?: string;
		readonly counts?: PulseCounts;
	},
): { readonly state: PulseState; readonly recorded: boolean } {
	const flight = before.runtime.inFlight;
	if (flight === undefined || flight.runId !== input.runId) return { state: before, recorded: false };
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
		...before.runtime,
		lastCheckedAt: input.now as EpochMs,
		...(input.outcome !== "failed" && input.fingerprint !== undefined
			? { lastFingerprint: input.fingerprint }
			: before.runtime.lastFingerprint === undefined
				? {}
				: { lastFingerprint: before.runtime.lastFingerprint }),
		...(input.outcome !== "failed" && input.counts !== undefined
			? { lastCounts: input.counts }
			: before.runtime.lastCounts === undefined
				? {}
				: { lastCounts: before.runtime.lastCounts }),
	};
	delete runtime.inFlight;
	return { state: { ...before, runtime, history: withRun(before.history, run) }, recorded: true };
}

/** Records a failed (or lost) check for the current in-flight claim: a ledger row, the claim cleared, `lastCheckedAt` kept. */
export function failPulseState(
	before: PulseState,
	input: { readonly now: number; readonly runId: string; readonly reason: string },
): { readonly state: PulseState; readonly recorded: boolean } {
	const flight = before.runtime.inFlight;
	if (flight === undefined || flight.runId !== input.runId) return { state: before, recorded: false };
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
	const runtime: PulseRuntime = { ...before.runtime, lastCheckedAt: input.now as EpochMs };
	delete runtime.inFlight;
	return { state: { ...before, runtime, history: withRun(before.history, run) }, recorded: true };
}

/**
 * Records one missed slot without replaying it and moves to the next future slot. Ignored when the slot is no longer
 * the runtime's next one, Pulse is off or paused, or a check is in flight.
 */
export function missPulseState(
	before: PulseState,
	input: { readonly now: number; readonly runId: string; readonly slot: string; readonly plannedAt: number },
): PulseState {
	if (!before.enabled || before.paused || before.runtime.inFlight !== undefined) return before;
	if (before.runtime.nextAt !== input.plannedAt || before.runtime.nextSlot !== input.slot) return before;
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
	const runtime: PulseRuntime = { ...before.runtime };
	const anchor = runtime.anchorAt ?? input.now;
	const next = slotAfter(before.config, anchor, input.now);
	if (next === undefined) {
		delete runtime.nextAt;
		delete runtime.nextSlot;
	} else {
		runtime.nextAt = next.at as EpochMs;
		runtime.nextSlot = next.slot;
	}
	return { ...before, runtime, history: withRun(before.history, run) };
}

// ---------------------------------------------------------------------------------------------------------------
// The pass's planner: one decision per project per pass.

export type PulsePlan =
	| { readonly kind: "idle" }
	| { readonly kind: "arm" }
	| { readonly kind: "stale"; readonly runId: string }
	| { readonly kind: "missed"; readonly runId: string; readonly slot: string; readonly plannedAt: number }
	| {
			readonly kind: "run";
			readonly runId: string;
			readonly trigger: PulseRunTrigger;
			readonly slot: string;
			readonly plannedAt: number;
	  };

export type PulsePlanOptions = {
	/** The run id prefix of this project: `pulse:<project thing id>`. */
	readonly prefix: string;
	readonly leaseMs?: number;
	readonly graceMs?: number;
	readonly onTimeMs?: number;
};

/**
 * What this pass should do for a project at `now`. Never more than one action: a fresh in-flight claim blocks
 * everything else; one waiting manual check runs once; a due slot runs when within the grace window (a catch-up when
 * late) and otherwise becomes one missed row. A missed pile is never replayed.
 */
export function planPulse(state: PulseState, now: number, options: PulsePlanOptions): PulsePlan {
	const leaseMs = options.leaseMs ?? PULSE_LEASE_MS;
	const graceMs = options.graceMs ?? PULSE_GRACE_MS;
	const onTimeMs = options.onTimeMs ?? PULSE_ON_TIME_MS;
	if (!state.enabled) return { kind: "idle" };
	const flight = state.runtime.inFlight;
	if (flight !== undefined) {
		if (now - flight.startedAt < leaseMs) return { kind: "idle" };
		return { kind: "stale", runId: flight.runId };
	}
	if (state.paused) return { kind: "idle" };
	const pending = state.runtime.pending;
	if (pending !== undefined)
		return { kind: "run", runId: pending.runId, trigger: "manual", slot: pending.op, plannedAt: pending.at };
	const nextAt = state.runtime.nextAt;
	const nextSlot = state.runtime.nextSlot;
	if (nextAt === undefined || nextSlot === undefined) return { kind: "arm" };
	if (now < nextAt) return { kind: "idle" };
	const late = now - nextAt;
	if (late <= graceMs)
		return {
			kind: "run",
			runId: `${options.prefix}:${nextSlot}`,
			trigger: late > onTimeMs ? "catchup" : "scheduled",
			slot: nextSlot,
			plannedAt: nextAt,
		};
	return { kind: "missed", runId: `${options.prefix}:missed:${nextSlot}`, slot: nextSlot, plannedAt: nextAt };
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

const COUNT_ORDER: readonly (readonly [keyof PulseCounts, string])[] = [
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
