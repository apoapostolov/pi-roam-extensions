// The session's effective idle-compact settings, read from the nearest settings thing the agents hold (the seeded
// one in Pi, or one overriding it nearer). Defaults apply when no settings thing is held or its Use is gone.

import { withTicks } from "@earendil-works/pi-roam/v1";
import type { HeldThing, Holding } from "@earendil-works/pi-roam/v1/worker/harness";
import { DEFAULT_AUTO_COMPACT_PERCENT, IdleSettingsKind } from "./contract.ts";

/** The settings that drive automatic idle compaction. */
export type IdleCompactSettings = {
	readonly enabled: boolean;
	/** The percentage of the model's context window at which idle compaction runs. */
	readonly autoCompactPercent: number;
};

/** What applies before any settings thing is held. */
export const DEFAULT_IDLE_SETTINGS: IdleCompactSettings = {
	enabled: true,
	autoCompactPercent: DEFAULT_AUTO_COMPACT_PERCENT,
};

/** The nearest idle-compact settings thing of `holding`, else the defaults. */
export function idleSettingsFrom(holding: Holding | undefined): IdleCompactSettings {
	const nearest = holding?.things.get(IdleSettingsKind.name)?.at(-1) as HeldThing<typeof IdleSettingsKind> | undefined;
	if (nearest === undefined) return DEFAULT_IDLE_SETTINGS;
	const state = nearest.ref.state.value.kind;
	const use = state === "live" || state === "loading" ? withTicks(nearest.ref, "use") : undefined;
	if (use === undefined) return DEFAULT_IDLE_SETTINGS;
	return {
		enabled: use.enabled.value,
		autoCompactPercent: use.autoCompactPercent.value,
	};
}
