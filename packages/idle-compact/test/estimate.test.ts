// Context token estimates: the newest successful assistant's usage plus what followed; system prompt tokens for the
// compaction head.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { AssistantMessage, ContextView, Message, Usage } from "@earendil-works/pi-roam/v1/worker";
import {
	contextSizeOfView,
	contextTokensOf,
	estimateContextTokens,
	estimateMessageTokens,
	leadingSystemTokens,
} from "../estimate.ts";

function user(text: string, timestamp = 0): Message {
	return { role: "user", content: [{ type: "text", text }], timestamp };
}

function assistant(tokens: number, stopReason: AssistantMessage["stopReason"] = "stop", timestamp = 1): Message {
	const usage: Usage = {
		input: tokens,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
		totalTokens: tokens,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	};
	return {
		role: "assistant",
		content: [{ type: "text", text: "answer" }],
		api: "faux",
		provider: "faux",
		model: "faux-1",
		usage,
		stopReason,
		timestamp,
	};
}

it("estimates message tokens from text, thinking, tool calls and images", () => {
	assert.equal(estimateMessageTokens(user("x".repeat(35))), 10);
	const system = { role: "system", content: "", timestamp: 0 } as Message;
	assert.equal(estimateMessageTokens(system), Math.ceil(JSON.stringify(system).length / 3.5));
});

it("uses the newest successful assistant usage plus trailing messages", () => {
	const messages: Message[] = [user("hello"), assistant(1000), user("x".repeat(35))];
	assert.equal(estimateContextTokens(messages), 1010);
	assert.equal(contextTokensOf((assistant(42) as AssistantMessage).usage), 42);
});

it("ignores an errored assistant usage and falls back to estimating every message", () => {
	const messages: Message[] = [assistant(1000, "error", 1), user("x".repeat(35), 2)];
	const expected = estimateMessageTokens(messages[0]!) + estimateMessageTokens(messages[1]!);
	assert.equal(estimateContextTokens(messages), expected);
});

it("ignores a kept assistant usage that predates the compaction head marker", () => {
	const keptAnswer = assistant(20_000, "stop", 1);
	const summary = user(`summary ${"s".repeat(70)}`, 10);
	const view = {
		head: { id: 10 },
		entries: [{ id: 1 }, { id: 10 }],
		contributions: [[keptAnswer], [summary]],
		messages: [summary, keptAnswer],
	} as unknown as ContextView;
	assert.equal(contextSizeOfView(view), estimateMessageTokens(summary) + estimateMessageTokens(keptAnswer));
	const newer = {
		...view,
		entries: [{ id: 1 }, { id: 10 }, { id: 11 }],
		contributions: [[keptAnswer], [summary], [assistant(500, "stop", 20)]],
		messages: [...view.messages, assistant(500, "stop", 20)],
	} as unknown as ContextView;
	assert.equal(contextSizeOfView(newer), 500);
});

it("counts only the leading system messages as the compaction head", () => {
	const messages: Message[] = [
		{ role: "system", content: "a".repeat(35), timestamp: 0 } as Message,
		{ role: "system", content: "b".repeat(70), timestamp: 0 } as Message,
		user("hello"),
		{ role: "system", content: "c".repeat(350), timestamp: 5 } as Message,
	];
	assert.equal(
		leadingSystemTokens(messages),
		estimateMessageTokens(messages[0]!) + estimateMessageTokens(messages[1]!),
	);
});
