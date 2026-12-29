// The adopted stylesheet: the pinned indent rule, then one rule set per highlighted session keyed by the row's
// data-coding-row (colors through light-dark(), a Phosphor icon bled left of the name as a CSS mask, pill and chip
// boxes, and bold only on rows that are not selected).

import assert from "node:assert/strict";
import { it } from "node:test";
import type { HighlightStyle } from "../contract.ts";
import { EMPTY_STYLE } from "../rules.ts";
import { buildStyleSheet, cssString, PINNED_INDENT_RULE } from "../style.ts";

/** A style with every flag defaulted off. */
const style = (values: Partial<HighlightStyle> = {}): HighlightStyle => ({ ...EMPTY_STYLE, ...values });

/** The rules after the always-present pinned indent rule. */
function rulesOf(css: string): string[] {
	const lines = css.split("\n");
	assert.equal(lines[0], PINNED_INDENT_RULE, "the pinned indent rule comes first");
	return lines.slice(1);
}

it("shows just the pinned indent rule for no sessions, or a session that paints nothing", () => {
	assert.equal(buildStyleSheet([]), PINNED_INDENT_RULE);
	assert.equal(
		buildStyleSheet([
			{ session: "s1", style: style({ color: null, glyph: null, bold: false, pill: false, chip: false }) },
		]),
		PINNED_INDENT_RULE,
	);
	assert.equal(
		buildStyleSheet([
			{ session: "s1", style: style({ color: null, glyph: "no-such-icon", bold: false, pill: false, chip: false }) },
		]),
		PINNED_INDENT_RULE,
	);
});

it("gives pinned sessions the indent of a session inside a parent folder", () => {
	assert.equal(PINNED_INDENT_RULE, "[data-coding-pinned] [data-coding-pinned-item] { --rail-depth: 1; }");
});

it("colors the name span with light-dark() adaptations of the chosen color", () => {
	const css = buildStyleSheet([
		{ session: "s1", style: style({ color: "#4472C4", glyph: null, bold: false, pill: false, chip: false }) },
	]);
	assert.deepEqual(rulesOf(css), [
		'[data-coding-row="s1"] [data-coding-row-name] { color: light-dark(hsl(218 52% 38%), hsl(218 52% 64%)) !important; }',
	]);
});

it("draws the icon as a mask bled left of the name, absolutely placed so the label stays aligned", () => {
	const css = buildStyleSheet([
		{ session: "s1", style: style({ color: null, glyph: "star", bold: false, pill: false, chip: false }) },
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
		/^\.rail_line:has\(> :is\(\.rail_lead, \.rail_foldLead\)\) \[data-coding-row="s1"\]::before \{ inset-inline-start: calc\([^}]+- 1\.35em\); \}$/,
		"a row with a lead puts the icon past it",
	);
});

it("bolds the name span only while the row is not the selected one", () => {
	const css = buildStyleSheet([
		{ session: "s1", style: style({ color: null, glyph: null, bold: true, pill: false, chip: false }) },
	]);
	assert.deepEqual(rulesOf(css), [
		'[data-coding-row="s1"]:not([aria-current="page"]) [data-coding-row-name] { font-weight: var(--semantic-font-weight-ui-emphasis, 600) !important; }',
	]);
});

it("draws a pill as a rounded border of the name's color, with padding that leaves the text aligned", () => {
	const css = buildStyleSheet([
		{ session: "s1", style: style({ color: "#4472C4", glyph: null, bold: false, pill: true, chip: false }) },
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
		buildStyleSheet([
			{ session: "s2", style: style({ color: null, glyph: null, bold: false, pill: true, chip: false }) },
		]),
	);
	assert.ok((bare[0] ?? "").includes("border: 1px solid currentColor; border-radius: 999px;"));
});

it("draws a chip in the selected color with black or white text by contrast", () => {
	const bright = rulesOf(
		buildStyleSheet([
			{ session: "s1", style: style({ color: "#FFC000", glyph: null, bold: false, pill: false, chip: true }) },
		]),
	);
	const brightChip = bright[1] ?? "";
	assert.ok(brightChip.includes("background-color: #FFC000 !important;"), "the chip is the selected color");
	assert.ok(brightChip.includes("color: #000000 !important;"), "a bright chip reads in black");
	assert.ok(brightChip.includes("border-radius: 0.45em;"));
	assert.ok(brightChip.includes("padding-inline: 0.7em; padding-block: 0.08em;"));
	const dark = rulesOf(
		buildStyleSheet([
			{ session: "s2", style: style({ color: "#203864", glyph: null, bold: false, pill: false, chip: true }) },
		]),
	);
	assert.ok((dark[1] ?? "").includes("background-color: #203864 !important;"));
	assert.ok((dark[1] ?? "").includes("color: #ffffff !important;"), "a dark chip reads in white");
	// Pill and chip together round the filled chip fully.
	const both = rulesOf(
		buildStyleSheet([
			{ session: "s3", style: style({ color: "#70AD47", glyph: null, bold: false, pill: true, chip: true }) },
		]),
	);
	assert.ok((both[1] ?? "").includes("border-radius: 999px;"));
	assert.ok((both[1] ?? "").includes("background-color: #70AD47 !important;"));
	// A chip with no color paints nothing.
	const none = rulesOf(
		buildStyleSheet([
			{ session: "s4", style: style({ color: null, glyph: null, bold: false, pill: false, chip: true }) },
		]),
	);
	assert.deepEqual(none, []);
});

it("combines color, icon, pill and bold, giving the icon the name's color when one is set", () => {
	const css = buildStyleSheet([
		{ session: "s1", style: style({ color: "#ED7D31", glyph: "star", bold: true, pill: false, chip: false }) },
		{ session: "s2", style: style({ color: null, glyph: "arrow-right", bold: false, pill: false, chip: false }) },
	]);
	const lines = rulesOf(css);
	assert.equal(lines.length, 6);
	assert.match(lines[0] ?? "", /^\[data-coding-row="s1"\] \[data-coding-row-name\] \{ color: light-dark\(/);
	assert.match(
		lines[1] ?? "",
		/^\[data-coding-row="s1"\]::before \{ content: "";.*background-color: light-dark\(hsl\(/,
	);
	assert.match(
		lines[2] ?? "",
		/^\.rail_line:has\(> :is\(\.rail_lead, \.rail_foldLead\)\) \[data-coding-row="s1"\]::before/,
	);
	assert.match(lines[3] ?? "", /^\[data-coding-row="s1"\]:not\(\[aria-current="page"\]\)/);
	assert.match(lines[4] ?? "", /^\[data-coding-row="s2"\]::before \{ content: "";.*background-color: currentColor;/);
	assert.match(
		lines[5] ?? "",
		/^\.rail_line:has\(> :is\(\.rail_lead, \.rail_foldLead\)\) \[data-coding-row="s2"\]::before/,
	);
});

it("underlines the name in its color, or the row's own color when none is set", () => {
	const [withColor] = rulesOf(
		buildStyleSheet([{ session: "s1", style: style({ color: "#4472C4", underline: true }) }]),
	).slice(1);
	assert.match(
		withColor ?? "",
		/^\[data-coding-row="s1"\] \[data-coding-row-name\] \{ text-decoration-line: underline !important; text-decoration-color: light-dark\(/,
	);
	assert.ok((withColor ?? "").includes("text-decoration-skip-ink: none;"));
	const [bare] = rulesOf(buildStyleSheet([{ session: "s2", style: style({ underline: true }) }]));
	assert.ok((bare ?? "").includes("text-decoration-color: currentColor !important"));
});

it("draws a real shaped glow with layered drop-shadows on the label and icon, never a boxed shadow", () => {
	const lines = rulesOf(
		buildStyleSheet([{ session: "s1", style: style({ color: "#4472C4", glyph: "star", glow: true }) }]),
	);
	const glow = lines[1] ?? "";
	assert.ok(
		glow.startsWith(
			'[data-coding-row="s1"] [data-coding-row-name] { filter: drop-shadow(0 0 0.28em color-mix(in srgb, light-dark(',
		),
	);
	assert.ok(glow.includes("drop-shadow(0 0 0.7em color-mix(in srgb, light-dark("));
	assert.ok(
		!glow.includes("box-shadow") && !glow.includes("text-shadow") && !glow.includes("border"),
		"no rectangular box",
	);
	const glyph = lines[2] ?? "";
	assert.ok(glyph.startsWith('[data-coding-row="s1"]::before'));
	assert.ok(glyph.includes("filter: drop-shadow(0 0 0.28em color-mix(in srgb,"));
	// Without a color the glow follows the row's own text color.
	const [bare] = rulesOf(buildStyleSheet([{ session: "s2", style: style({ glow: true }) }]));
	assert.ok(
		(bare ?? "").includes("filter: drop-shadow(0 0 0.28em color-mix(in srgb, currentColor 55%, transparent))"),
	);
});

it("puts the icon inside a pill or chip when iconInside is on, and leaves it in the gutter otherwise", () => {
	const insidePill = rulesOf(
		buildStyleSheet([
			{ session: "s1", style: style({ color: "#4472C4", glyph: "star", pill: true, iconInside: true }) },
		]),
	);
	const inside = insidePill.find((line) => line.startsWith('[data-coding-row="s1"] [data-coding-row-name]::before'));
	assert.ok(inside !== undefined, "an inline icon rule on the name is drawn");
	assert.ok(inside.includes("display: inline-block;"));
	assert.ok(inside.includes("margin-inline-end: 0.35em;"));
	assert.ok(
		inside.includes("background-color: currentColor;"),
		"the glyph follows the label's own color (contrast on chips)",
	);
	assert.ok(inside.includes('-webkit-mask: url("data:image/svg+xml,'));
	assert.ok(
		!insidePill.some((line) => line.startsWith('[data-coding-row="s1"]::before')),
		"no gutter icon in the same rule set",
	);
	const insideChip = rulesOf(
		buildStyleSheet([
			{ session: "s2", style: style({ color: "#FFC000", glyph: "star", chip: true, iconInside: true }) },
		]),
	);
	assert.ok(insideChip.some((line) => line.startsWith('[data-coding-row="s2"] [data-coding-row-name]::before')));
	assert.ok(
		insideChip.some((line) => line.includes("background-color: #FFC000 !important; color: #000000 !important;")),
	);
	const outside = rulesOf(
		buildStyleSheet([{ session: "s3", style: style({ color: "#4472C4", glyph: "star", iconInside: true }) }]),
	);
	assert.ok(
		outside.some((line) => line.startsWith('[data-coding-row="s3"]::before')),
		"no box: the icon bleeds left",
	);
	assert.ok(!outside.some((line) => line.startsWith('[data-coding-row="s3"] [data-coding-row-name]::before')));
	const chipNoColor = rulesOf(
		buildStyleSheet([{ session: "s4", style: style({ glyph: "star", chip: true, iconInside: true }) }]),
	);
	assert.ok(
		chipNoColor.some((line) => line.startsWith('[data-coding-row="s4"]::before')),
		"a chipless chip has no box to hold it",
	);
});

it("frames the row with an inset outline and lets a framed row hold the glyph inside", () => {
	const framed = rulesOf(
		buildStyleSheet([
			{ session: "s1", style: style({ color: "#4472C4", glyph: "star", frame: true, iconInside: true }) },
		]),
	);
	const frameRule = framed.find((line) => line.startsWith(':has(> [data-coding-row="s1"])'));
	assert.ok(frameRule !== undefined, "a frame rule targets the row line");
	assert.ok(frameRule.includes("box-shadow: inset 0 0 0 1px light-dark("));
	assert.ok(
		framed.some((line) => line.startsWith('[data-coding-row="s1"] [data-coding-row-name]::before')),
		"Frame allows Icon Inside",
	);
	assert.ok(
		!framed.some((line) => line.startsWith('[data-coding-row="s1"]::before')),
		"no gutter icon with Icon Inside on Frame",
	);
	const bare = rulesOf(buildStyleSheet([{ session: "s2", style: style({ frame: true }) }]));
	assert.ok((bare[0] ?? "").includes("box-shadow: inset 0 0 0 1px currentColor !important;"));
});

it("beams a soft radial wash from the row's left with the highlight color", () => {
	const lines = rulesOf(buildStyleSheet([{ session: "s1", style: style({ color: "#4472C4", beam: true }) }]));
	const beam = lines.find((line) => line.includes("background-image: radial-gradient(130% 180% at 0% 50%"));
	assert.ok(beam !== undefined, "a beam rule targets the row line");
	assert.ok(beam.startsWith(':has(> [data-coding-row="s1"])'));
	assert.ok(beam.includes("color-mix(in srgb, light-dark("));
	assert.ok(beam.includes("32%, transparent), transparent 74%) !important;"));
	const bare = rulesOf(buildStyleSheet([{ session: "s2", style: style({ beam: true }) }]));
	assert.ok((bare[0] ?? "").includes("color-mix(in srgb, currentColor 32%, transparent)"));
});

it("draws Dot as a colored bead with a soft ring, before and inside a boxed label", () => {
	const plain = rulesOf(buildStyleSheet([{ session: "s1", style: style({ color: "#4472C4", dot: true }) }]));
	const dot = plain.find((line) => line.includes("radial-gradient(circle at center"));
	assert.ok(dot !== undefined, "a dot rule is drawn");
	assert.ok(dot.includes("padding-inline-start: 1.05em;"));
	assert.ok(dot.includes("background-position: left center;"));
	assert.ok(dot.includes("background-size: 0.72em 0.72em;"));
	const boxed = rulesOf(
		buildStyleSheet([{ session: "s2", style: style({ color: "#4472C4", dot: true, pill: true }) }]),
	);
	const box = boxed.find((line) => line.includes("border: 1px solid light-dark("));
	assert.ok(box?.includes("padding-inline: 1.65em 0.7em;"));
	const dotBoxed = boxed.find((line) => line.includes("radial-gradient(circle at center"));
	assert.ok(dotBoxed?.includes("background-position: 0.42em center;"));
	const noColor = rulesOf(buildStyleSheet([{ session: "s3", style: style({ dot: true }) }]));
	assert.ok((noColor[0] ?? "").includes("radial-gradient(circle at center, currentColor 0 27%"));
});

it("keeps a boxed glow inside the chip or pill, and every flag combination well formed", () => {
	const chipGlow = rulesOf(
		buildStyleSheet([
			{ session: "s1", style: style({ color: "#FFC000", glyph: "star", chip: true, glow: true, iconInside: true }) },
		]),
	);
	const chipName = chipGlow.filter((line) => line.startsWith('[data-coding-row="s1"] [data-coding-row-name] {'));
	assert.ok(
		chipName.some((line) => line.includes("text-shadow:")),
		"the boxed glow lights the text inside the chip",
	);
	assert.ok(
		!chipName.some((line) => line.includes("filter:")),
		"the chip box itself is never filtered (no bloom/overflow)",
	);
	const chipGlyph = chipGlow.find((line) => line.startsWith('[data-coding-row="s1"] [data-coding-row-name]::before'));
	assert.ok(chipGlyph?.includes("filter: drop-shadow("), "an inner glyph glows on its own");
	const pillGlow = rulesOf(
		buildStyleSheet([{ session: "s2", style: style({ color: "#4472C4", pill: true, glow: true }) }]),
	);
	assert.ok(pillGlow.some((line) => line.startsWith('[data-coding-row="s2"] [data-coding-row-name] { text-shadow:')));
	assert.ok(!pillGlow.some((line) => line.startsWith('[data-coding-row="s2"] [data-coding-row-name] { filter:')));
	const frameGlow = rulesOf(
		buildStyleSheet([{ session: "s3", style: style({ color: "#4472C4", frame: true, glow: true }) }]),
	);
	assert.ok(
		frameGlow.some((line) => line.startsWith('[data-coding-row="s3"] [data-coding-row-name] { filter: drop-shadow(')),
	);
	const all = rulesOf(
		buildStyleSheet([
			{
				session: "s4",
				style: style({
					color: "#4472C4",
					glyph: "star",
					bold: true,
					pill: true,
					chip: true,
					underline: true,
					glow: true,
					iconInside: true,
					frame: true,
					beam: true,
					dot: true,
				}),
			},
		]),
	);
	for (const line of all) assert.ok(line.trim().endsWith("}"), `rule closes: ${line}`);
	assert.ok(all.some((line) => line.startsWith('[data-coding-row="s4"] [data-coding-row-name]::before')));
	assert.ok(all.some((line) => line.startsWith(':has(> [data-coding-row="s4"]) { box-shadow:')));
	assert.ok(
		all.some((line) => line.startsWith(':has(> [data-coding-row="s4"]) { background-image: radial-gradient(130%')),
	);
	assert.ok(all.some((line) => line.includes("radial-gradient(circle at center")));
	assert.ok(all.some((line) => line.startsWith('[data-coding-row="s4"]:not([aria-current="page"])')));
});

it("escapes quotes, backslashes and control characters in CSS strings and selectors", () => {
	assert.equal(cssString('a"b\\c\nd'), '"a\\"b\\\\c\\a d"');
	const tricky = 'x"] body { color: red } [y="';
	const css = buildStyleSheet([
		{ session: tricky, style: style({ color: null, glyph: "star", bold: false, pill: false, chip: false }) },
	]);
	assert.ok(!css.includes('x"] body'), "the session id cannot close the selector");
	assert.ok(css.includes('data-coding-row="x\\"] body'), "the session id is escaped inside its string");
});
