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

const STYLE = {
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
};

it("declares the three personal preferences under the plugin's name", () => {
	assert.equal(HighlightThemePreference.name, "apo.session-highlight.theme");
	assert.equal(HighlightRulesPreference.name, "apo.session-highlight.rules");
	assert.equal(HighlightSessionsPreference.name, "apo.session-highlight.sessions");
	assert.equal(HighlightThemePreference.version, 1);
	assert.equal(
		HighlightRulesPreference.version,
		5,
		"icon ids (v2), pill/chip (v3), underline/glow/iconInside/frame/beam (v4), dot (v5)",
	);
	assert.equal(
		HighlightSessionsPreference.version,
		5,
		"icon ids (v2), pill/chip (v3), underline/glow/iconInside/frame/beam (v4), dot (v5)",
	);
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

it("accepts a style with an icon, all look flags, and a cleared one with nulls and false", () => {
	assert.equal(
		checkValue(HighlightStyle, {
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
		"every flag is required",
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
		underline: false,
		glow: true,
		iconInside: true,
		frame: false,
		beam: true,
		dot: true,
	};
	assert.equal(checkValue(HighlightRule, rule), undefined);
	assert.equal(
		checkValue(HighlightRule, { ...rule, color: null, glyph: null, bold: false, pill: false, chip: false }),
		undefined,
	);
	assert.notEqual(checkValue(HighlightRule, { ...rule, keywords: [1] }), undefined);
	assert.notEqual(checkValue(HighlightRule, { ...rule, id: "" }), undefined);
	const sessions = {
		"01abc": { ...STYLE, color: "#4472C4", glyph: "star", pill: true },
	};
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
		{ id: "r1", keywords: ["fix"], ...STYLE, color: "#4472C4", glyph: "star", bold: true },
		{ id: "r2", keywords: ["a"], ...STYLE },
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
		s1: { ...STYLE, color: "#70AD47", glyph: "check" },
		s2: { ...STYLE, color: "#ED7D31", glyph: "lightning", bold: true },
		s3: { ...STYLE, glyph: "star", bold: true },
	});
	assert.equal(checkValue(HighlightSessionsPreference.schema, sessions), undefined);
});

it("migrates version 2 and 3 styles, adding the newer flags off", () => {
	const rules = HighlightRulesPreference.migrate?.(
		[{ id: "r1", keywords: ["fix"], color: "#4472C4", glyph: "star", bold: true }],
		2,
	);
	assert.deepEqual(rules, [{ id: "r1", keywords: ["fix"], ...STYLE, color: "#4472C4", glyph: "star", bold: true }]);
	const sessions = HighlightSessionsPreference.migrate?.({ s1: { color: "#70AD47", glyph: "check", bold: false } }, 2);
	assert.deepEqual(sessions, { s1: { ...STYLE, color: "#70AD47", glyph: "check" } });
	// Version 3 keeps pill and chip and gains underline, glow and iconInside off.
	const from3 = HighlightSessionsPreference.migrate?.(
		{ s1: { color: "#70AD47", glyph: "check", bold: false, pill: true, chip: true } },
		3,
	);
	assert.deepEqual(from3, {
		s1: { ...STYLE, color: "#70AD47", glyph: "check", pill: true, chip: true },
	});
	// Version 4 keeps its flags and gains dot off.
	const kept = HighlightSessionsPreference.migrate?.(
		{
			s1: {
				color: "#70AD47",
				glyph: "check",
				bold: false,
				pill: true,
				chip: true,
				underline: true,
				glow: true,
				iconInside: true,
				frame: true,
				beam: true,
			},
		},
		4,
	);
	assert.deepEqual(kept, {
		s1: {
			...STYLE,
			color: "#70AD47",
			glyph: "check",
			pill: true,
			chip: true,
			underline: true,
			glow: true,
			iconInside: true,
			frame: true,
			beam: true,
		},
	});
	// Garbage in, empty out, never a throw.
	assert.deepEqual(HighlightSessionsPreference.migrate?.(null, 1), {});
	assert.deepEqual(HighlightRulesPreference.migrate?.("nope", 1), []);
});
