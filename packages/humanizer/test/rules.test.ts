// The rule engine's behaviours a settings change or a prompt depends on: the register a file name picks, the
// relaxations docs keep, the prose em dash policy, the owner's own words, thresholds and the findings' severities.

import assert from "node:assert/strict";
import { it } from "node:test";
import { SPECS } from "../mechanics.ts";
import {
	CONTEXT_RELAXED,
	CONTEXTS,
	contextForPath,
	exceptionSuppressed,
	filePolicy,
	findings,
	fnmatch,
	lint,
	merge,
	proseEmDashes,
	relaxed,
	thresholdFloor,
	validateThresholds,
} from "../rules.ts";

const aiProse = `In today's fast-paced world, it is important to note that developers must delve into the intricate tapestry of modern tooling. This plays a pivotal role in the ecosystem, and it serves as a robust foundation for teams.

Moreover, the comprehensive platform offers a seamless experience. Furthermore, it's not just a tool, it's a paradigm shift. Let me know if you would like me to expand on any section.

In conclusion, this is a game-changer for the industry.`;

it("takes the register from the file name: READMEs, CHANGELOGs and docs pages read as docs", () => {
	assert.equal(contextForPath("README.md"), "docs");
	assert.equal(contextForPath("packages/x/CHANGELOG.md"), "docs");
	assert.equal(contextForPath("docs/guide/release.md"), "docs");
	assert.equal(contextForPath("C:\\repo\\.github\\PULL_REQUEST_TEMPLATE.md"), "docs");
	assert.equal(contextForPath("notes/scratch.txt"), "");
	assert.equal(contextForPath(""), "");
	assert.equal(contextForPath(null), "");
	assert.deepEqual([...CONTEXTS], ["auto", "docs", "technical-blog", "blog", "casual", "linkedin", "investor-email"]);
});

it("relaxes the families docs treat as convention, and no others", () => {
	for (const family of [
		"bold_lead_bullets",
		"bold_pseudo_headings",
		"em_dashes",
		"over_compression",
		"template_phrases",
	]) {
		assert.ok(CONTEXT_RELAXED.docs?.includes(family), `${family} is a docs convention`);
	}
	assert.deepEqual(CONTEXT_RELAXED.blog, []);
	assert.deepEqual(relaxed("nonsense"), []);
	assert.deepEqual(relaxed("Docs"), [...(CONTEXT_RELAXED.docs ?? [])], "the register name is read lower-case");
});

it("reports a bold-lead run in strict prose and stays quiet about it under docs", () => {
	const text = [
		"Docs lists are field labels:",
		"",
		"- **Speed** the loader is fast",
		"- **Safety** types are checked",
		"- **Size** the bundle is small",
		"",
	].join("\n");
	const strict = findings(lint(text));
	assert.ok(
		strict.some((finding) => finding.rule === "bold_lead_bullets"),
		"strict prose reports the bold leads",
	);
	const docs = findings(lint(text, undefined, "README.md"), undefined, "README.md");
	assert.ok(!docs.some((finding) => finding.rule === "bold_lead_bullets"), "the docs register relaxes it");
	assert.equal(filePolicy(undefined, "README.md").register, "docs");
	assert.ok(filePolicy(undefined, "README.md").relaxed.includes("bold_lead_bullets"));
	const strictPolicy = filePolicy({ preferences: { no_em_dash: true } }, "README.md");
	assert.ok(!strictPolicy.relaxed.includes("em_dashes"), "prose em dashes stay flagged under the docs register too");
});

it("flags prose em dashes, keeps a bullet's label separator and a table's em dash, and drops the flag when asked", () => {
	const prose = "The loader is fast \u2014 very fast \u2014 and it never blocks.";
	assert.equal(proseEmDashes(prose).count, 2);

	const bullets = "- Status \u2014 Ready\n- Owner \u2014 Platform team\n";
	assert.equal(proseEmDashes(bullets).count, 0, "a bullet's first spaced separator is formatting");

	const table = "| Field | Value |\n| --- | --- |\n| state | \u2014 |\n";
	assert.ok(
		(lint(table, undefined, "docs/notes.md").tells.em_dashes?.count ?? 0) === 0,
		"an empty table cell is not prose",
	);

	const strict = { preferences: { no_em_dash: true } };
	const loose = { preferences: { no_em_dash: false } };
	assert.ok(findings(lint(prose, strict), strict).some((finding) => finding.rule === "em_dashes"));
	assert.ok(
		!findings(lint(prose, loose), loose).some((finding) => finding.rule === "em_dashes"),
		"two dashes are under the cluster floor",
	);
	const relaxedPolicy = filePolicy(strict, "README.md");
	assert.ok(!relaxedPolicy.relaxed.includes("em_dashes"), "a strict em dash rule outranks the docs relaxation");
});

it("reports the owner's own words from the profile's banned list", () => {
	const profile = { rules: { banned_words: ["Leverage", "synergy"] } };
	const result = lint("We leverage the tool. The synergy is real.", profile);
	assert.equal(result.tells.banned_words?.count, 2);
	const found = findings(result, profile);
	assert.ok(found.some((finding) => finding.rule === "banned_words" && finding.count === 2));
	assert.equal(merge(profile).rules.banned_words?.join(","), "leverage,synergy", "a profile's list is lower-cased");
});

it("answers the findings of an AI-sounding passage with severities and repairs", () => {
	const found = findings(lint(aiProse));
	const rules = found.map((finding) => finding.rule);
	for (const expected of [
		"closing_offers",
		"copula_avoidance",
		"assistant_residue",
		"cliche_openers",
		"buzzwords",
		"tier1a",
	]) {
		assert.ok(rules.includes(expected), `reports ${expected}`);
	}
	const residue = found.find((finding) => finding.rule === "assistant_residue");
	assert.equal(residue?.severity, "P0", "assistant chatter is publication residue");
	assert.equal(found.find((finding) => finding.rule === "copula_avoidance")?.severity, "P2");
	const tier = found.find((finding) => finding.rule === "tier1a");
	assert.equal(tier?.band, "tier1a");
	assert.equal(tier?.requiresReview, true);

	const inflated = "This plays a pivotal role in the team, and it is a pivotal moment for the release.";
	const inflation = findings(lint(inflated)).find((finding) => finding.rule === "significance_inflation");
	assert.equal(inflation?.severity, "P0", "inflated significance is publication residue");
	assert.equal(inflation?.count, 2);
	const staged = findings(lint("The room goes quiet, and then: mic drop.")).find(
		(finding) => finding.rule === "fake_casual_props",
	);
	assert.ok((staged?.repair ?? "").length > 0, "a rule with a pattern carries its repair");
	assert.equal(staged?.severity, "P1");

	const template = findings(lint("Template: [insert your name here] and TBD."));
	assert.equal(template.find((finding) => finding.rule === "template_residue")?.severity, "P0");

	const strict = { preferences: { no_em_dash: true } };
	const dash = findings(lint("A \u2014 B \u2014 C", strict), strict);
	assert.equal(
		dash.find((finding) => finding.rule === "em_dashes")?.requiresReview,
		false,
		"an em dash repair is mechanical",
	);
});

it("keeps a threshold at one or above: zero never silences a family", () => {
	assert.equal(thresholdFloor({ hedges: 0 }, "hedges"), 1);
	assert.equal(thresholdFloor({ hedges: -3 }, "hedges"), 1);
	assert.equal(thresholdFloor({ hedges: 4 }, "hedges"), 4);
	assert.equal(thresholdFloor({}, "hedges", 2), 2);
	const { thresholds, issues } = validateThresholds({ hedges: true, nonsense: 3, signposting: Number.NaN });
	assert.equal(issues.length, 3, "a boolean, an unknown name and a NaN are all reported");
	assert.equal(thresholds.hedges, 4, "the default stays after a bad value");
});

it("has a repair for the mechanical rules with a pattern", () => {
	assert.ok((SPECS.decorative_headers?.repair ?? "").length > 0);
});

it("skips the families switched off in the settings, whatever the file", () => {
	const text = "We delve into the loader. It just works.";
	const off = { off: ["tier1a", "dev_slogans"] };
	const found = findings(lint(text, off), off);
	assert.ok(!found.some((finding) => finding.rule === "tier1a"), "the family in the off list is not reported");
	assert.ok(!found.some((finding) => finding.rule === "dev_slogans"));
	assert.deepEqual(filePolicy(off, "docs/guide.md").suppressed, ["dev_slogans", "tier1a"]);
	assert.ok(
		findings(lint(text)).some((finding) => finding.rule === "tier1a"),
		"without the settings the rule still fires",
	);
});

it("waives a rule for the files an exception's globs match, and for nothing else", () => {
	const text = "We delve into the loader.";
	const waiver = { exceptions: [{ rule: "tier1a", globs: ["readme.md"] }] };
	const waived = findings(lint(text, waiver, "README.md"), waiver, "README.md");
	assert.ok(!waived.some((finding) => finding.rule === "tier1a"), "README.md is waived");
	const other = findings(lint(text, waiver, "docs/guide.md"), waiver, "docs/guide.md");
	assert.ok(
		other.some((finding) => finding.rule === "tier1a"),
		"another file keeps the rule",
	);
	const bare = findings(lint(text, waiver), waiver);
	assert.ok(
		bare.some((finding) => finding.rule === "tier1a"),
		"bare text has no file name, so a named row waives nothing",
	);

	const tree = { exceptions: [{ rule: "tier1a", globs: ["docs/**"] }] };
	assert.deepEqual(
		exceptionSuppressed(tree.exceptions, "repo/docs/a/b.md"),
		["tier1a"],
		"a folder suffix matches the tree",
	);
	assert.deepEqual(exceptionSuppressed(tree.exceptions, "repo/src/b.md"), []);
	assert.deepEqual(exceptionSuppressed(tree.exceptions, null), [], "with no path no named row applies");
});

it("waives every family for a file a wildcard exception row covers", () => {
	const text = "We delve into the loader. It just works.";
	const waiver = { exceptions: [{ rule: "all", globs: ["*.md"] }] };
	assert.deepEqual(findings(lint(text, waiver, "README.md"), waiver, "README.md"), []);
	assert.ok(
		findings(lint(text, waiver, "notes.txt"), waiver, "notes.txt").length > 0,
		"another kind of file keeps every rule",
	);
	assert.equal(filePolicy(waiver, "README.md").skipAll, true);
	assert.ok(filePolicy(waiver, "README.md").suppressed.includes("all"));
});

it("matches globs with * spanning folders and ? one character, everything else literal", () => {
	assert.equal(fnmatch("changelog.md", "change*.md"), true);
	assert.equal(fnmatch("a/b/c.md", "*.md"), true);
	assert.equal(fnmatch("guide-1.md", "guide-?.md"), true);
	assert.equal(fnmatch("guide-12.md", "guide-?.md"), false);
	assert.equal(fnmatch("guide.md", "guide.md"), true);
	assert.equal(fnmatch("guidexmd", "guide.md"), false, "a dot is literal, not any character");
});
