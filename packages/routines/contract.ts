import {
	arr,
	bool,
	EpochMs,
	editor,
	type IdOf,
	int,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	Server,
	Session,
	SessionId,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { routinesPlugin } from "./plugin.ts";

export const SWITCHES = ["save", "list", "pause", "resume", "run", "remove"] as const;
export const RoutinesKind = routinesPlugin.thing("tools", toolSwitches(SWITCHES, "Routines"));

/** The routines page: a modal route drawn in the coding app's content area, which the rail's Routines row opens. */
export const RoutinesRoute = routinesPlugin.modalRoute("page");

/** How many hours of a routine's runs an opened routine lists by default: the last two days. */
export const DEFAULT_RUNS_HOURS = 48;
export const RUNS_HOURS_MIN = 1;
export const RUNS_HOURS_MAX = 720;
/** A whole number of hours of runs shown under a routine (1 to 720). */
export const RunsHours = int({ min: RUNS_HOURS_MIN, max: RUNS_HOURS_MAX });

/**
 * The plugin's settings (`apo.routines.settings`), one seeded configuration thing in Pi: how many hours of a routine's
 * runs an opened routine lists (48 by default). Read by people; edited with Edit.
 */
export const RoutinesSettingsKind = routinesPlugin.thing("settings", {
	version: 1,
	state: { runsHours: int() },
	methods: {
		/** Sets the hours of runs an opened routine lists (1–720); answers the value now. */
		setRunsHours: method(obj({ hours: RunsHours }), RunsHours),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["runsHours"],
			atLeast: viewer,
		},
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["read", "setRunsHours"],
			atLeast: editor,
		},
	},
	input: obj({ runsHours: opt(RunsHours) }),
	seed: { name: "Routines", input: {} },
});

/** A routines settings thing's id. */
export type RoutinesSettingsId = IdOf<typeof RoutinesSettingsKind>;

export const EndingKind = oneOf("quiet", "post", "wake", "failed");
const CellTool = oneOf("exec", "codemode");
const Run = obj({
	at: EpochMs,
	ending: EndingKind,
	text: str(),
	/** What the agent's work cost, in dollars. */
	cost: opt(num()),
	/** The chat's conversation key and the entry a post was written as, so the row can open that post. */
	conversation: opt(str()),
	entry: opt(int()),
});
export type Run = Static<typeof Run>;

const kept = {
	name: str(),
	/** As written: see schedule.ts. */
	schedule: str(),
	zone: str(),
	script: str(),
	/** JSON text. */
	memory: str(),
	tool: CellTool,
	/** Its own conversation, where the runs are. 0: it has no script. */
	conversation: int(),
	/** What the agent is told: at the time, or with a script only when that wakes it. */
	prompt: str(),
	/** The agent does it in the chat instead of aside. */
	inChat: bool(),
};
/** `suggested` waits for a person in the Inbox. `declined` stays, so it isn't suggested again. */
const State = oneOf("on", "suggested", "declined");
export const Routine = obj({
	id: str(),
	session: SessionId,
	...kept,
	state: State,
	/** Why the agent suggested it. */
	why: str(),
	paused: bool(),
	/** 0: it never runs again. */
	nextAt: EpochMs,
	runs: int(),
	/** Runs since the last one that said something. */
	quiet: int(),
	/** Newest first. */
	recent: arr(Run),
});
export type Routine = Static<typeof Routine>;

/** Check before a trial run and again in the save transaction. An Inbox answer names the row, not a revision. */
export function saveConflict(state: Routine["state"] | undefined, suggesting: boolean) {
	if (state === "suggested") return "Wait for the user to answer this suggestion in the Inbox";
	if (!suggesting) return;
	if (state === "declined") return "The user said no to this before. Save it without suggest only if they ask for it";
	if (state === "on") return "That routine is already running";
}

const Named = obj({ name: str({ min: 1, max: 80 }) });
const Chosen = obj({ session: SessionId, name: str() });

/** A session's routines, for its own worker: the agent's tools. */
export const OwnRoutines = routinesPlugin.remote("own", {
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: {},
	methods: {
		/** With `why` it is a suggestion, which waits for a person. */
		save: method(obj({ ...kept, said: opt(Run), why: str() }), Routine),
		list: method(obj({}), arr(Routine)),
		pause: method(Named, Routine),
		resume: method(Named, Routine),
		run: method(Named, Routine),
		remove: method(Named, nul()),
	},
});

/**
 * How many runs said something the person hasn't read yet (since the Routines page was last opened), for the rail's
 * badge; opening the page marks them read.
 */
export const RoutinesUnread = routinesPlugin.remote("unread", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { unread: int() },
	methods: {
		/** Marks every run so far as read; answers null. */
		markSeen: method(obj({}), nul()),
	},
});

/** Every routine of the Pi on the page, for its owners. */
export const RoutinesPage = routinesPlugin.remote("page", {
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { routines: arr(Routine) },
	methods: {
		pause: method(Chosen, nul()),
		resume: method(Chosen, nul()),
		run: method(Chosen, nul()),
		remove: method(Chosen, nul()),
	},
});

/** The agent's idea for a routine. It starts when somebody says yes. */
export const Suggestion = routinesPlugin.request("suggestion", {
	version: 1,
	input: obj({
		name: str(),
		schedule: str(),
		why: str(),
		prompt: str(),
		script: str(),
	}),
	answer: obj({}),
	raisedBy: "agents",
	answeredBy: { atLeast: editor },
	title: messages.message("suggestion"),
	describe: ({ name }) => `Start the routine "${name}"`,
});

export const Job = obj({
	name: str(),
	script: str(),
	memory: str(),
	tool: CellTool,
	conversation: int(),
	prompt: str(),
	inChat: bool(),
	/** What it said the last few times. */
	reports: arr(str()),
	/** One per due time, so a run repeated after a crash is said once. */
	request: str(),
});
export type Job = Static<typeof Job>;
export const Outcome = obj({
	ending: EndingKind,
	text: str(),
	memory: opt(str()),
	cost: opt(num()),
	/** It never runs again. */
	done: opt(bool()),
	/** The conversation key and entry a post was written as. */
	conversation: opt(str()),
	entry: opt(int()),
});
export type Outcome = Static<typeof Outcome>;

/** Runs routines on the session's worker, for the server. */
export const Runner = routinesPlugin.remote("runner", {
	version: 2,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: { run: method(Job, Outcome) },
});
