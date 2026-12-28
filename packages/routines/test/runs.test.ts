// The window a routine's runs line keeps: the runs of the last hours, newest first as they are stored, and none
// older than the window.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { Run } from "../contract.ts";
import { runsInWindow } from "../runs.ts";

const HOUR = 3_600_000;
const run = (at: number, text: string): Run => ({ at: at as Run["at"], ending: "post", text });

it("keeps the runs within the window, newest first, and drops the older ones", () => {
	const now = 1_000 * HOUR;
	const recent = [run(now - HOUR, "one"), run(now - 30 * HOUR, "thirty"), run(now - 60 * HOUR, "sixty")];
	assert.deepEqual(
		runsInWindow(recent, 48, now).map(({ text }) => text),
		["one", "thirty"],
	);
	assert.deepEqual(
		runsInWindow(recent, 72, now).map(({ text }) => text),
		["one", "thirty", "sixty"],
	);
	assert.deepEqual(runsInWindow(recent, 48, now).map(({ text }) => text).length, 2);
	assert.deepEqual(runsInWindow([], 48, now), []);
	// A run exactly at the edge of the window is kept.
	assert.deepEqual(
		runsInWindow([run(now - 48 * HOUR, "edge")], 48, now).map(({ text }) => text),
		["edge"],
	);
});
