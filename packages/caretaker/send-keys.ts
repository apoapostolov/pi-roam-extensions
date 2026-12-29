// The person's key changes for the composer's two send keys as Caretaker's "Enter and Option+Enter" option leaves them:
// swapped (Send on alt+enter, Queue on enter) or Pi Roam's own again (the entries Caretaker added taken out), every
// other command's and key's change left as it is. Pi's composer reads the keys in effect for these commands
// (`useKeyMatch`), so the swap is the person's key preference alone, the same one the keys editor writes.

import type { StoredChange, StoredChanges, StoredKey } from "@earendil-works/pi-roam/v1/commands";

/** The commands plugin's preference key holding the person's key changes (its `KeyRules` person layer). */
export const PERSON_KEYS_KEY = "pi.commands.keys";

/** The composer's Send command (`pi.transcript.send`): its default key is `enter` (steers a working agent). */
export const SEND_COMMAND = "pi.transcript.send";

/** The composer's Queue command (`pi.transcript.queue`): its default key is `alt+enter` (waits until the run ended). */
export const QUEUE_COMMAND = "pi.transcript.queue";

/** The two keys the option swaps, as Pi Roam names them (Option+Enter on a Mac is `alt+enter`). */
const ENTER = "enter";
const ALT_ENTER = "alt+enter";

/** A key as stored, as its text. */
function keyText(key: StoredKey): string {
	return typeof key === "string" ? key : key.key;
}

/**
 * One command's change with Caretaker's key `add` in it and its default `remove` taken out (`on`: swapped), or both
 * taken out again (`off`); every other key the person changed stays. None left: `undefined`.
 */
function swapped(change: StoredChange | undefined, add: string, remove: string, on: boolean): StoredChange | undefined {
	const adds = (change?.add ?? []).filter((key) => keyText(key) !== add);
	const removes = (change?.remove ?? []).filter((key) => key !== remove);
	const nextAdd = on ? [...adds, add] : adds;
	const nextRemove = on ? [...removes, remove] : removes;
	if (nextAdd.length === 0 && nextRemove.length === 0) return undefined;
	return {
		...(nextAdd.length === 0 ? {} : { add: nextAdd }),
		...(nextRemove.length === 0 ? {} : { remove: nextRemove }),
	};
}

/** Puts `change` under `command` in `target`, removing the command's entry when there is none. */
function setChange(target: StoredChanges, command: string, change: StoredChange | undefined): void {
	if (change === undefined) delete target[command];
	else target[command] = change;
}

/**
 * `changes` with the two send keys' roles reverted (`swappedOn`: Enter queues, Option/Alt+Enter steers) or Pi Roam's own
 * again: Send's default `enter` out and `alt+enter` in, Queue's default `alt+enter` out and `enter` in (or the
 * reverse). A new object; `changes` is not touched.
 */
export function withSwappedSendKeys(changes: StoredChanges, swappedOn: boolean): StoredChanges {
	const next: StoredChanges = { ...changes };
	setChange(next, SEND_COMMAND, swapped(changes[SEND_COMMAND], ALT_ENTER, ENTER, swappedOn));
	setChange(next, QUEUE_COMMAND, swapped(changes[QUEUE_COMMAND], ENTER, ALT_ENTER, swappedOn));
	return next;
}

/** Key changes as one comparable value: commands and keys sorted, so two equal changes compare equal. */
function canonical(changes: StoredChanges): unknown {
	return Object.keys(changes)
		.sort()
		.map((command) => {
			const change = changes[command] ?? {};
			return [command, (change.add ?? []).map(keyText).sort(), [...(change.remove ?? [])].sort()];
		});
}

/** Whether `a` and `b` are the same key changes, command for command and key for key. */
export function sameChanges(a: StoredChanges, b: StoredChanges): boolean {
	return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}
