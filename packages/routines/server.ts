import { allow, constant, defineFacet, deny, obj, type SessionId } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { admitOwner, serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import {
	DEFAULT_RUNS_HOURS,
	OwnRoutines,
	type Routine,
	RoutinesKind,
	RoutinesPage,
	type RoutinesSettingsId,
	RoutinesSettingsKind,
	RoutinesUnread,
	type Run,
	RunsHours,
	Suggestion,
	SWITCHES,
} from "./contract.ts";
import { routinesPlugin } from "./plugin.ts";
import { RoutineStore, serveStore } from "./server/store.ts";
import { followSuggestions } from "./server/suggestions.ts";

const Switches = routinesPlugin.thingValue(RoutinesKind, "switches", switchesValue(SWITCHES));

/** The settings thing's stored values: 48 hours of runs under each routine until written. */
const SettingsValues = routinesPlugin.thingValue(RoutinesSettingsKind, "values", {
	version: 1,
	schema: obj({ runsHours: RunsHours }),
	empty: { runsHours: DEFAULT_RUNS_HOURS },
});

type Draft = Omit<Routine, "id" | "session" | "state" | "why" | "paused" | "nextAt" | "runs" | "quiet" | "recent"> & {
	said?: Run | undefined;
};

function made(session: SessionId, { said, ...draft }: Draft, why: string): Routine {
	const state = why ? "suggested" : "on";
	return {
		...draft,
		id: "",
		session,
		state,
		why,
		paused: state !== "on",
		// The store works it out.
		nextAt: 0 as Routine["nextAt"],
		runs: 0,
		quiet: 0,
		recent: said ? [said] : [],
	};
}

export default defineFacet((host, self) => {
	serveToolSwitches(host, RoutinesKind, SWITCHES, Switches);
	thingServer(host, RoutinesSettingsKind, {
		values: [SettingsValues],
		implement: ({ thing, self }) => {
			const settings = SettingsValues.at(self, thing as RoutinesSettingsId);
			return {
				runsHours: () => self.derive([settings.value], ([{ runsHours }]) => runsHours),
				setRunsHours: async ({ hours }, ctx) => {
					let written = hours;
					await settings.update((current) => {
						current.runsHours = hours;
						written = current.runsHours;
						return current;
					}, ctx);
					return written;
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await SettingsValues.start(thing, { runsHours: input.runsHours ?? DEFAULT_RUNS_HOURS }, ctx);
		},
	});
	serveRequestTypes(self, [Suggestion]);
	serveStore(host);
	followSuggestions(host);
	self.contribute(SessionRemoved, async (session: SessionId, ctx) => {
		const store = await ctx.get(RoutineStore, {});
		await store.removeSession({ session }, ctx);
	});

	host.serve(
		OwnRoutines,
		(_params, _principal, { session }, object) => {
			const store = object.get(RoutineStore, {});
			return {
				save: ({ why, ...draft }, ctx) => store.save({ routine: made(session, draft, why) }, ctx),
				list: (_args, ctx) => store.of({ session }, ctx),
				pause: ({ name }, ctx) => store.pause({ session, name, paused: true }, ctx),
				resume: ({ name }, ctx) => store.pause({ session, name, paused: false }, ctx),
				run: ({ name }, ctx) => store.run({ session, name }, ctx),
				remove: ({ name }, ctx) => store.remove({ session, name }, ctx),
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "worker" ? allow({ session: principal.session }) : deny("A session's own agent only"),
				),
		},
	);

	host.serve(
		RoutinesUnread,
		(_params, _principal, _admitted, object) => {
			const store = object.get(RoutineStore, {});
			return {
				unread: object.derive([store.unread], ([unread]) => unread),
				markSeen: (_args, ctx) => store.markSeen({}, ctx),
			};
		},
		{ admit: admitOwner },
	);

	host.serve(
		RoutinesPage,
		(_params, _principal, _admitted, object) => {
			const store = object.get(RoutineStore, {});
			return {
				routines: object.derive([store.all], ([all]) => all.filter(({ state }) => state !== "declined")),
				pause: async (chosen, ctx) => {
					await store.pause({ ...chosen, paused: true }, ctx);
					return null;
				},
				resume: async (chosen, ctx) => {
					await store.pause({ ...chosen, paused: false }, ctx);
					return null;
				},
				run: async (chosen, ctx) => {
					await store.run(chosen, ctx);
					return null;
				},
				remove: (chosen, ctx) => store.remove(chosen, ctx),
			};
		},
		{ admit: admitOwner },
	);
});
