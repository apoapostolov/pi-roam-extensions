import assert from "node:assert/strict";
import { it } from "node:test";
import { GENUI_PROMPT_IDEAS } from "../names.ts";
import {
	addMine,
	blanksOf,
	checkMine,
	fillPrompt,
	loadMine,
	MAX_CHARS,
	MAX_PROMPTS,
	PROMPTS_KEY,
	promptIdeas,
	promptIdeasText,
	SHIPPED_PROMPTS,
	saveMine,
	templateIdea,
} from "../prompts.ts";
import { promptIdeasTool } from "../tools.ts";

function mem(): {
	store: { getItem(k: string): string | null; setItem(k: string, v: string): void };
	data: Map<string, string>;
} {
	const data = new Map<string, string>();
	return { data, store: { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => voide(data.set(k, v)) } };
}
function voide(x: unknown) {
	return x;
}

it("ships fifteen prompt templates with blanks and labels", () => {
	assert.equal(SHIPPED_PROMPTS.length, 15);
	assert.deepEqual(
		SHIPPED_PROMPTS.map((t) => t.id),
		[
			"trip",
			"stock",
			"cmp",
			"week",
			"learn",
			"loan",
			"habit",
			"report",
			"slides",
			"draw",
			"notes",
			"race",
			"video",
			"options",
			"health",
		],
	);
	const trip = SHIPPED_PROMPTS[0];
	assert.equal(trip?.title, "Trip planner");
	const idea = templateIdea(trip as never);
	assert.ok(idea.blanks.length > 0);
	assert.equal(idea.blanks.find((b) => b.word === "3")?.label, "Days");
	assert.equal(idea.blanks.find((b) => b.word === "Pune")?.label, "From");
	assert.equal(idea.blanks.find((b) => b.word === "Mahabaleshwar")?.label, "Place");
	assert.deepEqual(blanksOf("A [x] and [y] and [x]"), ["x", "y"]);
});

it("fillPrompt fills what it is given and leaves the rest as written", () => {
	assert.equal(
		fillPrompt("Draw a [3]-day trip to [Mahabaleshwar].", { "3": "5" }),
		"Draw a 5-day trip to [Mahabaleshwar].",
	);
	assert.equal(
		fillPrompt("Draw a [3]-day trip to [Mahabaleshwar].", { "3": "5", Mahabaleshwar: "Goa" }),
		"Draw a 5-day trip to Goa.",
	);
	assert.equal(fillPrompt("No blanks"), "No blanks");
});

it("checkMine ports the saved list checks", () => {
	assert.deepEqual(checkMine(["  Plan my week "]), { prompts: ["Plan my week"] });
	assert.equal(checkMine(["  "]).error, "prompt 1 is empty");
	assert.equal(checkMine("x").error, '{"mine": ["prompt", ...]} expected');
	assert.equal(checkMine([1]).error, "prompt 1 is not text");
	assert.equal(checkMine(["x".repeat(MAX_CHARS + 1)]).error, "prompt 1 is over 2000 characters");
	assert.equal(
		checkMine(Array.from({ length: MAX_PROMPTS + 1 }, (_, i) => `p${i}`)).error,
		"at most 50 saved prompts",
	);
});

it("loadMine, saveMine, addMine and promptIdeas keep the list whole and newest first", () => {
	const { store, data } = mem();
	assert.deepEqual(loadMine(store), []);
	assert.equal(saveMine([" One ", "Two"], store), null);
	assert.equal(data.get(PROMPTS_KEY), '{"mine":["One","Two"]}');
	assert.deepEqual(loadMine(store), ["One", "Two"]);
	assert.match(saveMine(["  "], store) ?? "", /prompt 1 is empty/);
	assert.deepEqual(loadMine(store), ["One", "Two"]);
	assert.deepEqual(addMine(" Three ", store).prompts, ["Three", "One", "Two"]);
	assert.deepEqual(addMine("One", store).prompts, ["One", "Three", "Two"]);
	assert.match(addMine("   ", store).error ?? "", /empty/);
	assert.deepEqual(addMine("   ", store).prompts, ["One", "Three", "Two"]);
	data.set(PROMPTS_KEY, "{not json");
	assert.deepEqual(loadMine(store), []);
	const ideas = promptIdeas(store);
	assert.equal(ideas.templates.length, 15);
	assert.deepEqual(ideas.mine, []);
	assert.deepEqual(loadMine(), []);
});

it("promptIdeasText lists all fifteen and the tool is named prompt_ideas", () => {
	const text = promptIdeasText();
	for (const tpl of SHIPPED_PROMPTS) assert.ok(text.includes(`${tpl.title} (${tpl.id})`));
	assert.match(text, /blanks: \[3\] \(Days\)/);
	assert.equal(GENUI_PROMPT_IDEAS, "apo__genui__tools__prompt_ideas");
	assert.equal(promptIdeasTool().name, GENUI_PROMPT_IDEAS);
});
