// The project's durable knowledge as data: its author, active/archive split, dedupe key and the pure selection and
// search the prompt and the Context panel share. No server or page code.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { KnowledgeEntry, KnowledgeKind } from "../../contract.ts";

/** The kinds in the order the panel groups them (Decisions, Requirements, Pitfalls, Preferences, Facts). */
export const KNOWLEDGE_KIND_ORDER: readonly KnowledgeKind[] = [
	"decision",
	"requirement",
	"pitfall",
	"preference",
	"fact",
];

/** The normalized statement used to recognize the same claim: trimmed, with runs of whitespace collapsed. */
export function normalizeKnowledgeText(text: string): string {
	return text.trim().replace(/\s+/g, " ");
}

/** Whether two claims are the same for dedupe: the same kind and the same normalized statement. */
export function sameKnowledgeClaim(
	a: { readonly kind: KnowledgeKind; readonly text: string },
	b: { readonly kind: KnowledgeKind; readonly text: string },
): boolean {
	return a.kind === b.kind && normalizeKnowledgeText(a.text) === normalizeKnowledgeText(b.text);
}

/** Whether an entry is active (not archived). */
export function isActiveKnowledge(entry: KnowledgeEntry): boolean {
	return entry.archivedAt === undefined;
}

export function activeKnowledge(entries: readonly KnowledgeEntry[]): readonly KnowledgeEntry[] {
	return entries.filter(isActiveKnowledge);
}

export function archivedKnowledge(entries: readonly KnowledgeEntry[]): readonly KnowledgeEntry[] {
	return entries.filter((entry) => entry.archivedAt !== undefined);
}

/** How many entries are active and how many archived. */
export function knowledgeCounts(entries: readonly KnowledgeEntry[]): {
	readonly active: number;
	readonly archived: number;
} {
	let active = 0;
	for (const entry of entries) if (entry.archivedAt === undefined) active++;
	return { active, archived: entries.length - active };
}

/** The display name a knowledge entry is by: a person's name, or the agent label it was recorded with. */
export function knowledgeAuthor(entry: KnowledgeEntry): string {
	return entry.author?.kind === "person" ? entry.author.name : entry.by;
}

/** Whether session `session`'s agent recorded `entry` (the only entries an agent may archive). */
export function knowledgeOwnedBy(entry: KnowledgeEntry, session: SessionId | string): boolean {
	return entry.author?.kind === "agent" && entry.author.session === session;
}

/** Whether `entry` matches a person's search: every whitespace-separated term appears in text, evidence, author or id. */
export function knowledgeMatches(entry: KnowledgeEntry, query: string): boolean {
	const terms = query
		.toLowerCase()
		.split(/\s+/)
		.filter((term) => term !== "");
	if (terms.length === 0) return true;
	const haystack = [entry.text, entry.evidence ?? "", entry.by, knowledgeAuthor(entry), entry.id]
		.join("\n")
		.toLowerCase();
	return terms.every((term) => haystack.includes(term));
}

/** Which entries a panel selection shows and how they group. */
export type KnowledgeSelection = {
	/** Search text across statement, evidence, author and id. */
	readonly query?: string;
	/** One kind, or all of them. */
	readonly kind?: KnowledgeKind | "all";
	/** Archived entries (true) or active entries (false). */
	readonly archived?: boolean;
};

/** One kind's matching entries, newest activity first. */
export type KnowledgeGroup = {
	readonly kind: KnowledgeKind;
	readonly entries: readonly KnowledgeEntry[];
};

/** The matching entries of `kind` within `entries`, newest activity first, each id once. */
function entriesOf(entries: readonly KnowledgeEntry[], kind: KnowledgeKind, query: string): readonly KnowledgeEntry[] {
	const seen = new Set<string>();
	return entries
		.filter((entry) => {
			if (entry.kind !== kind || !knowledgeMatches(entry, query) || seen.has(entry.id)) return false;
			seen.add(entry.id);
			return true;
		})
		.toSorted((a, b) => b.updatedAt - a.updatedAt || b.at - a.at || a.id.localeCompare(b.id));
}

/** The groups a selection shows, in kind order, with only non-empty groups and their matching counts. */
export function knowledgeGroups(
	entries: readonly KnowledgeEntry[],
	selection: KnowledgeSelection = {},
): readonly KnowledgeGroup[] {
	// A group keeps the same non-empty kind order the prompt uses, regardless of which entries matched.
	const query = selection.query ?? "";
	const kind = selection.kind ?? "all";
	const archived = selection.archived === true;
	const matching = entries.filter((entry) =>
		archived ? entry.archivedAt !== undefined : entry.archivedAt === undefined,
	);
	const groups: KnowledgeGroup[] = [];
	for (const each of KNOWLEDGE_KIND_ORDER) {
		if (kind !== "all" && kind !== each) continue;
		const found = entriesOf(matching, each, query);
		if (found.length > 0) groups.push({ kind: each, entries: found });
	}
	return groups;
}

/** How many entries a selection shows, across every group. */
export function knowledgeMatchesCount(groups: readonly KnowledgeGroup[]): number {
	return groups.reduce((total, group) => total + group.entries.length, 0);
}
