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

/** The names of the open threads: named, not archived conversations other than the main one. */
export function openThreadNames(
	conversations: ReadonlyMap<ConversationKey, ThreadEntry>,
	main: ConversationKey,
): string[] {
	const names: string[] = [];
	for (const [key, entry] of conversations) {
		if (key === main) continue;
		if (entry.name === undefined || entry.archived === true) continue;
		names.push(entry.name);
	}
	return names;
}

/** The conversation keys of the open threads: named, not archived conversations other than the main one. */
export function openThreadKeys(
	conversations: ReadonlyMap<ConversationKey, ThreadEntry>,
	main: ConversationKey,
): string[] {
	const keys: string[] = [];
	for (const [key, entry] of conversations) {
		if (key === main) continue;
		if (entry.name === undefined || entry.archived === true) continue;
		keys.push(key as string);
	}
	return keys;
}

/** Why a spawn named `name` was queued instead of started: `reason` says which limit is full; its intent is durable. */
export function queuedBlock(reason: string, name: string, id: string): string {
	return `projects: "${name}" was not started yet: ${reason}. It is queued durably as intent ${id} with its task and options; you are told when a slot is free — then start it with start_intent({ id: "${id}" }) (do not spawn it again).`;
}

/** Why a spawn named `name` was refused outright: `reason` says why it can never start as given. */
export function refusedBlock(reason: string, name: string): string {
	return `projects: "${name}" was not started: ${reason}`;
}

/** Why a thread named `name` was not started: all of the project's `limit` rooms are in use; it is remembered. */
export function noRoom(limit: number, name: string): string {
	return `projects: all ${limit} thread rooms are in use (the project's limit): "${name}" was not started. It is remembered; you will be told as soon as a room is free — start it again then.`;
}

/** Whether a spawn of `name` is refused at `limit` with `open` threads running (`limit` 0: no limit). */
export function refused(limit: number, open: number): boolean {
	return limit > 0 && open >= limit;
}
