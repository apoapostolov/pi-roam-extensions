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
