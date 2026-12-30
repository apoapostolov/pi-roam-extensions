// The mechanical families: whole-word phrase matching, where a hit sits, the vocabulary bands, title case headings
// and the paragraph-cluster rules.

import assert from "node:assert/strict";
import { it } from "node:test";
import { detail, lint, phraseMatches, SPECS } from "../mechanics.ts";
import { VOCABULARY } from "../words.ts";

it("matches phrases as whole words, case-insensitively, with a typographic apostrophe", () => {
	const hits = phraseMatches("We delve, they DELVE, but not delved.", ["delve"]);
	assert.equal(hits.length, 2);
	assert.deepEqual(
		hits.map((hit) => hit.text),
		["delve", "DELVE"],
	);
	assert.equal(phraseMatches("don’t stop", ["don't"]).length, 1, "a curly apostrophe in the text meets a plain one");
	assert.equal(phraseMatches("", ["delve"]).length, 0);
});

it("reports a hit's line and column, one-based, and keeps the first six samples", () => {
	const text = "one\ntwo delve\nthree delve delve\nfour delve delve delve delve delve delve";
	const found = detail(text, phraseMatches(text, ["delve"]));
	assert.equal(found.count, 9);
	assert.equal(found.samples.length, 6);
	assert.deepEqual(found.positions?.[0], { line: 2, column: 5, match: "delve" });
	assert.equal(found.positions?.length, 9);
});

it("carries a repair for every rule that has a pattern, and none for the structural two", () => {
	for (const [key, spec] of Object.entries(SPECS)) {
		if (key === "parallel_reasons" || key === "title_case_headings") {
			assert.equal(spec.pattern, null, key);
			continue;
		}
		assert.ok(spec.pattern !== null, `${key} has a pattern`);
		assert.ok(spec.repair.length > 10, `${key} has a repair`);
		assert.ok(["P0", "P1", "P2"].includes(spec.severity), key);
	}
});

it("flags title case headings that carry a small word", () => {
	const doc = "# Release Notes\n\n## How To Fix The Loader For Teams\n\n## The Cache\n\nBody text.\n";
	const told = lint(doc, doc);
	assert.equal(told.title_case_headings?.count, 1);
	assert.equal(told.title_case_headings?.samples[0], "## How To Fix The Loader For Teams");
});

it("carries the vocabulary bands, tier 3's fixed list among them", () => {
	assert.ok(VOCABULARY.tier1a.includes("delve"));
	assert.ok(VOCABULARY.tier1b.includes("in order to") || VOCABULARY.tier1b.length > 0);
	assert.ok(VOCABULARY.tier3.includes("significant"));
	assert.ok(VOCABULARY.tier3.includes("verbatim"));
});

it("counts one tier 1A hit and only a paragraph cluster for tier 2", () => {
	const prose = "We delve into the setup. The loader caches each file.";
	const told = lint(prose, "", "");
	assert.equal(told.tier1a?.count, 1);
	assert.equal(told.tier2?.count, 0, "one word from a tier 2 band is not a cluster");

	const apart = "We bolster the loader.\n\nWe elevate the cache.";
	assert.equal(lint(apart, "", "").tier2?.count, 0, "one in each paragraph is not a cluster");
	const clustered = "We bolster the loader and elevate the cache.";
	assert.equal(lint(clustered, "", "").tier2?.count, 2, "two band words in one paragraph count");
});

it("relaxes the vocabulary in the docs register", () => {
	const text = "The loader is robust and comprehensive.";
	const strict = lint(text, "", "");
	const docs = lint(text, "", "docs");
	assert.ok((strict.tier1a?.count ?? 0) > 0, "the strict register counts the words");
	const relaxedCount = (docs.tier1a?.count ?? 0) + (docs.tier2?.count ?? 0);
	assert.ok(
		relaxedCount < (strict.tier1a?.count ?? 0) + (strict.tier2?.count ?? 0),
		"docs keeps its house vocabulary",
	);
});
