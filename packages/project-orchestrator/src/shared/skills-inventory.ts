// The Skills tab's list: every skill Pi finds where the project session works, joined with the project's saved
// entries ({ name, delivery }). Pure and deterministic: an offered skill appears once (the first of a name, project
// first, as Pi orders and resolves names), a saved name Pi does not find here stays listed so nothing stored is lost,
// and the filter matches name, description and source case-insensitively. No path, body or extra field is stored.

import type { ProjectSkill, SkillDelivery } from "../../contract.ts";
import type { Skill, SkillSource } from "./prompt-skills-contract.ts";
import { compareSkillNames } from "./skills.ts";

/** Whether a row is offered here, confirmed missing from a resolved list, or saved while the list is unresolved. */
export type SkillPresence = "offered" | "missing" | "unknown";

/** One row of the tab: a skill Pi found here, or a saved project name Pi does not find here now. */
export type SkillRow = {
	/** The exact Pi skill name (the stored entry's key). */
	readonly name: string;
	/** Its description when offered here; empty for a saved name not found here. */
	readonly description: string;
	/** Project (working folder) or user (home folders); undefined for a saved name not found here. */
	readonly source: SkillSource | undefined;
	/**
	 * `offered`: Pi found it here; `missing`: the list resolved as found and does not have it; `unknown`: the list is
	 * still loading or unavailable, so whether Pi finds it here is not known yet (never claim it is not offered).
	 */
	readonly presence: SkillPresence;
	/** `disable-model-invocation: true`: offered only when mentioned with @. */
	readonly mentionOnly: boolean;
	/** How the project uses it, or null when the project does not include it. */
	readonly delivery: SkillDelivery | null;
};

/** How many rows the tab has and how many are included and pinned (worker-start). */
export type SkillCounts = {
	readonly total: number;
	readonly included: number;
	readonly pinned: number;
};

/**
 * The rows of the Skills tab: every unique skill name in `found` (the first of each name kept, as Pi lists project
 * ones first), each joined with the project's entry of that name, plus every saved name `found` does not have (so a
 * stored entry is never lost when the inventory changes or is unavailable). `resolved` says whether `found` is Pi's
 * answer for this location (`true`: saved names missing from it are confirmed not offered here; `false`: the list is
 * still loading or unavailable, so they stay `unknown`). Sorted by exact name.
 */
export function skillRows(found: readonly Skill[], stored: readonly ProjectSkill[], resolved: boolean): SkillRow[] {
	const byName = new Map<string, ProjectSkill>();
	for (const skill of stored) byName.set(skill.name, skill);
	const seen = new Set<string>();
	const rows: SkillRow[] = [];
	for (const skill of found) {
		if (seen.has(skill.name)) continue;
		seen.add(skill.name);
		rows.push({
			name: skill.name,
			description: skill.description,
			source: skill.source,
			presence: "offered",
			mentionOnly: skill.disableModelInvocation,
			delivery: byName.get(skill.name)?.delivery ?? null,
		});
	}
	for (const skill of stored) {
		if (seen.has(skill.name)) continue;
		rows.push({
			name: skill.name,
			description: "",
			source: undefined,
			presence: resolved ? "missing" : "unknown",
			mentionOnly: false,
			delivery: skill.delivery,
		});
	}
	return rows.sort((a, b) => compareSkillNames(a.name, b.name));
}

/** Total, included and pinned counts over `rows`. */
export function skillCounts(rows: readonly SkillRow[]): SkillCounts {
	let included = 0;
	let pinned = 0;
	for (const row of rows) {
		if (row.delivery === null) continue;
		included++;
		if (row.delivery === "worker-start") pinned++;
	}
	return { total: rows.length, included, pinned };
}

/** What a row is searchable by: its name, description and every visible source label and marker, lowercased. */
function haystack(row: SkillRow): string {
	const parts = [row.name, row.description];
	if (row.source === "project") parts.push("project");
	else if (row.source === "user") parts.push("user home");
	if (row.mentionOnly) parts.push("mention only");
	if (row.delivery === "worker-start") parts.push("always include pinned");
	if (row.delivery !== null) parts.push("included");
	if (row.presence === "missing")
		parts.push("saved in this project not offered here not offered where this session works now");
	else if (row.presence === "unknown") parts.push("saved in this project");
	return parts.join(" ").toLowerCase();
}

/**
 * The rows matching `query`: every whitespace-separated term (lowercased) must appear in the row's name, description
 * or source/markers. An empty query matches every row. Matches the full list, never only the rendered window.
 */
export function filterSkillRows(rows: readonly SkillRow[], query: string): SkillRow[] {
	const terms = query
		.trim()
		.toLowerCase()
		.split(/\s+/)
		.filter((term) => term !== "");
	if (terms.length === 0) return [...rows];
	return rows.filter((row) => {
		const text = haystack(row);
		return terms.every((term) => text.includes(term));
	});
}

/** The next stored delivery when `include` is toggled for a row: checked includes it as suggested unless already included. */
export function includeTarget(delivery: SkillDelivery | null, include: boolean): SkillDelivery | null {
	if (!include) return null;
	return delivery ?? "suggested";
}

/** The next stored delivery when `pin` is toggled for a row: pinned is worker-start; unpinned goes back to suggested. */
export function pinTarget(pinned: boolean): SkillDelivery {
	return pinned ? "worker-start" : "suggested";
}
