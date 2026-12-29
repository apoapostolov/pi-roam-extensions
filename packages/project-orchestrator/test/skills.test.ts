// The project skill shortlist's pure rules: exact-name validation, deterministic order, atomic per-name patches and
// the 32-name / 6-read-first caps.
import assert from "node:assert/strict";
import { it } from "node:test";
import { PROJECT_SKILLS_MAX, PROJECT_SKILLS_READ_FIRST_MAX, type ProjectSkill, SKILL_NAME_MAX } from "../contract.ts";
import {
	canonicalSkillName,
	compareSkillNames,
	countSkills,
	patchProjectSkills,
	READ_FIRST_FULL,
	SKILLS_FULL,
	skillNameProblem,
	sortProjectSkills,
} from "../src/shared/skills.ts";

it("accepts exact ordinary skill names and trims the ends, keeping case and punctuation", () => {
	assert.equal(canonicalSkillName("  requesting-code-review  "), "requesting-code-review");
	assert.equal(skillNameProblem("requesting-code-review"), undefined);
	assert.equal(skillNameProblem("My Skill (v2.1) — Team's + Notes!"), undefined);
	assert.equal(skillNameProblem("Any.Name_With-Dots"), undefined);
	assert.equal(skillNameProblem("x".repeat(SKILL_NAME_MAX)), undefined);
});

it("refuses empty names, overlong names, controls, bidi controls and path syntax", () => {
	assert.match(skillNameProblem("   ") ?? "", /required/);
	assert.match(skillNameProblem("x".repeat(SKILL_NAME_MAX + 1)) ?? "", /at most 100/);
	for (const bad of ["a\nb", "a\rb", "a\tb", "a\u0000b", "a\u007fb", "a\u0085b", "a\u2028b", "a\u2029b"])
		assert.match(skillNameProblem(bad) ?? "", /control/, JSON.stringify(bad));
	for (const bad of ["a\u202eb", "a\u2066b", "a\u200fb", "a\u061cb"])
		assert.match(skillNameProblem(bad) ?? "", /bidirectional/, JSON.stringify(bad));
	for (const bad of ["a/b", "a\\b", ".", "..", "C:skill", "c:\\skill"])
		assert.match(skillNameProblem(bad) ?? "", /path/, bad);
});

it("sorts names in deterministic codepoint order and counts modes", () => {
	const skills: ProjectSkill[] = [
		{ name: "zeta", delivery: "suggested" },
		{ name: "Alpha", delivery: "worker-start" },
		{ name: "beta", delivery: "worker-start" },
	];
	assert.deepEqual(
		sortProjectSkills(skills).map((skill) => skill.name),
		["Alpha", "beta", "zeta"],
	);
	assert.equal(compareSkillNames("Alpha", "alpha"), -1);
	assert.equal(countSkills(skills), 2);
	assert.equal(countSkills(skills, "suggested"), 1);
	assert.equal(countSkills(skills, "worker-start", "beta"), 1);
	assert.deepEqual(
		patchProjectSkills(skills, "alpha", null),
		{ ok: true, skills, changed: false },
		"removal matches the exact name only (case kept)",
	);
	assert.deepEqual(
		patchProjectSkills(skills, "Alpha", null),
		{ ok: true, skills: [skills[2]!, skills[0]!], changed: true },
		"removal keeps deterministic name order",
	);
});

it("patches one exact name atomically, idempotently, keeps deterministic order and enforces both caps", () => {
	let skills: readonly ProjectSkill[] = [];
	const add = (name: string, delivery: ProjectSkill["delivery"] | null = "suggested") => {
		const result = patchProjectSkills(skills, name, delivery);
		if (result.ok) skills = result.skills;
		return result;
	};
	let result = add("  architecture-diagram ");
	assert.equal(result.ok, true);
	assert.equal(result.changed, true);
	assert.deepEqual(skills, [{ name: "architecture-diagram", delivery: "suggested" }]);
	// Identical add and remove of an absent name are no-ops (the same list is kept).
	result = add("architecture-diagram");
	assert.deepEqual(result, { ok: true, skills, changed: false });
	result = add("not-there", null);
	assert.deepEqual(result, { ok: true, skills, changed: false });
	// Mode change is idempotent too.
	result = add("architecture-diagram", "worker-start");
	assert.equal(result.ok, true);
	assert.deepEqual(skills, [{ name: "architecture-diagram", delivery: "worker-start" }]);
	assert.deepEqual(add("architecture-diagram", "worker-start"), { ok: true, skills, changed: false });
	// Names are sorted on every write.
	add("review");
	add("lint", "worker-start");
	assert.deepEqual(
		skills.map((skill) => skill.name),
		["architecture-diagram", "lint", "review"],
	);
	// Six read-first names at most, refused atomically (the list stays as it was).
	for (
		let at = 0;
		skills.filter((skill) => skill.delivery === "worker-start").length < PROJECT_SKILLS_READ_FIRST_MAX;
		at++
	) {
		assert.equal(add(`first-${at}`, "worker-start").ok, true);
	}
	const full = skills;
	result = add("seventh", "worker-start");
	assert.deepEqual(result, { ok: false, problem: READ_FIRST_FULL });
	assert.equal(skills, full, "the cap refusal leaves the list untouched");
	// A different read-first name can become suggested; a name already read-first is a no-op at the cap.
	result = add("seventh", "suggested");
	assert.equal(result.ok, true);
	result = add("seventh", "worker-start");
	assert.deepEqual(result, { ok: false, problem: READ_FIRST_FULL });
	// 32 names at most, refused atomically.
	for (let at = skills.length; at < PROJECT_SKILLS_MAX; at++) {
		assert.equal(add(`extra-${at}`, "suggested").ok, true);
	}
	assert.equal(skills.length, PROJECT_SKILLS_MAX);
	const fullNames = skills;
	result = add("one-more");
	assert.deepEqual(result, { ok: false, problem: SKILLS_FULL });
	assert.equal(skills, fullNames);
	// Invalid names are refused before touching anything.
	assert.equal(add("bad/name").ok, false);
	assert.equal(skills, fullNames);
});
