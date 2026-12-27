// The pool kind (`apo.opencode-go-account-manager.pool`) and the shapes its facets share: the OpenCode Go keys of this Pi,
// their last usage and which key is in use. The key values themselves live in Pi's vault (Secrets), never here: a key
// in state is its label, an id and a hint of its last characters.

import {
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
	threshold: int(),
	checkedAt: EpochMs,
	rotatedAt: EpochMs,
	lastError: str(),
};

export const PoolData = obj(poolFields);
export type PoolData = Static<typeof PoolData>;

/**
 * The OpenCode Go key pool: one seeded thing in Pi (`apo.opencode-go-account-manager.pool`). Its server checks every key's
 * quota every 10 minutes, keeps the OpenCode Go model provider on the key with the most remaining quota and rotates
 * away from a key that is close to a limit. Read shows the keys and their usage; Manage (Participant) adds and
 * removes keys, sets the threshold and asks for a check or a rotation now.
 *
 * Version 3: a key's account email (`account`); `addKey` and `renameKey` carry it. Older pools migrate in the store
 * (`store.ts`: the `pools` table, version 3).
 */
export const PoolKind = opencodeGoAccountManagerPlugin.thing("pool", {
	version: 3,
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
		/** Checks every key's quota now and rotates if needed. */
		checkNow: method(),
		/** Rotates Pi's OpenCode Go model provider to the key with the most remaining quota now. */
		rotateNow: method(),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["keys", "active", "threshold", "checkedAt", "rotatedAt", "lastError"],
			atLeast: viewer,
		},
		manage: {
			label: messages.message("tickManage"),
			gives: ["read", "addKey", "removeKey", "renameKey", "setRenewDay", "setThreshold", "checkNow", "rotateNow"],
			atLeast: participant,
		},
	},
});

/** The pool thing's id. */
export type PoolId = IdOf<typeof PoolKind>;
export const PoolId = str<PoolId>();

/** The pool's state as the page reads it, live, for the owner: the title bar pill holds it. Version 3 adds a key's account email. */
export const PoolView = opencodeGoAccountManagerPlugin.remote("quota", {
	version: 3,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { pool: str(), ...poolFields },
	methods: {},
});
