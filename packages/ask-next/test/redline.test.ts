// The redline review's pure model and real session flow: blocks, accept/reject/edit, comments, verdict inference,
// all-blocks-decided validation, reconstructed content and returned text.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, Request as RequestContract } from "@earendil-works/pi-roam/v1";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { type RedlineAnswer, type RedlineInput, RedlineRequest } from "../contract.ts";
import { REDLINE_TOOL } from "../names.ts";
import {
	buildRedlineResult,
	inferRedlineVerdict,
	REDLINE_USAGE,
	redlineComplete,
	redlineContent,
	toRedlineInput,
	validateRedlineAnswer,
} from "../redline.ts";
import { lastToolResult, resultValue, said, startWorld, type World } from "./support.ts";

let w: World | undefined;
afterEach(async () => {
	await w?.close();
	w = undefined;
});

const INPUT: RedlineInput = {
	title: "Release notes",
	intro: "Check wording",
	mode: "sections",
	blocks: [
		{ title: "Intro", body: "Welcome." },
		{ title: "Details", body: "Details here." },
	],
};

it("parses redline input, infers verdicts and reconstructs accepted/edited blocks", () => {
	assert.deepEqual(toRedlineInput({}), { kind: "usage" });
	const parsed = toRedlineInput({
		title: " Release notes ",
		intro: " Check wording ",
		blocks: [{ title: "Intro", body: "Welcome." }, { body: "Details here." }],
	});
	assert.deepEqual(parsed, {
		kind: "ok",
		input: {
			title: "Release notes",
			intro: "Check wording",
			mode: "sections",
			blocks: [
				{ title: "Intro", body: "Welcome." },
				{ title: "", body: "Details here." },
			],
		},
	});
	assert.equal(toRedlineInput({ title: "x", blocks: [] }).kind, "refused");

	const allAccept: RedlineAnswer = {
		verdict: "approve",
		blocks: [
			{ index: 0, decision: "accept", edited: "", comment: "" },
			{ index: 1, decision: "accept", edited: "", comment: "" },
		],
	};
	assert.equal(inferRedlineVerdict(allAccept.blocks), "approve");
	assert.equal(redlineComplete(allAccept.blocks, 2), true);
	assert.doesNotThrow(() => validateRedlineAnswer(INPUT, allAccept));

	const mixed: RedlineAnswer = {
		verdict: "changes",
		blocks: [
			{ index: 1, decision: "edit", edited: "Better details.", comment: "Clearer" },
			{ index: 0, decision: "reject", edited: "", comment: "" },
		],
	};
	assert.equal(inferRedlineVerdict(mixed.blocks), "changes");
	assert.equal(redlineContent(INPUT, mixed.blocks), "Better details.");
	assert.throws(() =>
		validateRedlineAnswer(INPUT, {
			verdict: "approve",
			blocks: [{ index: 0, decision: "accept", edited: "", comment: "" }],
		}),
	);
	const result = buildRedlineResult(INPUT, mixed);
	assert.equal(result.content, "Better details.");
	assert.equal(result.decisions[0]?.index, 0);
	assert.match(result.text, /Verdict: Request changes/);
	assert.match(result.text, /1\. Intro: reject/);
	assert.match(result.text, /2\. Details: edit \(edited\) — comment: Clearer/);
	assert.match(result.text, /Reconstructed content:\nBetter details\./);
	assert.match(REDLINE_USAGE, /every block must be decided/);
});

it("asks for a redline review and returns the verdict, decisions and content", async () => {
	const code =
		`return await tools.${REDLINE_TOOL}({ title: "Release notes", intro: "Check wording", ` +
		'blocks: [{ title: "Intro", body: "Welcome." }, { title: "Details", body: "Details here." }] });';
	w = await startWorld([callAnswer("codemode", { code }), "Got it."]);
	await w.send("Review the notes.");
	const request = await w.card();
	const view = await w.read(request);
	assert.equal(view.type, RedlineRequest.name);
	assert.deepEqual(view.input, INPUT);
	const answer: RedlineAnswer = {
		verdict: "changes",
		blocks: [
			{ index: 0, decision: "accept", edited: "", comment: "" },
			{ index: 1, decision: "edit", edited: "More detail.", comment: "Needs specifics" },
		],
	};
	await (await w.t.client(w.own, context)).root(async (ctx) => {
		const answerIt = (await ctx.get(RequestContract, { request })).answer;
		assert.ok(answerIt !== undefined);
		await answerIt({ answer }, ctx);
	}, context);
	const done = await w.finalDone((now) => said(now, "Got it."));
	const result = resultValue(lastToolResult(done)) as { status: string; text: string };
	assert.equal(result.status, "resolved");
	assert.match(result.text, /Verdict: Request changes/);
	assert.match(result.text, /Welcome\.\n\nMore detail\./);
	assert.match(result.text, /Needs specifics/);
});
