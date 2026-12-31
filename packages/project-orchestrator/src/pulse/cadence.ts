const SILENT_TO_RELAX = 3;
const MAX_GRID_STEPS = 3;
const MAX_EXTRA_DELAY_MS = 30 * 60_000;

/** A base slot. The calendar gives each contiguous eligible window, local day and offset its own identity. */
export type BaseSlot = { readonly at: number; readonly window: string };

/** Called for committed scheduled checks only. Manual, paused and stale runs do not build a quiet streak. */
export function planAfterScheduledCheck({
	mode,
	due,
	settledAt,
	silentStreak,
	outcome,
	next,
}: {
	readonly mode: "standard" | "smart";
	readonly due: number;
	readonly settledAt: number;
	readonly silentStreak: number;
	readonly outcome: "active" | "silent" | "failed" | "needs-input" | "missed";
	readonly next: (after: number) => BaseSlot | undefined;
}): { readonly nextAt: number | undefined; readonly silentStreak: number } {
	const first = next(due);
	if (first === undefined) return { nextAt: undefined, silentStreak: 0 };
	if (first.at <= settledAt) return { nextAt: next(settledAt)?.at, silentStreak: 0 };
	if (mode === "standard" || outcome !== "silent") return { nextAt: first.at, silentStreak: 0 };

	const streak = Math.min(silentStreak + 1, SILENT_TO_RELAX);
	if (streak < SILENT_TO_RELAX) return { nextAt: first.at, silentStreak: streak };

	const latest = Math.min(due + MAX_GRID_STEPS * (first.at - due), first.at + MAX_EXTRA_DELAY_MS);
	let chosen = first;
	for (let step = 1; step < MAX_GRID_STEPS; step++) {
		const slot = next(chosen.at);
		if (slot === undefined || slot.at > latest || slot.window !== first.window) break;
		chosen = slot;
	}
	return { nextAt: chosen.at, silentStreak: streak };
}
