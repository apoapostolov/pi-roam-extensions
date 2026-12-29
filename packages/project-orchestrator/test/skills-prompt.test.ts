// The project-skills prompt section: no section when the project curates nothing, the orchestrator's and a thread's
// wording, read-first vs suggested, escaped exact names, deterministic order, and no paths or bodies.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { ProjectSkill } from "../contract.ts";
import { projectSkillsPrompt } from "../src/agents/skills-prompt.ts";

it("emits no section at all when the project curates no skills (Pi's prompt stays as it was)", () => {
	assert.equal(projectSkillsPrompt("orchestrator", []), undefined);
	assert.equal(projectSkillsPrompt("thread", []), undefined);
});

it("tells a thread read first if offered here and suggested when relevant, with deterministic escaped names", () => {
	const skills: ProjectSkill[] = [
		{ name: 'zeta <script>&"x"', delivery: "suggested" },
		{ name: "requesting-code-review", delivery: "worker-start" },
		{ name: "architecture-diagram", delivery: "suggested" },
	];
	const text = projectSkillsPrompt("thread", skills) ?? "";
	assert.match(text, /Match these exact names in the skills your current conversation lists/);
	assert.match(text, /Read first if offered here:\n- "requesting-code-review"/);
	assert.match(text, /Suggested, use when relevant:/);
	assert.match(
		text,
		/- "architecture-diagram"\n- "zeta &lt;script&gt;&amp;&quot;x&quot;"/,
		"names are escaped and sorted",
	);
	assert.doesNotMatch(text, /<script>/, "raw markup never reaches the prompt");
	assert.match(text, /do not guess a location/);
	assert.match(text, /re-check after a move/);
	assert.match(text, /does not hide other skills Pi offers, change tools or permissions, or send any skill file/);
	assert.doesNotMatch(text, /\.md|https?:\/\/|\/Users\//, "no paths or bodies");
	const suggestedOnly = projectSkillsPrompt("thread", [{ name: "lint", delivery: "suggested" }]) ?? "";
	assert.match(suggestedOnly, /Suggested, use when relevant:\n- "lint"$/);
	assert.doesNotMatch(suggestedOnly, /Read first if offered here|read its listed file/);
	// Unicode line and paragraph separators never reach the prompt raw.
	const separators = projectSkillsPrompt("thread", [{ name: "one\u2028two\u2029three", delivery: "suggested" }]) ?? "";
	assert.equal(separators.includes("\u2028"), false);
	assert.equal(separators.includes("\u2029"), false);
	assert.match(separators, /- "one\?two\?three"/);
});

it("tells the orchestrator the list, which workers read first automatically, and not to repeat or forward it", () => {
	const skills: ProjectSkill[] = [
		{ name: "requesting-code-review", delivery: "worker-start" },
		{ name: "architecture-diagram", delivery: "suggested" },
	];
	const text = projectSkillsPrompt("orchestrator", [...skills].reverse()) ?? "";
	assert.match(text, /plugin already tells every thread which skills marked read first to read first/);
	assert.match(
		text,
		/do not repeat that instruction in a thread's task, forward absolute paths, or copy a skill's instructions/,
	);
	assert.match(text, /Told to read first when workers start \(sent automatically\):\n- "requesting-code-review"/);
	assert.match(text, /Suggested for the project \(recommended, optional\):\n- "architecture-diagram"/);
	assert.doesNotMatch(text, /Read first if offered here/);
	assert.doesNotMatch(text, /\/Users\/|\.md/);
});
