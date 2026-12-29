// Threads that share a folder share their work: where each of a project's threads works, which open ones work in one
// place, what a thread sharing its folder is told, and how the orchestrator gives each its own worktree instead. Plain
// data, no state, no worker or page code.

import { sameFolder } from "../shared/folders.ts";

/** Where a conversation works: a machine and a folder on it, as the session's settings hold them. */
export type WorkPlace = { readonly machine: string; readonly folder: string };

/** A conversation as the session's settings list it, of what shared work reads. */
export type WorkConversation = {
	readonly name?: string;
	readonly archived?: true;
	readonly location?: WorkPlace | null;
};

/** The session's settings, of what shared work reads (the worker's `SessionSettings`, once known, fits it). */
export type WorkSettings = {
	readonly main: string;
	readonly location: WorkPlace | null;
	readonly conversations: ReadonlyMap<string, WorkConversation>;
};

/** How many open threads the orchestrator's prompt lists: the rest are summed up. */
const OPEN_LISTED = 12;

/** Where a conversation works: its own choice, else the main conversation's, else the session's; none: nowhere. */
export function placeOf(settings: WorkSettings, conversation: string): WorkPlace | undefined {
	const own = settings.conversations.get(conversation)?.location;
	if (own !== undefined) return own ?? undefined;
	const main = settings.conversations.get(settings.main)?.location;
	if (main !== undefined) return main ?? undefined;
	return settings.location ?? undefined;
}

/** Whether two places are one: the same machine and the same folder on it. */
export function samePlace(a: WorkPlace, b: WorkPlace): boolean {
	return a.machine === b.machine && sameFolder(a.folder, b.folder);
}

/** An open thread: a thread the person sees in the list, named and not resolved. */
export type OpenThread = {
	readonly key: string;
	readonly name: string;
	/** Where it works now; none: nowhere. */
	readonly place: WorkPlace | undefined;
};

/** The project's open threads, in the settings' order. */
export function openThreads(settings: WorkSettings): readonly OpenThread[] {
	return [...settings.conversations].flatMap(([key, { name, archived }]) =>
		name === undefined || archived === true ? [] : [{ key, name, place: placeOf(settings, key) }],
	);
}

/** The open threads working in `place`: all but the one `besides` names (a thread's key, or the name a new one has). */
export function sharingWith(
	settings: WorkSettings,
	place: WorkPlace | undefined,
	besides: { readonly key?: string; readonly name?: string } = {},
): readonly OpenThread[] {
	if (place === undefined) return [];
	return openThreads(settings).filter(
		(thread) =>
			thread.key !== besides.key &&
			(besides.name === undefined || thread.name !== besides.name) &&
			thread.place !== undefined &&
			samePlace(thread.place, place),
	);
}

/** Where a thread spawned with `location` works, as the spawn tool places it: the folder given on a machine `machineOf` names (by id or name), else the caller's own; none: that can't be told. */
export function spawnedPlace(
	settings: WorkSettings,
	caller: string,
	location: unknown,
	machineOf: (given: string) => string | undefined,
): WorkPlace | undefined {
	const mine = placeOf(settings, caller);
	if (location === undefined || location === null) return mine;
	if (typeof location !== "object") return undefined;
	const { folder, machine } = location as { readonly folder?: unknown; readonly machine?: unknown };
	if (typeof folder !== "string" || folder === "") return undefined;
	if (machine === undefined || machine === null)
		return mine === undefined ? undefined : { machine: mine.machine, folder };
	if (typeof machine !== "string") return undefined;
	if (mine !== undefined && machine === mine.machine) return { machine: mine.machine, folder };
	const named = machineOf(machine);
	return named === undefined ? undefined : { machine: named, folder };
}

/** The threads of `threads`, by name, as a sentence names them: `"Fix login" and "Export comments"`. */
export function namesOf(threads: readonly OpenThread[]): string {
	return threads.map(({ name }) => `"${name}"`).join(", ");
}

/** A thread of the session named or keyed by `asked`: itself, else the unique thread with that name; the orchestrator, archived threads and unknowns are problems. */
export type ResolvedThread =
	| { readonly key: string; readonly name: string }
	| { readonly problem: "main" | "ambiguous" | "unknown" | "archived" };

export function resolveThread(settings: WorkSettings, asked: string): ResolvedThread {
	const given = asked.trim();
	if (given === "" || given === settings.main) return { problem: "main" };
	const own = settings.conversations.get(given);
	if (own !== undefined) {
		if (own.name === undefined) return { problem: "unknown" };
		if (own.archived === true) return { problem: "archived" };
		return { key: given, name: own.name };
	}
	const matches = [...settings.conversations].filter(([key, entry]) => key !== settings.main && entry.name === given);
	const [first] = matches;
	if (first === undefined) return { problem: "unknown" };
	if (matches.length > 1) return { problem: "ambiguous" };
	if (first[1].archived === true) return { problem: "archived" };
	return { key: first[0], name: first[1].name! };
}

/** What a project's agent is told of shared work: the orchestrator how to hand each thread a worktree, a thread that shares its folder to make one; none: nothing to be told. */
export function sharedWorkPrompt(
	role: "orchestrator" | "thread",
	settings: WorkSettings,
	ask: { readonly conversation: string; readonly makeWorktree: string; readonly bindWorktree: string },
): string | undefined {
	return role === "orchestrator"
		? orchestratorShared(settings, ask.makeWorktree, ask.bindWorktree)
		: threadShared(settings, ask.conversation, ask.makeWorktree, ask.bindWorktree);
}

/** The orchestrator's: how threads that share a repository get a worktree each, and where the open ones work now. */
function orchestratorShared(settings: WorkSettings, makeWorktree: string, bindWorktree: string): string {
	const lines = [
		`Threads that change code in one repository share its folder, and at once overwrite each other's changes. When the threads you start will change code in the same repository, give each a worktree of its own: call ${makeWorktree} for its branch (it only provisions: you stay where you work and it answers the new folder and base), then start the thread with \`location: { folder }\` set to that folder — the spawn binds that worktree to the new thread — or give it to a thread already started with ${bindWorktree} (the thread's conversation or its name). Never move yourself into a worktree. Tell a thread that makes its own instead to call ${makeWorktree}, then ${bindWorktree} with the folder it answers, before it changes any code. A thread that only reads code, looks things up or runs commands needs no worktree.`,
	];
	const open = openThreads(settings).filter((thread) => thread.place !== undefined);
	if (open.length === 0) return lines.join("\n");
	lines.push("", "Threads open now, and the folder each works in:");
	for (const thread of open.slice(-OPEN_LISTED)) {
		const place = thread.place!;
		const others = sharingWith(settings, place, { key: thread.key });
		lines.push(`- ${thread.name}: ${place.folder}${others.length === 0 ? "" : ` (shared with ${namesOf(others)})`}`);
	}
	if (open.length > OPEN_LISTED) lines.push(`- …and ${open.length - OPEN_LISTED} more.`);
	return lines.join("\n");
}

/** A thread's: the open threads that work in its folder, when another one does, so it makes a worktree before changing code there. */
function threadShared(
	settings: WorkSettings,
	conversation: string,
	makeWorktree: string,
	bindWorktree: string,
): string | undefined {
	const place = placeOf(settings, conversation);
	const others = sharingWith(settings, place, { key: conversation });
	if (place === undefined || others.length === 0) return undefined;
	return `You work in ${place.folder}, where other open threads work too: ${namesOf(others)}. Threads that change code in one folder overwrite each other's work. Before you change code there, call ${makeWorktree} with the repository and a branch named after your work, then call ${bindWorktree} with the folder it answers: you then work in a worktree of your own, and the others keep theirs. Reading code needs no worktree.`;
}

/** `task`, with a note added when the new thread would work where other open threads work: it then makes its own worktree first. */
export function spawnTask(
	task: string,
	others: readonly OpenThread[],
	place: WorkPlace,
	makeWorktree: string,
	bindWorktree: string,
): string {
	if (others.length === 0) return task;
	const who = others.length === 1 ? `"${others[0]!.name}" also works` : `${namesOf(others)} also work`;
	return `${task}\n\nNote from the project: ${who} in ${place.folder} right now. If you are going to change code there, first call ${makeWorktree} with the repository and a branch named after your work, then call ${bindWorktree} with the folder it answers: you then work in a worktree of your own, so you don't overwrite each other's changes. Reading code needs no worktree.`;
}
