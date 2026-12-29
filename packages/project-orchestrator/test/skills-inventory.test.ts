// The Skills tab's pure inventory list: every skill Pi finds (first of a duplicated name, project first), joined
// with the project's saved entries, saved names not found here kept, deterministic order, case-insensitive filter
// over name/description/source, counts and the include/pin transitions.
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
	const rows = skillRows(found, stored);
	assert.deepEqual(
		rows.map((row) => row.name),
		["legacy", "lint", "review"],
		"sorted by exact name; duplicated found name kept once",
	);
	const review = rows.find((row) => row.name === "review")!;
	assert.equal(review.description, "Review code", "the project copy wins");
	assert.equal(review.source, "project");
	assert.equal(review.offered, true);
	assert.equal(review.delivery, "worker-start");
	const lint = rows.find((row) => row.name === "lint")!;
	assert.equal(lint.mentionOnly, true);
	assert.equal(lint.delivery, null);
	const legacy = rows.find((row) => row.name === "legacy")!;
	assert.equal(legacy.offered, false);
	assert.equal(legacy.source, undefined);
	assert.equal(legacy.delivery, "suggested");
	assert.match(legacy.description, /^$/);
	assert.deepEqual(skillCounts(rows), { total: 3, included: 2, pinned: 1 });
});

it("keeps saved names when no skills were found (unavailable inventory) and counts them", () => {
	const stored: ProjectSkill[] = [
		{ name: "b", delivery: "suggested" },
		{ name: "a", delivery: "worker-start" },
	];
	const rows = skillRows([], stored);
	assert.deepEqual(
		rows.map((row) => row.name),
		["a", "b"],
	);
	assert.deepEqual(skillCounts(rows), { total: 2, included: 2, pinned: 1 });
	assert.deepEqual(skillRows([], []), []);
});

it("filters case-insensitively over name, description and source markers, every term matching", () => {
	const found = [
		skill("review", "Review pull requests", "project"),
		skill("deploy", "Ship the service to production", "user"),
		skill("quiet", "Only when mentioned", "user", true),
	];
	const stored: ProjectSkill[] = [{ name: "gone", delivery: "suggested" }];
	const rows = skillRows(found, stored);
	const names = (query: string) => filterSkillRows(rows, query).map((row) => row.name);
	assert.deepEqual(names(""), ["deploy", "gone", "quiet", "review"]);
	assert.deepEqual(names("   "), ["deploy", "gone", "quiet", "review"]);
	assert.deepEqual(names("REVIEW"), ["review"]);
	assert.deepEqual(names("pull requests"), ["review"], "description and multiple terms");
	assert.deepEqual(names("production ship"), ["deploy"], "order of terms does not matter");
	assert.deepEqual(names("project review"), ["review"], "source is searchable");
	assert.deepEqual(names("home deploy"), ["deploy"]);
	assert.deepEqual(names("mention only"), ["quiet"]);
	assert.deepEqual(names("not offered"), ["gone"]);
	assert.deepEqual(names("zzzz"), []);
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
