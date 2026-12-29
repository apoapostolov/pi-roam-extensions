// The page reads the seeded Caretaker settings thing in effect at Pi: whether archived sessions are cleaned up
// automatically (off until switched on), the age they are deleted after (30 days until another is picked) and which
// roles Enter and Option/Alt+Enter play in a composer (Pi Roam's own until swapped). Still reading, or no thing in
// effect (or none the reader may read), answers `undefined`, so nothing runs on defaults.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { inEffectOf, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import {
	type CaretakerSettingsId,
	CaretakerSettingsKind,
	type CleanupDays,
	DEFAULT_SEND_KEYS,
	type SendKeys,
} from "./contract.ts";

/** The fields the page reads of the settings thing. */
export const CARETAKER_SETTINGS_READ = ["enabled", "days", "sendKeys"] as const;

/** The settings the page uses. */
export type CaretakerSettings = {
	readonly enabled: boolean;
	readonly days: CleanupDays;
	readonly sendKeys: SendKeys;
};

/** The Caretaker settings in effect at `workspace` (Pi's id), or `undefined` while reading or when none is. */
export function useCaretakerSettings(workspace: WorkspaceId): CaretakerSettings | undefined {
	const listed = useThings(workspace, { kind: CaretakerSettingsKind });
	const row = listed.kind === "ready" ? inEffectOf(listed.rows, CaretakerSettingsKind.name) : undefined;
	const thing = row === undefined ? undefined : (row.thing as CaretakerSettingsId);
	const hold = useThing(CaretakerSettingsKind, workspace, thing, CARETAKER_SETTINGS_READ);
	if (listed.kind === "loading" || thing === undefined) return undefined;
	if (hold.kind !== "ready") return undefined;
	const { enabled, days, sendKeys } = hold.held.data;
	if (enabled === undefined || days === undefined) return undefined;
	return {
		enabled: enabled === true,
		days,
		sendKeys: sendKeys === "swapped" ? "swapped" : DEFAULT_SEND_KEYS,
	};
}
