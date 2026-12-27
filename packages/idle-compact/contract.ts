// The plugin's data contract: the per-conversation idle-compact state stored in Durable, its empty value, and the
// worker-served status object the composer's context popover reads live. Data only, so every facet (worker and page)
// can import it.

import {
	bool,
	editor,
	type IdOf,
	int,
	method,
	num,
	obj,
	opt,
	Session,
	SessionId,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { messages as pluginMessages } from "./messages.ts";
import { idleCompactPlugin } from "./plugin.ts";

/** The shape of a conversation's idle-compact state, as stored in `IdleCompactDoc` and served to the page. */
export const IdleCompactStateSchema = obj({
	epoch: int(),
	timerTaskId: int(),
	deadline: num(),
	pendingTaskId: int(),
	pendingEpoch: int(),
	lastWarmTaskId: int(),
	lastWarmProvider: str(),
	lastWarmModelId: str(),
	lastWarmInput: num(),
	lastWarmOutput: num(),
	lastWarmCacheRead: num(),
	lastWarmCacheWrite: num(),
	lastWarmCostUsd: num(),
	lastBefore: num(),
	lastAfter: num(),
	lastTtlMs: num(),
	lastCompactionAt: num(),
	lastSkipReason: str(),
	compactions: int(),
	spentUsd: num(),
	savedUsd: num(),
});

/** A conversation's idle-compact state. */
export type IdleCompactState = Static<typeof IdleCompactStateSchema>;

/** The value before anything was scheduled or compacted in the conversation. */
export function emptyIdleCompactState(): IdleCompactState {
	return {
		epoch: 0,
		timerTaskId: 0,
		deadline: 0,
		pendingTaskId: 0,
		pendingEpoch: 0,
		lastWarmTaskId: 0,
		lastWarmProvider: "",
		lastWarmModelId: "",
		lastWarmInput: 0,
		lastWarmOutput: 0,
		lastWarmCacheRead: 0,
		lastWarmCacheWrite: 0,
		lastWarmCostUsd: 0,
		lastBefore: 0,
		lastAfter: 0,
		lastTtlMs: 0,
		lastCompactionAt: 0,
		lastSkipReason: "",
		compactions: 0,
		spentUsd: 0,
		savedUsd: 0,
	};
}

/** The default auto-compact threshold, as a percentage of the model's context window. */
export const DEFAULT_AUTO_COMPACT_PERCENT = 60;

/** The allowed auto-compact threshold range, percent of context window. */
export const AUTO_COMPACT_PERCENT_MIN = 10;
export const AUTO_COMPACT_PERCENT_MAX = 95;

/** The auto-compact threshold schema: a whole percent of the model's context window. */
export const AutoCompactPercent = int({ min: AUTO_COMPACT_PERCENT_MIN, max: AUTO_COMPACT_PERCENT_MAX });

/**
 * The plugin's settings (`apo.idle-compact.settings`), one seeded configuration thing in Pi: whether idle compaction is
 * on and the percentage of the model's context window at which it runs. Read by people; edited with Edit.
 */
export const IdleSettingsKind = idleCompactPlugin.thing("settings", {
	version: 1,
	state: { enabled: bool(), autoCompactPercent: int() },
	methods: {
		/** Turns automatic idle compaction on or off; answers the value now. */
		setEnabled: method(obj({ enabled: bool() }), bool()),
		/** Sets the auto-compact threshold, a percent of the context window (10–95); answers the value now. */
		setAutoCompactPercent: method(obj({ percent: AutoCompactPercent }), AutoCompactPercent),
	},
	ticks: {
		read: {
			label: pluginMessages.message("tickRead"),
			gives: ["enabled", "autoCompactPercent"],
			atLeast: viewer,
		},
		use: {
			label: pluginMessages.message("tickUse"),
			for: "agents",
			gives: ["read"],
			atLeast: viewer,
		},
		edit: {
			label: pluginMessages.message("tickEdit"),
			for: "people",
			gives: ["read", "setEnabled", "setAutoCompactPercent"],
			atLeast: editor,
		},
	},
	input: obj({ enabled: opt(bool()), autoCompactPercent: opt(AutoCompactPercent) }),
	seed: { name: "Idle Compact", input: {} },
});

/** A settings thing's id. */
export type IdleSettingsId = IdOf<typeof IdleSettingsKind>;

/**
 * A conversation's idle-compact status, served on its session's worker and admitted by the caller's session access
 * (Read gives `info`).
 */
export const IdleCompactStatus = idleCompactPlugin.remote("status", {
	version: 1,
	params: { session: SessionId, conversation: ConversationKey },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: { info: IdleCompactStateSchema },
	methods: {},
	ticks: {
		read: { gives: ["info"] },
	},
});
