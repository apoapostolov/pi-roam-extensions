// The data-only contract: the preference names, versions, defaults and migrations, and the schemas that check writes.

import assert from "node:assert/strict";
import { it } from "node:test";
import { checkValue } from "@earendil-works/pi-roam/v1";
import {
	HighlightRule,
	HighlightRulesPreference,
	HighlightSessions,
	HighlightSessionsPreference,
	HighlightStyle,
	HighlightThemePreference,
} from "../contract.ts";
import { DEFAULT_THEME_ID, themeOf } from "../themes.ts";

const STYLE = { color: null, glyph: null, bold: false, pill: false, chip: false };

it("declares the three personal preferences under the plugin's name", () => {
	assert.equal(HighlightThemePreference.name, "apo.session-highlight.theme");
	assert.equal(HighlightRulesPreference.name, "apo.session-highlight.rules");
	assert.equal(HighlightSessionsPreference.name, "apo.session-highlight.sessions");
	assert.equal(HighlightThemePreference.version, 1);
	assert.equal(HighlightRulesPreference.version, 3, "icon ids (v2) and pill/chip (v3)");
	assert.equal(HighlightSessionsPreference.version, 3, "icon ids (v2) and pill/chip (v3)");
	assert.ok(HighlightRulesPreference.migrate !== undefined);
	assert.ok(HighlightSessionsPreference.migrate !== undefined);
});

it("has defaults that pass their own schemas", () => {
	assert.equal(checkValue(HighlightThemePreference.schema, HighlightThemePreference.default), undefined);
	assert.equal(HighlightThemePreference.default, DEFAULT_THEME_ID);
	assert.equal(themeOf(HighlightThemePreference.default).id, DEFAULT_THEME_ID);
	assert.deepEqual(HighlightRulesPreference.default, []);
	assert.equal(checkValue(HighlightRulesPreference.schema, HighlightRulesPreference.default), undefined);
	assert.deepEqual(HighlightSessionsPreference.default, {});
	assert.equal(checkValue(HighlightSessionsPreference.schema, HighlightSessionsPreference.default), undefined);
});

it("accepts a style with an icon, pill and chip, and a cleared one with nulls and false", () => {
	assert.equal(
		checkValue(HighlightStyle, { color: "#4472C4", glyph: "star", bold: true, pill: true, chip: true }),
		undefined,
	);
	assert.equal(checkValue(HighlightStyle, STYLE), undefined);
	assert.equal(checkValue(HighlightStyle, { ...STYLE, glyph: "arrow-clockwise" }), undefined);
});

it("refuses a color that is not #rrggbb, an overlong icon id and unknown fields", () => {
	assert.notEqual(checkValue(HighlightStyle, { ...STYLE, color: "red" }), undefined);
	assert.notEqual(checkValue(HighlightStyle, { ...STYLE, color: "#4472C" }), undefined);
	assert.notEqual(checkValue(HighlightStyle, { ...STYLE, glyph: "x".repeat(65) }), undefined);
	assert.notEqual(checkValue(HighlightStyle, { ...STYLE, extra: 1 }), undefined);
	assert.notEqual(
		checkValue(HighlightStyle, { color: null, glyph: null, bold: false }),
		undefined,
		"pill/chip required",
	);
});

it("checks rules and the per-session map", () => {
	const rule = {
		id: "r1",
		keywords: ["fix", "login"],
		color: "#70AD47",
		glyph: "check",
		bold: true,
		pill: false,
		chip: true,
	};
	assert.equal(checkValue(HighlightRule, rule), undefined);
	assert.equal(
		checkValue(HighlightRule, { ...rule, color: null, glyph: null, bold: false, pill: false, chip: false }),
		undefined,
	);
	assert.notEqual(checkValue(HighlightRule, { ...rule, keywords: [1] }), undefined);
	assert.notEqual(checkValue(HighlightRule, { ...rule, id: "" }), undefined);
	const sessions = { "01abc": { color: "#4472C4", glyph: "star", bold: false, pill: true, chip: false } };
	assert.equal(checkValue(HighlightSessions, sessions), undefined);
	assert.notEqual(checkValue(HighlightSessions, { "01abc": { ...STYLE, color: "blue" } }), undefined);
});

it("migrates version 1 Unicode glyphs straight to the current style", () => {
	const rules = HighlightRulesPreference.migrate?.(
		[
			{ id: "r1", keywords: ["fix"], color: "#4472C4", glyph: "★", bold: true },
			{ id: "r2", keywords: ["a"], color: null, glyph: "no-such-glyph", bold: false },
		],
		1,
	);
	assert.deepEqual(rules, [
		{ id: "r1", keywords: ["fix"], color: "#4472C4", glyph: "star", bold: true, pill: false, chip: false },
		{ id: "r2", keywords: ["a"], color: null, glyph: null, bold: false, pill: false, chip: false },
	]);
	assert.equal(checkValue(HighlightRulesPreference.schema, rules), undefined);

	const sessions = HighlightSessionsPreference.migrate?.(
		{
			s1: { color: "#70AD47", glyph: "✓", bold: false },
			s2: { color: "#ED7D31", glyph: "⚡", bold: true },
			s3: { color: "not-a-color", glyph: "★", bold: true },
		},
		1,
	);
	assert.deepEqual(sessions, {
		s1: { color: "#70AD47", glyph: "check", bold: false, pill: false, chip: false },
		s2: { color: "#ED7D31", glyph: "lightning", bold: true, pill: false, chip: false },
		s3: { color: null, glyph: "star", bold: true, pill: false, chip: false },
	});
	assert.equal(checkValue(HighlightSessionsPreference.schema, sessions), undefined);
});

it("migrates version 2 icon styles to version 3 adding pill and chip off", () => {
	const rules = HighlightRulesPreference.migrate?.(
		[{ id: "r1", keywords: ["fix"], color: "#4472C4", glyph: "star", bold: true }],
		2,
	);
	assert.deepEqual(rules, [
		{ id: "r1", keywords: ["fix"], color: "#4472C4", glyph: "star", bold: true, pill: false, chip: false },
	]);
	const sessions = HighlightSessionsPreference.migrate?.({ s1: { color: "#70AD47", glyph: "check", bold: false } }, 2);
	assert.deepEqual(sessions, {
		s1: { color: "#70AD47", glyph: "check", bold: false, pill: false, chip: false },
	});
	// Current values keep their pill and chip flags.
	const kept = HighlightSessionsPreference.migrate?.(
		{ s1: { color: "#70AD47", glyph: "check", bold: false, pill: true, chip: true } },
		3,
	);
	assert.deepEqual(kept, { s1: { color: "#70AD47", glyph: "check", bold: false, pill: true, chip: true } });
	// Garbage in, empty out, never a throw.
	assert.deepEqual(HighlightSessionsPreference.migrate?.(null, 1), {});
	assert.deepEqual(HighlightRulesPreference.migrate?.("nope", 1), []);
});
