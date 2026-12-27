// The plugin on the server: its one seeded configuration thing, storing whether idle compaction is automatic and the
// percentage of the model's context window at which it runs.

import { bool, defineFacet, obj } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { AutoCompactPercent, DEFAULT_AUTO_COMPACT_PERCENT, IdleSettingsKind } from "./contract.ts";
import { idleCompactPlugin } from "./plugin.ts";

/** The settings thing's stored values: automatic compaction on and the default threshold until written. */
const SettingsValues = idleCompactPlugin.thingValue(IdleSettingsKind, "values", {
	version: 1,
	schema: obj({ enabled: bool(), autoCompactPercent: AutoCompactPercent }),
	empty: { enabled: true, autoCompactPercent: DEFAULT_AUTO_COMPACT_PERCENT },
});

export default defineFacet((host) => {
	thingServer(host, IdleSettingsKind, {
		values: [SettingsValues],
		implement: ({ thing, self }) => {
			const settings = SettingsValues.at(self, thing);
			return {
				enabled: () => self.derive([settings.value], ([{ enabled }]) => enabled),
				autoCompactPercent: () => self.derive([settings.value], ([{ autoCompactPercent }]) => autoCompactPercent),
				setEnabled: async ({ enabled }, ctx) => {
					let written = enabled;
					await settings.update((current) => {
						current.enabled = enabled;
						written = current.enabled;
						return current;
					}, ctx);
					return written;
				},
				setAutoCompactPercent: async ({ percent }, ctx) => {
					let written = percent;
					await settings.update((current) => {
						current.autoCompactPercent = percent;
						written = current.autoCompactPercent;
						return current;
					}, ctx);
					return written;
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await SettingsValues.start(
				thing,
				{
					enabled: input.enabled ?? true,
					autoCompactPercent: input.autoCompactPercent ?? DEFAULT_AUTO_COMPACT_PERCENT,
				},
				ctx,
			);
		},
	});
});
