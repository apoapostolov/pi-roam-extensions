import assert from "node:assert/strict";
import { test } from "node:test";
import { unknownTools, unknownToolsMessage } from "../tool-allowlist.ts";

const namespace = (name: string) => ({ name, description: name });
const thingsNamespace = namespace("pi__things__workspace");
const agent = {
	callable: [
		{ name: "read" },
		{ name: "bash", callers: ["model"] },
		{ name: "codemode", callers: ["model"] },
		{ name: "handoff", callers: ["model"], namespace: namespace("pi__context_tools") },
		{ name: "pi__things__workspace__things", callers: ["tools"], namespace: thingsNamespace },
		{ name: "pi__subagents__tools__send", callers: ["tools"] },
		{ name: "pi__subagents__tools__spawn", callers: ["tools"], scope: "main" },
		{ name: "pi.codemode.models.classify", callers: ["tools"] },
	],
	tools: [
		// Direct tools the model can call that are not in callable (model-only callers).
		{ name: "web_fetch", callers: ["model"] },
		{ name: "pi__subagents__tools__spawn", callers: ["tools"], scope: "main" },
	],
	extensions: [
		{
			name: "codemode",
			tools: [
				{ name: "codemode", callers: ["model"] },
				{ name: "pi__things__workspace__things", callers: ["tools"], namespace: thingsNamespace },
				{ name: "handoff", callers: ["model"], namespace: namespace("pi__context_tools") },
			],
		},
		{ name: "mcp", tools: [], namespaces: [namespace("mcp__pending")] },
	],
};

test("valid direct tools, whole namespaces, codemode, kept subagent tools and pending namespaces pass", () => {
	assert.deepEqual(
		unknownTools(
			[
				"read",
				"bash",
				"web_fetch",
				"codemode",
				"pi__things__workspace",
				"pi__context_tools",
				"pi__subagents__tools__send",
				"pi__subagents__tools__answer",
				"pi__subagents__tools__list",
				"mcp__pending",
			],
			agent,
		),
		[],
	);
	assert.deepEqual(unknownTools([], agent), []);
	assert.deepEqual(unknownTools(undefined, agent), []);
});

test("unknown, member-name-only, main-only and internal names are reported", () => {
	assert.deepEqual(
		unknownTools(
			[
				"edit",
				"pi__things__workspace__things",
				"pi__subagents__tools__spawn",
				"pi.codemode.models.classify",
				"read",
			],
			agent,
		),
		["edit", "pi__things__workspace__things", "pi__subagents__tools__spawn", "pi.codemode.models.classify"],
	);
});

test("agents without a callable tool list are not validated; an empty real session reports every name", () => {
	assert.equal(unknownTools(["read"], undefined), undefined);
	assert.equal(unknownTools(["read"], {}), undefined);
	assert.equal(unknownTools(["read"], { callable: [{ name: "read" }] }), undefined);
	assert.deepEqual(unknownTools(["read"], { callable: [], extensions: [] }), ["read"]);
});

test("the refusal names the profile, the unavailable tools and how to fix them", () => {
	const message = unknownToolsMessage("qa", ["edit", "pi__things__workspace__things"]);
	assert.match(message, /Profile "qa"/);
	assert.match(message, /"edit", "pi__things__workspace__things"/);
	assert.match(message, /api\(\)/);
	assert.match(message, /__update/);
});
