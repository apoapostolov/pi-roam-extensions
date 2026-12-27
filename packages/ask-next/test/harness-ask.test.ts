// The ask tool with an agent on a real session worker and a scripted faux model (`testServer` + `testModelProvider`):
// a codemode script calls `ask`, the card is placed under the call, the tool parks until the owner answers, and the
// call returns `{ status, text }` with the answer's message; a handoff and the usage text of `ask({})` answer the same.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { ASK_USAGE } from "../ask-input.ts";
import { AskRequest } from "../contract.ts";
import { ASK_TOOL } from "../names.ts";
import { lastToolResult, resultValue, said, startWorld, type World } from "./support.ts";

let w: World | undefined;
afterEach(async () => {
	await w?.close();
	w = undefined;
});

it("asks with choices and an open question, waits for the person, and returns the answer", async () => {
	const code =
		`return await tools.${ASK_TOOL}({ prompts: [` +
		'{ title: "Deploy?", body: "Which window?", choices: [{ label: "Now", description: "Right away" }, { label: "Later" }] }, ' +
		'{ title: "Anything else?" } ] });';
	w = await startWorld([callAnswer("codemode", { code }), "Thank you."]);
	await w.send("Ask me.");
	const request = await w.card();
	const view = await w.read(request);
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
	const text = "Deploy?: Now\nAnything else?: Nothing else";
	await w.answer(request, text);
	const done = await w.finalDone((now) => said(now, "Thank you."));
	assert.deepEqual(resultValue(lastToolResult(done)), { status: "resolved", text });
});

it("opens a handoff for a manual step, returns its answer, and answers the usage text to ask({})", async () => {
	const code =
		`const usage = await tools.${ASK_TOOL}({}); ` +
		`const asked = await tools.${ASK_TOOL}({ handoff: true, prompts: [{ title: "Sign in to the portal", body: "Open the link and sign in." }] }); ` +
		"return { usage, asked };";
	w = await startWorld([callAnswer("codemode", { code }), "Done."]);
	await w.send("I need you to sign in.");
	const request = await w.card();
	const view = await w.read(request);
	assert.equal(view.description, "Human action needed");
	assert.deepEqual(view.input, {
		handoff: true,
		prompts: [{ title: "Sign in to the portal", body: "Open the link and sign in.", multiple: false, choices: [] }],
	});
	const text = "Handoff done: Sign in to the portal";
	await w.answer(request, text);
	const done = await w.finalDone((now) => said(now, "Done."));
	const value = resultValue(lastToolResult(done)) as {
		usage: { usage: string };
		asked: { status: string; text: string };
	};
	assert.equal(value.usage.usage, ASK_USAGE);
	assert.deepEqual(value.asked, { status: "resolved", text });
});
