// The color themes: unique ids and names, up to 8 valid #rrggbb colors each, the default lookup, and the lightness
// adaptation for light and dark page schemes.

import assert from "node:assert/strict";
import { it } from "node:test";
import {
	adaptColor,
	contrastText,
	DEFAULT_THEME_ID,
	lightDarkColor,
	luminance,
	parseHex,
	rgbToHsl,
	THEME_COLORS_MAX,
	THEMES,
	themeOf,
} from "../themes.ts";

it("lists twenty label-color themes with unique ids and names and 10 valid colors each", () => {
	assert.equal(THEMES.length, 20);
	assert.ok(THEMES.length >= 15, "at least 15 templates");
	assert.equal(new Set(THEMES.map((theme) => theme.id)).size, THEMES.length, "ids differ");
	assert.equal(new Set(THEMES.map((theme) => theme.name)).size, THEMES.length, "names differ");
	for (const theme of THEMES) {
		assert.equal(theme.colors.length, 10, `${theme.id} has 10 colors`);
		assert.ok(theme.colors.length <= THEME_COLORS_MAX);
		assert.equal(new Set(theme.colors).size, theme.colors.length, `${theme.id} colors differ`);
		for (const color of theme.colors) {
			assert.match(color, /^#[0-9a-f]{6}$/i, `${theme.id}'s ${color} is #rrggbb`);
		}
	}
});

it("finds a theme by id and falls back to Office for an unknown one", () => {
	assert.equal(themeOf(DEFAULT_THEME_ID).name, "Office");
	assert.equal(themeOf(DEFAULT_THEME_ID).colors.length, 10);
	assert.equal(themeOf("grayscale").name, "Grayscale");
	assert.equal(themeOf("no-such-theme").id, DEFAULT_THEME_ID);
	assert.equal(themeOf("").id, DEFAULT_THEME_ID);
});

it("parses hex colors and converts them to HSL", () => {
	assert.deepEqual(parseHex("#4472C4"), { r: 68, g: 114, b: 196 });
	assert.deepEqual(parseHex("#ffffff"), { r: 255, g: 255, b: 255 });
	assert.equal(parseHex("4472C4"), undefined);
	assert.equal(parseHex("#4472C"), undefined);
	assert.equal(parseHex("red"), undefined);
	const hsl = rgbToHsl(255, 0, 0);
	assert.equal(Math.round(hsl.h), 0);
	assert.equal(Math.round(hsl.s), 100);
	assert.equal(Math.round(hsl.l), 50);
	const gray = rgbToHsl(128, 128, 128);
	assert.equal(gray.s, 0);
});

it("adapts a color darker on light schemes and lighter on dark ones, keeping its hue", () => {
	const light = adaptColor("#4472C4", false);
	const dark = adaptColor("#4472C4", true);
	assert.equal(light, "hsl(218 52% 38%)");
	assert.equal(dark, "hsl(218 52% 64%)");
	// A near-gray keeps a neutral gray fitted to the scheme.
	assert.equal(adaptColor("#808080", false), "hsl(0 0% 28%)");
	assert.equal(adaptColor("#808080", true), "hsl(0 0% 82%)");
	// Anything that is no #rrggbb passes through.
	assert.equal(adaptColor("currentColor", false), "currentColor");
});

it("picks black or white chip text by contrast", () => {
	assert.ok(luminance("#FFFFFF") > 0.99 && luminance("#000000") === 0);
	assert.equal(contrastText("#FFFFFF"), "#000000");
	assert.equal(contrastText("#FFC000"), "#000000");
	assert.equal(contrastText("#4472C4"), "#ffffff");
	assert.equal(contrastText("#000000"), "#ffffff");
	assert.equal(contrastText("#203864"), "#ffffff");
	assert.equal(contrastText("not-a-color"), "#ffffff");
});

it("gives the CSS light-dark() value for both adaptations", () => {
	assert.equal(lightDarkColor("#4472C4"), "light-dark(hsl(218 52% 38%), hsl(218 52% 64%))");
});
