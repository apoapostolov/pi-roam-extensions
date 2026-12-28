// The visual pointing tool's pure rules and a real session flow: image validation, coordinate normalization,
// point/box/lasso/polygon answer validation, crops and the returned summary.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, Request as RequestContract } from "@earendil-works/pi-roam/v1";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { type PointAnswer, type PointInput, PointRequest } from "../contract.ts";
import { POINT_TOOL } from "../names.ts";
import {
	buildPointResult,
	markBounds,
	normalizePoint,
	POINT_MARK_COLORS,
	POINT_USAGE,
	pointImageSupported,
	pointMarkColor,
	pointPixels,
	pointSummaryText,
	toPointInput,
	validatePointAnswer,
} from "../point.ts";
import { lastToolResult, resultValue, said, startWorld, type World } from "./support.ts";

let w: World | undefined;
afterEach(async () => {
	await w?.close();
	w = undefined;
});

it("parses image pointing inputs, normalizes coordinates and validates marks and crops", () => {
	assert.deepEqual(toPointInput({}), { kind: "usage" });
	assert.equal(toPointInput({ image: { path: "/tmp/a.gif" } }).kind, "refused");
	assert.equal(pointImageSupported("/tmp/a.PNG?v=1"), true);
	assert.equal(pointImageSupported("/tmp/a.pdf"), false);
	const parsed = toPointInput({
		image: { path: "/tmp/shot.png" },
		mode: "box",
		multiple: true,
		maxMarks: 3,
		crop: true,
		question: " Where is the button? ",
	});
	assert.equal(parsed.kind, "ok");
	if (parsed.kind !== "ok") return;
	const input: PointInput = parsed.input;
	assert.equal(input.image.label, "shot.png");
	assert.equal(input.maxMarks, 3);
	assert.equal(input.question, "Where is the button?");
	assert.deepEqual(normalizePoint(-0.2, 1.4), { x: 0, y: 1 });
	assert.deepEqual(pointPixels({ x: 0.5, y: 0.25 }, 800, 400), { x: 400, y: 100 });

	const answer: PointAnswer = {
		marks: [
			{ kind: "box", points: [], box: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 }, comment: " Header " },
			{ kind: "box", points: [], box: { x: 0.5, y: 0.5, width: 0.2, height: 0.2 }, comment: "" },
		],
		crops: [
			{ mark: 0, path: "uploads/crop1.png", width: 240, height: 160 },
			{ mark: 1, path: "uploads/crop2.png", width: 160, height: 80 },
		],
		naturalWidth: 800,
		naturalHeight: 400,
	};
	assert.doesNotThrow(() => validatePointAnswer(input, answer));
	assert.throws(() => validatePointAnswer(input, { ...answer, crops: [answer.crops[0]!] }));
	assert.throws(() =>
		validatePointAnswer(input, {
			...answer,
			marks: [
				{ kind: "box", points: [], box: { x: 0.9, y: 0.2, width: 0.3, height: 0.4 }, comment: "" },
				answer.marks[1]!,
			],
		}),
	);
	const bounds = markBounds(answer.marks[0]!);
	assert.deepEqual(bounds, { x: 0.1, y: 0.2, width: 0.3, height: 0.4 });
	const result = buildPointResult(input, answer);
	assert.match(result.text, /Pointing: Point at the image/);
	assert.match(result.text, /Dimensions: 800 × 400/);
	assert.match(result.text, /1\. box \(0\.1, 0\.2, 0\.3, 0\.4\) — Header/);
	assert.match(result.text, /Crop 1: uploads\/crop1\.png \(240 × 160\)/);
	assert.equal(pointSummaryText(input, answer), result.text);

	const pointInput = toPointInput({ image: { path: "/tmp/a.jpg" }, mode: "point" });
	assert.equal(pointInput.kind, "ok");
	if (pointInput.kind !== "ok") return;
	assert.equal(pointInput.input.multiple, false);
	assert.equal(pointInput.input.maxMarks, 1);
	assert.doesNotThrow(() =>
		validatePointAnswer(pointInput.input, {
			marks: [{ kind: "point", points: [{ x: 0.5, y: 0.5 }], comment: "" }],
			crops: [],
		}),
	);
	assert.throws(() => validatePointAnswer(pointInput.input, { marks: [], crops: [] }));

	const lasso = toPointInput({ image: { path: "/tmp/a.svg" }, mode: "lasso", multiple: true });
	assert.equal(lasso.kind, "ok");
	if (lasso.kind !== "ok") return;
	assert.doesNotThrow(() =>
		validatePointAnswer(lasso.input, {
			marks: [
				{
					kind: "lasso",
					points: [
						{ x: 0.1, y: 0.1 },
						{ x: 0.4, y: 0.1 },
						{ x: 0.2, y: 0.4 },
					],
					comment: "",
				},
			],
			crops: [],
		}),
	);
	assert.match(POINT_USAGE, /lasso/);
	assert.equal(POINT_MARK_COLORS.length, 16);
	assert.equal(new Set(POINT_MARK_COLORS).size, 16);
	assert.equal(pointMarkColor(0), POINT_MARK_COLORS[0]);
	assert.equal(pointMarkColor(16), POINT_MARK_COLORS[0]);
	assert.equal(pointMarkColor(15), POINT_MARK_COLORS[15]);
});

it("runs the point tool in a real session and returns normalized coordinates", async () => {
	const code =
		`return await tools.${POINT_TOOL}({ image: { path: "/tmp/shot.png", label: "Screenshot" }, ` +
		'mode: "point", question: "Where should I click?" });';
	w = await startWorld([callAnswer("codemode", { code }), "Noted."]);
	await w.send("Point at it.");
	const request = await w.card();
	const view = await w.read(request);
	assert.equal(view.type, PointRequest.name);
	const answer: PointAnswer = {
		marks: [{ kind: "point", points: [{ x: 0.25, y: 0.75 }], comment: "Here" }],
		crops: [],
		naturalWidth: 1200,
		naturalHeight: 800,
	};
	await (await w.t.client(w.own, context)).root(async (ctx) => {
		const answerIt = (await ctx.get(RequestContract, { request })).answer;
		assert.ok(answerIt !== undefined);
		await answerIt({ answer }, ctx);
	}, context);
	const done = await w.finalDone((now) => said(now, "Noted."));
	const value = resultValue(lastToolResult(done)) as { status: string; text: string };
	assert.equal(value.status, "resolved");
	assert.match(value.text, /Image: Screenshot \(\/tmp\/shot\.png\)/);
	assert.match(value.text, /Dimensions: 1200 × 800/);
	assert.match(value.text, /1\. point \(0\.25, 0\.75\) — Here/);
});
