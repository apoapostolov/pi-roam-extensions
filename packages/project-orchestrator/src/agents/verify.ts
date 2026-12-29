// The verification gate before a thread is resolved, and who a verdict or a knowledge entry is by: the orchestrator or
// the thread that called the tool. Pure: the worker's tools and hooks and the tests share them.

import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";

/** A session's known settings, as far as identity needs them. */
export type KnownCallers = {
	readonly main: ConversationKey;
	readonly conversations: ReadonlyMap<ConversationKey, { readonly name?: string }>;
};

/** Who a call is by, as the project records it: `Orchestrator` for the main conversation, else the thread's name. */
export function byOf(now: KnownCallers, caller: ConversationKey): string {
	if (caller === now.main) return "Orchestrator";
	return now.conversations.get(caller)?.name ?? "thread";
}

/** The refusal of resolving a thread that has no passed verification yet. */
export function needsVerification(name: string): string {
	return `projects: resolving "${name}" needs a passed verification first: have another thread (or yourself if the work is small) check its result and evidence, call verify({ name, verdict: 'passed', evidence: '...' }) — or verdict 'failed' with what is wrong and send it back — then resolve.`;
}

/** The conversation of the thread named `name` in the session's settings, if there is one. */
export function threadNamed(
	now: KnownCallers,
	name: string,
): { readonly conversation: ConversationKey; readonly name?: string; readonly archived?: boolean } | undefined {
	for (const [conversation, own] of now.conversations) {
		if (conversation !== now.main && own.name === name) return { conversation, ...own };
	}
	return undefined;
}
