// The prioritize tool's pure rules and a real session flow: ranking, pairwise tournament, point and budget
// allocation, weights, validation and the returned order/scores text.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, Request as RequestContract } from "@earendil-works/pi-roam/v1";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { type PrioritizeAnswer, type PrioritizeInput, PrioritizeRequest } from "../contract.ts";
import { PRIORITIZE_TOOL } from "../names.ts";
import {
	buildPrioritizeResult,
	PRIORITIZE_USAGE,
	prioritizeSummaryText,
	smartAllocation,
	toPrioritizeInput,
	validatePrioritizeAnswer,
} from "../prioritize.ts";
import { lastToolResult, resultValue, said, startWorld, type World } from "./support.ts";

let w: World | undefined;
afterEach(async () => {
	await w?.close();
	w = undefined;
});

const ITEMS = [
	{ id: "a", label: "Alpha" },
	{ id: "b", label: "Beta" },
	{ id: "c", label: "Gamma" },
];

it("parses modes, validates answers and builds order, scores and shares", () => {
	assert.deepEqual(toPrioritizeInput({}), { kind: "usage" });
	assert.equal(toPrioritizeInput({ mode: "rank", items: [] }).kind, "refused");
	assert.equal(toPrioritizeInput({ mode: "wat", items: ITEMS }).kind, "refused");
	assert.equal(toPrioritizeInput({ mode: "budget", items: ITEMS }).kind, "refused");
	assert.equal(
		toPrioritizeInput({
			mode: "budget",
			items: [
				{ id: "a", label: "A", min: 4 },
				{ id: "b", label: "B", min: 4 },
			],
			total: 5,
		}).kind,
		"refused",
	);

	const rankParsed = toPrioritizeInput({ title: " Pick ", mode: "rank", items: ITEMS });
	assert.equal(rankParsed.kind, "ok");
	if (rankParsed.kind !== "ok") return;
	const rankInput: PrioritizeInput = rankParsed.input;
	const rankAnswer: PrioritizeAnswer = { order: ["b", "a", "c"], scores: [], picks: [], notes: "Why not" };
	assert.doesNotThrow(() => validatePrioritizeAnswer(rankInput, rankAnswer));
	assert.throws(() => validatePrioritizeAnswer(rankInput, { ...rankAnswer, order: ["b", "a"] }));
	const rankResult = buildPrioritizeResult(rankInput, rankAnswer);
	assert.deepEqual(rankResult.order, ["b", "a", "c"]);
	assert.equal(rankResult.scores[0]?.value, 3);
	assert.match(rankResult.text, /Order: 1\. Beta, 2\. Alpha, 3\. Gamma/);
	assert.match(rankResult.text, /Notes: Why not/);

	const pointsParsed = toPrioritizeInput({
		title: "Points",
		mode: "points",
		items: ITEMS,
	});
	assert.equal(pointsParsed.kind, "ok");
	if (pointsParsed.kind !== "ok") return;
	const pointsInput = pointsParsed.input;
	assert.equal(pointsInput.total, 100);
	const pointsAnswer: PrioritizeAnswer = {
		order: [],
		scores: [
			{ id: "a", value: 50 },
			{ id: "b", value: 30 },
			{ id: "c", value: 20 },
		],
		picks: [],
		notes: "",
	};
	assert.doesNotThrow(() => validatePrioritizeAnswer(pointsInput, pointsAnswer));
	assert.throws(() =>
		validatePrioritizeAnswer(pointsInput, {
			...pointsAnswer,
			scores: [
				{ id: "a", value: 50 },
				{ id: "b", value: 30 },
				{ id: "c", value: 10 },
			],
		}),
	);
	const pointsResult = buildPrioritizeResult(pointsInput, pointsAnswer);
	assert.deepEqual(pointsResult.order, ["a", "b", "c"]);
	assert.equal(pointsResult.normalized[0]?.value, 50);
	assert.match(pointsResult.text, /Points \(100\): Alpha 50, Beta 30, Gamma 20/);
	assert.match(pointsResult.text, /Normalized: Alpha 50%, Beta 30%, Gamma 20%/);
	assert.equal(prioritizeSummaryText(pointsInput, pointsAnswer), pointsResult.text);

	const weightsParsed = toPrioritizeInput({ mode: "weights", items: ITEMS });
	assert.equal(weightsParsed.kind, "ok");
	if (weightsParsed.kind !== "ok") return;
	const weightsInput = weightsParsed.input;
	assert.doesNotThrow(() =>
		validatePrioritizeAnswer(weightsInput, {
			order: [],
			scores: [
				{ id: "a", value: 8 },
				{ id: "b", value: 6 },
				{ id: "c", value: 0 },
			],
			picks: [],
			notes: "",
		}),
	);
	assert.throws(() =>
		validatePrioritizeAnswer(weightsInput, {
			order: [],
			scores: [
				{ id: "a", value: 11 },
				{ id: "b", value: 6 },
				{ id: "c", value: 0 },
			],
			picks: [],
			notes: "",
		}),
	);

	const pairwiseParsed = toPrioritizeInput({ mode: "pairwise", items: ITEMS, allowTies: true });
	assert.equal(pairwiseParsed.kind, "ok");
	if (pairwiseParsed.kind !== "ok") return;
	const pairwiseInput = pairwiseParsed.input;
	assert.equal(pairwiseInput.pairs.length, 3);
	const pairwiseAnswer: PrioritizeAnswer = {
		order: [],
		scores: [],
		picks: [
			{ index: 0, choice: "a" },
			{ index: 1, choice: "a" },
			{ index: 2, choice: "tie" },
		],
		notes: "",
	};
	assert.doesNotThrow(() => validatePrioritizeAnswer(pairwiseInput, pairwiseAnswer));
	const pairwiseResult = buildPrioritizeResult(pairwiseInput, pairwiseAnswer);
	assert.deepEqual(pairwiseResult.order, ["a", "b", "c"]);
	assert.deepEqual(pairwiseResult.scores, [
		{ id: "a", value: 2 },
		{ id: "b", value: 0.5 },
		{ id: "c", value: 0.5 },
	]);
	assert.match(pairwiseResult.text, /3\. Beta vs Gamma: Tie/);
	assert.match(pairwiseResult.text, /Wins: Alpha 2, Beta 0.5, Gamma 0.5/);
	assert.match(PRIORITIZE_USAGE, /"rank"/);
});

it("caps allocations and moves other items back proportionally when the limit is hit", () => {
	const parsed = toPrioritizeInput({
		mode: "points",
		total: 100,
		items: [
			{ id: "a", label: "A" },
			{ id: "b", label: "B" },
			{ id: "c", label: "C" },
			{ id: "d", label: "D" },
		],
	});
	assert.equal(parsed.kind, "ok");
	if (parsed.kind !== "ok") return;
	const input = parsed.input;
	// Total not yet reached: moving one value leaves the others alone.
	assert.deepEqual(smartAllocation(input, { a: 40, b: 0, c: 0, d: 0 }, "a", 50), {
		a: 50,
		b: 0,
		c: 0,
		d: 0,
	});
	// Full total: pushing A from 40 to 80 trims B/C/D in proportion to their headroom.
	const capped = smartAllocation(input, { a: 40, b: 30, c: 20, d: 10 }, "a", 80);
	assert.equal(
		Object.values(capped).reduce((sum, value) => sum + value, 0),
		100,
	);
	assert.equal(capped.a, 80);
	assert.equal(capped.b, 10);
	assert.equal(capped.c, 6.67);
	assert.equal(capped.d, 3.33);
	// Pushing A to its maximum moves every other item to its minimum.
	assert.deepEqual(smartAllocation(input, { a: 40, b: 30, c: 20, d: 10 }, "a", 150), {
		a: 100,
		b: 0,
		c: 0,
		d: 0,
	});
	// Budget minimums are respected; the changed item itself caps when others reach their minimums.
	const budget = toPrioritizeInput({
		mode: "budget",
		total: 20,
		items: [
			{ id: "a", label: "A", min: 1, max: 10 },
			{ id: "b", label: "B", min: 1, max: 10 },
			{ id: "c", label: "C", min: 1, max: 10 },
		],
	});
	assert.equal(budget.kind, "ok");
	if (budget.kind !== "ok") return;
	assert.deepEqual(smartAllocation(budget.input, { a: 8, b: 6, c: 6 }, "a", 12), {
		a: 10,
		b: 5,
		c: 5,
	});
	assert.deepEqual(smartAllocation(budget.input, { a: 5, b: 6, c: 6 }, "a", 99), {
		a: 10,
		b: 5,
		c: 5,
	});
});

it("runs the prioritize tool in a real session and returns the allocation", async () => {
	const code =
		`return await tools.${PRIORITIZE_TOOL}({ title: "Split the work", mode: "budget", total: 5, items: [` +
		'{ id: "a", label: "Alpha", unit: "days" }, { id: "b", label: "Beta", unit: "days" } ] });';
	w = await startWorld([callAnswer("codemode", { code }), "Done."]);
	await w.send("How should we split it?");
	const request = await w.card();
	const view = await w.read(request);
	assert.equal(view.type, PrioritizeRequest.name);
	const answer: PrioritizeAnswer = {
		order: [],
		scores: [
			{ id: "a", value: 2 },
			{ id: "b", value: 3 },
		],
		picks: [],
		notes: "Beta needs three days",
	};
	await (await w.t.client(w.own, context)).root(async (ctx) => {
		const answerIt = (await ctx.get(RequestContract, { request })).answer;
		assert.ok(answerIt !== undefined);
		await answerIt({ answer }, ctx);
	}, context);
	const done = await w.finalDone((now) => said(now, "Done."));
	const value = resultValue(lastToolResult(done)) as { status: string; text: string };
	assert.equal(value.status, "resolved");
	assert.match(value.text, /Budget \(5\): Alpha 2 days, Beta 3 days/);
	assert.match(value.text, /Order: 1\. Beta, 2\. Alpha/);
	assert.match(value.text, /Notes: Beta needs three days/);
});
