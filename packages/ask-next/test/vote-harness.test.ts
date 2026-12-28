// The vote tool in a real session: a multi-choice ballot is answered and the tool returns the ordered live tally.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, Request as RequestContract } from "@earendil-works/pi-roam/v1";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { type VoteAnswer, VoteRequest } from "../contract.ts";
import { VOTE_TOOL } from "../names.ts";
import { lastToolResult, resultValue, said, startWorld, type World } from "./support.ts";

let w: World | undefined;
afterEach(async () => {
	await w?.close();
	w = undefined;
});

it("votes in a real session and returns the tally ordered by votes", async () => {
	const code =
		`return await tools.${VOTE_TOOL}({ title: "Which feature next?", choices: [` +
		'{ label: "Photos" }, { label: "Redline" }, { label: "Dashboard" } ], multiple: true, quorum: 1 });';
	w = await startWorld([callAnswer("codemode", { code }), "Counted."]);
	await w.send("Vote.");
	const request = await w.card();
	const view = await w.read(request);
	assert.equal(view.type, VoteRequest.name);
	const answer: VoteAnswer = { picks: ["Dashboard", "Photos"] };
	await (await w.t.client(w.own, context)).root(async (ctx) => {
		const answerIt = (await ctx.get(RequestContract, { request })).answer;
		assert.ok(answerIt !== undefined);
		await answerIt({ answer }, ctx);
	}, context);
	const done = await w.finalDone((now) => said(now, "Counted."));
	const value = resultValue(lastToolResult(done)) as { status: string; text: string };
	assert.equal(value.status, "resolved");
	assert.match(value.text, /1\. Photos — 1 vote/);
	assert.match(value.text, /2\. Dashboard — 1 vote/);
	assert.match(value.text, /1 ballot/);
});
