// The page reads the seeded Routines settings thing in effect at a place: how many hours of runs the line under each
// routine lists (48 by default). Loading is undefined so the list waits.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { inEffectOf, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import { DEFAULT_RUNS_HOURS, type RoutinesSettingsId, RoutinesSettingsKind } from "./contract.ts";

/** The fields the page reads of the settings thing. */
export const ROUTINES_SETTINGS_READ = ["runsHours"] as const;

/** The hours of runs listed under each routine in effect at `workspace`, the default where none is, undefined while reading. */
export function useRoutinesSettings(workspace: WorkspaceId): number | undefined {
	const listed = useThings(workspace, { kind: RoutinesSettingsKind });
	const row = listed.kind === "ready" ? inEffectOf(listed.rows, RoutinesSettingsKind.name) : undefined;
	const thing = row === undefined ? undefined : (row.thing as RoutinesSettingsId);
	const hold = useThing(RoutinesSettingsKind, workspace, thing, ROUTINES_SETTINGS_READ);
	if (listed.kind === "loading") return undefined;
	if (listed.kind !== "ready" || thing === undefined) return DEFAULT_RUNS_HOURS;
	if (hold.kind === "loading") return undefined;
	if (hold.kind !== "ready") return DEFAULT_RUNS_HOURS;
	return hold.held.data.runsHours ?? DEFAULT_RUNS_HOURS;
}
