// The dialog's open store: opening, closing, the same target twice, and subscriber notifications.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { closeHighlight, highlightTarget, openHighlight, subscribeHighlight } from "../store.ts";

afterEach(() => closeHighlight());

it("opens, reports and closes the dialog's target", () => {
	assert.equal(highlightTarget(), undefined);
	openHighlight({ session: "s1", name: "Fix login" });
	assert.deepEqual(highlightTarget(), { session: "s1", name: "Fix login" });
	openHighlight({ session: "s2", name: "Review API" });
	assert.deepEqual(highlightTarget(), { session: "s2", name: "Review API" });
	closeHighlight();
	assert.equal(highlightTarget(), undefined);
});

it("notifies subscribers on changes only, and stops after they unsubscribe", () => {
	let calls = 0;
	const stop = subscribeHighlight(() => {
		calls += 1;
	});
	openHighlight({ session: "s1", name: "Fix login" });
	assert.equal(calls, 1);
	openHighlight({ session: "s1", name: "Fix login" });
	assert.equal(calls, 1, "the same target again changes nothing");
	closeHighlight();
	assert.equal(calls, 2);
	closeHighlight();
	assert.equal(calls, 2, "closing a closed dialog changes nothing");
	stop();
	openHighlight({ session: "s2", name: "Review API" });
	assert.equal(calls, 2);
});
