// The genui switches' pure rules: the four groups cover every block kind once, a flip leaves the other switches
// alone, a group flip turns all its kinds on or off, the old stored value migrates, and the catalog and guide list
// only the kinds switched on.

import assert from "node:assert/strict";
import { it } from "node:test";
import { BLOCK_GROUP_IDS, BLOCK_GROUPS, BLOCK_KINDS, groupKinds, isBlockKind, TOOL_SWITCHES } from "../blocks.ts";
import { catalogText } from "../catalog.ts";
import { GENUI_SWITCHES } from "../contract.ts";
import { genuiInstructions } from "../guide.ts";
import { toShowInput } from "../parse.ts";
import { flipGroup, flipSwitch, inOrder, migrateSwitches } from "../server.ts";

it("puts every block kind in one of four groups", () => {
	assert.equal(BLOCK_GROUPS.length, 4);
	const seen = new Map<string, string>();
	for (const group of BLOCK_GROUPS) {
		for (const kind of group.kinds) {
			assert.equal(seen.get(kind), undefined, `${kind} is in two groups`);
			seen.set(kind, group.id);
		}
	}
	assert.deepEqual([...seen.keys()].sort(), [...BLOCK_KINDS].sort());
	assert.deepEqual(BLOCK_GROUP_IDS, ["basics", "data", "explain", "interactive"]);
	assert.equal(isBlockKind("chart"), true);
	assert.equal(isBlockKind("show"), false);
	assert.deepEqual(groupKinds("nope"), []);
});

it("lists show first, then the block kinds, each once", () => {
	assert.equal(GENUI_SWITCHES[0], "show");
	assert.equal(GENUI_SWITCHES[1], "ideas");
	assert.equal(GENUI_SWITCHES[2], "advancedCharts");
	assert.equal(GENUI_SWITCHES.length, BLOCK_KINDS.length + 3 + TOOL_SWITCHES.length);
	assert.equal(new Set(GENUI_SWITCHES).size, GENUI_SWITCHES.length);
});

it("flips one switch and leaves the others as they were", () => {
	assert.deepEqual(flipSwitch([], "chart", false), ["chart"]);
	assert.deepEqual(flipSwitch(["chart", "form"], "chart", true), ["form"]);
	assert.deepEqual(flipSwitch(["form"], "chart", false), ["chart", "form"]);
	assert.deepEqual(flipSwitch(["show"], "chart", false), ["show", "chart"]);
});

it("flips a whole group on or off, keeping the rest", () => {
	assert.deepEqual(flipGroup([], "interactive", false), [
		"checklist",
		"form",
		"actions",
		"suggestions",
		"button",
		"calendar_add",
	]);
	assert.deepEqual(flipGroup(["show", "chart"], "interactive", false), [
		"show",
		"chart",
		"checklist",
		"form",
		"actions",
		"suggestions",
		"button",
		"calendar_add",
	]);
	assert.deepEqual(flipGroup(["show", "chart", "form", "actions"], "interactive", true), ["show", "chart"]);
});

it("orders switches as Settings lists them and drops names it doesn't know", () => {
	assert.deepEqual(inOrder(["timeline", "show", "nope"]), ["show", "timeline"]);
});

it("migrates the old one-switch value to the block switches", () => {
	assert.deepEqual(migrateSwitches([], 1), []);
	assert.deepEqual(migrateSwitches(["show", "manage"], 1), ["show"]);
	assert.deepEqual(migrateSwitches(["form", "bogus", "chart"], 1), ["chart", "form"]);
	assert.deepEqual(migrateSwitches({ old: true }, 1), []);
	// Version 2 (before the photos kind): its names kept, the new kind on.
	assert.deepEqual(migrateSwitches(["show", "chart", "manage"], 2), ["show", "chart"]);
	assert.deepEqual(migrateSwitches([], 3), []);
	assert.deepEqual(migrateSwitches(["chart"], 4), ["chart"]);
	assert.deepEqual(migrateSwitches(["chart", "boards"], 5), ["chart", "boards"]);
	assert.deepEqual(migrateSwitches(["chart", "dashboard"], 6), ["chart", "dashboard"]);
	assert.deepEqual(migrateSwitches(["chart", "ideas"], 7), ["ideas", "chart"]);
	assert.deepEqual(migrateSwitches(["chart", "advancedCharts"], 8), ["advancedCharts", "chart"]);
	assert.deepEqual(migrateSwitches(["chart"], 9), []);
});

it("lists only the block kinds switched on in the catalog and the guide", () => {
	const small = catalogText(["chart", "table"]);
	assert.match(small, /chart \(/);
	assert.match(small, /table \(/);
	assert.doesNotMatch(small, /checklist \(/);
	const guide = genuiInstructions(["heading", "text"]);
	assert.match(guide, /Block kinds on here \(2\): heading, text\./);
	assert.match(guide, /block_guide\(\{ kind \}\)/);
	assert.doesNotMatch(guide.split("Block kinds on here")[1] ?? "", /chart/);
	assert.match(genuiInstructions([]), /No block kinds are switched on here/);
	// With the advanced charts switch off the kinds on here say which chart kinds may be used.
	const basic = genuiInstructions(["chart"], false);
	assert.match(basic, /Advanced chart kinds \(combo, scatter/);
	assert.match(basic, /chart takes line, bar, hbar, area, pie, donut or stacked/);
	assert.doesNotMatch(genuiInstructions(["chart"], true), /Advanced chart kinds/);
});

it("refuses a board that uses a block switched off here, naming what may be drawn", () => {
	const parsed = toShowInput(
		{ blocks: [{ type: "chart", kind: "bar", x: ["A"], series: [{ name: "S", data: [1] }] }] },
		{ enabled: ["heading", "table"] },
	);
	assert.equal(parsed.kind, "refused");
	if (parsed.kind !== "refused") return;
	assert.match(parsed.problem, /^Not drawn\. These blocks are switched off here: chart\./);
	assert.match(parsed.problem, /Blocks you can draw here: heading, table\./);
	const none = toShowInput({ blocks: [{ type: "text", text: "x" }] }, { enabled: [] });
	assert.equal(none.kind, "refused");
	if (none.kind === "refused") assert.match(none.problem, /write the answer as text instead/);
	const ok = toShowInput({ blocks: [{ type: "text", text: "x" }] }, { enabled: ["text"] });
	assert.equal(ok.kind, "ok");
});

it("groups cover the agent tools too: flipGroup flips a tool group in Settings order", () => {
	const off = flipGroup([], "lookup", false);
	assert.deepEqual(off, [
		"find_photos",
		"check_render_capability",
		"block_guide",
		"market_history",
		"videos",
		"recipes",
		"prompt_ideas",
	]);
	assert.deepEqual(flipGroup(off, "lookup", true), []);
	const work = flipGroup([], "work", false);
	assert.deepEqual(work, ["save_recipe", "boards", "board_page", "assistant", "standin_photos", "dashboard"]);
	assert.deepEqual(inOrder(["boards", "show"]), ["show", "boards"]);
	assert.deepEqual(flipSwitch([], "boards", false), ["boards"]);
});
