// The page hold applying Caretaker's "Enter and Option+Enter" option to the signed-in person's keys: while the setting
// is swapped, the person's key preference has Send on alt+enter and Queue on enter; with Pi Roam's own roles, the
// entries Caretaker added go again. Every other command's and key's change the person made stays as it is. A write is
// asked for only while the stored changes differ from what the option asks, and once per ask, so a refusal (the keys
// editor's plugin off, a keybindings file that holds another version) is not retried in a loop. The Send menu over the
// send button (right click or long press) writes Pi Roam's own key hints, Steer on Enter and Queue on Option/Alt+Enter,
// as fixed words: while swapped its two items' hints are swapped too, so the menu says what the keys do now.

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
	return <SendMenuHints swapped={swapped} />;
}

/** Pi Roam's Send menu (the popup over the send button) and its two items whose key hints Caretaker reverses. */
const SEND_MENU = "[data-composer-send-menu]";
const STEER_ITEM = '[data-composer-send-as="steer"]';
const QUEUE_ITEM = '[data-composer-send-as="followUp"]';
/** Marks a menu whose hints Caretaker swapped, so watching the page never swaps the same menu twice. */
const SWAPPED_MARK = "data-caretaker-send-hints-swapped";

/** An item's keyboard shortcut (the `kbd` holding its key caps), or null when the menu draws none. */
function shortcutOf(item: Element | null): HTMLElement | null {
	const key = item?.querySelector<HTMLElement>("kbd kbd");
	return key === undefined || key === null ? null : key.parentElement;
}

/**
 * `menu`'s two key hints the other way (`on`: Steer on Option/Alt+Enter, Queue on Enter) or Pi Roam's own again: the
 * two shortcuts' key caps are swapped, each menu once (marked). The other item (Send to Pi / Send to people) stays.
 */
function swapHintCaps(menu: HTMLElement, on: boolean): void {
	if (menu.hasAttribute(SWAPPED_MARK) === on) return;
	const steer = shortcutOf(menu.querySelector(STEER_ITEM));
	const queue = shortcutOf(menu.querySelector(QUEUE_ITEM));
	if (steer === null || queue === null) return;
	const steerCaps = steer.innerHTML;
	steer.innerHTML = queue.innerHTML;
	queue.innerHTML = steerCaps;
	if (on) menu.setAttribute(SWAPPED_MARK, "");
	else menu.removeAttribute(SWAPPED_MARK);
}

/**
 * Puts the Send menu's key hints the other way while the option is swapped. The menu is Pi Roam's own DOM, mounted as
 * it opens, so while swapped the page is watched for it (nothing is watched with Pi Roam's own roles) and each menu
 * found is patched at once, before it paints; a menu still open when the option goes back is put back as Pi's own.
 */
function SendMenuHints({ swapped }: { readonly swapped: boolean }) {
	useEffect(() => {
		const shown = document.querySelector<HTMLElement>(SEND_MENU);
		if (shown !== null) swapHintCaps(shown, swapped);
		if (!swapped) return;
		const patch = () => {
			for (const menu of document.querySelectorAll<HTMLElement>(SEND_MENU)) swapHintCaps(menu, true);
		};
		const observer = new MutationObserver(patch);
		observer.observe(document.body, { childList: true, subtree: true });
		return () => {
			observer.disconnect();
			for (const menu of document.querySelectorAll<HTMLElement>(`${SEND_MENU}[${SWAPPED_MARK}]`)) {
				swapHintCaps(menu, false);
			}
		};
	}, [swapped]);
	return null;
}

/** The preference's value as key changes: an object of command entries, `{}` for anything else. */
function changesOf(value: unknown): StoredChanges {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as StoredChanges) : {};
}
