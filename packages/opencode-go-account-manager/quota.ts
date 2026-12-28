// OpenCode Go's quota: reading its usage payload, measuring a key's headroom and choosing the key the pool uses;
// a key's quota period (its renewal day to the next key's), how much of it is left and how fast the quota burns
// against it. Pure but for `fetchUsage`, which asks the usage endpoint for one key.

import type { KeyInfo, KeyUsage, WindowUse } from "./contract.ts";

/** Where OpenCode Go reports a key's quota (the same endpoint the Hermes provider-status plugin reads). */
export const USAGE_URL = "https://opencode.ai/zen/go/v1/usage";

/** A check's budget for one key, the request and its body. */
export const FETCH_TIMEOUT_MS = 15_000;

const UNTOUCHED: WindowUse = { percent: 0, status: "ok", resetsAt: 0 as WindowUse["resetsAt"] };

const WINDOW_NAMES: Record<keyof KeyUsage, readonly string[]> = {
	rolling: ["rolling", "rollingUsage", "window_5h", "5h", "hourly"],
	weekly: ["weekly", "weeklyUsage", "window_weekly", "week", "wk"],
	monthly: ["monthly", "monthlyUsage", "window_monthly", "month", "mo"],
};

function percentOf(raw: unknown): number | undefined {
	const value = typeof raw === "string" ? Number(raw) : typeof raw === "number" ? raw : Number.NaN;
	return Number.isFinite(value) && value >= 0 && value <= 100 ? value : undefined;
}

function resetsAtOf(window: Record<string, unknown>): number {
	const raw = window.resetsAt ?? window.resetAt;
	if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return Math.round(raw);
	if (typeof raw === "string") {
		const at = Date.parse(raw);
		if (Number.isFinite(at) && at > 0) return at;
	}
	return 0;
}

function windowOf(root: Record<string, unknown>, names: readonly string[]): WindowUse | undefined {
	for (const name of names) {
		const found = root[name];
		if (typeof found !== "object" || found === null) continue;
		const window = found as Record<string, unknown>;
		const percent = percentOf(window.percent ?? window.usagePercent ?? window.usage);
		if (percent === undefined) continue;
		return {
			percent,
			status: typeof window.status === "string" ? window.status : "ok",
			resetsAt: resetsAtOf(window) as WindowUse["resetsAt"],
		};
	}
	return undefined;
}

/**
 * OpenCode Go's usage answer as a key's three windows, or `null` when the payload is not one: the windows sit under
 * `usage` (also accepted: `quota`, `data` or the root), each naming its used percent. A window the answer leaves out
 * counts as untouched.
 */
export function parseUsage(payload: unknown): KeyUsage | null {
	if (typeof payload !== "object" || payload === null) return null;
	const body = payload as Record<string, unknown>;
	const under = body.usage ?? body.quota ?? body.data;
	const root = (typeof under === "object" && under !== null ? under : body) as Record<string, unknown>;
	const rolling = windowOf(root, WINDOW_NAMES.rolling);
	const weekly = windowOf(root, WINDOW_NAMES.weekly);
	const monthly = windowOf(root, WINDOW_NAMES.monthly);
	if (rolling === undefined && weekly === undefined && monthly === undefined) return null;
	return { rolling: rolling ?? UNTOUCHED, weekly: weekly ?? UNTOUCHED, monthly: monthly ?? UNTOUCHED };
}

/** A window's remaining quota: 0 when its status is not "ok" (rate-limited and the like), else 100 less its used percent. */
export function remaining(window: WindowUse): number {
	return window.status === "ok" ? Math.max(0, 100 - window.percent) : 0;
}

/** A key's headroom: the least remaining quota of its three windows (0–100), or -1 when the key's usage is unknown. */
export function headroom(key: KeyInfo): number {
	if (key.state !== "ok" || key.usage === null) return -1;
	return Math.min(remaining(key.usage.rolling), remaining(key.usage.weekly), remaining(key.usage.monthly));
}

/** Why the pool picked a key: no usable active key, or the active key neared a limit. */
export type Pick = { readonly id: string; readonly why: "first" | "near-limit" };

/** A window's remaining quota, 0 when the key's usage is unknown. */
function leftOf(key: KeyInfo, part: "rolling" | "weekly" | "monthly"): number {
	return key.usage === null ? 0 : remaining(key.usage[part]);
}

/** When key `key`'s own quota next renews (epoch ms), or `Infinity` when it has no renewal day. */
export function nextRenewalOf(key: KeyInfo, now: number): number {
	return key.renewDay >= 1 && key.renewDay <= 31 ? renewalAfter(key.renewDay, now) : Number.POSITIVE_INFINITY;
}

/**
 * The order candidate keys are chosen in, best first:
 * 1. the account whose quota renews soonest — spend the oldest account before it renews; no renewal day comes last;
 * 2. the account with the least remaining monthly quota — drain the month before it renews;
 * 3. the account with the most remaining weekly quota (tie-break);
 * 4. the account with the most remaining 5-hour quota (last tie-break, far weaker than weekly);
 * 5. a stable order by id.
 * `now` times the distance to each renewal.
 */
export function compareCandidates(a: KeyInfo, b: KeyInfo, now: number): number {
	const renewA = nextRenewalOf(a, now);
	const renewB = nextRenewalOf(b, now);
	if (renewA !== renewB) return renewA < renewB ? -1 : 1;
	const monthly = leftOf(a, "monthly") - leftOf(b, "monthly");
	if (monthly !== 0) return monthly;
	const weekly = leftOf(b, "weekly") - leftOf(a, "weekly");
	if (weekly !== 0) return weekly;
	const rolling = leftOf(b, "rolling") - leftOf(a, "rolling");
	if (rolling !== 0) return rolling;
	return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** The usable keys (headroom above `floor`) in candidate order. */
function ranked(keys: readonly KeyInfo[], floor: number, now: number): KeyInfo[] {
	return keys.filter((key) => headroom(key) > floor).sort((a, b) => compareCandidates(a, b, now));
}

/**
 * Which key the pool should switch to now, or `undefined` to keep the active key.
 *
 * The active key stays while its headroom is above `threshold`: a switch is never made just because another key
 * ranks higher, so two keys cannot trade the provider back and forth every check. A switch is due only when there
 * is no active key in the pool (or its usage is unknown), or the active key's headroom is at or below `threshold`
 * (a quota that would cancel progress). The key switched to is the first of the keys with headroom above
 * `threshold` in `compareCandidates` order. When no key is that comfortable, an active key that still has some
 * quota stays (moving among near-limit keys would only race); an active key with none gives way to the best key that
 * still has some, in the same order. A key whose usage is unknown is never chosen.
 */
export function pickKey(keys: readonly KeyInfo[], activeId: string, threshold: number, now: number): Pick | undefined {
	const active = keys.find((key) => key.id === activeId);
	if (active !== undefined && headroom(active) > threshold) return undefined;
	const activeKnown = active !== undefined && headroom(active) >= 0;
	const candidates = ranked(keys, threshold, now);
	const best = candidates[0];
	if (best !== undefined) {
		if (best.id === activeId) return undefined;
		return { id: best.id, why: activeKnown ? "near-limit" : "first" };
	}
	// No key is above the threshold: a key that still has quota keeps the pool going; switch only off an exhausted one.
	if (active !== undefined && headroom(active) > 0) return undefined;
	const usable = ranked(keys, 0, now)[0];
	if (usable === undefined || usable.id === activeId) return undefined;
	return { id: usable.id, why: activeKnown ? "near-limit" : "first" };
}

/** The key "Rotate to best" picks: the first in candidate order above `threshold`, else the first that still has quota. */
export function bestKey(keys: readonly KeyInfo[], threshold: number, now: number): string | undefined {
	return (ranked(keys, threshold, now)[0] ?? ranked(keys, 0, now)[0])?.id;
}

/**
 * The key a live manual choice holds, or `undefined` when there is none, the chosen key is no longer in the pool, or
 * its hold has passed (`now` at or past `manualUntil`).
 */
export function manualKeyOf(
	keys: readonly KeyInfo[],
	manualKey: string,
	manualUntil: number,
	now: number,
): KeyInfo | undefined {
	if (manualKey === "" || now >= manualUntil) return undefined;
	return keys.find((key) => key.id === manualKey);
}

export type UsageResult =
	| { readonly ok: true; readonly usage: KeyUsage }
	| { readonly ok: false; readonly error: string };

/** Why a fetch failed, in words safe to show (never the key or the request's headers). */
function failureOf(error: unknown): string {
	if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) return "Timed out";
	return "Unreachable";
}

/** One key's quota, asked of OpenCode Go's usage endpoint. A failure answers a short reason, never the key. */
export async function fetchUsage(key: string, fetchImpl: typeof fetch = fetch): Promise<UsageResult> {
	try {
		const response = await fetchImpl(USAGE_URL, {
			method: "GET",
			headers: {
				Authorization: `Bearer ${key}`,
				Accept: "application/json",
				"User-Agent": "pi-roam-opencode-go-account-manager/1.0.3",
			},
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
		});
		if (!response.ok) {
			return {
				ok: false,
				error:
					response.status === 401 || response.status === 403
						? "Key refused"
						: response.status === 429
							? "Rate limited"
							: `HTTP ${response.status}`,
			};
		}
		const usage = parseUsage(await response.json().catch(() => null));
		return usage === null ? { ok: false, error: "Unexpected answer" } : { ok: true, usage };
	} catch (error) {
		return { ok: false, error: failureOf(error) };
	}
}

/** Milliseconds in a day. */
const DAY_MS = 86_400_000;

/** UTC midnight of day `day` in (`year`, `month`): a day past that month's end clamps to its last day. */
function renewalDate(year: number, month: number, day: number): number {
	const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
	return Date.UTC(year, month, Math.min(day, last));
}

/** Renewal day `day`'s latest occurrence at or before `at` (epoch ms, UTC). */
export function renewalOnOrBefore(day: number, at: number): number {
	const d = new Date(at);
	const same = renewalDate(d.getUTCFullYear(), d.getUTCMonth(), day);
	return same <= at ? same : renewalDate(d.getUTCFullYear(), d.getUTCMonth() - 1, day);
}

/** Renewal day `day`'s first occurrence strictly after `at` (epoch ms, UTC). */
export function renewalAfter(day: number, at: number): number {
	const d = new Date(at);
	const same = renewalDate(d.getUTCFullYear(), d.getUTCMonth(), day);
	return same > at ? same : renewalDate(d.getUTCFullYear(), d.getUTCMonth() + 1, day);
}

/** A key's quota period: from its renewal day to the next key's renewal, or to its own next renewal when alone. */
export type KeyCycle = {
	/** When the period started (epoch ms, UTC midnight of the key's renewal day). */
	readonly start: number;
	/** When the period ends (epoch ms): the next renewal day among the pool's keys, else the key's own next renewal. */
	readonly end: number;
	readonly totalDays: number;
	/** Days left to the end of the period (0 once it passed). */
	readonly remainingDays: number;
	/** How much of the period passed, 0–1. */
	readonly elapsed: number;
	/** How much of the period is left, 0–1: the ratio bar's fill. */
	readonly remaining: number;
	/** True once the key's turn passed, until its own next renewal: nothing left to spend in this period. */
	readonly resting: boolean;
	/** The next renewal of this key's own day (its own next renewal when resting, else the period's end). */
	readonly nextRenewal: number;
	/** Days from `now` to \`nextRenewal\` (0 or more). */
	readonly daysToNext: number;
	/** Days in the key's own monthly cycle (its renewal day to its next). */
	readonly ownTotalDays: number;
	/** Days left in the key's own monthly cycle. */
	readonly ownRemainingDays: number;
	/** How much of the key's own monthly cycle is left, 0–1: the ratio bar's fill while resting. */
	readonly ownRemaining: number;
};

/**
 * Key `key`'s quota period at `now` (epoch ms), or `null` when the key has no renewal day (0). A lone key (or one
 * sharing its renewal day with every other) runs a full month, from its renewal day to its next; with keys on other
 * renewal days, its period ends at the next of those renewals after its own — the next key to renew takes over. Once
 * that end passed, the key rests until its own next renewal.
 */
export function keyCycle(key: KeyInfo, keys: readonly KeyInfo[], now: number): KeyCycle | null {
	if (!(key.renewDay >= 1 && key.renewDay <= 31)) return null;
	const start = renewalOnOrBefore(key.renewDay, now);
	const ownNext = renewalAfter(key.renewDay, now);
	let end = ownNext;
	for (const other of keys) {
		if (other.id === key.id) continue;
		if (!(other.renewDay >= 1 && other.renewDay <= 31)) continue;
		const next = renewalAfter(other.renewDay, start);
		if (next < end) end = next;
	}
	const total = end - start;
	const ownTotal = ownNext - start;
	const ownLeft = Math.min(Math.max(1 - (now - start) / ownTotal, 0), 1);
	const own = {
		ownTotalDays: ownTotal / DAY_MS,
		ownRemainingDays: Math.max(0, (ownNext - now) / DAY_MS),
		ownRemaining: ownLeft,
	};
	if (now >= end) {
		const nextRenewal = renewalAfter(key.renewDay, now);
		return {
			start,
			end,
			totalDays: total / DAY_MS,
			remainingDays: 0,
			elapsed: 1,
			remaining: 0,
			resting: true,
			nextRenewal,
			daysToNext: Math.max(0, (nextRenewal - now) / DAY_MS),
			...own,
		};
	}
	const elapsed = Math.min(Math.max((now - start) / total, 0), 1);
	return {
		start,
		end,
		totalDays: total / DAY_MS,
		remainingDays: Math.max(0, (end - now) / DAY_MS),
		elapsed,
		remaining: 1 - elapsed,
		resting: false,
		nextRenewal: end,
		daysToNext: Math.max(0, (end - now) / DAY_MS),
		...own,
	};
}

/** A pace warning's level: "" on pace, "!" watch, "!!" over pace, "!!!" far over (the Hermes usage widgets' contract). */
export type PaceLevel = "" | "!" | "!!" | "!!!";

/** How fast a period's quota burns against its elapsed time. */
export type Pace = {
	readonly level: PaceLevel;
	/** Used percent minus elapsed percent: positive is ahead of pace (over its share). */
	readonly overPp: number;
	/** Used share of the quota by the period's end at this rate (1: exactly all of it), null in the first tenth. */
	readonly projected: number | null;
	/** Remaining quota per remaining time (1: exactly on pace, < 1: burning too fast), null in the first tenth. */
	readonly remainPace: number | null;
};

/**
 * How fast `usedPct` percent of a period's quota is burning at `elapsedRatio` of it (0–1): the same thresholds as the
 * Hermes TUI usage widgets — over 5pp ahead, projected 112% or more, or headroom under 0.8x is "!", over 12pp /
 * 135% / 0.55x is "!!", over 25pp / 175% is "!!!" (and 90% used with more than a quarter of time left). In the first
 * tenth of a period the pace is judged on use alone.
 */
export function paceWarning(usedPct: number, elapsedRatio: number): Pace {
	const none: Pace = { level: "", overPp: 0, projected: null, remainPace: null };
	if (!(usedPct >= 0) || usedPct >= 99 || !Number.isFinite(elapsedRatio)) return none;
	const elapsed = Math.min(Math.max(elapsedRatio, 0), 1);
	const used = usedPct / 100;
	const overPp = (used - elapsed) * 100;
	if (elapsed < 0.1) {
		const level: PaceLevel = used >= 0.4 ? "!!!" : used >= 0.25 ? "!!" : used >= 0.15 ? "!" : "";
		return { level, overPp, projected: null, remainPace: null };
	}
	const projected = used / elapsed;
	const remainTime = Math.max(1 - elapsed, 1e-6);
	const remainPace = Math.max(1 - used, 0) / remainTime;
	let level: PaceLevel = "";
	if (overPp >= 25 || projected >= 1.75 || (used >= 0.9 && remainTime > 0.25)) level = "!!!";
	else if (overPp >= 12 || projected >= 1.35 || remainPace < 0.55) level = "!!";
	else if (overPp >= 5 || projected >= 1.12 || remainPace < 0.8) level = "!";
	return { level, overPp, projected, remainPace };
}

/**
 * A key's pace at `now`: its monthly use against the elapsed part of its period. `null` when the key has no renewal
 * day, its period is resting, or its usage is unknown.
 */
export function keyPace(key: KeyInfo, keys: readonly KeyInfo[], now: number): Pace | null {
	const cycle = keyCycle(key, keys, now);
	if (cycle === null || cycle.resting || key.state !== "ok" || key.usage === null) return null;
	return paceWarning(key.usage.monthly.percent, cycle.elapsed);
}
