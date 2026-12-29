// What the server's sweep decides, as pure functions: a thread that rested with activity newer than the orchestrator's
// last sign of life (a run whose report may have been missed), refused threads once a room is free, and threads'
// questions to people once they are settled. Pure: the sweep loop and the tests share them.

import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";

/** One thread as the sweep reads it from the session's agent thing. */
export type SweepThread = {
	readonly conversation: ConversationKey;
	readonly name: string;
	/** Its run's kind: `busy`, `idle`, `failed` or `stopped`. */
	readonly run: string;
	readonly lastActivityAt: number;
};

/** The main conversation as the sweep reads it. */
export type SweepMain = {
	readonly run: string;
	readonly lastActivityAt: number;
};

/** A thread the orchestrator is told about: its conversation, its name, and the time of the activity nudged. */
export type Nudge = {
	readonly conversation: ConversationKey;
	readonly name: string;
	readonly at: number;
};

/** How recently a question is left alone: the thread may still be raising it. */
export const ASK_GRACE_MS = 5_000;

/**
 * The threads to nudge the orchestrator about: each one rested (not busy), the orchestrator isn't busy, and the thread
 * was active after the orchestrator's own last activity and after it was last nudged.
 */
export function missedRuns(args: {
	readonly main: SweepMain;
	readonly subagents: readonly SweepThread[];
	readonly nudged: Readonly<Record<string, number>>;
}): Nudge[] {
	const { main, subagents, nudged } = args;
	if (main.run === "busy") return [];
	return subagents
		.filter(
			(row) =>
				row.run !== "busy" &&
				row.lastActivityAt > main.lastActivityAt &&
				row.lastActivityAt > (nudged[row.conversation] ?? 0),
		)
		.map(({ conversation, name, lastActivityAt: at }) => ({ conversation, name, at }));
}

/** What the project remembers of a question a thread asked: its exact entry id, conversation, text, time and request. */
export type AskedEntry = {
	readonly id: string;
	readonly conversation: ConversationKey;
	readonly question: string;
	readonly at: number;
	readonly request?: string;
};

/**
 * The asked questions that are settled: each older than the grace and whose entry id is not in `open` (the question
 * entries whose request is still open, or that carry no request id). Keyed by entry id so settling an older question
 * never removes a newer one from the same conversation.
 */
export function settledQuestions(
	asked: Readonly<Record<string, Omit<AskedEntry, "id">>>,
	open: ReadonlySet<string>,
	now: number,
	graceMs = ASK_GRACE_MS,
): AskedEntry[] {
	return Object.entries(asked)
		.filter(([id, entry]) => now - entry.at >= graceMs && !open.has(id))
		.map(([id, { conversation, question, at, request }]) => ({
			id,
			conversation,
			question,
			at,
			...(request === undefined ? {} : { request }),
		}))
		.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}

/** A refusal the project remembers: its exact id, what was refused and when (and by whom). */
export type Refusal = { readonly id: string; readonly name: string; readonly at: number; readonly by: string };

/** The refusals that can start now that a room is free, up to the free slots, and the newest selected one's time. */
export type Room = {
	readonly entries: readonly { readonly id: string; readonly name: string; readonly at: number }[];
	readonly names: readonly string[];
	readonly at: number;
	readonly name: string;
};

/**
 * Whether refused threads can start now: the open threads are below the limit, or the limit is off (0: unlimited, so
 * every refusal can start). Only as many refusals as there are free slots are selected (oldest first), so every name
 * told can start and only those are cleared; `at` and `name` are the newest selected refusal's.
 */
export function roomFreed(refusals: readonly Refusal[], open: number, limit: number): Room | undefined {
	if (refusals.length === 0) return undefined;
	const unlimited = limit <= 0;
	if (!unlimited && open >= limit) return undefined;
	const free = unlimited ? refusals.length : limit - open;
	const selected = [...refusals].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id)).slice(0, free);
	if (selected.length === 0) return undefined;
	const newest = selected.reduce((last, one) => (one.at >= last.at ? one : last));
	return {
		entries: selected.map(({ id, name, at }) => ({ id, name, at })),
		names: selected.map(({ name }) => name),
		at: newest.at,
		name: newest.name,
	};
}
