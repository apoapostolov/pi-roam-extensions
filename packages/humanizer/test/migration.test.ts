// The settings value's version 2 migration: a version 1 value keeps its register, its em dash rule and its words,
// and starts with nothing switched off and no exceptions; malformed old values migrate as the defaults, and a
// version 2 value keeps what it holds.

import assert from "node:assert/strict";
import { it } from "node:test";
import { DEFAULT_REGISTERS } from "../contract.ts";
import { DEFAULT_SETTINGS_VALUE, migrateSettings, migrateSwitches } from "../server.ts";

const DEFAULTS = {
	context: "auto",
	registers: DEFAULT_REGISTERS.map((row) => ({ ...row })),
	proseEmDash: false,
	bannedWords: [],
	off: [],
	exceptions: [],
};

it("carries the defaults as the value a missing or malformed seed reads", () => {
	assert.deepEqual(DEFAULT_SETTINGS_VALUE, DEFAULTS);
});

it("migrates a version 1 value: the register, the em dash rule and the words kept, nothing off and no exceptions", () => {
	assert.deepEqual(migrateSettings({ context: "docs", proseEmDash: true, bannedWords: ["leverage"] }, 1), {
		context: "docs",
		registers: DEFAULT_REGISTERS.map((row) => ({ ...row })),
		proseEmDash: true,
		bannedWords: ["leverage"],
		off: [],
		exceptions: [],
	});
	assert.deepEqual(migrateSettings({ context: "blog", proseEmDash: false, bannedWords: [] }, 1), {
		...DEFAULTS,
		context: "blog",
	});
});

it("migrates a malformed old value as the defaults", () => {
	assert.deepEqual(migrateSettings(null, 1), DEFAULTS);
	assert.deepEqual(migrateSettings({}, 1), DEFAULTS);
	assert.deepEqual(migrateSettings({ context: "nonsense", proseEmDash: "yes", bannedWords: "leverage" }, 1), DEFAULTS);
});

it("keeps a version 2 value's own settings, normalising what is written", () => {
	assert.deepEqual(
		migrateSettings(
			{
				context: "technical-blog",
				proseEmDash: true,
				bannedWords: [" leverage ", "", "seamless", "leverage"],
				off: ["Tier1a", "hedges", "tier1a"],
				exceptions: [
					{ rule: " Bold_Lead_Bullets ", globs: [" CHANGELOG.md ", ""] },
					{ rule: "all", globs: [] },
				],
			},
			2,
		),
		{
			context: "technical-blog",
			proseEmDash: true,
			bannedWords: ["leverage", "seamless"],
			off: ["tier1a", "hedges"],
			registers: DEFAULT_REGISTERS.map((row) => ({ ...row })),
			exceptions: [{ rule: "bold_lead_bullets", globs: ["changelog.md"] }],
		},
	);
});

it("migrates the tools' stored switches: known names kept once, unknown ones dropped, the new switch left on", () => {
	assert.deepEqual(migrateSwitches(["plan", "check"]), ["plan", "check"]);
	assert.deepEqual(migrateSwitches(["plan", "nonsense", "plan"]), ["plan"]);
	assert.deepEqual(migrateSwitches("check"), []);
	assert.deepEqual(migrateSwitches(null), []);
	const kept = migrateSwitches(["check"]);
	assert.ok(kept.includes("check"));
	assert.ok(!kept.includes("rewrite"), "a version 1 value leaves the new switch on");
});
