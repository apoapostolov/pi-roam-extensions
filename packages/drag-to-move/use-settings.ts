// The page reads the seeded Drag to Move settings thing in effect at Pi: whether a drop that leaves something behind
// skips its what-if confirmation (off until switched on). Still reading, or no thing in effect (or none the reader
// may read), answers undefined, so the confirmation stays on.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { inEffectOf, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import { DEFAULT_SKIP_CONFIRM, type DragToMoveSettingsId, DragToMoveSettingsKind } from "./contract.ts";

/** The fields the page reads of the settings thing. */
export const DRAG_TO_MOVE_SETTINGS_READ = ["skipConfirm"] as const;

/** The settings the page uses. */
export type DragToMoveSettings = {
	readonly skipConfirm: boolean;
};

/** The Drag to Move settings in effect at workspace (Pi's id), or undefined while reading or when none is. */
export function useDragToMoveSettings(workspace: WorkspaceId): DragToMoveSettings | undefined {
	const listed = useThings(workspace, { kind: DragToMoveSettingsKind });
	const row = listed.kind === "ready" ? inEffectOf(listed.rows, DragToMoveSettingsKind.name) : undefined;
	const thing = row === undefined ? undefined : (row.thing as DragToMoveSettingsId);
	const hold = useThing(DragToMoveSettingsKind, workspace, thing, DRAG_TO_MOVE_SETTINGS_READ);
	if (listed.kind === "loading" || thing === undefined) return undefined;
	if (hold.kind !== "ready") return undefined;
	const skipConfirm = hold.held.data.skipConfirm;
	if (skipConfirm === undefined) return undefined;
	return { skipConfirm: skipConfirm === true };
}

/** Whether to skip the confirmation: the setting when readable, else its off default. */
export function skipsConfirm(settings: DragToMoveSettings | undefined): boolean {
	return settings?.skipConfirm ?? DEFAULT_SKIP_CONFIRM;
}
