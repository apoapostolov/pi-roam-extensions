// Evidence-bearing ask answers: prompt evidence flag, optional answer evidence array and the tool result text naming
// the uploaded files.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, Request as RequestContract } from "@earendil-works/pi-roam/v1";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { toAskInput } from "../ask-input.ts";
import { type AskInput, AskRequest } from "../contract.ts";
import { ASK_TOOL } from "../names.ts";
import { lastToolResult, resultValue, said, startWorld, type World } from "./support.ts";

let w: World | undefined;
afterEach(async () => {
	await w?.close();
	w = undefined;
});

it("carries the evidence flag on a prompt and validates typed prompts with it", () => {
	const parsed = toAskInput({
		prompts: [
			{ title: "Show the error", evidence: true },
			{ title: "How many?", kind: "number", min: 1, max: 5, evidence: true },
		],
	});
	assert.equal(parsed.kind, "ok");
	if (parsed.kind !== "ok") return;
	assert.equal(parsed.input.prompts[0]?.evidence, true);
	assert.equal(parsed.input.prompts[1]?.evidence, true);
	assert.equal(parsed.input.prompts[1]?.kind, "number");
});

it("returns the evidence references in the text after a person attaches files", async () => {
	const code = `return await tools.${ASK_TOOL}({ prompts: [{ title: "Show the error", evidence: true }] });`;
	w = await startWorld([callAnswer("codemode", { code }), "Got it."]);
	await w.send("Attach the log.");
	const request = await w.card();
	const view = await w.read(request);
	assert.equal(view.type, AskRequest.name);
	assert.equal((view.input as AskInput).prompts[0]?.evidence, true);
	const text =
		"Show the error: see screenshot\n\nEvidence:\n- Show the error: error.png (/uploads/session/ab12-error.png)";
	const evidence = [{ question: "Show the error", name: "error.png", path: "/uploads/session/ab12-error.png" }];
	await (await w.t.client(w.own, context)).root(async (ctx) => {
		const answerIt = (await ctx.get(RequestContract, { request })).answer;
		assert.ok(answerIt !== undefined);
		await answerIt({ answer: { text, evidence } }, ctx);
	}, context);
	const done = await w.finalDone((now) => said(now, "Got it."));
	const value = resultValue(lastToolResult(done)) as { status: string; text: string };
	assert.equal(value.status, "resolved");
	assert.match(value.text, /error\.png/);
	assert.match(value.text, /\/uploads\/session\/ab12-error\.png/);
});
