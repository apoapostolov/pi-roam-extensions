// The Phosphor icon catalog: every regular icon, unique ids and names, search over names, and the CSS mask URL the
// rail uses.

import assert from "node:assert/strict";
import { it } from "node:test";
import { GLYPH_COUNT, GLYPHS, glyphName, glyphOf, iconMaskUrl, searchGlyphs, svgMarkup } from "../glyphs.ts";

it("holds the full Phosphor regular set with unique kebab ids and SVG bodies", () => {
	assert.equal(GLYPH_COUNT, GLYPHS.length);
	assert.ok(GLYPHS.length >= 1500, "the whole regular set (1512 icons)");
	const ids = new Set<string>();
	for (const entry of GLYPHS) {
		assert.match(entry.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, `${entry.id} is a kebab id`);
		assert.ok(entry.id.length <= 64, `${entry.id} fits the stored field`);
		assert.ok(!ids.has(entry.id), `${entry.id} appears once`);
		ids.add(entry.id);
		assert.ok(entry.d.length > 0 && entry.d.startsWith("M"), `${entry.id} has a path d`);
		assert.ok(entry.name.length > 0 && entry.name[0] === entry.name[0]?.toUpperCase());
		assert.ok(entry.words.includes(entry.id.replace(/-/g, " ")));
	}
});

it("finds an icon by id and gives its readable name", () => {
	const star = glyphOf("star");
	assert.ok(star !== undefined);
	assert.equal(star.name, "Star");
	assert.equal(glyphOf("arrow-right")?.name, "Arrow Right");
	assert.equal(glyphOf("no-such-icon"), undefined);
	assert.equal(glyphName("star"), "Star");
	assert.equal(glyphName(null), undefined);
	assert.equal(glyphName("no-such-icon"), undefined);
});

it("searches icons by their id words, every word matching, ignoring case", () => {
	assert.equal(searchGlyphs("").length, GLYPHS.length);
	assert.equal(searchGlyphs("   ").length, GLYPHS.length);
	const stars = searchGlyphs("STAR");
	assert.ok(stars.some((entry) => entry.id === "star"));
	assert.ok(stars.every((entry) => entry.words.includes("star")));
	const arrow = searchGlyphs("arrow right");
	assert.ok(arrow.some((entry) => entry.id === "arrow-right"));
	assert.ok(searchGlyphs("magnifying glass").some((entry) => entry.id === "magnifying-glass"));
	assert.deepEqual(searchGlyphs("zzzz-nothing"), []);
	assert.deepEqual(searchGlyphs("star bicycle"), []);
});

it("builds the SVG mask URL for the rail and refuses an unknown icon", () => {
	const url = iconMaskUrl("star");
	assert.ok(url !== undefined);
	assert.ok(url.startsWith('url("data:image/svg+xml,'));
	assert.equal(url.split('"').length - 1, 2, "only the opening and closing quotes");
	assert.ok(url.includes("viewBox"));
	assert.equal(iconMaskUrl("no-such-icon"), undefined);
	const markup = svgMarkup(glyphOf("star") as NonNullable<ReturnType<typeof glyphOf>>);
	assert.ok(markup.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path d="M'));
});
