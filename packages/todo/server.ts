// The plugin on the server: its tools kind's switches, the todo store, the `TodoBoard` a session's agents and page
// hold (admitted to whoever is present in the session, edited by its own agents and people at Participant or above),
// and the cleanup of a session's list when the session is removed for good.

import {
	type Admission,
	type Admit,
	allow,
	constant,
	contribute,
	defineFacet,
	deny,
	type PiRoamPrincipal,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { MANAGE, switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { callerOfPrincipal, givesTo, WorkspaceKindOf } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { TODO_SWITCHES, TodoBoard, type TodoItem, TodoToolsKind } from "./contract.ts";
import { todoPlugin } from "./plugin.ts";
import { serveStore, TodoStore } from "./store.ts";

/** A stored value of an older version as the switches: known names kept, unknown ones dropped. */
export function migrateSwitches(old: unknown): string[] {
	if (!Array.isArray(old)) return [];
	const known = new Set<string>([...TODO_SWITCHES, MANAGE]);
	const kept = old.filter((name): name is string => typeof name === "string" && known.has(name));
	return [...new Set(kept)];
}

/** The todo tools' switches, a value per thing: none off until written; version 2 adds the four new switches. */
const Switches = todoPlugin.thingValue(TodoToolsKind, "switches", {
	...switchesValue(TODO_SWITCHES),
	version: 2,
	migrate: migrateSwitches,
});

/** No tasks yet: what `TodoBoard.items` answers while the session has no row. */
const NO_ITEMS: TodoItem[] = [];

const EDIT = allow({ granted: ["edit"] });
const READ = allow({});
const NOT_HERE: Admission<never> = deny("todo: no todo list of yours there");

/**
 * `TodoBoard`'s admission: the server and the session's own worker edit; a person present in the session reads it and
 * edits it at Participant or above (the session workspace's `request` tick); anyone else is denied alike.
 */
const admitAtSession: Admit<typeof TodoBoard, PiRoamPrincipal> = ({ session }, principal, self) => {
	if (principal.kind === "server") return constant(EDIT);
	const caller = callerOfPrincipal(principal);
	const kind = self.get(WorkspaceKindOf, { workspace: session }).kind;
	return self.derive([kind, givesTo(self, session, caller)], ([of, answers]) => {
		if (of !== SessionWorkspace.name || !Object.hasOwn(answers, session)) return NOT_HERE;
		const answer = answers[session]!;
		// A session's own agents are Editor there (the place's Rename tick); people edit at Participant (`request`).
		const edits = caller.kind === "agent" ? answer.ticks.includes("rename") : answer.ticks.includes("request");
		return edits ? EDIT : READ;
	});
};

export default defineFacet((host) => {
	serveToolSwitches(host, TodoToolsKind, TODO_SWITCHES, Switches);
	serveStore(host);
	host.serve(
		TodoBoard,
		({ session }, _principal, _admitted, self) => {
			const store = self.get(TodoStore, {});
			const rows = self.liveQuery(store.lists.ofSession, { session }, { first: 1 });
			return {
				items: self.derive([rows], ([{ rows: found }]) => found[0]?.items ?? NO_ITEMS),
				create: (args, ctx) => store.create({ session, ...args }, ctx),
				update: (args, ctx) => store.update({ session, ...args }, ctx),
				remove: (args, ctx) => store.remove({ session, ...args }, ctx),
				clear: (_args, ctx) => store.clear({ session }, ctx),
				list: (args, ctx) => store.list({ session, ...args }, ctx),
				get: (args, ctx) => store.get({ session, ...args }, ctx),
				reorder: (args, ctx) => store.reorder({ session, ...args }, ctx),
				bulk: (args, ctx) => store.bulk({ session, ...args }, ctx),
				cleanup: (args, ctx) => store.cleanup({ session, ...args }, ctx),
				next: (_args, ctx) => store.next({ session }, ctx),
			};
		},
		{ admit: admitAtSession },
	);
	// A session removed for good takes its list; safe to repeat.
	contribute(host, todoPlugin.id("forget"), (own) => {
		const store = own.get(TodoStore, {});
		own.contribute(SessionRemoved, async (session: SessionId, ctx) => {
			await store.forget({ session }, ctx);
		});
	});
});
