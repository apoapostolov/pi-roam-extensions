// Rules: keyword parsing, name matching (every keyword, ignoring case, first rule wins), and the style a session wears
// (its own manual highlight first, else the first matching rule, else none).

import assert from "node:assert/strict";
import { it } from "node:test";
import type { HighlightRule, HighlightStyle } from "../contract.ts";
import {
	allowsIconInside,
	EMPTY_STYLE,
	isEmptyStyle,
	labelBoxStyle,
	matchRule,
	newRuleId,
	normalizeStyle,
	parseKeywords,
	ruleStyle,
	sameKeywords,
	sameStyle,
	styleFor,
} from "../rules.ts";

const rule = (id: string, keywords: string[], style: Partial<HighlightStyle> = {}): HighlightRule => ({
	id,
	keywords,
	color: style.color ?? null,
	glyph: style.glyph ?? null,
	bold: style.bold ?? false,
	pill: style.pill ?? false,
	chip: style.chip ?? false,
	underline: style.underline ?? false,
	glow: style.glow ?? false,
	iconInside: style.iconInside ?? false,
	frame: style.frame ?? false,
	beam: style.beam ?? false,
	dot: style.dot ?? false,
});

it("parses keywords from commas and whitespace, lowercased and deduplicated in order", () => {
	assert.deepEqual(parseKeywords("Bug, Review  bug"), ["bug", "review"]);
	assert.deepEqual(parseKeywords("  one\nTWO\tthree "), ["one", "two", "three"]);
	assert.deepEqual(parseKeywords(""), []);
	assert.deepEqual(parseKeywords(" , "), []);
	assert.ok(sameKeywords(["a", "b"], ["a", "b"]));
	assert.ok(!sameKeywords(["a", "b"], ["b", "a"]));
	assert.ok(!sameKeywords(["a"], ["a", "b"]));
});

it("matches a rule only when every keyword is in the name, ignoring case, first rule winning", () => {
	const rules = [
		rule("a", ["review", "api"], { color: "#4472C4" }),
		rule("b", ["review"], { color: "#ED7D31" }),
		rule("empty", [], { color: "#000000" }),
	];
	assert.equal(matchRule("API Review: login", rules)?.id, "a");
	assert.equal(matchRule("Review the PR", rules)?.id, "b");
	assert.equal(matchRule("A review of the API", rules)?.id, "a");
	assert.equal(matchRule("Fix login", rules), undefined);
	assert.equal(matchRule("", rules), undefined);
	assert.equal(matchRule("   ", [rule("empty", [], { color: "#000000" })]), undefined);
});

it("reads a rule as a style, every look flag included", () => {
	assert.deepEqual(
		ruleStyle(
			rule("a", ["x"], {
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
		),
		{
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
		},
	);
	assert.deepEqual(ruleStyle(rule("a", ["x"])), EMPTY_STYLE);
});

it("styles a session by its own highlight first, else the first matching rule", () => {
	const rules = [rule("r", ["fix"], { color: "#4472C4", glyph: "star", bold: true, pill: true })];
	const manual: HighlightStyle = { ...EMPTY_STYLE, color: "#70AD47", chip: true, underline: true, glow: true };
	assert.equal(styleFor("s1", "Notes", {}, rules), undefined);
	assert.deepEqual(styleFor("s1", "Fix login", {}, rules), {
		color: "#4472C4",
		glyph: "star",
		bold: true,
		pill: true,
		chip: false,
		underline: false,
		glow: false,
		iconInside: false,
		frame: false,
		beam: false,
		dot: false,
	});
	assert.deepEqual(styleFor("s1", "Fix login", { s1: manual }, rules), manual);
	assert.equal(styleFor("s1", "Fix login", { s1: EMPTY_STYLE }, rules), undefined);
	assert.equal(styleFor("s2", "Fix login", {}, [rule("blank", ["fix"])]), undefined);
	assert.equal(styleFor("s2", "Notes", { s1: manual }, rules), undefined);
});

it("knows empty styles and makes distinct rule ids", () => {
	assert.ok(isEmptyStyle(EMPTY_STYLE));
	assert.ok(!isEmptyStyle({ ...EMPTY_STYLE, color: "#4472C4" }));
	assert.ok(!isEmptyStyle({ ...EMPTY_STYLE, glyph: "star" }));
	assert.ok(!isEmptyStyle({ ...EMPTY_STYLE, bold: true }));
	assert.ok(!isEmptyStyle({ ...EMPTY_STYLE, pill: true }));
	assert.ok(!isEmptyStyle({ ...EMPTY_STYLE, chip: true }));
	assert.ok(!isEmptyStyle({ ...EMPTY_STYLE, underline: true }));
	assert.ok(!isEmptyStyle({ ...EMPTY_STYLE, glow: true }));
	assert.ok(!isEmptyStyle({ ...EMPTY_STYLE, frame: true }));
	assert.ok(!isEmptyStyle({ ...EMPTY_STYLE, beam: true }));
	assert.ok(!isEmptyStyle({ ...EMPTY_STYLE, dot: true }));
	assert.ok(isEmptyStyle({ ...EMPTY_STYLE, iconInside: true }), "iconInside alone paints nothing");
	assert.ok(
		sameStyle(EMPTY_STYLE, {
			color: null,
			glyph: null,
			bold: false,
			pill: false,
			chip: false,
			underline: false,
			glow: false,
			iconInside: false,
			frame: false,
			beam: false,
			dot: false,
		}),
	);
	assert.ok(!sameStyle(EMPTY_STYLE, { ...EMPTY_STYLE, underline: true }));
	assert.ok(!sameStyle(EMPTY_STYLE, { ...EMPTY_STYLE, glow: true }));
	assert.ok(!sameStyle(EMPTY_STYLE, { ...EMPTY_STYLE, iconInside: true }));
	assert.ok(!sameStyle(EMPTY_STYLE, { ...EMPTY_STYLE, frame: true }));
	assert.ok(!sameStyle(EMPTY_STYLE, { ...EMPTY_STYLE, beam: true }));
	assert.ok(!sameStyle(EMPTY_STYLE, { ...EMPTY_STYLE, dot: true }));
	const ids = new Set(Array.from({ length: 50 }, () => newRuleId()));
	assert.equal(ids.size, 50);
});

it("gates iconInside on a bordered shape: pill, colored chip or frame", () => {
	assert.ok(labelBoxStyle({ ...EMPTY_STYLE, pill: true }));
	assert.ok(labelBoxStyle({ ...EMPTY_STYLE, color: "#4472C4", chip: true }));
	assert.ok(!labelBoxStyle({ ...EMPTY_STYLE, chip: true }), "chip without a color draws no box");
	assert.ok(allowsIconInside({ ...EMPTY_STYLE, pill: true }));
	assert.ok(allowsIconInside({ ...EMPTY_STYLE, color: "#4472C4", chip: true }));
	assert.ok(allowsIconInside({ ...EMPTY_STYLE, frame: true }), "a framed row can hold the glyph inside");
	const plain: HighlightStyle = { ...EMPTY_STYLE, underline: true, glow: true, beam: true, dot: true };
	assert.ok(!allowsIconInside(plain));
	assert.deepEqual(normalizeStyle({ ...EMPTY_STYLE, underline: true, iconInside: true }), {
		...EMPTY_STYLE,
		underline: true,
	});
	assert.deepEqual(normalizeStyle({ ...EMPTY_STYLE, pill: true, iconInside: true }), {
		...EMPTY_STYLE,
		pill: true,
		iconInside: true,
	});
	assert.deepEqual(normalizeStyle({ ...EMPTY_STYLE, frame: true, iconInside: true }), {
		...EMPTY_STYLE,
		frame: true,
		iconInside: true,
	});
});
