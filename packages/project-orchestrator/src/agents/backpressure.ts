// The project's thread limit: how many thread rooms are in use, and what the orchestrator is told when a spawn is
// refused because they all are. Pure: the worker's hook and the tests share them.

import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";

/** What the session's settings say of each conversation, as the limit counts them. */
export type ThreadEntry = { readonly name?: string; readonly archived?: boolean };

/** How many thread rooms are in use: conversations with a name that aren't archived, other than the main one. */
export function openThreads(conversations: ReadonlyMap<ConversationKey, ThreadEntry>, main: ConversationKey): number {
	let open = 0;
	for (const [key, entry] of conversations) {
		if (key === main) continue;
		if (entry.name === undefined || entry.archived === true) continue;
		open++;
	}
	return open;
}

/** Why a thread named `name` was not started: all of the project's `limit` rooms are in use; it is remembered. */
export function noRoom(limit: number, name: string): string {
	return `projects: all ${limit} thread rooms are in use (the project's limit): "${name}" was not started. It is remembered; you will be told as soon as a room is free — start it again then.`;
}

/** Whether a spawn of `name` is refused at `limit` with `open` threads running (`limit` 0: no limit). */
export function refused(limit: number, open: number): boolean {
	return limit > 0 && open >= limit;
}
