// The highlight dialog's open state: which session the rail's row menu asked to style. A page-lifetime store React
// reads through `useSyncExternalStore`: the menu item (`RailAction.run`) writes it, the dialog host draws it and
// clears it when the dialog closes.

import { useSyncExternalStore } from "react";

/** The session the dialog is open for: its workspace id and the name the rail showed. */
export type HighlightTarget = {
	readonly session: string;
	readonly name: string;
};

let current: HighlightTarget | undefined;
const listeners = new Set<() => void>();

function changed(): void {
	for (const listener of listeners) listener();
}

/** Opens the highlight dialog for `target` (another open dialog's session is replaced). */
export function openHighlight(target: HighlightTarget): void {
	if (current !== undefined && current.session === target.session && current.name === target.name) return;
	current = target;
	changed();
}

/** Closes the highlight dialog. */
export function closeHighlight(): void {
	if (current === undefined) return;
	current = undefined;
	changed();
}

/** The session the dialog is open for, if any. */
export function highlightTarget(): HighlightTarget | undefined {
	return current;
}

/** Subscribes `listener` to the target's changes; answers its unsubscribe. */
export function subscribeHighlight(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** The highlight dialog's target as React state (undefined while closed). */
export function useHighlightTarget(): HighlightTarget | undefined {
	return useSyncExternalStore(subscribeHighlight, highlightTarget, highlightTarget);
}
