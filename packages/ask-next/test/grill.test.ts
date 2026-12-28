// The grill interview's pure rules and a real session flow: earlier-only showIf conditions, visibility, skipped and
// not-sure answers, validation, summary text and tool result.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, Request as RequestContract } from "@earendil-works/pi-roam/v1";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { type GrillAnswer, type GrillInput, GrillRequest } from "../contract.ts";
import {
	buildGrillResult,
	GRILL_USAGE,
	grillSummaryText,
	toGrillInput,
	validateGrillAnswer,
	visibleQuestions,
} from "../grill.ts";
import { GRILL_TOOL } from "../names.ts";
import { lastToolResult, resultValue, said, startWorld, type World } from "./support.ts";

let w: World | undefined;
afterEach(async () => {
	await w?.close();
	w = undefined;
});

const INPUT: GrillInput = {
	title: "Project setup",
	intro: "A few questions",
	questions: [
		{
			id: "deploy",
			title: "Deploy now?",
			body: "",
			choices: [
				{ label: "Yes", description: "Ship it", recommended: true },
				{ label: "No", description: "", recommended: false },
			],
		},
		{
			id: "target",
			title: "Where?",
			body: "",
			choices: [{ label: "Staging", description: "", recommended: false }],
			showIf: { id: "deploy", equals: "Yes" },
		},
		{ id: "notes", title: "Anything else?", body: "", choices: [] },
	],
};

it("validates earlier-only showIf conditions and branching answers", () => {
	assert.deepEqual(toGrillInput({}), { kind: "usage" });
	const parsed = toGrillInput({
		title: "T",
		questions: [
			{ id: "a", title: "A?", choices: [{ label: "Yes", recommended: true }] },
			{ id: "b", title: "B?", showIf: { id: "a", equals: "Yes" } },
		],
	});
	assert.equal(parsed.kind, "ok");
	if (parsed.kind === "ok") assert.equal(parsed.input.questions[0]?.choices[0]?.recommended, true);
	// showIf referencing a later question is refused; duplicate ids too.
	assert.equal(
		toGrillInput({
			title: "T",
			questions: [
				{ id: "a", title: "A?", showIf: { id: "b", equals: "x" } },
				{ id: "b", title: "B?" },
			],
		}).kind,
		"refused",
	);
	assert.equal(
		toGrillInput({
			title: "T",
			questions: [
				{ id: "a", title: "A?" },
				{ id: "a", title: "Again?" },
			],
		}).kind,
		"refused",
	);
	assert.equal(toGrillInput({ title: "T", questions: [{ id: "only", title: "One" }] }).kind, "refused");

	const hidden: GrillAnswer = {
		answers: [
			{ id: "deploy", kind: "choice", values: ["No"], text: "" },
			{ id: "notes", kind: "text", values: [], text: "none" },
		],
	};
	assert.deepEqual(
		visibleQuestions(INPUT, hidden.answers).map((q) => q.id),
		["deploy", "notes"],
	);
	assert.doesNotThrow(() => validateGrillAnswer(INPUT, hidden));
	const shown: GrillAnswer = {
		answers: [
			{ id: "deploy", kind: "choice", values: ["Yes"], text: "" },
			{ id: "target", kind: "unsure", values: [], text: "" },
			{ id: "notes", kind: "skipped", values: [], text: "" },
		],
	};
	assert.deepEqual(
		visibleQuestions(INPUT, shown.answers).map((q) => q.id),
		["deploy", "target", "notes"],
	);
	assert.doesNotThrow(() => validateGrillAnswer(INPUT, shown));
	assert.throws(() =>
		validateGrillAnswer(INPUT, {
			answers: [
				{ id: "deploy", kind: "choice", values: ["Yes"], text: "" },
				{ id: "notes", kind: "text", values: [], text: "x" },
			],
		}),
	);
	assert.equal(
		grillSummaryText(INPUT, shown),
		"Interview: Project setup\n1. Deploy now?: Yes\n2. Where?: Not sure\n3. Anything else?: Skipped (ask later)",
	);
	assert.match(GRILL_USAGE, /2–100 questions/);
});

it("runs the grill tool in a real session and returns the summary", async () => {
	const code =
		`return await tools.${GRILL_TOOL}({ title: "Project setup", intro: "A few questions", questions: [` +
		'{ id: "deploy", title: "Deploy now?", choices: [{ label: "Yes", recommended: true }, { label: "No" }] }, ' +
		'{ id: "target", title: "Where?", choices: [{ label: "Staging" }], showIf: { id: "deploy", equals: "Yes" } }, ' +
		'{ id: "notes", title: "Anything else?" } ] });';
	w = await startWorld([callAnswer("codemode", { code }), "Thanks."]);
	await w.send("Interview me.");
	const request = await w.card();
	const view = await w.read(request);
	assert.equal(view.type, GrillRequest.name);
	const answer: GrillAnswer = {
		answers: [
			{ id: "deploy", kind: "choice", values: ["Yes"], text: "" },
			{ id: "target", kind: "choice", values: ["Staging"], text: "" },
			{ id: "notes", kind: "skipped", values: [], text: "" },
		],
	};
	await (await w.t.client(w.own, context)).root(async (ctx) => {
		const answerIt = (await ctx.get(RequestContract, { request })).answer;
		assert.ok(answerIt !== undefined);
		await answerIt({ answer }, ctx);
	}, context);
	const done = await w.finalDone((now) => said(now, "Thanks."));
	const value = resultValue(lastToolResult(done)) as { status: string; text: string };
	assert.equal(value.status, "resolved");
	assert.match(value.text, /1\. Deploy now\?: Yes/);
	assert.match(value.text, /3\. Anything else\?: Skipped \(ask later\)/);
});

it("supports rounds, recommendations, coverage, typed answers, confirmation and kept branches", async () => {
	const parsed = toGrillInput({
		title: "Plan",
		rounds: "auto",
		questions: [
			{
				id: "scope",
				title: "Existing or new?",
				section: "Basics",
				choices: [{ label: "New" }, { label: "Existing" }],
				recommendation: { value: "Existing", why: "Repo already exists" },
				coverage: ["Scope"],
			},
			{
				id: "instances",
				title: "How many?",
				kind: "number",
				min: 1,
				max: 10,
				unit: "instances",
				showIf: { id: "scope", equals: "Existing" },
				recommendation: { value: "3", why: "One spare" },
				coverage: ["Technical"],
				critical: true,
			},
			{
				id: "fallback",
				title: "Fallback?",
				choices: [{ label: "Flag" }, { label: "Redeploy" }],
				showIf: {
					any: [
						{ id: "scope", equals: "New" },
						{ id: "scope", equals: "Existing" },
					],
				},
			},
			{ id: "rollback", title: "Rollback plan?", section: "Launch", coverage: ["Rollback"], critical: true },
		],
	});
	assert.equal(parsed.kind, "ok");
	if (parsed.kind !== "ok") return;
	const input = parsed.input;
	const answer: GrillAnswer = {
		aligned: true,
		answers: [
			{ id: "scope", kind: "choice", values: ["Existing"], text: "" },
			{ id: "instances", kind: "number", values: [], text: "3" },
			{ id: "fallback", kind: "choice", values: ["Flag"], text: "" },
			{ id: "rollback", kind: "skipped", values: [], text: "" },
		],
	};
	assert.doesNotThrow(() => validateGrillAnswer(input, answer));
	const result = buildGrillResult(input, answer);
	assert.equal(result.roundCount, 2);
	assert.equal(result.aligned, true);
	assert.equal(result.decisions.find((one) => one.id === "scope")?.overridden, false);
	assert.equal(
		result.openItems.some((one) => one.id === "rollback"),
		true,
	);
	assert.equal(result.coverage.find((one) => one.area === "Technical")?.status, "done");
	const rollback = result.coverage.find((one) => one.area === "Rollback");
	assert.equal(rollback?.status, "open");
	assert.equal(rollback?.critical, true);
	assert.match(result.text, /Coverage: Scope done, Technical done, Rollback open \(critical\)/);
	assert.match(result.text, /Review: these answers look right/);

	// A hidden branch's answer is kept, not required, and excluded from the main summary lines.
	const kept = buildGrillResult(input, {
		answers: [
			{ id: "scope", kind: "choice", values: ["New"], text: "" },
			{ id: "instances", kind: "number", values: [], text: "3", kept: true },
			{ id: "fallback", kind: "choice", values: ["Flag"], text: "" },
			{ id: "rollback", kind: "skipped", values: [], text: "" },
		],
	});
	assert.equal(
		kept.hiddenKept.some((one) => one.id === "instances"),
		true,
	);
	assert.match(kept.text, /Kept from hidden branches:/);
	assert.doesNotMatch(kept.text, /2\. How many\?: 3/);
});
