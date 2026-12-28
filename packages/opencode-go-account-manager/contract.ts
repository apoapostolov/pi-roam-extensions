// The pool kind (`apo.opencode-go-account-manager.pool`) and the shapes its facets share: the OpenCode Go keys of this Pi,
// their last usage and which key is in use. The key values themselves live in Pi's vault (Secrets), never here: a key
// in state is its label, an id and a hint of its last characters.

import {
	admin,
	arr,
	EpochMs,
	type IdOf,
	int,
	method,
	nul,
	num,
	obj,
	oneOf,
	participant,
	Server,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { opencodeGoAccountManagerPlugin } from "./plugin.ts";

/** The default remaining-quota threshold (percent): at or below it in any window the active key is rotated away. */
export const DEFAULT_THRESHOLD = 15;

/** How often the pool checks every key (minutes), as the Settings picker offers it. */
export const INTERVAL_CHOICES = [2, 5, 10, 30, 60] as const;
/** The default check interval (minutes). */
export const DEFAULT_INTERVAL_MIN = 10;

/** How long a manual key choice holds (days), as the Settings picker offers it. */
export const MANUAL_DAY_CHOICES = [1, 3, 7, 14, 30] as const;
/** The default time a manual key choice holds (days). */
export const DEFAULT_MANUAL_DAYS = 3;

/** When the pill shows a window: 0 always, else only while its remaining quota is under this percent. */
export const SHOW_BELOW = [0, 50, 20, 10] as const;
/** The default "show below" threshold of the 5-hour window (percent left). */
export const DEFAULT_ROLLING_BELOW = 50;
/** The default "show below" threshold of the week window (percent left). */
export const DEFAULT_WEEKLY_BELOW = 50;

/** A key's use of one quota window, as OpenCode Go's usage endpoint reports it: percent used (0–100), its status, when it resets (0: none given). */
export const WindowUse = obj({ percent: num(), status: str(), resetsAt: EpochMs });
export type WindowUse = Static<typeof WindowUse>;

/** A key's use in its three windows: rolling (5 hours), weekly and monthly. */
export const KeyUsage = obj({ rolling: WindowUse, weekly: WindowUse, monthly: WindowUse });
export type KeyUsage = Static<typeof KeyUsage>;

/**
 * One key of the pool: its label, the email of its account (empty when not given), a hint (the last 4 characters of
 * the key), the day of the month its quota renews (0: not set, 1–31) and its last check. "ok" when the last check
 * read its usage, "error" when it failed (the fresh info in `error`), "unknown" before the first check.
 */
export const KeyInfo = obj({
	id: str(),
	label: str(),
	account: str(),
	hint: str(),
	renewDay: int(),
	addedAt: EpochMs,
	checkedAt: EpochMs,
	state: oneOf("ok", "error", "unknown"),
	error: str(),
	usage: union([KeyUsage, nul()]),
});
export type KeyInfo = Static<typeof KeyInfo>;

/** The pool's stored state, as the page reads it (the key values are not in it). */
const poolFields = {
	keys: arr(KeyInfo),
	active: str(),
	manualKey: str(),
	manualUntil: EpochMs,
	manualDays: int(),
	threshold: int(),
	intervalMin: int(),
	rollingBelow: int(),
	weeklyBelow: int(),
	checkedAt: EpochMs,
	rotatedAt: EpochMs,
	lastError: str(),
};

export const PoolData = obj(poolFields);
export type PoolData = Static<typeof PoolData>;

/**
 * The OpenCode Go key pool: one seeded thing in Pi (`apo.opencode-go-account-manager.pool`). Its server checks every key's
 * quota every 10 minutes, keeps the OpenCode Go model provider on the chosen key and rotates away from a key that
 * is close to a limit. Read shows the keys and their usage. Manage (Participant) removes keys, edits their labels,
 * account emails and renewal days, sets the thresholds, the check interval, the pill's windows and the manual hold,
 * and asks for a check now. Only the Pi's owner (Admin) adds keys, picks a manual key or forces a rotation: those
 * change what the owner's Pi signs in with.
 *
 * Version 7: the owner-only `own` tick for adding, picking and rotating keys (Manage no longer carries those).
 * The pool's stored state is unchanged from version 6; older pools still migrate in the store (`store.ts`: the
 * `pools` table, version 6).
 */
export const PoolKind = opencodeGoAccountManagerPlugin.thing("pool", {
	version: 7,
	seed: { name: "OpenCode Go Account Manager", input: {} },
	state: poolFields,
	methods: {
		/** Adds a key to the pool: its value goes to Pi's vault (Secrets). Answers the key's stored row (label, hint, quota). */
		addKey: method(
			obj({ label: str({ min: 1, max: 80 }), key: str({ min: 8, max: 400 }), account: str({ max: 200 }) }),
			KeyInfo,
		),
		/** Removes key `id` from the pool and its value from Pi's vault. */
		removeKey: method(obj({ id: str({ min: 1, max: 80 }) })),
		/** Renames key `id` and sets the email of its account (empty: none). */
		renameKey: method(
			obj({ id: str({ min: 1, max: 80 }), label: str({ min: 1, max: 80 }), account: str({ max: 200 }) }),
		),
		/** Sets the day of the month (1–31) key `id` renews its quota; 0 clears it. */
		setRenewDay: method(obj({ id: str({ min: 1, max: 80 }), day: int({ min: 0, max: 31 }) })),
		/** Sets the remaining-quota threshold (percent): at or below it in any window the active key is rotated away. */
		setThreshold: method(obj({ threshold: int({ min: 0, max: 90 }) })),
		/** Sets how often the pool checks every key, in minutes. */
		setIntervalMin: method(obj({ minutes: int({ min: 1, max: 1440 }) })),
		/** Forces key `id` to be the active key and keeps it as the manual choice until the hold runs out. */
		selectKey: method(obj({ id: str({ min: 1, max: 80 }) })),
		/** Sets how long a manual key choice holds, in days. */
		setManualDays: method(obj({ days: int({ min: 1, max: 365 }) })),
		/** Sets when the pill shows the 5-hour window: 0 always, else only when under this percent left. */
		setRollingBelow: method(obj({ value: int({ min: 0, max: 100 }) })),
		/** Sets when the pill shows the week window: 0 always, else only when under this percent left. */
		setWeeklyBelow: method(obj({ value: int({ min: 0, max: 100 }) })),
		/** Checks every key's quota now and rotates if needed. */
		checkNow: method(),
		/** Rotates Pi's OpenCode Go model provider to the key with the most remaining quota now. */
		rotateNow: method(),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: [
				"keys",
				"active",
				"manualKey",
				"manualUntil",
				"manualDays",
				"threshold",
				"intervalMin",
				"rollingBelow",
				"weeklyBelow",
				"checkedAt",
				"rotatedAt",
				"lastError",
			],
			atLeast: viewer,
		},
		manage: {
			label: messages.message("tickManage"),
			gives: [
				"read",
				"removeKey",
				"renameKey",
				"setRenewDay",
				"setThreshold",
				"setIntervalMin",
				"setRollingBelow",
				"setWeeklyBelow",
				"setManualDays",
				"checkNow",
			],
			atLeast: participant,
		},
		/** Only the Pi's owner (Admin): adding a key, making one the active manual key, or forcing a rotation (which signs the owner's provider in with that key). */
		own: {
			label: messages.message("tickOwn"),
			gives: ["read", "addKey", "selectKey", "rotateNow"],
			atLeast: admin,
		},
	},
});

/** The pool thing's id. */
export type PoolId = IdOf<typeof PoolKind>;
export const PoolId = str<PoolId>();

/** The pool's state as the page reads it, live, for the owner: the title bar pill holds it. Version 6 adds the manual choice. */
export const PoolView = opencodeGoAccountManagerPlugin.remote("quota", {
	version: 6,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { pool: str(), ...poolFields },
	methods: {},
});
