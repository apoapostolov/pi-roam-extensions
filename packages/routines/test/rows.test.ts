// The routines table's row shape: the columns hold what the clock and the session queries need and the rest is JSON;
// a row shows the whole routine again, the next run is the schedule's next time or never (0), and only the last ten
// runs are kept with each text cut at 4,000 characters.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { Routine } from "../contract.ts";
import { countUnread, following, NEVER, type Row, Rows, remember, restOf, shown } from "../server/rows.ts";

const routine = (over: Partial<Routine> = {}): Routine => ({
	id: "r1",
	session: "s1" as Routine["session"],
	name: "News",
	schedule: "every 30m",
	zone: "UTC",
	script: "return {}",
	memory: "{}",
	tool: "codemode",
	conversation: 0,
	prompt: "",
	inChat: false,
	state: "on",
	why: "",
	paused: false,
	nextAt: 1_000 as Routine["nextAt"],
	runs: 0,
	quiet: 0,
	recent: [],
	...over,
});

it("shows a stored row as the whole routine again", () => {
	const { id, session, name, ...rest } = routine();
	const row: Row = {
		id,
		session,
		name,
		paused: false,
		nextAt: 1_000 as Row["nextAt"],
		failures: 0,
		anchor: 0 as Row["anchor"],
		rest: JSON.stringify(rest),
	};
	assert.deepEqual(shown(row), routine());
	assert.deepEqual(restOf(row.rest), rest);
	assert.equal(Rows.name, "apo.routines.routines", "the table lives under the plugin's name");
});

it("counts unread runs that said something since the page was last opened", () => {
	const run = (ending: Routine["recent"][number]["ending"], at: number) => ({
		at: at as Routine["recent"][number]["at"],
		ending,
		text: "",
	});
	const routines = [
		routine({ recent: [run("post", 400), run("quiet", 350), run("wake", 300), run("failed", 200)] }),
		routine({ id: "r2", state: "declined", recent: [run("post", 450)] }),
	];
	assert.equal(countUnread(routines, 100), 3, "post, wake and failed after the mark count; quiet never does");
	assert.equal(countUnread(routines, 250), 2, "runs at or before the mark are read");
	assert.equal(countUnread(routines, 500), 0);
	assert.equal(countUnread([], 0), 0);
});

it("gives the next run as its time, or never when the schedule has none left", () => {
	const now = Date.UTC(2026, 11, 28, 10, 0, 0);
	assert.equal(following(routine(), now, now), now + 30 * 60_000);
	assert.equal(following(routine({ schedule: "at 2020-01-01T00:00" }), now, now), NEVER);
});

it("keeps the newest ten runs with each text cut at 4,000 characters", () => {
	const long = { at: 1 as Routine["nextAt"], ending: "post" as const, text: "x".repeat(5_000) };
	const first = remember([], long);
	assert.equal(first.length, 1);
	assert.equal(first[0]?.text.length, 4_000);
	let kept = first;
	for (let at = 2; at <= 12; at++)
		kept = remember(kept, { at: at as Routine["nextAt"], ending: "quiet", text: `run ${at}` });
	assert.equal(kept.length, 10);
	assert.deepEqual(
		kept.map(({ text }) => text),
		["run 12", "run 11", "run 10", "run 9", "run 8", "run 7", "run 6", "run 5", "run 4", "run 3"],
	);
});
