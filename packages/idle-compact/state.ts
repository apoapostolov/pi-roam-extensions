// The plugin's per-conversation document in Durable: the idle timer's current epoch and task, the pending compaction
// this plugin started, the latest warm summary's measured usage, and the conversation's compaction ledger. One small
// document, rewritten whole on each change; a fork starts empty.

import { defineDoc } from "@earendil-works/pi-roam/v1/worker";
import { emptyIdleCompactState, type IdleCompactState } from "./contract.ts";
import { idleCompactPlugin } from "./plugin.ts";

export type { IdleCompactState } from "./contract.ts";

/** A conversation's idle-compact state document. */
export const IdleCompactDoc = defineDoc<IdleCompactState>({
	kind: idleCompactPlugin.id("state"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => emptyIdleCompactState(),
	checkpointWhen: () => true,
});
