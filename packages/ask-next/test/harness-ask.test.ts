// The ask tool with an agent on a faux model (`testHarness`): a script raises questions with choices and one open
// question, a handoff, and gets the usage text from `ask({})`; the prompt section asks for a question or a handoff.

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
import { ASK_USAGE } from "../ask-input.ts";
import { AskRequest } from "../contract.ts";
import { ASK_TOOL } from "../names.ts";
import { ASK_GUIDANCE } from "../worker.ts";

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

it("raises questions with choices and an open question, and asks for a question in the prompt", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						`return await tools.${ASK_TOOL}({ prompts: [` +
						'{ title: "Deploy?", body: "Which window?", choices: [{ label: "Now", description: "Right away" }, { label: "Later" }] }, ' +
						'{ title: "Anything else?" } ] });',
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Thank you.")]),
	]);
	assert.equal((await h.ask("Ask me.", context)).status, "done");
	const result = h.results()[0];
	assert.ok(result !== undefined && !result.isError, result?.text);
	const receipt = JSON.parse(result.text.slice(result.text.indexOf("{"))) as { request: RequestId };
	const view = await readRequest(receipt.request);
	assert.equal(view.type, AskRequest.name);
	assert.deepEqual(view.input, {
		handoff: false,
		prompts: [
			{
				title: "Deploy?",
				body: "Which window?",
				multiple: false,
				choices: [
					{ label: "Now", description: "Right away" },
					{ label: "Later", description: "" },
				],
			},
			{ title: "Anything else?", body: "", multiple: false, choices: [] },
		],
	});
	const sections = h.sections();
	assert.match(sections.get("ask-next") ?? "", new RegExp(ASK_TOOL));
	assert.ok((sections.get("ask-next") ?? "").includes("handoff: true"), ASK_GUIDANCE);
});

it("opens a handoff for a manual step and answers the usage text to ask({})", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						`const usage = await tools.${ASK_TOOL}({}); ` +
						`const receipt = await tools.${ASK_TOOL}({ handoff: true, prompts: [{ title: "Sign in to the portal", body: "Open the link and sign in." }] }); ` +
						"return { usage, receipt };",
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Waiting for you.")]),
	]);
	assert.equal((await h.ask("I need you to sign in.", context)).status, "done");
	const result = h.results()[0];
	assert.ok(result !== undefined && !result.isError, result?.text);
	const value = JSON.parse(result.text.slice(result.text.indexOf("{"))) as {
		usage: { usage: string };
		receipt: { request: RequestId };
	};
	assert.equal(value.usage.usage, ASK_USAGE);
	const view = await readRequest(value.receipt.request);
	assert.equal(view.description, "Human action needed");
	assert.deepEqual(view.input, {
		handoff: true,
		prompts: [{ title: "Sign in to the portal", body: "Open the link and sign in.", multiple: false, choices: [] }],
	});
});
