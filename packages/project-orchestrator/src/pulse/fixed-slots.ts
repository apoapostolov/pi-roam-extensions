// Anchored slot arithmetic adapted from badlogic/pi-roam-automation, slots.ts at
// c67028500948c8c5cafb14057df8142e53a0e43c. See AUTOMATION-LICENSE for the upstream notice.

export const PULSE_MIN_INTERVAL_MINUTES = 5;
export const PULSE_MAX_INTERVAL_MINUTES = 365 * 24 * 60;
const MINUTE_MS = 60_000;

export type FixedSchedule =
	| { readonly kind: "once"; readonly at: number }
	| { readonly kind: "interval"; readonly anchorAt: number; readonly minutes: number };

/** First slot strictly after `after`. A late check advances on the anchor's grid, not from settlement time. */
export function nextFixedSlot(schedule: FixedSchedule, after: number): number | undefined {
	if (!Number.isSafeInteger(after)) throw new RangeError("Pulse slot lookup requires a valid epoch time");
	if (schedule.kind === "once") {
		if (!Number.isSafeInteger(schedule.at)) throw new RangeError("Pulse needs a valid one-off time");
		return schedule.at > after ? schedule.at : undefined;
	}
	const { anchorAt, minutes } = schedule;
	if (
		!Number.isSafeInteger(anchorAt) ||
		!Number.isInteger(minutes) ||
		minutes < PULSE_MIN_INTERVAL_MINUTES ||
		minutes > PULSE_MAX_INTERVAL_MINUTES
	) {
		throw new RangeError("Pulse interval needs a valid anchor and a whole interval from 5 minutes to 365 days");
	}
	if (after < anchorAt) return anchorAt;
	const every = minutes * MINUTE_MS;
	const behind = Math.floor((after - anchorAt) / every);
	const next = anchorAt + (behind + 1) * every;
	if (!Number.isSafeInteger(next)) throw new RangeError("Pulse interval's next slot is outside the epoch range");
	return next;
}
