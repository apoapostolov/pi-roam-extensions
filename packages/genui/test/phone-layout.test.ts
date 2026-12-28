import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";

const css = readFileSync(new URL("../genui.module.css", import.meta.url), "utf8");

/** The body of the one phone media query in the stylesheet. */
function phoneBlock(): string {
	const at = css.indexOf("@media (max-width: 560px)");
	if (at < 0) return "";
	let depth = 0;
	let started = false;
	for (let i = at; i < css.length; i++) {
		const ch = css[i];
		if (ch === "{") {
			depth += 1;
			started = true;
		} else if (ch === "}") {
			depth -= 1;
			if (started && depth === 0) return css.slice(at, i + 1);
		}
	}
	return css.slice(at);
}

it("has one phone breakpoint at 560px with the stacking and in-place rules", () => {
	const phone = phoneBlock();
	assert.notEqual(phone, "");
	assert.match(phone, /grid-template-columns: minmax\(0, 1fr\);/);
	assert.ok(!phone.includes("!important"));
	assert.ok(phone.includes(".cardsGrid[data-cols]"));
	assert.ok(phone.includes(".wgGrid[data-cols]"));
	for (const selector of [".row", ".grid", ".columns", ".cardsGrid", ".wgRow", ".wgGrid"]) {
		assert.ok(phone.includes(selector), selector);
	}
	assert.match(phone, /\.tableWrap \{[^}]*overflow-x: auto/);
	assert.match(phone, /\.tabStrip \{[^}]*overflow-x: auto/);
	assert.match(phone, /\.peek \{[^}]*inline-size: min\(92vw, 320px\)/);
	assert.match(phone, /\.storyPresentStage \{[^}]*padding: 12px/);
	assert.match(phone, /\.storyPresentBar \{[^}]*flex-wrap: wrap/);
	assert.match(phone, /\.briefingRow \{[^}]*flex-wrap: wrap/);
	assert.match(phone, /\.videoFoot \{[^}]*flex-wrap: wrap/);
	assert.match(phone, /\.board button,[\s\S]*min-block-size: 32px/);
});

it("keeps reduced-motion guards and leaves the desktop row rules alone", () => {
	assert.ok(css.includes("@media (prefers-reduced-motion: reduce)"));
	// The phone rule sits after the desktop ones and does not edit them in place.
	const desktopRow = css.indexOf(".row {\n\tdisplay: grid;");
	assert.ok(desktopRow > 0 && desktopRow < css.indexOf("@media (max-width: 560px)"));
	assert.equal(css.split("@media (max-width: 560px)").length, 2);
});
