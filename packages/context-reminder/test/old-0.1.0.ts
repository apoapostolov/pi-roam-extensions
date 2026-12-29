// The plugin's thing as 0.1.0 had it, server side: what `upgrade.test.ts` updates from.

import {
	admin,
	bool,
	defineFacet,
	editor,
	int,
	method,
	obj,
	opt,
	plugin,
	type Static,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";

export const thisPlugin = plugin("apo.context-reminder");
const messages = thisPlugin.messages({ en: { read: "Read", edit: "Edit" } });
const First = int({ min: 10_000, max: 2_000_000 });
const Step = int({ min: 5_000, max: 1_000_000 });
export const FIELDS = { on: bool(), largeFirst: First, largeStep: Step, smallFirst: First, smallStep: Step };
export const Settings = obj(FIELDS);
export const SOME = {
	on: opt(bool()),
	largeFirst: opt(First),
	largeStep: opt(Step),
	smallFirst: opt(First),
	smallStep: opt(Step),
};
const SomeSettings = obj(SOME);
export const DEFAULTS: Static<typeof Settings> = {
	on: true,
	largeFirst: 250_000,
	largeStep: 50_000,
	smallFirst: 190_000,
	smallStep: 15_000,
};

export const OldKind = thisPlugin.thing("reminder", {
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: { settings: Settings },
	methods: { set: method(SomeSettings) },
	ticks: {
		read: { label: messages.message("read"), gives: ["settings"], atLeast: viewer },
		edit: { label: messages.message("edit"), gives: ["read", "set"], atLeast: { people: editor, agents: admin } },
	},
	input: SomeSettings,
	seed: { name: "Old Reminder", input: {} },
});

const Kept = thisPlugin.thingValue(OldKind, "kept", { version: 1, schema: Settings, empty: DEFAULTS });
const changed = (settings: Static<typeof Settings>, change: Static<typeof SomeSettings>) =>
	({ ...settings, ...change }) as Static<typeof Settings>;

export default defineFacet((host) => {
	thingServer(host, OldKind, {
		values: [Kept],
		implement: ({ thing, self }) => {
			const kept = Kept.at(self, thing);
			return {
				settings: () => self.derive([kept.value], ([settings]) => settings),
				set: async (change, ctx) => {
					await kept.update((settings) => changed(settings, change), ctx);
					return null;
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await Kept.start(thing, changed(DEFAULTS, input), ctx);
		},
	});
});
