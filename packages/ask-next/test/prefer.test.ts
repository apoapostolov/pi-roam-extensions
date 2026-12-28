// The pairwise preference tool's pure rules and a real session flow: pairs, A/B/Tie/Neither picks, comments, tally
// and returned preference profile.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, Request as RequestContract } from "@earendil-works/pi-roam/v1";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { type PreferAnswer, type PreferInput, PreferRequest } from "../contract.ts";
import { PREFER_TOOL } from "../names.ts";
import { PREFER_USAGE, preferComplete, preferSummary, toPreferInput, validatePreferAnswer } from "../prefer.ts";
import { lastToolResult, resultValue, said, startWorld, type World } from "./support.ts";

let w: World | undefined;
afterEach(async () => {
	await w?.close();
	w = undefined;
});

const INPUT: PreferInput = {
	title: "Pick a style",
	intro: "",
	pairs: [
		{
			a: { path: "", label: "Bold", description: "High contrast" },
			b: { path: "", label: "Calm", description: "" },
		},
		{
			a: { path: "", label: "Dense", description: "" },
			b: { path: "", label: "Airy", description: "" },
		},
	],
};

it("parses pairs, validates complete picks and builds the preference profile", () => {
	assert.deepEqual(toPreferInput({}), { kind: "usage" });
	const parsed = toPreferInput({
		title: " Pick a style ",
		pairs: [{ a: { label: " Bold " }, b: { label: "Calm", description: " Soft " } }],
	});
	assert.deepEqual(parsed, {
		kind: "ok",
		input: {
			title: "Pick a style",
			intro: "",
			pairs: [
				{ a: { path: "", label: "Bold", description: "" }, b: { path: "", label: "Calm", description: "Soft" } },
			],
		},
	});
	assert.equal(toPreferInput({ title: "x", pairs: [] }).kind, "refused");
	assert.equal(toPreferInput({ title: "x", pairs: [{ a: { label: "" }, b: { label: "B" } }] }).kind, "refused");

	const answer: PreferAnswer = {
		picks: [
			{ index: 0, choice: "a", comment: "Stronger" },
			{ index: 1, choice: "tie", comment: "" },
		],
	};
	assert.equal(preferComplete(answer.picks, 2), true);
	assert.doesNotThrow(() => validatePreferAnswer(INPUT, answer));
	assert.throws(() => validatePreferAnswer(INPUT, { picks: [{ index: 0, choice: "a", comment: "" }] }));
	assert.equal(
		preferSummary(INPUT, answer),
		"Preference profile: Pick a style\n1. Bold vs Calm: A (Bold) — Stronger\n2. Dense vs Airy: Tie\nTally: A 1, B 0, Tie 1, Neither 0",
	);
	assert.match(PREFER_USAGE, /keys 1–4/);
});

it("runs the prefer tool in a real session and returns the profile", async () => {
	const code =
		`return await tools.${PREFER_TOOL}({ title: "Pick a style", pairs: [` +
		'{ a: { label: "Bold" }, b: { label: "Calm" } }, { a: { label: "Dense" }, b: { label: "Airy" } } ] });';
	w = await startWorld([callAnswer("codemode", { code }), "Noted."]);
	await w.send("Which style?");
	const request = await w.card();
	const view = await w.read(request);
	assert.equal(view.type, PreferRequest.name);
	const answer: PreferAnswer = {
		picks: [
			{ index: 0, choice: "b", comment: "Softer" },
			{ index: 1, choice: "neither", comment: "" },
		],
	};
	await (await w.t.client(w.own, context)).root(async (ctx) => {
		const answerIt = (await ctx.get(RequestContract, { request })).answer;
		assert.ok(answerIt !== undefined);
		await answerIt({ answer }, ctx);
	}, context);
	const done = await w.finalDone((now) => said(now, "Noted."));
	const value = resultValue(lastToolResult(done)) as { status: string; text: string };
	assert.equal(value.status, "resolved");
	assert.match(value.text, /1\. Bold vs Calm: B \(Calm\) — Softer/);
	assert.match(value.text, /Tally: A 0, B 1, Tie 0, Neither 1/);
});
