// The page reads the seeded Todo general settings thing in effect at the session's workspace: Row actions (on by
// default), Markdown off and Project Management off before any thing or before the reader may read it. Loading is
// undefined so the page waits.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { inEffectOf, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import { type TodoSettingsId, TodoSettingsKind } from "./contract.ts";

/** The fields the page reads of the general settings thing. */
export const TODO_SETTINGS_READ = ["rowActions", "markdown", "projectManagement"] as const;

/** The general settings the page uses. */
export type TodoSettings = {
	readonly rowActions: boolean;
	readonly markdown: boolean;
	readonly projectManagement: boolean;
};

/** What applies when no settings thing is in effect or readable. */
export const TODO_SETTINGS_DEFAULTS: TodoSettings = {
	rowActions: true,
	markdown: false,
	projectManagement: false,
};

/** The Todo general settings in effect at `workspace`, the defaults where none is, `undefined` while reading. */
export function useTodoSettings(workspace: WorkspaceId): TodoSettings | undefined {
	const listed = useThings(workspace, { kind: TodoSettingsKind });
	const row = listed.kind === "ready" ? inEffectOf(listed.rows, TodoSettingsKind.name) : undefined;
	const thing = row === undefined ? undefined : (row.thing as TodoSettingsId);
	const hold = useThing(TodoSettingsKind, workspace, thing, TODO_SETTINGS_READ);
	if (listed.kind === "loading") return undefined;
	if (listed.kind !== "ready" || thing === undefined) return TODO_SETTINGS_DEFAULTS;
	if (hold.kind === "loading") return undefined;
	if (hold.kind !== "ready") return TODO_SETTINGS_DEFAULTS;
	return {
		rowActions: hold.held.data.rowActions !== false,
		markdown: hold.held.data.markdown === true,
		projectManagement: hold.held.data.projectManagement === true,
	};
}
