// The person's key changes with the two send keys' roles reverted and back: Send on alt+enter and Queue on enter while
// swapped, neither entry left once Pi Roam's own roles are back, and every other command and key the person changed is
// kept.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { StoredChanges } from "@earendil-works/pi-roam/v1/commands";
import { QUEUE_COMMAND, SEND_COMMAND, sameChanges, withSwappedSendKeys } from "../send-keys.ts";

it("swaps Enter and Option/Alt+Enter, and takes the entries out again", () => {
	const swapped = withSwappedSendKeys({}, true);
	assert.deepEqual(swapped, {
		[SEND_COMMAND]: { add: ["alt+enter"], remove: ["enter"] },
		[QUEUE_COMMAND]: { add: ["enter"], remove: ["alt+enter"] },
	});
	// Asking again for the same roles changes nothing, and the old changes are untouched.
	const none: StoredChanges = {};
	const once = withSwappedSendKeys(none, true);
	assert.equal(none[SEND_COMMAND], undefined);
	assert.deepEqual(withSwappedSendKeys(once, true), once);
	// Back to Pi Roam's own: both entries go, nothing else is left.
	assert.deepEqual(withSwappedSendKeys(once, false), {});
	assert.deepEqual(withSwappedSendKeys({}, false), {});
});

it("keeps the person's other commands and other keys of the two commands", () => {
	const theirs: StoredChanges = {
		[SEND_COMMAND]: { add: ["mod+shift+s"] },
		"pi.transcript.stop": { add: ["mod+period"] },
	};
	const swapped = withSwappedSendKeys(theirs, true);
	assert.deepEqual(swapped, {
		[SEND_COMMAND]: { add: ["mod+shift+s", "alt+enter"], remove: ["enter"] },
		[QUEUE_COMMAND]: { add: ["enter"], remove: ["alt+enter"] },
		"pi.transcript.stop": { add: ["mod+period"] },
	});
	// Back to Pi Roam's own: Caretaker's keys go, theirs stay.
	assert.deepEqual(withSwappedSendKeys(swapped, false), theirs);
	// A key of theirs stored with args under our key's text counts as ours and goes.
	const withArgs: StoredChanges = {
		[SEND_COMMAND]: { add: [{ key: "alt+enter", args: { when: "now" } }] },
	};
	assert.deepEqual(withSwappedSendKeys(withArgs, false), {});
});

it("compares two key changes command for command and key for key", () => {
	const a: StoredChanges = {
		[SEND_COMMAND]: { add: ["alt+enter"], remove: ["enter"] },
		[QUEUE_COMMAND]: { add: ["enter"], remove: ["alt+enter"] },
	};
	const b: StoredChanges = {
		[QUEUE_COMMAND]: { remove: ["alt+enter"], add: ["enter"] },
		[SEND_COMMAND]: { remove: ["enter"], add: ["alt+enter"] },
	};
	assert.equal(sameChanges(a, b), true);
	assert.equal(sameChanges(a, {}), false);
	assert.equal(sameChanges({}, {}), true);
	assert.equal(
		sameChanges({ [SEND_COMMAND]: { add: ["alt+enter"] } }, { [SEND_COMMAND]: { add: ["alt+enter"], remove: [] } }),
		true,
	);
});
