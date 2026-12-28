// The plugin's one prompt section while both tools are callable: one paragraph per tool, teaching when to use which.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText } from "@earendil-works/pi-roam/v1/worker";
import {
	ARTIFACTS_TOOL,
	ASK_TOOL,
	CONSENT_TOOL,
	GRILL_TOOL,
	NEXT_STEPS_TOOL,
	POINT_TOOL,
	PREFER_TOOL,
	PRIORITIZE_TOOL,
	PROCEED_TOOL,
	REDLINE_TOOL,
	SECRET_TOOL,
	TARGET_TOOL,
	VOTE_TOOL,
} from "../names.ts";
import { askNextTools } from "../tools.ts";
import { ASK_NEXT_DESCRIPTION, ASK_NEXT_INSTRUCTIONS, guidanceFor } from "../worker.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

it("shows one section teaching the split between ask, next steps and artifacts while all are callable", async () => {
	h.respond([fauxAssistantMessage([fauxText("Hi.")])]);
	await h.ask("Hello", context);
	const section = h.sections().get("ask-next") ?? "";
	assert.ok(section.includes(ASK_TOOL), section);
	assert.ok(section.includes(NEXT_STEPS_TOOL), section);
	assert.ok(section.includes(ARTIFACTS_TOOL), section);
	for (const tool of [
		VOTE_TOOL,
		SECRET_TOOL,
		CONSENT_TOOL,
		TARGET_TOOL,
		REDLINE_TOOL,
		GRILL_TOOL,
		PREFER_TOOL,
		PRIORITIZE_TOOL,
		POINT_TOOL,
		PROCEED_TOOL,
	]) {
		assert.ok(section.includes(tool), `guidance names ${tool}`);
	}
	assert.ok(section.includes("handoff: true"), section);
	assert.ok(section.includes("evidence"), section);
	assert.ok(section.includes('mode: "ranked"'), section);
	assert.ok(section.includes('status: "resolved"'), section);
});

const ALL_TOOLS = [
	ASK_TOOL,
	NEXT_STEPS_TOOL,
	ARTIFACTS_TOOL,
	VOTE_TOOL,
	SECRET_TOOL,
	CONSENT_TOOL,
	TARGET_TOOL,
	REDLINE_TOOL,
	GRILL_TOOL,
	PREFER_TOOL,
	PRIORITIZE_TOOL,
	POINT_TOOL,
	PROCEED_TOOL,
] as const;

it("defines every tool with a description and lists every tool with usage in the instructions", async () => {
	const definitions = askNextTools();
	assert.equal(definitions.length, ALL_TOOLS.length);
	const names = definitions.map((tool) => tool.name);
	for (const tool of ALL_TOOLS) {
		assert.ok(names.includes(tool), `tool definition exists for ${tool}`);
		assert.ok(ASK_NEXT_INSTRUCTIONS.includes(tool), `instructions name ${tool}`);
		assert.ok(ASK_NEXT_INSTRUCTIONS.includes(`\`${tool}(`), `instructions show ${tool}(...) usage`);
	}
	assert.match(ASK_NEXT_DESCRIPTION, /next steps.*artifact choices.*priorities.*approval/i);
	for (const tool of definitions) {
		assert.ok((tool.description ?? "").length > 120, `${tool.name} has a real description`);
	}
	assert.ok(ASK_NEXT_INSTRUCTIONS.includes("`next_steps` requires `options`"));
});

it("teaches the routing rules between overlapping tools", async () => {
	h.respond([fauxAssistantMessage([fauxText("Hi.")])]);
	await h.ask("Hello", context);
	const section = h.sections().get("ask-next") ?? "";
	// One obvious next action vs genuine choices vs questions vs consequential permission vs secret.
	assert.match(ASK_NEXT_INSTRUCTIONS, /exactly one natural next action/i);
	assert.match(ASK_NEXT_INSTRUCTIONS, /2\+ genuine options/i);
	assert.match(section, /only one natural next action with no decision/i);
	assert.match(section, /genuine choice among 2 or more next steps/i);
	assert.match(section, /safe single next action/i);
	assert.match(section, /Never request secrets (?:in prose or through ask|through ask or in chat)/i);
	// Corrected vote behavior: fixed options with live counts, not reordering.
	assert.match(section, /Options stay in their original order/);
	assert.doesNotMatch(section, /Options reorder from most/);
	// Image-pointing vs pairwise preference vs file choice; priorities vs pairwise taste.
	assert.match(section, /Use prefer when the choice is between images or styles/);
	assert.match(section, /use artifacts to choose files and point to annotate one image/i);
	assert.match(section, /Use next_steps to choose among options and prefer for pairwise image\/style taste/);
	// Multi-question branching vs quick questions.
	assert.match(section, /Use ask for a few quick questions/);
});

it("shows only the callable tool paragraphs in the prompt section", () => {
	const askOnly = guidanceFor(true, false) ?? "";
	assert.ok(askOnly.includes(ASK_TOOL));
	assert.ok(!askOnly.includes(NEXT_STEPS_TOOL));
	const stepsOnly = guidanceFor(false, true) ?? "";
	assert.ok(stepsOnly.includes(NEXT_STEPS_TOOL));
	assert.ok(!stepsOnly.includes(ASK_TOOL));
	const proceedOnly =
		guidanceFor(false, false, false, false, false, false, false, false, false, false, false, false, true) ?? "";
	assert.ok(proceedOnly.includes(PROCEED_TOOL));
	assert.ok(!proceedOnly.includes(ASK_TOOL));
	assert.ok(!proceedOnly.includes(NEXT_STEPS_TOOL));
	const pointOnly =
		guidanceFor(false, false, false, false, false, false, false, false, false, false, false, true) ?? "";
	assert.ok(pointOnly.includes(POINT_TOOL));
	assert.ok(!pointOnly.includes(PREFER_TOOL));
	assert.equal(guidanceFor(false, false), undefined);
});
