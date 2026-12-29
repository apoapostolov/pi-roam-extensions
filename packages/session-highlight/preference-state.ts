// An optimistic view of a personal preference for the highlight dialog and its settings: it shows a change at once,
// queues writes in order so rapid picks never overwrite one another with a stale whole value, and keeps the newest
// value the server answered as the base again when a write is refused.

import type { JsonValue, Preference } from "@earendil-works/pi-roam/v1";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useCallback, useEffect, useRef, useState } from "react";

/** Applies `change` to the newest value and saves what it answers. */
export type PreferenceUpdate<T> = (change: (current: T) => T) => void;

/** What the state hook answers: the shown value, the updater, the last refusal and whether a write is out. */
export type PreferenceState<T> = {
	readonly value: T;
	readonly update: PreferenceUpdate<T>;
	readonly error: string | undefined;
	readonly pending: boolean;
};

/** Whether two JSON values are the same value (plain objects by their keys, arrays in order). */
export function sameJson(a: unknown, b: unknown): boolean {
	if (Object.is(a, b)) return true;
	if (typeof a !== typeof b || a === null || b === null) return false;
	if (Array.isArray(a) || Array.isArray(b)) {
		if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
		return a.every((item, at) => sameJson(item, b[at]));
	}
	if (typeof a !== "object" || typeof b !== "object") return false;
	const left = a as Record<string, unknown>;
	const right = b as Record<string, unknown>;
	const keys = Object.keys(left);
	if (keys.length !== Object.keys(right).length) return false;
	return keys.every((key) => Object.hasOwn(right, key) && sameJson(left[key], right[key]));
}

/**
 * The preference `preference` with optimistic updates (see the file's head). The value starts at the preference's
 * shown value and follows the server when it changes from elsewhere while no write of ours is out.
 */
export function usePreferenceState<T extends JsonValue>(preference: Preference<T>): PreferenceState<T> {
	const [serverValue, setServer] = usePreference(preference);
	const [value, setValue] = useState<T>(serverValue);
	const latest = useRef<T>(serverValue);
	const fromServer = useRef<T>(serverValue);
	const setServerRef = useRef(setServer);
	setServerRef.current = setServer;
	const action = useAction();
	const actionRef = useRef(action);
	actionRef.current = action;
	const inFlight = useRef(0);
	const queue = useRef<Promise<void>>(Promise.resolve());

	useEffect(() => {
		if (sameJson(serverValue, fromServer.current)) return;
		fromServer.current = serverValue;
		if (inFlight.current === 0 && !sameJson(serverValue, latest.current)) {
			latest.current = serverValue;
			setValue(serverValue);
		}
	}, [serverValue]);

	const update = useCallback<PreferenceUpdate<T>>((change) => {
		const next = change(latest.current);
		if (sameJson(next, latest.current)) return;
		latest.current = next;
		setValue(next);
		inFlight.current += 1;
		// Each write carries the newest whole value and waits for the one before it, so two quick picks never race.
		queue.current = queue.current.then(async () => {
			const result = await actionRef.current.overlap((ctx) => setServerRef.current(next, ctx));
			inFlight.current -= 1;
			if (result.kind === "failed") {
				if (inFlight.current === 0) {
					latest.current = fromServer.current;
					setValue(fromServer.current);
				}
			} else {
				fromServer.current = next;
			}
		});
	}, []);

	return { value, update, error: action.error, pending: action.pending };
}
