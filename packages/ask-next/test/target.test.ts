// The target tool's pure rules and a real session flow: asking for machine/folder/branch/session and returning the
// chosen target text without sending any handoff message.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { type TargetInput, TargetRequest } from "../contract.ts";
import { TARGET_TOOL } from "../names.ts";
import { TARGET_USAGE, type TargetChoice, targetAnswerText, targetComplete, toTargetInput } from "../target.ts";
import { lastToolResult, resultValue, said, startWorld, type World } from "./support.ts";

let w: World | undefined;
afterEach(async () => {
	await w?.close();
	w = undefined;
});

const INPUT: TargetInput = { title: "Deploy", body: "Where?", parts: ["machine", "folder", "branch"], branches: [] };

it("parses target parts, formats the chosen target and checks completeness", () => {
	assert.deepEqual(toTargetInput({}), { kind: "usage" });
	const parsed = toTargetInput({
		title: " Deploy ",
		parts: ["folder", "machine", "folder"],
		branches: ["main", " main ", "dev"],
	});
	assert.deepEqual(parsed, {
		kind: "ok",
		input: { title: "Deploy", body: "", parts: ["folder", "machine"], branches: ["main", "dev"] },
	});
	assert.equal(toTargetInput({ parts: ["nope"] }).kind, "refused");
	const choice: TargetChoice = {
		machine: { id: "m1", name: "Mac mini" },
		folder: "/Users/me/app",
		branch: "main",
	};
	assert.equal(targetComplete(INPUT, choice), true);
	assert.equal(targetComplete(INPUT, { ...choice, branch: " " }), false);
	const withSession: TargetInput = { ...INPUT, parts: ["machine", "folder", "branch", "session"] };
	assert.equal(targetComplete(withSession, { session: { id: "s1", name: "Fix login" } }), true);
	assert.equal(
		targetAnswerText(withSession, {
			machine: { id: "m1", name: "Mac mini" },
			folder: "/Users/me/app",
			branch: "main",
			session: { id: "s1", name: "Fix login" },
		}),
		"Target: Deploy\nsession: Fix login (s1)",
	);
	assert.equal(
		targetAnswerText(INPUT, choice),
		"Target: Deploy\nmachine: Mac mini (m1)\nfolder: /Users/me/app\nbranch: main",
	);
	assert.match(TARGET_USAGE, /No handoff message/);
});

it("asks for a target and returns the selected target text", async () => {
	const code =
		`return await tools.${TARGET_TOOL}({ title: "Deploy", body: "Where?", parts: ["machine", "folder", "branch", "session"], ` +
		'branches: ["main", "dev"] });';
	w = await startWorld([callAnswer("codemode", { code }), "Thanks."]);
	await w.send("Pick a target.");
	const request = await w.card();
	const view = await w.read(request);
	assert.equal(view.type, TargetRequest.name);
	assert.deepEqual(view.input, {
		title: "Deploy",
		body: "Where?",
		parts: ["machine", "folder", "branch", "session"],
		branches: ["main", "dev"],
	});
	const text = "Target: Deploy\nmachine: Mac mini (m1)\nfolder: /Users/me/app\nbranch: main\nsession: Fix login (s1)";
	await w.answer(request, text);
	const done = await w.finalDone((now) => said(now, "Thanks."));
	assert.deepEqual(resultValue(lastToolResult(done)), { status: "resolved", text });
});
