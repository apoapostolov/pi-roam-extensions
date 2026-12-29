// The plugin's thing as 0.1.1 had it, server side: 0.1.0's, and the choice in a value of its own.

import { defineFacet, obj, oneOf, opt, type Static } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { DEFAULTS, FIELDS, Settings, SOME, thisPlugin, OldKind as V1 } from "./old-0.1.0.ts";

const Handoff = oneOf("self", "ask");
const Now = obj({ ...FIELDS, handoff: Handoff });
const Some = obj({ ...SOME, handoff: opt(Handoff) });

export const OldKind = V1.evolve((e) => e.state("settings", Now).args("set", Some), { input: Some });

const Kept = thisPlugin.thingValue(OldKind, "kept", { version: 1, schema: Settings, empty: DEFAULTS });
const Choice = thisPlugin.thingValue(OldKind, "handoff", { version: 1, schema: oneOf("", "self", "ask"), empty: "" });

export default defineFacet((host) => {
	thingServer(host, OldKind, {
		values: [Kept, Choice],
		implement: ({ thing, self }) => {
			const [kept, choice] = [Kept.at(self, thing), Choice.at(self, thing)];
			return {
				settings: () =>
					self.derive([kept.value, choice.value], ([marks, chosen]) => ({ ...marks, handoff: chosen || "ask" })),
				set: async ({ handoff, ...marks }, ctx) => {
					if (handoff !== undefined) await choice.update(() => handoff, ctx);
					await kept.update((now) => ({ ...now, ...marks }) as Static<typeof Settings>, ctx);
					return null;
				},
			};
		},
		accepts: {
			1: {
				state: { settings: ({ handoff: _, ...settings }) => settings },
				methods: { set: { args: (old) => old } },
			},
		},
		making: async ({ thing, input: { handoff, ...marks } }, ctx) => {
			await Choice.start(thing, handoff ?? "ask", ctx);
			await Kept.start(thing, { ...DEFAULTS, ...marks } as Static<typeof Settings>, ctx);
		},
	});
});
