import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";

const css = readFileSync(new URL("../genui.module.css", import.meta.url), "utf8");
const polish = css.slice(css.indexOf("/* Looks polish over the blocks added in 0.6 parity"));

it("the sheet stays on design tokens: no raw colours anywhere", () => {
	assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(css), false, "hex colour in the sheet");
	assert.equal(/rgba?\(/.test(css), false, "rgb() in the sheet");
	assert.equal(/hsla?\(/.test(css), false, "hsl() in the sheet");
});

it("every new control has the shared focus ring, and the polish motion stops for reduced motion", () => {
	assert.ok(polish.length > 0);
	for (const sel of [
		".storyDot:focus-visible",
		".notesLook:focus-visible",
		".videoPoster:focus-visible",
		".videoLink:focus-visible",
		".motionRange:focus-visible",
	]) {
		assert.ok(polish.includes(sel), sel);
	}
	assert.match(
		polish,
		/outline: var\(--semantic-dimension-border-width-focus-halo\) solid var\(--semantic-color-focus-halo\)/,
	);
	assert.match(polish, /@media \(hover: none\)/);
	assert.match(polish, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.motionFill \{[\s\S]*transition: none/);
});

it("the new views are drawn in token variables only", () => {
	for (const block of [
		".briefing",
		".motion",
		".notes",
		".drawing",
		".video",
		".story",
		".videoPlayBadge",
		".storyPresent",
		".notesRule",
	]) {
		assert.ok(css.includes(block), block);
	}
	const start = css.indexOf("/* Briefing: the Today page's top */");
	const added = css.slice(start);
	const declarations = added.match(/(?:color|background|border-color|fill|stroke)[^;]*:[^;]+;/g) ?? [];
	assert.ok(declarations.length >= 10);
	for (const line of declarations) {
		if (line.includes("var(--semantic-")) continue;
		assert.ok(
			/^(?:color|background|border-color|fill|stroke)[^:]*:\s*(?:none|transparent|inherit|currentColor|0)\s*;/.test(
				line,
			),
			line,
		);
	}
});
