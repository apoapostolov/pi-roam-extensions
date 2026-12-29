// The stylesheet the plugin injects for the coding rail's session rows: one rule set per highlighted session, keyed
// by the row's `data-coding-row` (its workspace id) and drawn on its `data-coding-row-name` span. Colors go through
// CSS `light-dark()` with the light and dark adaptations, so both page schemes stay readable.

import type { HighlightStyle } from "./contract.ts";
import { iconMaskUrl } from "./glyphs.ts";
import { adaptColor, contrastText } from "./themes.ts";

/** One highlighted session's style. */
export type PaintedStyle = {
	readonly session: string;
	readonly style: HighlightStyle;
};

/**
 * Pinned sessions sit at the rail's root without a fold around them; give them the indent of a session inside a parent
 * folder (one level), so their padding and their highlighted name line up with the tree's nested sessions.
 */
export const PINNED_INDENT_RULE = "[data-coding-pinned] [data-coding-pinned-item] { --rail-depth: 1; }";

/** A CSS string literal for `value`, escaped so no quote, backslash or control character can leave the string. */
export function cssString(value: string): string {
	let out = '"';
	for (const char of value) {
		const code = char.codePointAt(0) as number;
		if (char === '"' || char === "\\") out += `\\${char}`;
		else if (code < 0x20 || code === 0x7f) out += `\\${code.toString(16)} `;
		else out += char;
	}
	return `${out}"`;
}

/** The selector of a session's row's name span. */
function nameSelector(session: string): string {
	return `[data-coding-row=${cssString(session)}] [data-coding-row-name]`;
}

/** The selector of a session's row itself (the link carrying `data-coding-row`). */
function rowSelector(session: string): string {
	return `[data-coding-row=${cssString(session)}]`;
}

/**
 * The stylesheet for `styles`: for each session with a color its name's color (light and dark values through
 * `light-dark()`), with a glyph its row's `::before` content bled to the left of the name (absolutely placed in the
 * line's gutter, so the label stays aligned with every other session name; offset past a row's lead when it has one),
 * and with bold the name's weight while its row is not the selected one (`aria-current="page"`). A session whose style
 * paints nothing adds no rule.
 */
export function buildStyleSheet(styles: readonly PaintedStyle[]): string {
	const rules: string[] = [PINNED_INDENT_RULE];
	for (const { session, style } of styles) {
		const name = nameSelector(session);
		if (style.color !== null) {
			const light = adaptColor(style.color, false);
			const dark = adaptColor(style.color, true);
			rules.push(`${name} { color: light-dark(${light}, ${dark}) !important; }`);
		}
		if (style.glyph !== null) {
			const mask = iconMaskUrl(style.glyph);
			if (mask !== undefined) {
				const color =
					style.color === null
						? "currentColor"
						: `light-dark(${adaptColor(style.color, false)}, ${adaptColor(style.color, true)})`;
				const start =
					"calc(var(--rail-row-start, 0.75rem) + var(--rail-depth, 0) * var(--rail-step, 1.75rem) - 1.35em)";
				const leadStart =
					"calc(var(--rail-row-start, 0.75rem) + var(--rail-depth, 0) * var(--rail-step, 1.75rem) + var(--rail-step, 1.75rem) - 1.35em)";
				rules.push(
					`${rowSelector(session)}::before { content: ""; position: absolute; inset-block-start: 50%; inset-inline-start: ${start}; inline-size: 1.05em; block-size: 1.05em; transform: translateY(-50%); background-color: ${color}; -webkit-mask: ${mask} center / contain no-repeat; mask: ${mask} center / contain no-repeat; pointer-events: none; }`,
				);
				rules.push(
					`.line:has(> :is(.lead, .foldLead)) ${rowSelector(session)}::before { inset-inline-start: ${leadStart}; }`,
				);
			}
		}
		if (style.pill || (style.chip && style.color !== null)) {
			const box = "padding-inline: 0.7em; padding-block: 0.08em;";
			const border =
				style.color === null
					? " border: 1px solid currentColor;"
					: style.chip
						? style.pill
							? ` border: 1px solid ${style.color};`
							: ""
						: ` border: 1px solid light-dark(${adaptColor(style.color, false)}, ${adaptColor(style.color, true)});`;
			const radius = style.pill ? "999px" : "0.45em";
			const fill =
				style.chip && style.color !== null
					? ` background-color: ${style.color} !important; color: ${contrastText(style.color)} !important;`
					: "";
			rules.push(`${name} {${border} border-radius: ${radius};${fill} ${box} }`);
		}
		if (style.bold) {
			rules.push(
				`${rowSelector(session)}:not([aria-current="page"]) [data-coding-row-name] { font-weight: var(--semantic-font-weight-ui-emphasis, 600) !important; }`,
			);
		}
	}
	return rules.join("\n");
}
