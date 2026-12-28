// Which of a routine's recent runs the line under its row lists: those within the configured window of hours. The
// stored list is already newest first (and holds the last ten runs), so the filter keeps that order.

import type { Run } from "./contract.ts";

const HOUR_MS = 3_600_000;

/** The runs of `recent` from the last `hours` hours at time `now`, newest first. */
export function runsInWindow(recent: readonly Run[], hours: number, now: number): Run[] {
	return recent.filter((run) => now - run.at <= hours * HOUR_MS);
}
