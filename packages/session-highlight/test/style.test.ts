// The adopted stylesheet: the pinned indent rule, then one rule set per highlighted session keyed by the row's
// data-coding-row (colors through light-dark(), a Phosphor icon bled left of the name as a CSS mask, pill and chip
// boxes, and bold only on rows that are not selected).

import assert from "node:assert/strict";
import { it } from "node:test";
import { buildStyleSheet, cssString, PINNED_INDENT_RULE } from "../style.ts";

/** The rules after the always-present pinned indent rule. */
function rulesOf(css: string): string[] {
	const lines = css.split("\n");
	assert.equal(lines[0], PINNED_INDENT_RULE, "the pinned indent rule comes first");
	return lines.slice(1);
}

it("shows just the pinned indent rule for no sessions, or a session that paints nothing", () => {
	assert.equal(buildStyleSheet([]), PINNED_INDENT_RULE);
	assert.equal(
		buildStyleSheet([{ session: "s1", style: { color: null, glyph: null, bold: false, pill: false, chip: false } }]),
		PINNED_INDENT_RULE,
	);
	assert.equal(
		buildStyleSheet([
			{ session: "s1", style: { color: null, glyph: "no-such-icon", bold: false, pill: false, chip: false } },
		]),
		PINNED_INDENT_RULE,
	);
});

it("gives pinned sessions the indent of a session inside a parent folder", () => {
	assert.equal(PINNED_INDENT_RULE, "[data-coding-pinned] [data-coding-pinned-item] { --rail-depth: 1; }");
});

it("colors the name span with light-dark() adaptations of the chosen color", () => {
	const css = buildStyleSheet([
		{ session: "s1", style: { color: "#4472C4", glyph: null, bold: false, pill: false, chip: false } },
	]);
	assert.deepEqual(rulesOf(css), [
		'[data-coding-row="s1"] [data-coding-row-name] { color: light-dark(hsl(218 52% 38%), hsl(218 52% 64%)) !important; }',
	]);
});

it("draws the icon as a mask bled left of the name, absolutely placed so the label stays aligned", () => {
	const css = buildStyleSheet([
		{ session: "s1", style: { color: null, glyph: "star", bold: false, pill: false, chip: false } },
	]);
	const lines = rulesOf(css);
	assert.equal(lines.length, 2);
	const rule = lines[0] ?? "";
	assert.ok(
		rule.startsWith('[data-coding-row="s1"]::before { content: ""; position: absolute; inset-block-start: 50%;'),
	);
	assert.match(
		rule,
		/inset-inline-start: calc\(var\(--rail-row-start, 0\.75rem\) \+ var\(--rail-depth, 0\) \* var\(--rail-step, 1\.75rem\) - 1\.35em\)/,
	);
	assert.ok(rule.includes("inline-size: 1.05em; block-size: 1.05em;"));
	assert.ok(rule.includes("background-color: currentColor;"), "no color set: the icon follows the row's color");
	assert.ok(rule.includes('-webkit-mask: url("data:image/svg+xml,'));
	assert.ok(rule.includes('mask: url("data:image/svg+xml,'));
	assert.ok(rule.includes("center / contain no-repeat"));
	assert.ok(!rule.includes("margin-inline-end"), "the icon takes no inline room from the name");
	assert.match(
		lines[1] ?? "",
		/^\.line:has\(> :is\(\.lead, \.foldLead\)\) \[data-coding-row="s1"\]::before \{ inset-inline-start: calc\([^}]+- 1\.35em\); \}$/,
		"a row with a lead puts the icon past it",
	);
});

it("bolds the name span only while the row is not the selected one", () => {
	const css = buildStyleSheet([
		{ session: "s1", style: { color: null, glyph: null, bold: true, pill: false, chip: false } },
	]);
	assert.deepEqual(rulesOf(css), [
		'[data-coding-row="s1"]:not([aria-current="page"]) [data-coding-row-name] { font-weight: var(--semantic-font-weight-ui-emphasis, 600) !important; }',
	]);
});

it("draws a pill as a rounded border of the name's color, with padding that leaves the text aligned", () => {
	const css = buildStyleSheet([
		{ session: "s1", style: { color: "#4472C4", glyph: null, bold: false, pill: true, chip: false } },
	]);
	const lines = rulesOf(css);
	assert.match(lines[0] ?? "", /^\[data-coding-row="s1"\] \[data-coding-row-name\] \{ color: light-dark\(/);
	const box = lines[1] ?? "";
	assert.match(box, /^\[data-coding-row="s1"\] \[data-coding-row-name\] \{ border: 1px solid light-dark\(hsl\(/);
	assert.ok(box.includes("border-radius: 999px;"));
	assert.ok(box.includes("padding-inline: 0.7em; padding-block: 0.08em;"));
	assert.ok(!box.includes("background-color"), "a pill alone has no fill");
	// Without a color a pill borders in the row's own text color.
	const bare = rulesOf(
		buildStyleSheet([{ session: "s2", style: { color: null, glyph: null, bold: false, pill: true, chip: false } }]),
	);
	assert.ok((bare[0] ?? "").includes("border: 1px solid currentColor; border-radius: 999px;"));
});

it("draws a chip in the selected color with black or white text by contrast", () => {
	const bright = rulesOf(
		buildStyleSheet([
			{ session: "s1", style: { color: "#FFC000", glyph: null, bold: false, pill: false, chip: true } },
		]),
	);
	const brightChip = bright[1] ?? "";
	assert.ok(brightChip.includes("background-color: #FFC000 !important;"), "the chip is the selected color");
	assert.ok(brightChip.includes("color: #000000 !important;"), "a bright chip reads in black");
	assert.ok(brightChip.includes("border-radius: 0.45em;"));
	assert.ok(brightChip.includes("padding-inline: 0.7em; padding-block: 0.08em;"));
	const dark = rulesOf(
		buildStyleSheet([
			{ session: "s2", style: { color: "#203864", glyph: null, bold: false, pill: false, chip: true } },
		]),
	);
	assert.ok((dark[1] ?? "").includes("background-color: #203864 !important;"));
	assert.ok((dark[1] ?? "").includes("color: #ffffff !important;"), "a dark chip reads in white");
	// Pill and chip together round the filled chip fully.
	const both = rulesOf(
		buildStyleSheet([
			{ session: "s3", style: { color: "#70AD47", glyph: null, bold: false, pill: true, chip: true } },
		]),
	);
	assert.ok((both[1] ?? "").includes("border-radius: 999px;"));
	assert.ok((both[1] ?? "").includes("background-color: #70AD47 !important;"));
	// A chip with no color paints nothing.
	const none = rulesOf(
		buildStyleSheet([{ session: "s4", style: { color: null, glyph: null, bold: false, pill: false, chip: true } }]),
	);
	assert.deepEqual(none, []);
});

it("combines color, icon, pill and bold, giving the icon the name's color when one is set", () => {
	const css = buildStyleSheet([
		{ session: "s1", style: { color: "#ED7D31", glyph: "star", bold: true, pill: false, chip: false } },
		{ session: "s2", style: { color: null, glyph: "arrow-right", bold: false, pill: false, chip: false } },
	]);
	const lines = rulesOf(css);
	assert.equal(lines.length, 6);
	assert.match(lines[0] ?? "", /^\[data-coding-row="s1"\] \[data-coding-row-name\] \{ color: light-dark\(/);
	assert.match(
		lines[1] ?? "",
		/^\[data-coding-row="s1"\]::before \{ content: "";.*background-color: light-dark\(hsl\(/,
	);
	assert.match(lines[2] ?? "", /^\.line:has\(> :is\(\.lead, \.foldLead\)\) \[data-coding-row="s1"\]::before/);
	assert.match(lines[3] ?? "", /^\[data-coding-row="s1"\]:not\(\[aria-current="page"\]\)/);
	assert.match(lines[4] ?? "", /^\[data-coding-row="s2"\]::before \{ content: "";.*background-color: currentColor;/);
	assert.match(lines[5] ?? "", /^\.line:has\(> :is\(\.lead, \.foldLead\)\) \[data-coding-row="s2"\]::before/);
});

it("escapes quotes, backslashes and control characters in CSS strings and selectors", () => {
	assert.equal(cssString('a"b\\c\nd'), '"a\\"b\\\\c\\a d"');
	const tricky = 'x"] body { color: red } [y="';
	const css = buildStyleSheet([
		{ session: tricky, style: { color: null, glyph: "star", bold: false, pill: false, chip: false } },
	]);
	assert.ok(!css.includes('x"] body'), "the session id cannot close the selector");
	assert.ok(css.includes('data-coding-row="x\\"] body'), "the session id is escaped inside its string");
});
