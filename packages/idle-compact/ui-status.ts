// What the context popover's idle-compact section says, from the conversation's stored status: one compact status
// kind and the saved dollars, no raw ledger fields. Pure, so the tests pin every state word without a browser.

import { AUTO_COMPACT_PERCENT_MAX, AUTO_COMPACT_PERCENT_MIN, type IdleCompactState } from "./contract.ts";

/** One status the panel shows. */
export type IdleStatusView =
	| { readonly kind: "compacting" }
	| { readonly kind: "armed"; readonly minutes: number }
	| { readonly kind: "below-gate" }
	| { readonly kind: "cache-cold" }
	| { readonly kind: "waiting" }
	| { readonly kind: "nothing" }
	| { readonly kind: "failed" }
	| { readonly kind: "aborted" }
	| { readonly kind: "disabled" }
	| { readonly kind: "subagent" }
	| { readonly kind: "unavailable" }
	| { readonly kind: "not-armed" };

/** How long until a deadline, rounded to whole minutes, at least one. */
export function minutesUntil(deadline: number, now: number): number {
	return Math.max(1, Math.round(Math.max(0, deadline - now) / 60_000));
}

/**
 * The panel's status: compacting while a compaction runs or this plugin waits for one; armed with the minutes until
 * the timer fires; otherwise the last timer's reason, or not armed before the first timer.
 */
export function idleStatusView(
	info: IdleCompactState | undefined,
	now: number,
	liveCompacting: boolean,
): IdleStatusView | undefined {
	if (info === undefined) return undefined;
	if (liveCompacting || info.pendingTaskId > 0) return { kind: "compacting" };
	if (info.timerTaskId > 0) {
		return info.deadline > now ? { kind: "armed", minutes: minutesUntil(info.deadline, now) } : { kind: "waiting" };
	}
	switch (info.lastSkipReason) {
		case "below-gate":
			return { kind: "below-gate" };
		case "cache-cold":
			return { kind: "cache-cold" };
		case "busy":
		case "superseded":
			return { kind: "waiting" };
		case "nothing-to-compact":
			return { kind: "nothing" };
		case "compaction-failed":
			return { kind: "failed" };
		case "compaction-aborted":
			return { kind: "aborted" };
		case "disabled":
			return { kind: "disabled" };
		case "not-top-level":
			return { kind: "subagent" };
		case "no-window":
			return { kind: "unavailable" };
		default:
			return { kind: "not-armed" };
	}
}

/** A dollar amount with its sign: `+$0.42`, `-$0.01`, `+$0.0035` for amounts below a cent. */
export function formatUsd(usd: number): string {
	const sign = usd < 0 ? "-" : "+";
	const abs = Math.abs(usd);
	return `${sign}$${abs >= 0.01 || abs === 0 ? abs.toFixed(2) : abs.toFixed(4)}`;
}

/** The saved amount shown as a row once at least one compaction happened, else undefined (no row). */
export function savedUsdText(info: IdleCompactState | undefined): string | undefined {
	return info !== undefined && info.compactions > 0 ? formatUsd(info.savedUsd) : undefined;
}

/** A typed percentage (an optional trailing % allowed) as an allowed whole percent, or undefined when invalid. */
export function parseAutoCompactPercent(raw: string): number | undefined {
	const trimmed = raw.trim().replace(/%$/, "").trim();
	if (!/^\d+$/.test(trimmed)) return undefined;
	const value = Number(trimmed);
	return Number.isSafeInteger(value) && value >= AUTO_COMPACT_PERCENT_MIN && value <= AUTO_COMPACT_PERCENT_MAX
		? value
		: undefined;
}
