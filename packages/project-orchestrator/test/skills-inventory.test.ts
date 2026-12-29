// The Skills tab's pure inventory list: every skill Pi finds (first of a duplicated name, project first), joined
// with the project's saved entries, saved names kept with a presence (offered, confirmed missing, or unknown while
// the list is unresolved), deterministic order, case-insensitive filter over name/description/source/visible markers,
// counts and the include/pin transitions.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { ProjectSkill } from "../contract.ts";
import type { Skill } from "../src/shared/prompt-skills-contract.ts";
import { filterSkillRows, includeTarget, pinTarget, skillCounts, skillRows } from "../src/shared/skills-inventory.ts";

const skill = (name: string, description: string, source: Skill["source"], mention = false): Skill => ({
	name,
	description,
	path: `/home/me/${source}/${name}/SKILL.md`,
	source,
	disableModelInvocation: mention,
});

it("lists each found skill once (project first), joins saved delivery, keeps saved names not found and sorts", () => {
	const found = [
		skill("review", "Review code", "project"),
		skill("review", "User review", "user"),
		skill("lint", "Lint files", "user", true),
	];
	const stored: ProjectSkill[] = [
		{ name: "review", delivery: "worker-start" },
		{ name: "legacy", delivery: "suggested" },
	];
	const rows = skillRows(found, stored, true);
	assert.deepEqual(
		rows.map((row) => row.name),
		["legacy", "lint", "review"],
		"sorted by exact name; duplicated found name kept once",
	);
	const review = rows.find((row) => row.name === "review")!;
	assert.equal(review.description, "Review code", "the project copy wins");
	assert.equal(review.source, "project");
	assert.equal(review.presence, "offered");
	assert.equal(review.delivery, "worker-start");
	const lint = rows.find((row) => row.name === "lint")!;
	assert.equal(lint.mentionOnly, true);
	assert.equal(lint.delivery, null);
	const legacy = rows.find((row) => row.name === "legacy")!;
	assert.equal(legacy.presence, "missing", "resolved inventory without the saved name confirms it is not offered");
	assert.equal(legacy.source, undefined);
	assert.equal(legacy.delivery, "suggested");
	assert.match(legacy.description, /^$/);
	assert.deepEqual(skillCounts(rows), { total: 3, included: 2, pinned: 1 });
});

it("keeps saved names unknown while the inventory is unresolved, and confirms missing only when resolved", () => {
	const stored: ProjectSkill[] = [
		{ name: "b", delivery: "suggested" },
		{ name: "a", delivery: "worker-start" },
	];
	const unknown = skillRows([], stored, false);
	assert.deepEqual(
		unknown.map((row) => row.presence),
		["unknown", "unknown"],
		"loading/unavailable inventory never claims a saved name is not offered",
	);
	assert.deepEqual(skillCounts(unknown), { total: 2, included: 2, pinned: 1 });
	const missing = skillRows([], stored, true);
	assert.deepEqual(
		missing.map((row) => row.presence),
		["missing", "missing"],
	);
	assert.deepEqual(skillRows([], [], true), []);
	assert.deepEqual(skillRows([], [], false), []);
});

it("filters case-insensitively over name, description, source labels and visible markers", () => {
	const found = [
		skill("review", "Review pull requests", "project"),
		skill("deploy", "Ship the service to production", "user"),
		skill("quiet", "Only when mentioned", "user", true),
	];
	const stored: ProjectSkill[] = [
		{ name: "gone", delivery: "suggested" },
		{ name: "always", delivery: "worker-start" },
	];
	const rows = skillRows(found, stored, true);
	const names = (query: string) => filterSkillRows(rows, query).map((row) => row.name);
	assert.deepEqual(names(""), ["always", "deploy", "gone", "quiet", "review"]);
	assert.deepEqual(names("   "), ["always", "deploy", "gone", "quiet", "review"]);
	assert.deepEqual(names("REVIEW"), ["review"]);
	assert.deepEqual(names("pull requests"), ["review"], "description and multiple terms");
	assert.deepEqual(names("production ship"), ["deploy"], "order of terms does not matter");
	assert.deepEqual(
		names("Project"),
		["always", "gone", "review"],
		"the visible Project source label is searchable (saved rows also say ‘this project’ in their visible text)",
	);
	assert.deepEqual(names("Home"), ["deploy", "quiet"], "the Home source label is searchable");
	assert.deepEqual(names("mention only"), ["quiet"], "the visible mention-only marker is searchable");
	// Regression: a pinned row visibly carries "Always include", so searching that marker finds it.
	assert.deepEqual(names("Always include"), ["always"]);
	assert.deepEqual(names("always include"), ["always"]);
	assert.deepEqual(names("ALWAYS INCLUDE"), ["always"]);
	assert.deepEqual(names("included"), ["always", "gone"], "the include state is searchable too");
	assert.deepEqual(
		names("Not offered where this session works now"),
		["always", "gone"],
		"the missing marker is searchable on each saved name the resolved list does not have",
	);
	assert.deepEqual(names("Saved in this project"), ["always", "gone"], "saved rows carry the saved marker");
	assert.deepEqual(names("zzzz"), []);
	// While unresolved, a saved row says "Saved in this project" and never claims it is not offered.
	const unknown = skillRows([], stored, false);
	assert.deepEqual(
		filterSkillRows(unknown, "Not offered").map((row) => row.name),
		[],
	);
	assert.deepEqual(
		filterSkillRows(unknown, "Saved in this project").map((row) => row.name),
		["always", "gone"],
	);
});

it("toggles include and pin exactly as the UI promises", () => {
	// Include checkbox: unchecked includes as suggested; checked removes; any state checked is included.
	assert.equal(includeTarget(null, true), "suggested");
	assert.equal(includeTarget("suggested", true), "suggested");
	assert.equal(includeTarget("worker-start", true), "worker-start");
	assert.equal(includeTarget(null, false), null);
	assert.equal(includeTarget("suggested", false), null);
	assert.equal(includeTarget("worker-start", false), null);
	// Pin: unchecked includes and pins; pinned unpins back to suggested.
	assert.equal(pinTarget(true), "worker-start");
	assert.equal(pinTarget(false), "suggested");
});
