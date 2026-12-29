// The stylesheet the plugin injects for the coding rail's session rows: one rule set per highlighted session, keyed
// by the row's `data-coding-row` (its workspace id) and drawn on its `data-coding-row-name` span. Colors go through
// CSS `light-dark()` with the light and dark adaptations, so both page schemes stay readable.

import type { HighlightStyle } from "./contract.ts";
import { iconMaskUrl } from "./glyphs.ts";
import { allowsIconInside, labelBoxStyle } from "./rules.ts";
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
 * `light-dark()`), a glyph that either bleeds into the line's gutter from the row's `::before` or, with iconInside on
 * a pill or chip, sits inline inside the label; underline and glow decorate the name (the glow a real shaped bloom
 * through `filter: drop-shadow()` over the clipped label, not a rectangular text-shadow box); pill and chip draw their
 * shape; and bold weights the name while its row is not selected (`aria-current="page"`). A session whose style paints
 * nothing adds no rule.
 */
export function buildStyleSheet(styles: readonly PaintedStyle[]): string {
	const rules: string[] = [PINNED_INDENT_RULE];
	for (const { session, style } of styles) {
		const name = nameSelector(session);
		const row = rowSelector(session);
		const light = style.color === null ? undefined : adaptColor(style.color, false);
		const dark = style.color === null ? undefined : adaptColor(style.color, true);
		const color = light === undefined || dark === undefined ? "currentColor" : `light-dark(${light}, ${dark})`;
		const boxed = labelBoxStyle(style);
		if (style.color !== null) {
			rules.push(`${name} { color: ${color} !important; }`);
		}
		if (style.glow) {
			if (boxed) {
				// A filter on the chip or pill would bloom its whole box (looking taller and overflowing the row): glow the
				// text inside the shape with a text-shadow contained by the label's padding instead.
				rules.push(
					`${name} { text-shadow: 0 0 0.22em color-mix(in srgb, currentColor 55%, transparent), 0 0 0.45em color-mix(in srgb, currentColor 30%, transparent); }`,
				);
			} else {
				const bloom =
					"drop-shadow(0 0 0.28em color-mix(in srgb, " +
					color +
					" 55%, transparent)) drop-shadow(0 0 0.7em color-mix(in srgb, " +
					color +
					" 36%, transparent))";
				rules.push(`${name} { filter: ${bloom}; }`);
			}
		}
		if (style.underline) {
			rules.push(
				`${name} { text-decoration-line: underline !important; text-decoration-color: ${color} !important; text-decoration-thickness: 0.11em; text-underline-offset: 0.22em; text-decoration-skip-ink: none; }`,
			);
		}
		if (style.glyph !== null) {
			const mask = iconMaskUrl(style.glyph);
			if (mask !== undefined) {
				const bloom = style.glow
					? ` filter: drop-shadow(0 0 0.28em color-mix(in srgb, ${color} 55%, transparent)) drop-shadow(0 0 0.7em color-mix(in srgb, ${color} 36%, transparent));`
					: "";
				if (style.iconInside && allowsIconInside(style)) {
					const insideGlow =
						style.glow && boxed
							? " filter: drop-shadow(0 0 0.24em color-mix(in srgb, currentColor 55%, transparent)) drop-shadow(0 0 0.55em color-mix(in srgb, currentColor 34%, transparent));"
							: "";
					rules.push(
						`${name}::before { content: ""; display: inline-block; vertical-align: -0.18em; inline-size: 1.05em; block-size: 1.05em; margin-inline-end: 0.35em; background-color: currentColor; -webkit-mask: ${mask} center / contain no-repeat; mask: ${mask} center / contain no-repeat; pointer-events: none;${insideGlow} }`,
					);
				} else {
					const start =
						"calc(var(--rail-row-start, 0.75rem) + var(--rail-depth, 0) * var(--rail-step, 1.75rem) - 1.35em)";
					const leadStart =
						"calc(var(--rail-row-start, 0.75rem) + var(--rail-depth, 0) * var(--rail-step, 1.75rem) + var(--rail-step, 1.75rem) - 1.35em)";
					rules.push(
						`${row}::before { content: ""; position: absolute; inset-block-start: 50%; inset-inline-start: ${start}; inline-size: 1.05em; block-size: 1.05em; transform: translateY(-50%); background-color: ${color}; -webkit-mask: ${mask} center / contain no-repeat; mask: ${mask} center / contain no-repeat; pointer-events: none;${bloom} }`,
					);
					rules.push(
						`.rail_line:has(> :is(.rail_lead, .rail_foldLead)) ${row}::before { inset-inline-start: ${leadStart}; }`,
					);
				}
			}
		}
		if (style.beam) {
			rules.push(
				`:has(> ${row}) { background-image: radial-gradient(130% 180% at 0% 50%, color-mix(in srgb, ${color} 32%, transparent), transparent 74%) !important; }`,
			);
		}
		if (style.frame) {
			rules.push(`:has(> ${row}) { box-shadow: inset 0 0 0 1px ${color} !important; }`);
		}
		if (style.dot) {
			const dotStart = boxed ? "0.42em center" : "left center";
			const dotPadding = boxed ? "" : " padding-inline-start: 1.05em;";
			rules.push(
				`${name} {${dotPadding} background-image: radial-gradient(circle at center, ${color} 0 27%, color-mix(in srgb, ${color} 22%, transparent) 29% 46%, transparent 48%); background-repeat: no-repeat; background-size: 0.72em 0.72em; background-position: ${dotStart}; }`,
			);
		}
		if (boxed) {
			const box = style.dot
				? "padding-inline: 1.65em 0.7em; padding-block: 0.08em;"
				: "padding-inline: 0.7em; padding-block: 0.08em;";
			const border =
				style.color === null
					? " border: 1px solid currentColor;"
					: style.chip
						? style.pill
							? ` border: 1px solid ${style.color};`
							: ""
						: ` border: 1px solid ${color};`;
			const radius = style.pill ? "999px" : "0.45em";
			const fill =
				style.chip && style.color !== null
					? ` background-color: ${style.color} !important; color: ${contrastText(style.color)} !important;`
					: "";
			rules.push(`${name} {${border} border-radius: ${radius};${fill} ${box} }`);
		}
		if (style.bold) {
			rules.push(
				`${row}:not([aria-current="page"]) [data-coding-row-name] { font-weight: var(--semantic-font-weight-ui-emphasis, 600) !important; }`,
			);
		}
	}
	return rules.join("\n");
}
