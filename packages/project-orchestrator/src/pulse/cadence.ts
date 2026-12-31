export const PULSE_QUIET_STREAK_MAX = 8;
const LOOKAHEAD_SLOTS = 8;
const MAX_ADDED_BASE_INTERVALS = 3;
const DEFAULT_MAX_ADDED_WAIT_MS = 2 * 60 * 60_000;

/** The calendar uses a distinct window for each uninterrupted eligible period and on offset changes. */
export type BaseSlot = { readonly at: number; readonly window: string };
/** The first skipped base slot and the settlement cutoff, not a list of individual slots. */
export type CatchUp = { readonly from: number; readonly through: number };

/** Called for committed scheduled checks only. Manual, paused and stale runs do not build a quiet streak. */
export function planAfterScheduledCheck({
	mode,
	due,
	settledAt,
	silentStreak,
	outcome,
	next,
	maxAddedWaitMs = DEFAULT_MAX_ADDED_WAIT_MS,
}: {
	readonly mode: "standard" | "smart";
	readonly due: number;
	readonly settledAt: number;
	readonly silentStreak: number;
	readonly outcome: "active" | "silent" | "failed" | "needs-input" | "missed";
	readonly next: (after: number) => BaseSlot | undefined;
	readonly maxAddedWaitMs?: number;
}): { readonly nextAt: number | undefined; readonly silentStreak: number; readonly catchUp?: CatchUp } {
	const first = futureSlot(next, due);
	if (first === undefined) return { nextAt: undefined, silentStreak: 0 };
	if (first.at <= settledAt) {
		return {
			nextAt: futureSlot(next, settledAt)?.at,
			silentStreak: 0,
			catchUp: { from: first.at, through: settledAt },
		};
	}
	if (mode === "standard" || outcome !== "silent") return { nextAt: first.at, silentStreak: 0 };
	if (!Number.isSafeInteger(maxAddedWaitMs) || maxAddedWaitMs < 0) {
		throw new RangeError("Pulse Smart requires a nonnegative maximum added wait");
	}

	const streak = Math.min(silentStreak + 1, PULSE_QUIET_STREAK_MAX);
	if (maxAddedWaitMs === 0) return { nextAt: first.at, silentStreak: streak };

	const following: number[] = [];
	const gaps: number[] = [];
	let cursor = first.at;
	for (let step = 1; step < LOOKAHEAD_SLOTS; step++) {
		const slot = futureSlot(next, cursor);
		if (slot === undefined || slot.window !== first.window) break;
		following.push(slot.at);
		gaps.push(slot.at - cursor);
		cursor = slot.at;
	}
	if (following.length === 0) return { nextAt: first.at, silentStreak: streak };

	// A long closure (such as a weekend) is not evidence that the underlying cadence is slow.
	gaps.sort((a, b) => a - b);
	const firstGap = first.at - due;
	const typicalGap = Math.min(firstGap, gaps[Math.floor((gaps.length - 1) / 2)] ?? firstGap);
	const extraBudget = Math.min(typicalGap * MAX_ADDED_BASE_INTERVALS, maxAddedWaitMs);
	const progress = streak / PULSE_QUIET_STREAK_MAX;
	const latest = first.at + Math.floor(extraBudget * (1 - (1 - progress) ** 2));
	return { nextAt: following.findLast((at) => at <= latest) ?? first.at, silentStreak: streak };
}

function futureSlot(next: (after: number) => BaseSlot | undefined, after: number): BaseSlot | undefined {
	const slot = next(after);
	if (slot !== undefined && (!Number.isSafeInteger(slot.at) || slot.at <= after)) {
		throw new RangeError("Pulse calendar returned a slot that does not advance");
	}
	return slot;
}
