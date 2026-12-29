// The highlight rules: parsing a rule's keywords, matching them against a session's name, and the style a session
// ends up with (its own manual highlight, else the first matching auto rule, else none).

import type { HighlightRule, HighlightSessions, HighlightStyle } from "./contract.ts";

/** The style nothing is painted with: no color, no icon, no bold and no decoration. */
export const EMPTY_STYLE: HighlightStyle = {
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

/** Whether the style draws a pill or chip box around the name. */
export function labelBoxStyle(style: Pick<HighlightStyle, "pill" | "chip" | "color">): boolean {
	return style.pill || (style.chip && style.color !== null);
}

/** Whether the style draws a border-based shape around the label or row that can hold the glyph inside. */
export function allowsIconInside(style: Pick<HighlightStyle, "pill" | "chip" | "color" | "frame">): boolean {
	return labelBoxStyle(style) || style.frame === true;
}

/** A style's fields in a fixed order, for comparisons and keys. */
export function sameStyle(a: HighlightStyle, b: HighlightStyle): boolean {
	return (
		a.color === b.color &&
		a.glyph === b.glyph &&
		a.bold === b.bold &&
		a.pill === b.pill &&
		a.chip === b.chip &&
		a.underline === b.underline &&
		a.glow === b.glow &&
		a.iconInside === b.iconInside &&
		a.frame === b.frame &&
		a.beam === b.beam &&
		a.dot === b.dot
	);
}

/** Whether a style paints nothing (its entry then clears the session instead of styling it). */
export function isEmptyStyle(style: HighlightStyle): boolean {
	return (
		style.color === null &&
		style.glyph === null &&
		!style.bold &&
		!style.pill &&
		!style.chip &&
		!style.underline &&
		!style.glow &&
		!style.frame &&
		!style.beam &&
		!style.dot
	);
}

/** A rule's template as a style. */
export function ruleStyle(rule: HighlightRule): HighlightStyle {
	return {
		color: rule.color,
		glyph: rule.glyph,
		bold: rule.bold,
		pill: rule.pill,
		chip: rule.chip,
		underline: rule.underline,
		glow: rule.glow,
		iconInside: rule.iconInside,
		frame: rule.frame,
		beam: rule.beam,
		dot: rule.dot,
	};
}

/** A style with iconInside cleared when no bordered shape can hold its glyph. */
export function normalizeStyle(style: HighlightStyle): HighlightStyle {
	return !allowsIconInside(style) && style.iconInside ? { ...style, iconInside: false } : style;
}

/**
 * A rule's keywords as typed: split on commas and whitespace, lowercased, trimmed, empties dropped, duplicates kept
 * once in first-seen order.
 */
export function parseKeywords(text: string): string[] {
	const seen = new Set<string>();
	const out: string[] = [];
	for (const part of text.toLocaleLowerCase().split(/[,\s]+/)) {
		const word = part.trim();
		if (word === "" || seen.has(word)) continue;
		seen.add(word);
		out.push(word);
	}
	return out;
}

/** Whether two keyword lists name the same rule key: the same words in the same order. */
export function sameKeywords(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((word, at) => word === b[at]);
}

/** The first rule whose every keyword appears in `name` (ignoring case), or undefined when none does. */
export function matchRule(name: string, rules: readonly HighlightRule[]): HighlightRule | undefined {
	const hay = name.toLocaleLowerCase();
	if (hay.trim() === "") return undefined;
	for (const rule of rules) {
		const keywords = rule.keywords.map((word) => word.toLocaleLowerCase().trim()).filter(Boolean);
		if (keywords.length === 0) continue;
		if (keywords.every((word) => hay.includes(word))) return rule;
	}
	return undefined;
}

/**
 * The style a session wears: its manual highlight when it has one (an empty one clears it, even where a rule matches),
 * else the first matching auto rule's template, else none (`undefined`).
 */
export function styleFor(
	session: string,
	name: string,
	sessions: HighlightSessions,
	rules: readonly HighlightRule[],
): HighlightStyle | undefined {
	const manual = sessions[session];
	if (manual !== undefined) return isEmptyStyle(manual) ? undefined : manual;
	const rule = matchRule(name, rules);
	if (rule === undefined) return undefined;
	const style = ruleStyle(rule);
	return isEmptyStyle(style) ? undefined : style;
}

/** A new rule's id: unique enough for a person's own list, never shown. */
export function newRuleId(): string {
	return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
