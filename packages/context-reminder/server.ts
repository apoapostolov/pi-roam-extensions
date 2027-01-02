// Keeps each reminder's switch, marks and choice about the handoff. The choice is a permission in the owner's name, so
// only an owner of this Pi gives or takes it: an Editor and an agent, an Admin too, are refused.

import {
	type Caller,
	type CallerKey,
	type Ctx,
	callerKeyOf,
	defineFacet,
	forbidden,
	oneOf,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { callerKey, OneThing, OwnerAccess, thingServer } from "@earendil-works/pi-roam/v1/server";
import { DEFAULTS, MARKS, Marks, ReminderKind, type SomeSettings } from "./contract.ts";
import { messages } from "./messages.ts";
import { thisPlugin } from "./plugin.ts";

// At version 1 for good, as 0.1.0 wrote it: a later version must be able to go back to an earlier one, and Pi refuses a
// value stored at a newer version than the code's. What is new gets a value of its own.
const Kept = thisPlugin.thingValue(ReminderKind, "kept", { version: 1, schema: Marks, empty: MARKS });

/** The choice, beside the marks; "": never made, as in a reminder from 0.1.0. */
const Choice = thisPlugin.thingValue(ReminderKind, "handoff", {
	version: 1,
	schema: oneOf("", "self", "ask"),
	empty: "",
});

/** `marks` with the fields given: one left out, or `undefined`, stays. */
const changed = (marks: Marks, change: SomeSettings): Marks => ({
	on: change.on ?? marks.on,
	largeFirst: change.largeFirst ?? marks.largeFirst,
	largeStep: change.largeStep ?? marks.largeStep,
	smallFirst: change.smallFirst ?? marks.smallFirst,
	smallStep: change.smallStep ?? marks.smallStep,
});

const isOwner = async (key: CallerKey, ctx: Ctx<PiRoamPrincipal>): Promise<boolean> =>
	(await ctx.get(OwnerAccess, { callerKey: key })).owner.value;

/** Whether `caller` is an owner of this Pi now; an agent never is. */
const ownerCalls = async (caller: Caller, ctx: Ctx<PiRoamPrincipal>): Promise<boolean> =>
	caller.kind === "person" && (await isOwner(callerKeyOf(caller), ctx));

const ownersAlone = () =>
	forbidden("context-reminder: only an owner of this Pi chooses whether agents hand off by themselves", {
		message: messages.message("ownerOnly"),
	});

export default defineFacet((host) => {
	thingServer(host, ReminderKind, {
		values: [Kept, Choice],
		implement: ({ thing, caller, self }) => {
			const kept = Kept.at(self, thing);
			const choice = Choice.at(self, thing);
			const { thing: own } = self.get(OneThing, { kind: ReminderKind.name });
			return {
				// Never chosen, so from 0.1.0: the plugin's own one hands off, as its owner had asked. Who made a nearer one Pi
				// doesn't tell, and it may be an Editor or an agent: it permits nothing until an owner chooses.
				settings: () =>
					self.derive([kept.value, choice.value, own], ([marks, chosen, one]) => ({
						...marks,
						handoff: chosen !== "" ? chosen : one === thing ? "self" : "ask",
					})),
				set: async (change, ctx) => {
					if (change.handoff !== undefined && !(await ownerCalls(caller, ctx))) throw ownersAlone();
					const { handoff, ...marks } = change;
					if (handoff !== undefined) await choice.update(() => handoff, ctx);
					if (Object.values(marks).some((each) => each !== undefined))
						await kept.update((now) => changed(now, marks), ctx);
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
		making: async ({ thing, input, by }, ctx) => {
			if (input.handoff !== undefined) {
				const owner =
					by.kind === "person" && (await isOwner(callerKey({ kind: "person", person: by.person, name: "" }), ctx));
				if (!owner) throw ownersAlone();
			}
			await Choice.start(thing, input.handoff ?? DEFAULTS.handoff, ctx);
			await Kept.start(thing, changed(MARKS, input), ctx);
		},
	});
});
