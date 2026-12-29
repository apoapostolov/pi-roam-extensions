// The page reads the seeded Caretaker settings thing in effect at Pi: whether archived sessions are cleaned up
// automatically (off until switched on) and the age they are deleted after (30 days until another is picked). Still
// reading, or no thing in effect (or none the reader may read), answers `undefined`, so nothing runs on defaults.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { inEffectOf, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import { type CaretakerSettingsId, CaretakerSettingsKind, type CleanupDays } from "./contract.ts";

/** The fields the page reads of the settings thing. */
export const CARETAKER_SETTINGS_READ = ["enabled", "days"] as const;

/** The automatic cleanup settings the page uses. */
export type CaretakerSettings = {
	readonly enabled: boolean;
	readonly days: CleanupDays;
};

/** The Caretaker settings in effect at `workspace` (Pi's id), or `undefined` while reading or when none is. */
export function useCaretakerSettings(workspace: WorkspaceId): CaretakerSettings | undefined {
	const listed = useThings(workspace, { kind: CaretakerSettingsKind });
	const row = listed.kind === "ready" ? inEffectOf(listed.rows, CaretakerSettingsKind.name) : undefined;
	const thing = row === undefined ? undefined : (row.thing as CaretakerSettingsId);
	const hold = useThing(CaretakerSettingsKind, workspace, thing, CARETAKER_SETTINGS_READ);
	if (listed.kind === "loading" || thing === undefined) return undefined;
	if (hold.kind !== "ready") return undefined;
	const { enabled, days } = hold.held.data;
	if (enabled === undefined || days === undefined) return undefined;
	return { enabled: enabled === true, days };
}
