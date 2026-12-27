// The cards' settings as the page reads them: the thing of the ask & next steps tools kind in effect at the card's
// workspace, its five settings fields. Nothing in effect (or none the reader may read): the defaults. Still reading:
// `undefined`, so a card waits for the real settings instead of starting from defaults it would have to undo.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { inEffectOf, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import {
	ASK_NEXT_SETTINGS_DEFAULTS,
	ASK_NEXT_SETTINGS_READ,
	type AskNextSettings,
	type AskNextToolsId,
	AskNextToolsKind,
} from "./contract.ts";

/** The settings in effect at `workspace`, the defaults where none is in effect, `undefined` while still reading. */
export function useAskNextSettings(workspace: WorkspaceId): AskNextSettings | undefined {
	const listed = useThings(workspace, { kind: AskNextToolsKind });
	const row = listed.kind === "ready" ? inEffectOf(listed.rows, AskNextToolsKind.name) : undefined;
	const thing = row === undefined ? undefined : (row.thing as AskNextToolsId);
	const hold = useThing(AskNextToolsKind, workspace, thing, ASK_NEXT_SETTINGS_READ);
	if (listed.kind === "loading") return undefined;
	if (listed.kind !== "ready" || thing === undefined) return ASK_NEXT_SETTINGS_DEFAULTS;
	if (hold.kind === "loading") return undefined;
	if (hold.kind !== "ready") return ASK_NEXT_SETTINGS_DEFAULTS;
	return defaulted(hold.held.data);
}

/** `data` with the defaults filling any field it lacks. */
function defaulted(data: Partial<AskNextSettings> | undefined): AskNextSettings {
	return {
		recommended: data?.recommended ?? ASK_NEXT_SETTINGS_DEFAULTS.recommended,
		risky: data?.risky ?? ASK_NEXT_SETTINGS_DEFAULTS.risky,
		askOther: data?.askOther ?? ASK_NEXT_SETTINGS_DEFAULTS.askOther,
		askComments: data?.askComments ?? ASK_NEXT_SETTINGS_DEFAULTS.askComments,
		askRephrase: data?.askRephrase ?? ASK_NEXT_SETTINGS_DEFAULTS.askRephrase,
		proceed: data?.proceed ?? ASK_NEXT_SETTINGS_DEFAULTS.proceed,
	};
}
