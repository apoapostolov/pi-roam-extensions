// The project's knowledge helpers: normalized dedupe keys, active/archive split, ownership and panel selection.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs, SessionId } from "@earendil-works/pi-roam/v1";
import type { KnowledgeEntry } from "../contract.ts";
import {
	activeKnowledge,
	archivedKnowledge,
	isActiveKnowledge,
	knowledgeAuthor,
	knowledgeCounts,
	knowledgeGroups,
	knowledgeMatches,
	knowledgeMatchesCount,
	knowledgeOwnedBy,
	normalizeKnowledgeText,
	sameKnowledgeClaim,
} from "../src/shared/knowledge.ts";

const entry = (over: Partial<KnowledgeEntry> & Pick<KnowledgeEntry, "id" | "kind" | "text">): KnowledgeEntry => ({
	by: "Research",
	at: 100 as EpochMs,
	revision: 1,
	updatedAt: 100 as EpochMs,
	author: { kind: "agent", session: "s1" as SessionId },
	...over,
});

const entries: KnowledgeEntry[] = [
	entry({ id: "a1", kind: "decision", text: "Use bun, not npm", evidence: "README", at: 100 as EpochMs }),
	entry({
		id: "a2",
		kind: "decision",
		text: "Ship weekly",
		by: "Ann",
		author: { kind: "person", person: "p1" as never, name: "Ann" },
		at: 300 as EpochMs,
		updatedAt: 300 as EpochMs,
	}),
	entry({
		id: "a3",
		kind: "fact",
		text: "Films are 4K",
		at: 200 as EpochMs,
		archivedAt: 400 as EpochMs,
		updatedAt: 400 as EpochMs,
	}),
	entry({ id: "a4", kind: "pitfall", text: "Never edit generated files", at: 50 as EpochMs }),
];

it("normalizes statement whitespace for deterministic dedupe", () => {
	assert.equal(normalizeKnowledgeText("  Use   bun,\n not npm  "), "Use bun, not npm");
	assert.equal(
		sameKnowledgeClaim({ kind: "decision", text: "Use bun" }, { kind: "decision", text: "  Use   bun " }),
		true,
	);
	assert.equal(sameKnowledgeClaim({ kind: "decision", text: "Use bun" }, { kind: "fact", text: "Use bun" }), false);
	assert.equal(
		sameKnowledgeClaim({ kind: "decision", text: "Use bun" }, { kind: "decision", text: "Use npm" }),
		false,
	);
});

it("splits active and archived entries and counts them", () => {
	assert.deepEqual(knowledgeCounts(entries), { active: 3, archived: 1 });
	assert.deepEqual(
		activeKnowledge(entries).map(({ id }) => id),
		["a1", "a2", "a4"],
	);
	assert.deepEqual(
		archivedKnowledge(entries).map(({ id }) => id),
		["a3"],
	);
	assert.equal(isActiveKnowledge(entries[0]!), true);
	assert.equal(isActiveKnowledge(entries[2]!), false);
});

it("searches statement, evidence, author and id, never kind names", () => {
	assert.equal(knowledgeMatches(entries[0]!, "bun"), true);
	assert.equal(knowledgeMatches(entries[0]!, "readme"), true, "evidence is searched");
	assert.equal(knowledgeMatches(entries[1]!, "ann"), true, "author is searched");
	assert.equal(knowledgeMatches(entries[0]!, "a1"), true, "id is searched");
	assert.equal(knowledgeMatches(entries[0]!, "weekly"), false);
	assert.equal(knowledgeMatches(entries[0]!, ""), true);
	assert.equal(knowledgeMatches(entries[0]!, "   "), true);
	assert.equal(knowledgeMatches(entries[0]!, "bun readme"), true, "all terms match");
	assert.equal(knowledgeMatches(entries[0]!, "bun weekly"), false);
});

it("shows one person's name for a human author and the recorded agent label otherwise", () => {
	assert.equal(knowledgeAuthor(entries[0]!), "Research");
	assert.equal(knowledgeAuthor(entries[1]!), "Ann");
});

it("knows which session's agent may archive an entry", () => {
	assert.equal(knowledgeOwnedBy(entries[0]!, "s1" as SessionId), true);
	assert.equal(knowledgeOwnedBy(entries[0]!, "s2" as SessionId), false);
	assert.equal(knowledgeOwnedBy(entries[1]!, "s1" as SessionId), false, "a person's entry belongs to no agent");
});

it("groups matching active entries by kind, newest first, with counts and filters", () => {
	const all = knowledgeGroups(entries);
	assert.deepEqual(
		all.map((group) => [group.kind, group.entries.map(({ id }) => id)]),
		[
			["decision", ["a2", "a1"]],
			["pitfall", ["a4"]],
		],
	);
	assert.equal(knowledgeMatchesCount(all), 3);
	// A kind filter leaves only that group; archived is its own selection.
	assert.deepEqual(
		knowledgeGroups(entries, { kind: "pitfall" }).map((group) => group.kind),
		["pitfall"],
	);
	assert.deepEqual(
		knowledgeGroups(entries, { archived: true }).map((group) => [group.kind, group.entries.map(({ id }) => id)]),
		[["fact", ["a3"]]],
	);
	// Search narrows within the grouped, recent-first entries and drops empty groups.
	assert.deepEqual(
		knowledgeGroups(entries, { query: "readme" }).map((group) => [group.kind, group.entries.map(({ id }) => id)]),
		[["decision", ["a1"]]],
	);
	assert.deepEqual(knowledgeGroups(entries, { query: "nothing here" }), []);
	assert.equal(knowledgeMatchesCount([]), 0);
});
