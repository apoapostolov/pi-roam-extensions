// The one timer for the earliest of many times: setting a new time replaces the old timer, and setting none clears it,
// so a due routine that was paused or moved never rings at its old time.

import assert from "node:assert/strict";
import { it } from "node:test";
import { Alarm } from "../server/timer.ts";

it("rings once at the earliest set time and forgets a time that was replaced or cleared", (t) => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	let rings = 0;
	const alarm = new Alarm(() => {
		rings += 1;
	});
	alarm.set(Date.now() + 60_000);
	alarm.set(Date.now() + 120_000);
	t.mock.timers.tick(60_000);
	assert.equal(rings, 0, "the replaced time does not ring");
	t.mock.timers.tick(60_000);
	assert.equal(rings, 1, "the kept time rings");
	alarm.set(Date.now() + 60_000);
	alarm.set(undefined);
	t.mock.timers.tick(120_000);
	assert.equal(rings, 1, "a cleared alarm does not ring");
});
