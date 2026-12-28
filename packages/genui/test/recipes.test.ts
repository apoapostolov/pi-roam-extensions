import assert from "node:assert/strict";
import { it } from "node:test";
import { frontmatter, recipeMenu, recipeProblems, SHIPPED_RECIPES } from "../recipes.ts";

const F = String.fromCharCode(96).repeat(3);
const GOOD = [
	"---",
	"name: weekly-check",
	'description: "A weekly check-in with blocks"',
	"---",
	"",
	"# Weekly check",
	"",
	`${F}json`,
	'{"type": "kpis", "items": [{"label": "Done", "value": "4"}]}',
	F,
	"",
	`${F}json`,
	'[{"type": "chart", "kind": "line", "x": ["W1", "W2"], "series": [{"data": [1, 2]}]}, {"type": "text", "text": "note"}]',
	F,
	"",
].join("\n");

it("frontmatter reads the fences, or gives null", () => {
	assert.deepEqual(frontmatter('---\nname: x\ndescription: "A b c"\n---\nbody'), { name: "x", description: "A b c" });
	assert.equal(frontmatter("# no fences"), null);
	assert.equal(frontmatter("---\nname: x"), null);
});

it("recipeProblems accepts a good recipe and names every fault", () => {
	assert.deepEqual(recipeProblems("weekly-check", GOOD), []);
	assert.match(recipeProblems("Weekly", GOOD)[0] ?? "", /use 3-40 lowercase letters/);
	assert.match(recipeProblems("compare", GOOD)[0] ?? "", /ships with the plugin/);
	assert.match(recipeProblems("weekly-check", "no frontmatter")[0] ?? "", /start the file with ---/);
	assert.match(
		recipeProblems("weekly-check", GOOD.replace("name: weekly-check", "name: other"))[0] ?? "",
		/name must be weekly-check/,
	);
	assert.match(
		recipeProblems("weekly-check", GOOD.replace("A weekly check-in with blocks", ""))[0] ?? "",
		/one-line description/,
	);
	assert.match(recipeProblems("weekly-check", `${GOOD}\n<script>x</script>`)[0] ?? "", /don't write <script>/);
	assert.match(
		recipeProblems("weekly-check", `${GOOD}\n${F}json\n{"type": "hologram"}\n${F}`)[0] ?? "",
		/example 3, 0: unknown type "hologram"/,
	);
	assert.match(
		recipeProblems("weekly-check", `${GOOD}\n${F}json\n{not json}\n${F}`)[0] ?? "",
		/example 3: not valid JSON/,
	);
	assert.match(
		recipeProblems("weekly-check", "---\nname: weekly-check\ndescription: x\n---\ntext")[0] ?? "",
		/add at least one json block/,
	);
	assert.match(recipeProblems("weekly-check", GOOD + "x".repeat(12000))[0] ?? "", /recipe is too long/);
});

it("ships six recipes with a menu", () => {
	assert.deepEqual(
		SHIPPED_RECIPES.map((r) => r.name),
		["trip-planner", "compare", "what-if", "report", "explainer", "monthly-review"],
	);
	const menu = recipeMenu();
	for (const recipe of SHIPPED_RECIPES) assert.ok(menu.includes(`- ${recipe.name} (`));
	assert.match(menu, /Layout: callout/);
});

import { GENUI_RECIPES, GENUI_SAVE_RECIPE } from "../names.ts";
import { saveRecipeAnswer } from "../recipes.ts";
import { recipesTool, saveRecipeTool } from "../tools.ts";

it("saveRecipeAnswer saves a good recipe and refuses a bad one", () => {
	const good = saveRecipeAnswer("weekly-check", GOOD);
	assert.equal(good.saved, true);
	assert.deepEqual(good.problems, []);
	assert.match(good.text, /passes every check/);
	const bad = saveRecipeAnswer("compare", GOOD);
	assert.equal(bad.saved, false);
	assert.match(bad.problems[0] ?? "", /ships with the plugin/);
	assert.match(bad.text, /Recipe not saved/);
	assert.equal(GENUI_RECIPES, "apo__genui__tools__recipes");
	assert.equal(GENUI_SAVE_RECIPE, "apo__genui__tools__save_recipe");
	assert.equal(recipesTool().name, GENUI_RECIPES);
	assert.equal(saveRecipeTool().name, GENUI_SAVE_RECIPE);
});
