// The project's curated skills: exact Pi skill names with how the project uses each — suggested (optional, use when
// relevant) or read first for workers (an instruction to read it first when Pi lists it, never the skill's file, path
// or body). Pure: the server validates and patches with it, the prompt formatter and the panel share names, limits and
// deterministic name order. No machine's skills are consulted: a name is kept whether or not it is offered here.

import {
	PROJECT_SKILLS_MAX,
	PROJECT_SKILLS_READ_FIRST_MAX,
	type ProjectSkill,
	SKILL_NAME_MAX,
	type SkillDelivery,
} from "../../contract.ts";

/** Whether `ch` is a line break or other control character (C0, DEL, C1, or the Unicode line/paragraph separators). */
function isControl(ch: string): boolean {
	const code = ch.codePointAt(0) ?? 0;
	return code <= 0x1f || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029;
}

/** Whether `ch` is a bidi control character, which could make a name read as another one. */
function isBidi(ch: string): boolean {
	const code = ch.codePointAt(0) ?? 0;
	return (
		code === 0x061c ||
		code === 0x200e ||
		code === 0x200f ||
		(code >= 0x202a && code <= 0x202e) ||
		(code >= 0x2066 && code <= 0x2069)
	);
}

/** Whether `ch` may not appear in a skill name: a control or bidi control character. */
export function unsafeSkillChar(ch: string): boolean {
	return isControl(ch) || isBidi(ch);
}

/** Whether `name` contains a control or bidi control character. */
function hasUnsafe(name: string): boolean {
	for (const ch of name) if (unsafeSkillChar(ch)) return true;
	return false;
}

/** A Windows drive-path prefix (`C:`). */
const DRIVE = /^[A-Za-z]:/;

/** The exact name as stored: surrounding whitespace trimmed, case kept. */
export function canonicalSkillName(name: string): string {
	return name.trim();
}

/**
 * What is wrong with `raw` as a project skill name, or none: empty, longer than `SKILL_NAME_MAX`, a line break or
 * control character, a bidi control, or path syntax (`/`, `\\`, `.`, `..`, a drive-path form). Ordinary case and
 * punctuation stay; a name is never rejected because it is not offered on this machine.
 */
export function skillNameProblem(raw: string): string | undefined {
	const name = canonicalSkillName(raw);
	if (name === "") return "projects: a skill name is required";
	if (name.length > SKILL_NAME_MAX) return `projects: a skill name is at most ${SKILL_NAME_MAX} characters`;
	if (hasUnsafe(name)) {
		for (const ch of name) {
			if (isControl(ch)) return "projects: a skill name cannot contain line breaks or control characters";
			if (isBidi(ch)) return "projects: a skill name cannot contain bidirectional control characters";
		}
	}
	if (name.includes("/") || name.includes("\\") || name === "." || name === ".." || DRIVE.test(name))
		return "projects: a skill name cannot be a path; use the exact skill name";
	return undefined;
}

/** Exact names in deterministic codepoint order (the stored and prompt order). */
export function compareSkillNames(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

/** `skills` sorted by exact name, a copy. */
export function sortProjectSkills(skills: readonly ProjectSkill[]): ProjectSkill[] {
	return [...skills].sort((a, b) => compareSkillNames(a.name, b.name));
}

/** How many skills are `delivery` (worker-start unless given), optionally ignoring the entry named `without`. */
export function countSkills(
	skills: readonly ProjectSkill[],
	delivery: SkillDelivery = "worker-start",
	without?: string,
): number {
	return skills.filter((skill) => skill.delivery === delivery && skill.name !== without).length;
}

/** What a patch did, or why it was refused (the stored list is left untouched). */
export type SkillPatchResult =
	| { readonly ok: true; readonly skills: readonly ProjectSkill[]; readonly changed: boolean }
	| { readonly ok: false; readonly problem: string };

/**
 * One atomic per-name patch of `current`: `delivery: null` removes the exact name (idempotent), else it adds the name
 * or changes its mode. Identical edits are no-ops; limits (32 names, 6 read-first) are refused without touching the
 * list; the answer is in deterministic name order. Throws nothing.
 */
export function patchProjectSkills(
	current: readonly ProjectSkill[],
	rawName: string,
	delivery: SkillDelivery | null,
): SkillPatchResult {
	const name = canonicalSkillName(rawName);
	const problem = skillNameProblem(name);
	if (problem !== undefined) return { ok: false, problem };
	const at = current.findIndex((skill) => skill.name === name);
	if (delivery === null) {
		if (at === -1) return { ok: true, skills: current, changed: false };
		return { ok: true, skills: sortProjectSkills(current.filter((_, index) => index !== at)), changed: true };
	}
	if (at !== -1) {
		const existing = current[at]!;
		if (existing.delivery === delivery) return { ok: true, skills: current, changed: false };
		if (delivery === "worker-start" && countSkills(current, "worker-start", name) >= PROJECT_SKILLS_READ_FIRST_MAX)
			return { ok: false, problem: READ_FIRST_FULL };
		const next = current.map((skill, index) => (index === at ? { ...skill, delivery } : skill));
		return { ok: true, skills: sortProjectSkills(next), changed: true };
	}
	if (current.length >= PROJECT_SKILLS_MAX) return { ok: false, problem: SKILLS_FULL };
	if (delivery === "worker-start" && countSkills(current, "worker-start") >= PROJECT_SKILLS_READ_FIRST_MAX)
		return { ok: false, problem: READ_FIRST_FULL };
	return { ok: true, skills: sortProjectSkills([...current, { name, delivery }]), changed: true };
}

/** The refusal when the project already keeps `PROJECT_SKILLS_MAX` skills. */
export const SKILLS_FULL = `projects: a project keeps at most ${PROJECT_SKILLS_MAX} skills: remove one first`;

/** The refusal when the project already tells workers to read `PROJECT_SKILLS_READ_FIRST_MAX` skills first. */
export const READ_FIRST_FULL = `projects: a project tells workers to read at most ${PROJECT_SKILLS_READ_FIRST_MAX} skills first: change one back to Suggest first`;
