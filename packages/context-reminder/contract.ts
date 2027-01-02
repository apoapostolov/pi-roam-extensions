// The plugin's one thing: whether agents here and below are reminded, and at which marks. The nearest one holds.

import {
	admin,
	bool,
	editor,
	type IdOf,
	int,
	method,
	obj,
	oneOf,
	opt,
	type Static,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { thisPlugin } from "./plugin.ts";
import { RULES } from "./rules.ts";

export { messages } from "./messages.ts";

/** A mark or a step, in tokens. */
const First = int({ min: 10_000, max: 2_000_000 });
const Step = int({ min: 5_000, max: 1_000_000 });

/** What a reminded agent does once its memory is written: hands off by itself, or asks the person first. */
const Handoff = oneOf("self", "ask");
export type HandoffChoice = Static<typeof Handoff>;

const FIELDS = { on: bool(), largeFirst: First, largeStep: Step, smallFirst: First, smallStep: Step };
const SOME = {
	on: opt(FIELDS.on),
	largeFirst: opt(First),
	largeStep: opt(Step),
	smallFirst: opt(First),
	smallStep: opt(Step),
};

/** The switch and the marks: all that 0.1.0 had, and what the server keeps as one value. */
export const Marks = obj(FIELDS);
export type Marks = Static<typeof Marks>;
const SomeSettingsV1 = obj(SOME);

/** The switch, the choice and the two rules, each field of its own: two people changing two of them both hold. */
export const Settings = obj({ ...FIELDS, handoff: Handoff });
export type Settings = Static<typeof Settings>;

export const SomeSettings = obj({ ...SOME, handoff: opt(Handoff) });
export type SomeSettings = Static<typeof SomeSettings>;

export const MARKS: Marks = {
	on: true,
	largeFirst: RULES.large.first,
	largeStep: RULES.large.step,
	smallFirst: RULES.small.first,
	smallStep: RULES.small.step,
};

/** What a new one starts with: a permission in the owner's name begins as not given. */
export const DEFAULTS: Settings = { ...MARKS, handoff: "ask" };

const ReminderKindV1 = thisPlugin.thing("reminder", {
	version: 1,
	// It changes what agents are told: people at Editor, agents only at Admin.
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: { settings: Marks },
	methods: {
		/** Sets the fields given; the others stay. */
		set: method(SomeSettingsV1),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["settings"], atLeast: viewer },
		edit: { label: messages.message("tickEdit"), gives: ["read", "set"], atLeast: { people: editor, agents: admin } },
	},
	input: SomeSettingsV1,
	seed: { name: "Context Reminder", input: {} },
});

/** Version 2 (0.1.1): `handoff`. */
export const ReminderKind = ReminderKindV1.evolve((e) => e.state("settings", Settings).args("set", SomeSettings), {
	input: SomeSettings,
});
export type ReminderId = IdOf<typeof ReminderKind>;
