// The plugin's data-only contract: the highlight a session can wear, the auto-rule template, and the three personal
// preferences that hold them (the person's chosen theme, their auto rules, and their per-session highlights). Every
// facet imports it; another plugin may import it by the package's `./contract` export.

import { arr, bool, map, nul, obj, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { sessionHighlightPlugin } from "./plugin.ts";
import { DEFAULT_THEME_ID } from "./themes.ts";

/** A #rrggbb color, as the palettes and the color input give one. */
const HexColor = str({ max: 16, pattern: "^#[0-9a-fA-F]{6}$" });

/** A Phosphor icon id (`star`, `arrow-right`): the icon drawn before the session's name. */
const GlyphText = str({ max: 64 });

/** A theme's id (one of `THEMES`; an unknown id reads as the default). */
const ThemeId = str({ max: 40 });

/**
 * How a highlighted session looks in the coding sidebar: its name's color (`null`: the app's own), a glyph drawn before
 * the name (`null`: none), whether the name is bold while the session is not the one selected, its decorations (pill,
 * chip, underline, glow, frame, beam, dot), and whether the glyph sits inside a bordered shape instead of the gutter.
 */
export const HighlightStyle = obj({
	color: union([HexColor, nul()]),
	glyph: union([GlyphText, nul()]),
	bold: bool(),
	pill: bool(),
	chip: bool(),
	underline: bool(),
	glow: bool(),
	iconInside: bool(),
	frame: bool(),
	beam: bool(),
	dot: bool(),
});

/** How a highlighted session looks (see `HighlightStyle`). */
export type HighlightStyle = Static<typeof HighlightStyle>;

/**
 * An auto rule: a template (a color, a glyph and whether the name is bold while not selected) matched to sessions
 * whose name contains every one of its `keywords` (ignoring case), the first matching rule in order winning.
 */
export const HighlightRule = obj({
	id: str({ min: 1, max: 64 }),
	keywords: arr(str({ min: 1, max: 80 })),
	color: union([HexColor, nul()]),
	glyph: union([GlyphText, nul()]),
	bold: bool(),
	pill: bool(),
	chip: bool(),
	underline: bool(),
	glow: bool(),
	iconInside: bool(),
	frame: bool(),
	beam: bool(),
	dot: bool(),
});

/** An auto rule (see `HighlightRule`). */
export type HighlightRule = Static<typeof HighlightRule>;

/** Every session's manual highlight, keyed by the session's workspace id. */
export const HighlightSessions = map(HighlightStyle);

/** Every session's manual highlight (see `HighlightSessions`). */
export type HighlightSessions = Static<typeof HighlightSessions>;

/** The Unicode glyphs of version 1, mapped to the Phosphor icons they become. */
const LEGACY_GLYPHS: Readonly<Record<string, string>> = {
	"★": "star",
	"☆": "star",
	"✓": "check",
	"✔": "check",
	"✗": "x",
	"✘": "x",
	"✕": "x",
	"✖": "x",
	"⚑": "flag",
	"⚐": "flag",
	"♥": "heart",
	"⚡": "lightning",
	"⚙": "gear-six",
	"→": "arrow-right",
	"←": "arrow-left",
	"•": "circle",
	"●": "circle",
	"◆": "diamond",
	"▲": "triangle",
	"■": "square",
};

/** A version-1 glyph (a Unicode symbol) as a Phosphor icon id, or null when it has no match. */
function legacyGlyph(value: unknown): string | null {
	return typeof value === "string" ? (LEGACY_GLYPHS[value] ?? null) : null;
}

/**
 * An older style as the current one: from version 1 its Unicode glyph becomes an icon id; version 2 gains the pill and
 * chip flags (off); version 3 gains underline, glow and iconInside (off); version 4 gains frame and beam (off); each
 * newer flag defaults off and a current shape is kept.
 */
function migrateStyle(old: unknown, from: number): HighlightStyle {
	const record = typeof old === "object" && old !== null ? (old as Record<string, unknown>) : {};
	const color = typeof record.color === "string" && /^#[0-9a-fA-F]{6}$/.test(record.color) ? record.color : null;
	const glyph = from <= 1 ? legacyGlyph(record.glyph) : typeof record.glyph === "string" ? record.glyph : null;
	return {
		color,
		glyph,
		bold: record.bold === true,
		pill: record.pill === true,
		chip: record.chip === true,
		underline: record.underline === true,
		glow: record.glow === true,
		iconInside: record.iconInside === true,
		frame: record.frame === true,
		beam: record.beam === true,
		dot: record.dot === true,
	};
}

/** An older per-session map as the current one. */
function migrateSessions(old: unknown, from: number): HighlightSessions {
	const out: HighlightSessions = {};
	if (typeof old !== "object" || old === null || Array.isArray(old)) return out;
	for (const [session, style] of Object.entries(old as Record<string, unknown>)) {
		out[session] = migrateStyle(style, from);
	}
	return out;
}

/** Older auto rules as the current ones. */
function migrateRules(old: unknown, from: number): HighlightRule[] {
	if (!Array.isArray(old)) return [];
	const out: HighlightRule[] = [];
	for (const entry of old) {
		if (typeof entry !== "object" || entry === null) continue;
		const record = entry as Record<string, unknown>;
		if (typeof record.id !== "string" || record.id === "") continue;
		const keywords = Array.isArray(record.keywords)
			? record.keywords.filter((word): word is string => typeof word === "string" && word !== "")
			: [];
		const style = migrateStyle(record, from);
		out.push({ id: record.id, keywords, ...style });
	}
	return out;
}

/** The colors the highlight dialog offers: a theme's id from `THEMES`; the default (Office) until picked. */
export const HighlightThemePreference = sessionHighlightPlugin.preference<string>("theme", {
	version: 1,
	schema: ThemeId,
	default: DEFAULT_THEME_ID,
});

/** The auto rules (saved templates), in matching order; none until saved. */
export const HighlightRulesPreference = sessionHighlightPlugin.preference<HighlightRule[]>("rules", {
	version: 5,
	schema: arr(HighlightRule),
	default: [],
	migrate: (old, from) => migrateRules(old, from),
});

/**
 * The person's manual highlights per session (keyed by the session's workspace id): a session with an entry wears it
 * as it stands (an entry with no color, glyph or bold clears the session, even where an auto rule matches), one with
 * no entry follows the first matching auto rule.
 */
export const HighlightSessionsPreference = sessionHighlightPlugin.preference<HighlightSessions>("sessions", {
	version: 5,
	schema: HighlightSessions,
	default: {},
	migrate: (old, from) => migrateSessions(old, from),
});
