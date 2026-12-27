// The offer tool with an agent on a faux model (`testHarness`): a codemode script calls it, the request is raised
// with the options as the tool read them, the prompt section asks for a card at choice points, and the person's
// answer settles the request.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	Request as RequestContract,
	type RequestId,
	type RequestView,
} from "@earendil-works/pi-roam/v1";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { NextStepsRequest } from "../contract.ts";
import { NEXT_STEPS_TOOL } from "../names.ts";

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

const readRequest = async (request: RequestId): Promise<RequestView> => {
	const principal = await owner(t, context);
	return t.host.root(
		async (ctx) => {
			const read = (await ctx.get(RequestContract, { request })).read;
			assert.ok(read !== undefined, "the owner reads the request");
			return read({}, ctx);
		},
		context,
		{ principal },
	);
};

it("raises the next-steps request from the agent's script and asks for a card in its prompt", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						`return await tools.${NEXT_STEPS_TOOL}({ title: "Ship it?", options: ["Push the branch", ` +
						'"Force-push", "Write the release note"], rec: "1", risky: "2", subtitles: ["", "Rewrites origin", ""], ' +
						'alternates: "1,2", other: true });',
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Your call.")]),
	]);
	assert.equal((await h.ask("What next?", context)).status, "done");
	const result = h.results()[0];
	assert.ok(result !== undefined && !result.isError, result?.text);
	const receipt = JSON.parse(result.text.slice(result.text.indexOf("{"))) as { request: RequestId };
	const view = await readRequest(receipt.request);
	assert.equal(view.type, NextStepsRequest.name);
	assert.equal(view.description, "Ship it?");
	assert.deepEqual(view.input, {
		title: "Ship it?",
		options: [
			{
				label: "Push the branch",
				subtitle: "",
				recommended: true,
				risky: false,
				tag: "",
				excludes: [1],
			},
			{
				label: "Force-push",
				subtitle: "Rewrites origin",
				recommended: false,
				risky: true,
				tag: "",
				excludes: [0],
			},
			{ label: "Write the release note", subtitle: "", recommended: false, risky: false, tag: "", excludes: [] },
		],
		multi: true,
		other: true,
	});
	const sections = h.sections();
	assert.match(sections.get("ask-next") ?? "", new RegExp(NEXT_STEPS_TOOL));
	assert.match(sections.get("ask-next") ?? "", /2–6 short options/);

	// The first answer settles the request with the message the picks send.
	const principal = await owner(t, context);
	const answer = { text: "Ship it?\n- Push the branch\n- Write the release note" };
	await t.host.root(
		async (ctx) => {
			const answerRequest = (await ctx.get(RequestContract, { request: receipt.request })).answer;
			assert.ok(answerRequest !== undefined, "the owner answers the request");
			await answerRequest({ answer }, ctx);
		},
		context,
		{ principal },
	);
	const settled = await readRequest(receipt.request);
	assert.equal(settled.outcome?.kind, "resolved");
	assert.equal(settled.youAnswered, true);
	assert.deepEqual(settled.yourAnswer, answer);
});
