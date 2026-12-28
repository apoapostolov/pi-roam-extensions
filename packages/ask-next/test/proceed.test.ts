// The proceed tool's pure rules and a real session flow: one natural next action, optional detail, Proceed and
// Propose alternative choices, and the approval or alternative request returned to the agent.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, Request as RequestContract } from "@earendil-works/pi-roam/v1";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { type ProceedAnswer, type ProceedInput, ProceedRequest } from "../contract.ts";
import { PROCEED_TOOL } from "../names.ts";
import {
	buildProceedResult,
	PROCEED_USAGE,
	proceedSummaryText,
	toProceedInput,
	validateProceedAnswer,
} from "../proceed.ts";
import { lastToolResult, resultValue, said, startWorld, type World } from "./support.ts";

let w: World | undefined;
afterEach(async () => {
	await w?.close();
	w = undefined;
});

const INPUT: ProceedInput = {
	action: "Restore all six branches",
	detail: "Each branch gets its own worktree.",
};

it("parses one action, validates choices and builds approval and alternative results", () => {
	assert.deepEqual(toProceedInput({}), { kind: "usage" });
	assert.equal(toProceedInput({ action: "  " }).kind, "refused");
	assert.equal(toProceedInput({ action: "Do it", detail: 3 }).kind, "refused");
	const parsed = toProceedInput({ action: " Restore all six branches ", detail: " One branch each. " });
	assert.deepEqual(parsed, {
		kind: "ok",
		input: { action: "Restore all six branches", detail: "One branch each." },
	});
	assert.equal(toProceedInput({ action: "Do it", detail: "x".repeat(2001) }).kind, "refused");

	const proceed: ProceedAnswer = { choice: "proceed" };
	assert.doesNotThrow(() => validateProceedAnswer(INPUT, proceed));
	assert.throws(() => validateProceedAnswer(INPUT, { choice: "nope" } as unknown as ProceedAnswer));
	const approved = buildProceedResult(INPUT, proceed);
	assert.equal(approved.decision, "proceed");
	assert.equal(approved.action, INPUT.action);
	assert.equal(approved.detail, INPUT.detail);
	assert.match(approved.text, /Approved to proceed: Restore all six branches\./);
	assert.match(approved.text, /Carry out only this approved action/);

	const alternative = buildProceedResult(INPUT, { choice: "alternative" });
	assert.equal(alternative.decision, "alternative");
	assert.match(alternative.text, /Alternative requested — do not carry out: Restore all six branches\./);
	assert.match(alternative.text, /Propose one different solution/);
	assert.equal(proceedSummaryText(INPUT, proceed), "Proceed: Restore all six branches");
	assert.equal(proceedSummaryText(INPUT, { choice: "alternative" }), "Propose alternative: Restore all six branches");
	assert.match(PROCEED_USAGE, /Use it only when/);
});

it("runs the proceed tool in a real session and returns the approval", async () => {
	const code =
		`return await tools.${PROCEED_TOOL}({ action: "Restore all six branches", ` +
		'detail: "Each branch gets its own worktree." });';
	w = await startWorld([callAnswer("codemode", { code }), "I restored all six."]);
	await w.send("Go on.");
	const request = await w.card();
	const view = await w.read(request);
	assert.equal(view.type, ProceedRequest.name);
	await (await w.t.client(w.own, context)).root(async (ctx) => {
		const answerIt = (await ctx.get(RequestContract, { request })).answer;
		assert.ok(answerIt !== undefined);
		await answerIt({ answer: { choice: "proceed" } }, ctx);
	}, context);
	const done = await w.finalDone((now) => said(now, "I restored all six."));
	const value = resultValue(lastToolResult(done)) as { status: string; text: string };
	assert.equal(value.status, "resolved");
	assert.match(value.text, /Approved to proceed: Restore all six branches\./);
	assert.match(value.text, /Each branch gets its own worktree\./);
});
