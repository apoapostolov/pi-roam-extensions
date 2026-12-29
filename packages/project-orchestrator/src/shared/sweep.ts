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

/** What the project remembers of a question a thread asked: its text and when it was recorded. */
export type AskedEntry = { readonly question: string; readonly at: number };

/**
 * The asked threads whose question is settled: each older than the grace and no longer among `open` (the conversations
 * with an open request).
 */
export function settledQuestions(
	asked: Readonly<Record<string, AskedEntry>>,
	open: ReadonlySet<string>,
	now: number,
	graceMs = ASK_GRACE_MS,
): { readonly conversation: ConversationKey; readonly question: string; readonly at: number }[] {
	return Object.entries(asked)
		.filter(([conversation, entry]) => now - entry.at >= graceMs && !open.has(conversation))
		.map(([conversation, { question, at }]) => ({ conversation: conversation as ConversationKey, question, at }));
}

/** A refusal the project remembers: what was refused and when (and by whom). */
export type Refusal = { readonly name: string; readonly at: number; readonly by: string };

/** A refusal that can start now that a room is free. */
export type Room = { readonly names: readonly string[]; readonly at: number; readonly name: string };

/**
 * Whether refused threads can start now: the limit is set and the open threads are below it. `names` are the refused
 * ones, the newest last; `at` and `name` are the newest refusal's.
 */
export function roomFreed(refusals: readonly Refusal[], open: number, limit: number): Room | undefined {
	if (limit <= 0 || refusals.length === 0 || open >= limit) return undefined;
	const newest = refusals.reduce((last, one) => (one.at >= last.at ? one : last));
	return { names: refusals.map(({ name }) => name), at: newest.at, name: newest.name };
}
