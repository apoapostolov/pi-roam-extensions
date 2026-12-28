// Recipes: guided layouts that ship with the plugin (a trip plan, a comparison, a what-if, a report, an explainer, a
// monthly review), and the checks a new recipe (a skill that lays out blocks) must pass before it is saved.

import { BLOCK_KINDS } from "./blocks.ts";

export type Recipe = {
	readonly name: string;
	readonly title: string;
	readonly description: string;
	readonly layout: string;
};

export const SHIPPED_RECIPES: readonly Recipe[] = [
	{
		name: "trip-planner",
		title: "Trip planner",
		description: "Plan a trip with blocks: the outline, day by day, places and costs.",
		layout:
			"callout (the plan in one line) · kpis (days, budget, distance) · timeline (day by day) · images or tiles (places) · table (costs) · checklist (before you go) · actions",
	},
	{
		name: "compare",
		title: "Comparison",
		description: "Weigh two to four options side by side: criteria, scores and a verdict.",
		layout:
			"kpis (the bottom line) · table (criteria × options) · chart bar (one series per option) · callout (the verdict) · cards (details) · actions",
	},
	{
		name: "what-if",
		title: "What-if",
		description: "A small calculator or simulate block: change a value, see the result.",
		layout: "calculator or simulate (the inputs) · chart (the result) · kpis (what moves) · callout (how to read it)",
	},
	{
		name: "report",
		title: "Report",
		description: "A short report: headline numbers, a chart, the highlights, sources.",
		layout:
			"kpis (headlines) · chart (the one picture) · list or steps (highlights) · table (the detail) · source · actions",
	},
	{
		name: "explainer",
		title: "Explainer",
		description: "Explain how something works: flow or layers, steps, a drawing, flash cards.",
		layout:
			"callout (the idea) · flow or layers (the parts) · steps (how it runs) · drawing or chart · flip (check yourself) · suggestions",
	},
	{
		name: "monthly-review",
		title: "Monthly review",
		description: "A month in numbers: trends, tiles of the areas, what to do next.",
		layout:
			"kpis (the month) · chart line (trend) · heatmap or streak (streaks) · tiles (areas) · tasks (next month) · checklist",
	},
];

export const RECIPE_NAME = /^[a-z][a-z0-9-]{2,39}$/;
export const RECIPE_MAX_CHARS = 12000;
const JSON_BLOCK = /```json\n([\s\S]*?)\n```/g;
const HTML_TAG = /<\s*(script|iframe|html|style|object|embed|svg|img|a)\b/i;
const NAME_WORDS = "name: use 3-40 lowercase letters, digits and dashes, starting with a letter";

/** The `key: value` lines between the first two `---` fences of a skill file, or null when there are none. */
export function frontmatter(markdown: string): Record<string, string> | null {
	if (!markdown.startsWith("---\n")) return null;
	const end = markdown.indexOf("\n---", 4);
	if (end < 0) return null;
	const fields: Record<string, string> = {};
	for (const line of markdown.slice(4, end).split("\n")) {
		const at = line.indexOf(":");
		if (at <= 0) continue;
		const key = line.slice(0, at).trim();
		const value = line
			.slice(at + 1)
			.trim()
			.replace(/^["']|["']$/g, "");
		if (key !== "") fields[key] = value;
	}
	return fields;
}

/** Everything wrong with a recipe: an empty list means it can be saved. The name must be new (not one that ships),
 *  the file must start with frontmatter naming it and describing it, stay within 12000 characters, hold no HTML tags,
 *  and every ```json example must parse and use block kinds that exist. */
export function recipeProblems(name: string, markdown: string): string[] {
	if (!RECIPE_NAME.test(name)) return [NAME_WORDS];
	if (SHIPPED_RECIPES.some((recipe) => recipe.name === name)) {
		return [`name: ${name} ships with the plugin; pick another name`];
	}
	if (markdown.length > RECIPE_MAX_CHARS) {
		return [`recipe is too long (${markdown.length} characters, max ${RECIPE_MAX_CHARS})`];
	}
	const head = frontmatter(markdown);
	if (head === null) return ["frontmatter: start the file with ---, name and description, then ---"];
	if ((head.name ?? "") !== name) return [`frontmatter: name must be ${name}`];
	if ((head.description ?? "") === "") return ["frontmatter: add a one-line description"];
	const html = HTML_TAG.exec(markdown);
	if (html !== null)
		return [`markdown: don't write <${(html[1] ?? "").toLowerCase()}>; blocks are written as JSON examples`];
	const problems: string[] = [];
	let index = 0;
	for (const match of markdown.matchAll(JSON_BLOCK)) {
		index += 1;
		const body = match[1] ?? "";
		let parsed: unknown;
		try {
			parsed = JSON.parse(body);
		} catch {
			problems.push(`example ${index}: not valid JSON`);
			continue;
		}
		const items = Array.isArray(parsed) ? parsed : [parsed];
		for (const [i, item] of items.entries()) {
			const type = item !== null && typeof item === "object" ? (item as Record<string, unknown>).type : undefined;
			if (typeof type !== "string" || !(BLOCK_KINDS as readonly string[]).includes(type)) {
				problems.push(`example ${index}, ${i}: unknown type "${String(type)}"`);
			}
		}
	}
	if (index === 0) problems.push("examples: add at least one json block showing the layout");
	return problems;
}

/** The shipped recipes as a short menu for the model. */
export function recipeMenu(): string {
	return SHIPPED_RECIPES.map(
		(recipe) => `- ${recipe.name} (${recipe.title}): ${recipe.description} Layout: ${recipe.layout}`,
	).join("\n");
}

/** The answer save_recipe gives: the recipe kept when every check passes, or the list of what is wrong. */
export function saveRecipeAnswer(name: string, markdown: string): { saved: boolean; problems: string[]; text: string } {
	const problems = recipeProblems(name, markdown);
	if (problems.length > 0) {
		return { saved: false, problems, text: `Recipe not saved: ${problems.join("; ")}.` };
	}
	return {
		saved: true,
		problems: [],
		text: `Recipe ${name} passes every check (name, frontmatter, length, no HTML, examples use real block kinds) and is kept as a recipe.${String.fromCharCode(10).repeat(2)}${markdown}`,
	};
}
