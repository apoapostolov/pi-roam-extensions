// The icon catalog: Phosphor Icons (MIT), regular weight, every icon of the set (1,512). Each is one SVG path in a
// 256x256 viewBox: the picker draws it as an inline <svg><path d="…"/></svg>; the rail paints it as a CSS mask data URI
// in the session's color.

import { PHOSPHOR_ICONS } from "./phosphor-icons.ts";

/** One icon of the generated catalog: its id and its SVG path `d`. */
export type PhosphorIcon = readonly [id: string, d: string];

/** One icon of the picker's catalog. */
export type GlyphEntry = {
	/** Phosphor's id, the stored value (e.g. `star`, `arrow-right`). */
	readonly id: string;
	/** Its readable name (e.g. `Arrow Right`), the picker's accessible label. */
	readonly name: string;
	/** The words a search matches, lowercased: the id's words and the name's. */
	readonly words: string;
	/** Its SVG path `d` in the 256x256 viewBox. */
	readonly d: string;
};

/** The readable name of an icon id: its hyphenated words in title case. */
function labelOf(id: string): string {
	return id
		.split("-")
		.filter((part) => part !== "")
		.map((part) => (part[0] as string).toUpperCase() + part.slice(1))
		.join(" ");
}

/** Every Phosphor icon, alphabetical by id. */
export const GLYPHS: readonly GlyphEntry[] = PHOSPHOR_ICONS.map(([id, d]) => ({
	id,
	name: labelOf(id),
	words: `${id.replace(/-/g, " ")} ${labelOf(id)}`.toLowerCase(),
	d,
}));

/** How many icons the catalog holds. */
export const GLYPH_COUNT = GLYPHS.length;

const BY_ID = new Map<string, GlyphEntry>(GLYPHS.map((entry) => [entry.id, entry]));

/** The entry of an icon id, or undefined for one not in the catalog (an old or unknown stored value). */
export function glyphOf(id: string): GlyphEntry | undefined {
	return BY_ID.get(id);
}

/** The catalog's icons matching every word of `query` (empty query: all of them). */
export function searchGlyphs(query: string): readonly GlyphEntry[] {
	const needles = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
	if (needles.length === 0) return GLYPHS;
	return GLYPHS.filter((entry) => {
		const words = entry.words;
		return needles.every((needle) => words.includes(needle));
	});
}

/** One attribute value escaped for XML (`d` holds only path commands, but never trust that blindly). */
function xmlAttr(value: string): string {
	return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** The SVG markup of an icon, its viewBox set, for a mask data URI. */
export function svgMarkup(entry: GlyphEntry): string {
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path d="${xmlAttr(entry.d)}"/></svg>`;
}

/** An icon as a CSS mask `url(...)` value: its SVG data URI, quoted, characters that break CSS escaped. */
export function iconMaskUrl(id: string): string | undefined {
	const entry = glyphOf(id);
	if (entry === undefined) return undefined;
	const encoded = encodeURIComponent(svgMarkup(entry))
		.replace(/\(/g, "%28")
		.replace(/\)/g, "%29")
		.replace(/'/g, "%27");
	return `url("data:image/svg+xml,${encoded}")`;
}

/** A readable name for a stored icon id ("Star"), or undefined when none or unknown. */
export function glyphName(id: string | null): string | undefined {
	return id === null ? undefined : glyphOf(id)?.name;
}
