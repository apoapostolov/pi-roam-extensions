import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { BLOCK_KINDS, TOOL_GROUPS, TOOL_SWITCHES } from "../blocks.ts";
import { GENUI_SWITCHES } from "../contract.ts";

const read = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

it("every agent tool has its own switch and a group, and the settings expose each with a label and a line", () => {
	assert.deepEqual(GENUI_SWITCHES.slice(0, 1), ["show"]);
	assert.deepEqual(GENUI_SWITCHES.slice(1, 2), ["ideas"]);
	assert.deepEqual(GENUI_SWITCHES.slice(2, BLOCK_KINDS.length + 2), BLOCK_KINDS);
	assert.deepEqual(GENUI_SWITCHES.slice(BLOCK_KINDS.length + 2), TOOL_SWITCHES);
	const grouped = new Map<string, string>();
	for (const group of TOOL_GROUPS) {
		for (const tool of group.tools) {
			assert.ok(!grouped.has(tool), `${tool} is in two tool groups`);
			grouped.set(tool, group.id);
		}
	}
	assert.equal(grouped.size, TOOL_SWITCHES.length);
	for (const tool of TOOL_SWITCHES) assert.ok(grouped.has(tool), `${tool} is in no tool group`);
	const settings = read("settings.tsx");
	const messages = read("messages.ts");
	for (const tool of TOOL_SWITCHES) {
		const m = new RegExp(`\\b${tool}: \\["(\\w+)", "(\\w+)"\\]`).exec(settings);
		assert.ok(m !== null, `${tool} has no words in the settings part`);
		const label = m?.[1] ?? "";
		const line = m?.[2] ?? "";
		const count = (key: string) => messages.split(new RegExp(`\\b${key}:`)).length - 1;
		assert.ok(count(label) >= 2, `${label} (en + de)`);
		assert.ok(count(line) >= 2, `${line} (en + de)`);
		assert.ok(settings.includes(`${tool}:`));
	}
	for (const key of [
		"toolGroupLookupTitle",
		"toolGroupLookupLine",
		"toolGroupWorkTitle",
		"toolGroupWorkLine",
		"toolsHeading",
	]) {
		assert.ok(settings.includes(`"${key}"`), `${key} used in settings`);
		assert.ok(messages.split(`${key}:`).length - 1 >= 2, `${key} (en + de)`);
	}
	assert.ok(GENUI_SWITCHES.includes("find_photos") && GENUI_SWITCHES.includes("boards"));
});

import { GENUI_DASHBOARD } from "../names.ts";
import { dashboardTool } from "../tools.ts";

it("the dashboard tool is named and sits in the work tool group", async () => {
	assert.equal(GENUI_DASHBOARD, "apo__genui__tools__dashboard");
	assert.equal(dashboardTool().name, GENUI_DASHBOARD);
	const { TOOL_GROUPS, TOOL_SWITCHES } = await import("../blocks.ts");
	assert.ok(TOOL_SWITCHES.includes("dashboard"));
	assert.ok(TOOL_GROUPS.some((group) => group.id === "work" && group.tools.includes("dashboard")));
});
