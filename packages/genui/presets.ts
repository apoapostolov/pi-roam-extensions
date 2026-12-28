// Presets: the named switch profiles a GenUI place starts from — off, minimal, standard, infographic, full — as exact
// masks over the switches (surface switches, block kinds, agent tools). A preset is never stored: the active one is
// read by comparing the switches off to these masks (no match is "custom"), so editing one switch by hand turns the
// place Custom without extra state.

import { BLOCK_KINDS, type BlockKind, type GenuiTool, SURFACE_SWITCHES, TOOL_SWITCHES } from "./blocks.ts";

/** The preset names, in the order Settings and the picker show them. */
export const PRESET_NAMES = ["off", "minimal", "standard", "infographic", "full"] as const;
export type PresetName = (typeof PRESET_NAMES)[number];

/** What the active switches read as: a preset, or custom when someone edited a switch by hand. */
export type PresetState = PresetName | "custom";

/** Every switch, in Settings order: surface, block kinds, tools. */
export const SWITCH_ORDER: readonly string[] = [...SURFACE_SWITCHES, ...BLOCK_KINDS, ...TOOL_SWITCHES];

const BASICS_STANDARD: readonly BlockKind[] = [
	"person",
	"video",
	"heading",
	"text",
	"row",
	"grid",
	"columns",
	"section",
	"tabs",
	"badge",
	"divider",
	"link",
	"image",
	"images",
];

const MINIMAL: readonly string[] = [
	"show",
	"ideas",
	"text",
	"callout",
	"kpis",
	"list",
	"table",
	"chart",
	"image",
	"images",
	"checklist",
	"actions",
	"suggestions",
	"find_photos",
	"check_render_capability",
	"block_guide",
];

const STANDARD: readonly string[] = [
	"show",
	"ideas",
	...BASICS_STANDARD,
	"chart",
	"kpis",
	"stat",
	"table",
	"list",
	"bar",
	"progress",
	"calculator",
	"calendar",
	"tiles",
	"cards",
	"tasks",
	"weather",
	"notes",
	"callout",
	"timeline",
	"steps",
	"flip",
	"quote",
	"source",
	"result",
	"checklist",
	"form",
	"actions",
	"suggestions",
	"button",
	"calendar_add",
	"find_photos",
	"check_render_capability",
	"block_guide",
	"videos",
	"recipes",
];

const INFOGRAPHIC: readonly string[] = [
	"show",
	"ideas",
	...BASICS_STANDARD,
	"chart",
	"kpis",
	"stat",
	"table",
	"list",
	"bar",
	"progress",
	"tiles",
	"cards",
	"notes",
	"callout",
	"timeline",
	"steps",
	"flip",
	"quote",
	"source",
	"flow",
	"layers",
	"result",
	"story",
	"drawing",
	"find_photos",
	"check_render_capability",
	"block_guide",
	"videos",
	"recipes",
];

/** Full: every block kind, show and every agent tool except the testing-only standin_photos, and advancedCharts. */
const FULL: readonly string[] = [
	"show",
	"ideas",
	"advancedCharts",
	...BLOCK_KINDS,
	...TOOL_SWITCHES.filter((tool: GenuiTool) => tool !== "standin_photos"),
];

/** The switches each preset leaves on (every preset leaves standin_photos off). */
export const PRESET_ENABLED: Readonly<Record<PresetName, ReadonlySet<string>>> = {
	off: new Set<string>(),
	minimal: new Set(MINIMAL),
	standard: new Set(STANDARD),
	infographic: new Set(INFOGRAPHIC),
	full: new Set(FULL),
};

/** The switches a preset leaves OFF, in Settings order: what the switches value stores. */
export function maskFor(preset: PresetName): string[] {
	const enabled = PRESET_ENABLED[preset];
	return SWITCH_ORDER.filter((name) => !enabled.has(name));
}

/** The switches OFF as the kind stores them: only known names, in Settings order, each once. */
export function normalizeDisabled(disabled: readonly string[]): string[] {
	const off = new Set(disabled);
	return SWITCH_ORDER.filter((name) => off.has(name));
}

/** The preset a switches value matches exactly, or "custom" when it matches none (the masks are ordered, so a match
 *  requires the very same switches off). */
export function presetOf(disabled: readonly string[]): PresetState {
	const off = normalizeDisabled(disabled);
	for (const preset of PRESET_NAMES) {
		const mask = maskFor(preset);
		if (mask.length === off.length && mask.every((name, i) => name === off[i])) return preset;
	}
	return "custom";
}

/** How many block kinds and how many agent tools a preset leaves on, plus whether advanced charts are on: for the
 *  picker's hint lines. */
export function presetCounts(preset: PresetName): { blocks: number; tools: number; advancedCharts: boolean } {
	const enabled = PRESET_ENABLED[preset];
	return {
		blocks: BLOCK_KINDS.filter((kind) => enabled.has(kind)).length,
		tools: ["show", ...TOOL_SWITCHES].filter((name) => enabled.has(name)).length,
		advancedCharts: enabled.has("advancedCharts"),
	};
}

/** Whether the switches of innerPreset are all on in outerPreset too (off within minimal within standard within full;
 *  infographic is a sibling, larger than standard in nothing shared). */
export function presetIncludes(outerPreset: PresetName, innerPreset: PresetName): boolean {
	const outer = PRESET_ENABLED[outerPreset];
	for (const name of PRESET_ENABLED[innerPreset]) {
		if (!outer.has(name)) return false;
	}
	return true;
}

/**
 * The switches off for `preset` when the current switches are `current`: a preset never turns `ideas` back on when
 * someone turned it off by hand. Ideas off counts as by hand unless the switches are exactly the off preset (which
 * turns ideas off as part of its mask); every other preset leaves ideas on, so ideas off there was a manual pick (or
 * Custom). Applying the off preset, or any preset from a state with ideas on, is just its mask.
 */
export function presetKeptOff(current: readonly string[], preset: PresetName): string[] {
	const mask = maskFor(preset);
	if (!current.includes("ideas") || presetOf(current) === "off" || mask.includes("ideas")) return mask;
	return normalizeDisabled([...mask, "ideas"]);
}
