// The page hold applying Caretaker's "Enter and Option+Enter" option to the signed-in person's keys: while the setting
// is swapped, the person's key preference has Send on alt+enter and Queue on enter; with Pi Roam's own roles, the
// entries Caretaker added go again. Every other command's and key's change the person made stays as it is. A write is
// asked for only while the stored changes differ from what the option asks, and once per ask, so a refusal (the keys
// editor's plugin off, a keybindings file that holds another version) is not retried in a loop.

import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { StoredChanges } from "@earendil-works/pi-roam/v1/commands";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { useAction, useHeld, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef } from "react";
import { PERSON_KEYS_KEY, sameChanges, withSwappedSendKeys } from "./send-keys.ts";
import { useCaretakerSettings } from "./use-settings.ts";

/** What the page reads of Pi to name it in the preference's params and of the preference's current value. */
const INFO = ["info"] as const;
const CURRENT = ["current"] as const;

/** The page hold: the send keys' roles over Pi, for the person signed in. */
export function SendKeysHold() {
	const hold = useWorkspace(PI_WORKSPACE, INFO);
	const pi = hold.kind === "ready" ? hold.held.data.info.workspace : undefined;
	return pi === undefined ? null : <SendKeysAt pi={pi} />;
}

/** The send keys' roles while the settings are read (`swapped`: Enter queues, Option/Alt+Enter steers). */
function SendKeysAt({ pi }: { readonly pi: WorkspaceId }) {
	const settings = useCaretakerSettings(pi);
	if (settings === undefined) return null;
	return <SendKeysSync swapped={settings.sendKeys === "swapped"} />;
}

/** The person's key changes, kept in step with the option: swapped or Pi Roam's own. */
function SendKeysSync({ swapped }: { readonly swapped: boolean }) {
	const hold = useHeld(MyPreferences, { key: PERSON_KEYS_KEY }, CURRENT);
	const current = hold.kind === "ready" ? hold.held.data.current : undefined;
	const setter = hold.kind === "ready" ? hold.held.plain.set : undefined;
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	const asked = useRef<string | undefined>(undefined);
	useEffect(() => {
		if (current === undefined || setter === undefined) return;
		const changes = changesOf(current.value);
		const next = withSwappedSendKeys(changes, swapped);
		if (sameChanges(changes, next)) {
			asked.current = undefined;
			return;
		}
		const write = JSON.stringify(next);
		if (asked.current === write) return;
		asked.current = write;
		void action.run((ctx) => setter({ version: current.version, value: next }, ctx));
	}, [current, setter, swapped, action]);
	return null;
}

/** The preference's value as key changes: an object of command entries, `{}` for anything else. */
function changesOf(value: unknown): StoredChanges {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as StoredChanges) : {};
}
