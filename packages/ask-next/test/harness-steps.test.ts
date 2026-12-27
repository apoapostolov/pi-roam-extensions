// The offer tool with an agent on a real session worker and a scripted faux model (`testServer` +
// `testModelProvider`): a codemode script calls `next_steps`, the card is placed under the call, the tool parks until
// the owner answers, and the call returns `{ status, text }` with the pick's message.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { NextStepsRequest } from "../contract.ts";
import { NEXT_STEPS_TOOL } from "../names.ts";
import { lastToolResult, resultValue, said, startWorld, type World } from "./support.ts";

let w: World | undefined;
afterEach(async () => {
	await w?.close();
	w = undefined;
});

it("offers next steps, waits for the person, and returns the pick as its result", async () => {
	const code =
		`return await tools.${NEXT_STEPS_TOOL}({ title: "Ship it?", options: ["Push the branch", ` +
		'"Force-push", "Write the release note"], rec: "1", risky: "2", subtitles: ["", "Rewrites origin", ""], ' +
		'alternates: "1,2", other: true });';
	w = await startWorld([callAnswer("codemode", { code }), "Your call."]);
	await w.send("What next?");
	const request = await w.card();
	const view = await w.read(request);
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
	const answer = { text: "Ship it?\n- Push the branch\n- Write the release note" };
	await w.answer(request, answer.text);
	const done = await w.finalDone((now) => said(now, "Your call."));
	assert.deepEqual(resultValue(lastToolResult(done)), { status: "resolved", text: answer.text });
	const settled = await w.read(request);
	assert.equal(settled.outcome?.kind, "resolved");
	assert.equal(settled.youAnswered, true);
	assert.deepEqual(settled.yourAnswer, answer);
});
