// The plugin on the server: its one seeded configuration thing in Pi, holding whether archived sessions are cleaned
// up automatically and the age after which they are deleted.

import { bool, defineFacet, obj } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { CaretakerSettingsKind, CleanupDays, DEFAULT_CLEANUP_DAYS } from "./contract.ts";
import { caretakerPlugin } from "./plugin.ts";

/** The settings thing's stored values: automatic cleanup off and the 30-day age until written. */
const SettingsValues = caretakerPlugin.thingValue(CaretakerSettingsKind, "values", {
	version: 1,
	schema: obj({ enabled: bool(), days: CleanupDays }),
	empty: { enabled: false, days: DEFAULT_CLEANUP_DAYS },
});

export default defineFacet((host) => {
	thingServer(host, CaretakerSettingsKind, {
		values: [SettingsValues],
		implement: ({ thing, self }) => {
			const settings = SettingsValues.at(self, thing);
			return {
				enabled: () => self.derive([settings.value], ([{ enabled }]) => enabled),
				days: () => self.derive([settings.value], ([{ days }]) => days),
				setEnabled: async ({ enabled }, ctx) => {
					let written = enabled;
					await settings.update((current) => {
						current.enabled = enabled;
						written = current.enabled;
						return current;
					}, ctx);
					return written;
				},
				setDays: async ({ days }, ctx) => {
					let written = days;
					await settings.update((current) => {
						current.days = days;
						written = current.days;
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
					enabled: input.enabled ?? false,
					days: input.days ?? DEFAULT_CLEANUP_DAYS,
				},
				ctx,
			);
		},
	});
});
