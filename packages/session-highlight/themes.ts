// The color themes the highlight dialog offers: palettes drawn from Excel's chart color themes, each with up to 8
// colors, and the lightness adaptation that keeps a chosen color readable on the page's light and dark schemes.

/** One color theme: its id (stored in the preference), its name, and its colors (#rrggbb), at most 8. */
export type ColorTheme = {
	readonly id: string;
	readonly name: string;
	readonly colors: readonly string[];
};

/** The theme a person starts with: Excel's own Office chart colors. */
export const DEFAULT_THEME_ID = "office";

/** The most colors a theme offers and the dialog shows. */
export const THEME_COLORS_MAX = 10;

/** The themes, in the order settings lists them. Every palette is an Excel chart color theme, up to 8 colors. */
export const THEMES: readonly ColorTheme[] = [
	{
		id: "office",
		name: "Office",
		colors: [
			"#4472C4",
			"#ED7D31",
			"#A5A5A5",
			"#FFC000",
			"#5B9BD5",
			"#70AD47",
			"#264478",
			"#9E480E",
			"#43682B",
			"#7F6000",
		],
	},
	{
		id: "office-classic",
		name: "Office Classic",
		colors: [
			"#4F81BD",
			"#C0504D",
			"#9BBB59",
			"#8064A2",
			"#4BACC6",
			"#F79646",
			"#2C4D75",
			"#772C2A",
			"#315A8A",
			"#2F6D7C",
		],
	},
	{
		id: "blue-warm",
		name: "Blue Warm",
		colors: [
			"#1F3E63",
			"#245486",
			"#3D6D9E",
			"#5786B5",
			"#719FCC",
			"#8CB7E2",
			"#A7D0F5",
			"#4A7EBB",
			"#2F5F95",
			"#B9D9F7",
		],
	},
	{
		id: "blue",
		name: "Blue",
		colors: [
			"#203864",
			"#1F4E79",
			"#2E75B6",
			"#4472C4",
			"#5B9BD5",
			"#8FAADC",
			"#9DC3E6",
			"#BDD7EE",
			"#3567A0",
			"#D6E4F5",
		],
	},
	{
		id: "blue-green",
		name: "Blue Green",
		colors: [
			"#1F6F6B",
			"#2E8B8B",
			"#4FA3A5",
			"#6FBFBF",
			"#1F4E79",
			"#4472C4",
			"#548235",
			"#70AD47",
			"#123F3C",
			"#2F5D32",
		],
	},
	{
		id: "green",
		name: "Green",
		colors: [
			"#1E4620",
			"#385723",
			"#548235",
			"#70AD47",
			"#8FBF5A",
			"#A9D18E",
			"#C5E0B4",
			"#4EA72E",
			"#2F6B1F",
			"#D6E8C4",
		],
	},
	{
		id: "green-yellow",
		name: "Green Yellow",
		colors: [
			"#385723",
			"#548235",
			"#70AD47",
			"#A9D18E",
			"#7F6000",
			"#BF9000",
			"#FFC000",
			"#C5E0B4",
			"#6E7D1A",
			"#E6D9A8",
		],
	},
	{
		id: "orange-warm",
		name: "Orange Warm",
		colors: [
			"#843C0C",
			"#C55A11",
			"#ED7D31",
			"#F4B183",
			"#F8CBAD",
			"#FBE5D6",
			"#FFC000",
			"#BF9000",
			"#8A5A00",
			"#E8A05C",
		],
	},
	{
		id: "red",
		name: "Red",
		colors: [
			"#7F1D1D",
			"#A61C1C",
			"#C00000",
			"#E03C31",
			"#C0504D",
			"#ED7D31",
			"#FF9999",
			"#843C0C",
			"#5C1414",
			"#F4B6B6",
		],
	},
	{
		id: "red-warm",
		name: "Red Warm",
		colors: [
			"#7F1D1D",
			"#9C2E1B",
			"#C0504D",
			"#D9736A",
			"#E8A199",
			"#F2C9C4",
			"#EE7A5B",
			"#C55A11",
			"#B04A3A",
			"#FCE4E0",
		],
	},
	{
		id: "purple",
		name: "Purple",
		colors: [
			"#3F1D61",
			"#5B2C87",
			"#7030A0",
			"#8064A2",
			"#9E7FC4",
			"#B4A7D6",
			"#D9CCE8",
			"#B589D6",
			"#2A1244",
			"#C9A9E0",
		],
	},
	{
		id: "grayscale",
		name: "Grayscale",
		colors: [
			"#1A1A1A",
			"#333333",
			"#4D4D4D",
			"#666666",
			"#808080",
			"#999999",
			"#B3B3B3",
			"#CCCCCC",
			"#0D0D0D",
			"#E6E6E6",
		],
	},
	{
		id: "trello",
		name: "Trello",
		colors: [
			"#61BD4F",
			"#F2D600",
			"#FF9F1A",
			"#EB5A46",
			"#C377E0",
			"#0079BF",
			"#00C2E0",
			"#51E898",
			"#FF78CB",
			"#344563",
		],
	},
	{
		id: "github",
		name: "GitHub",
		colors: [
			"#D73A4A",
			"#0075CA",
			"#A2EEEF",
			"#7057FF",
			"#008672",
			"#E4E669",
			"#D876E3",
			"#FBCA04",
			"#0E8A16",
			"#5319E7",
		],
	},
	{
		id: "linear",
		name: "Linear",
		colors: [
			"#5E6AD2",
			"#26B5CE",
			"#4CB782",
			"#F2C94C",
			"#F2994A",
			"#EB5757",
			"#BB87FC",
			"#4EA7FC",
			"#95A2B3",
			"#6B6F76",
		],
	},
	{
		id: "jira",
		name: "Jira",
		colors: [
			"#0052CC",
			"#0747A6",
			"#00A3BF",
			"#00C7E6",
			"#36B37E",
			"#57D9A3",
			"#FFAB00",
			"#FF991F",
			"#FF5630",
			"#DE350B",
		],
	},
	{
		id: "tailwind",
		name: "Tailwind",
		colors: [
			"#EF4444",
			"#F97316",
			"#F59E0B",
			"#EAB308",
			"#84CC16",
			"#22C55E",
			"#10B981",
			"#06B6D4",
			"#3B82F6",
			"#8B5CF6",
		],
	},
	{
		id: "material",
		name: "Material",
		colors: [
			"#F44336",
			"#E91E63",
			"#9C27B0",
			"#673AB7",
			"#3F51B5",
			"#2196F3",
			"#03A9F4",
			"#009688",
			"#4CAF50",
			"#FF9800",
		],
	},
	{
		id: "nord",
		name: "Nord",
		colors: [
			"#BF616A",
			"#D08770",
			"#EBCB8B",
			"#A3BE8C",
			"#88C0D0",
			"#81A1C1",
			"#B48EAD",
			"#5E81AC",
			"#8FBCBB",
			"#D8DEE9",
		],
	},
	{
		id: "dracula",
		name: "Dracula",
		colors: [
			"#FF79C6",
			"#BD93F9",
			"#6272A4",
			"#FFB86C",
			"#F1FA8C",
			"#50FA7B",
			"#8BE9FD",
			"#FF5555",
			"#44475A",
			"#F8F8F2",
		],
	},
];

/** The first theme's id as the fallback every lookup ends at. */
const FALLBACK: ColorTheme = THEMES[0] as ColorTheme;

/** The theme of `id`; an id no theme has answers the default (Office), never nothing. */
export function themeOf(id: string): ColorTheme {
	return THEMES.find((theme) => theme.id === id) ?? FALLBACK;
}

/** A hex color's red, green and blue (0–255), or undefined for anything but #rrggbb. */
export function parseHex(hex: string): { readonly r: number; readonly g: number; readonly b: number } | undefined {
	const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
	if (match === null) return undefined;
	return {
		r: Number.parseInt(match[1] as string, 16),
		g: Number.parseInt(match[2] as string, 16),
		b: Number.parseInt(match[3] as string, 16),
	};
}

/** A color's hue (0–360), saturation and lightness (0–100). */
export function rgbToHsl(
	r: number,
	g: number,
	b: number,
): { readonly h: number; readonly s: number; readonly l: number } {
	const red = r / 255;
	const green = g / 255;
	const blue = b / 255;
	const max = Math.max(red, green, blue);
	const min = Math.min(red, green, blue);
	const l = (max + min) / 2;
	if (max === min) return { h: 0, s: 0, l: l * 100 };
	const d = max - min;
	const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
	let h = 0;
	if (max === red) h = (green - blue) / d + (green < blue ? 6 : 0);
	else if (max === green) h = (blue - red) / d + 2;
	else h = (red - green) / d + 4;
	return { h: h * 60, s: s * 100, l: l * 100 };
}

/**
 * The color as a CSS color readable on the page's theme: darker on a light scheme (lightness lowered, within 28–42%)
 * and lighter on a dark one (raised, within 62–78%); a near-gray keeps a neutral gray fitted to each scheme. The
 * palette's hue and saturation stay, so a theme's color still names the same highlight.
 */
export function adaptColor(hex: string, dark: boolean): string {
	const rgb = parseHex(hex);
	if (rgb === undefined) return hex;
	const { h, s, l } = rgbToHsl(rgb.r, rgb.g, rgb.b);
	if (s < 4) return dark ? "hsl(0 0% 82%)" : "hsl(0 0% 28%)";
	const next = dark ? Math.max(62, Math.min(78, l + 12)) : Math.min(42, Math.max(28, l - 14));
	return `hsl(${Math.round(h)} ${Math.round(s)}% ${Math.round(next)}%)`;
}

/** The relative luminance of a hex color (WCAG): 0 black to 1 white. */
export function luminance(hex: string): number {
	const rgb = parseHex(hex);
	if (rgb === undefined) return 0;
	const channel = (value: number) => {
		const ratio = value / 255;
		return ratio <= 0.03928 ? ratio / 12.92 : ((ratio + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

/**
 * The text color on a solid color chip: black when the chip is light enough that black reads better
 * (contrast black beats white above luminance 0.179), white otherwise; white for a color that is no #rrggbb.
 */
export function contrastText(hex: string): "#000000" | "#ffffff" {
	return luminance(hex) > 0.179 ? "#000000" : "#ffffff";
}

/** The color's CSS value on either scheme, as CSS `light-dark()` reads it: the light adaptation first, the dark one second. */
export function lightDarkColor(hex: string): string {
	return `light-dark(${adaptColor(hex, false)}, ${adaptColor(hex, true)})`;
}
