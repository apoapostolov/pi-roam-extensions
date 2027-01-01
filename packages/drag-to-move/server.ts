// The plugin on the server: its one seeded configuration thing in Pi, holding whether a lossy move skips the what-if
// confirmation (off by default).

import { bool, defineFacet, obj } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { DEFAULT_SKIP_CONFIRM, DragToMoveSettingsKind } from "./contract.ts";
import { dragToMovePlugin } from "./plugin.ts";

/** The settings thing's stored values. */
export type DragToMoveSettingsValue = {
	skipConfirm: boolean;
};

/** The settings thing's stored values: the confirmation stays on until written. */
const SettingsValues = dragToMovePlugin.thingValue(DragToMoveSettingsKind, "values", {
	version: 1,
	schema: obj({ skipConfirm: bool() }),
	empty: { skipConfirm: DEFAULT_SKIP_CONFIRM },
});

export default defineFacet((host) => {
	thingServer(host, DragToMoveSettingsKind, {
		values: [SettingsValues],
		implement: ({ thing, self }) => {
			const settings = SettingsValues.at(self, thing);
			return {
				skipConfirm: () => self.derive([settings.value], ([{ skipConfirm }]) => skipConfirm),
				setSkipConfirm: async ({ skipConfirm }, ctx) => {
					let written = skipConfirm;
					await settings.update((current) => {
						current.skipConfirm = skipConfirm;
						written = current.skipConfirm;
						return current;
					}, ctx);
					return written;
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await SettingsValues.start(thing, { skipConfirm: input.skipConfirm ?? DEFAULT_SKIP_CONFIRM }, ctx);
		},
	});
});
