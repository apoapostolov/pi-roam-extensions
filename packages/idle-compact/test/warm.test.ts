// The warm summary request's pure pieces: appended messages, prefix coverage, summary validation and the Anthropic
// cache breakpoint on the old prefix.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { AssistantMessage, Message } from "@earendil-works/pi-roam/v1/worker";
import {
	addCachedPrefixBreakpoint,
	buildWarmMessages,
	coversCompaction,
	isMessagePrefix,
	leadWithSystem,
	summaryFromMessage,
	warmInstruction,
} from "../warm.ts";

function user(text: string, timestamp = 0): Message {
	return { role: "user", content: [{ type: "text", text }], timestamp };
}

function assistant(text: string, stopReason: AssistantMessage["stopReason"] = "stop"): AssistantMessage {
	return {
		role: "assistant",
		content: [{ type: "text", text }],
		api: "faux",
		provider: "faux",
		model: "faux-1",
		usage: {
			input: 0,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 0,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason,
		timestamp: 1,
	};
}

it("appends the final response and the summary instruction after the cached prefix", () => {
	const cached: Message[] = [user("hello")];
	const response = assistant("hi");
	const { messages, appended } = buildWarmMessages(cached, response, "focus on tests", 50);
	assert.equal(appended, 2);
	assert.equal(messages.length, 3);
	assert.equal(messages[0], cached[0]);
	assert.equal(messages[1], response);
	assert.deepEqual(messages[2], {
		role: "user",
		content: [{ type: "text", text: warmInstruction("focus on tests") }],
		timestamp: 50,
	});
	assert.match(JSON.stringify(messages[2]), /Additional focus: focus on tests/);
});

it("checks that the compacted messages are covered by the cached prefix, moving a leading system message first", () => {
	const cached = leadWithSystem([
		user("hi", 1),
		{ role: "system", content: "sys", timestamp: 0 } as Message,
		assistant("ok"),
	]);
	assert.equal((cached[0] as { role: string }).role, "system");
	assert.ok(
		isMessagePrefix(
			cached,
			leadWithSystem([user("hi", 1), { role: "system", content: "sys", timestamp: 0 } as Message]),
		),
	);
	assert.ok(coversCompaction(cached, [user("hi", 1), { role: "system", content: "sys", timestamp: 0 } as Message]));
	assert.ok(!coversCompaction(cached, [user("other", 1)]));
});

it("covers a post-compaction prefix whose baseline system message moved to the front", () => {
	const system = { role: "system", content: "sys", timestamp: 0 } as Message;
	const summary = user("## Summary", 1);
	const kept = assistant("kept");
	const next = user("next", 2);
	// The request has the baseline system prompt first; the compaction source has it after the kept history.
	const cached: Message[] = [system, summary, kept, next];
	const compacted: Message[] = [summary, kept, system, next];
	assert.ok(coversCompaction(cached, compacted));
	assert.ok(coversCompaction(cached, [summary, kept]));
	assert.ok(!coversCompaction(cached, [summary, assistant("different"), system]));
});

it("accepts only a clean text answer as a summary", () => {
	assert.equal(summaryFromMessage(assistant("## Goal\nShip")), "## Goal\nShip");
	assert.equal(summaryFromMessage(assistant("partial", "length")), undefined);
	assert.equal(summaryFromMessage(assistant("   ")), undefined);
	const withTool = {
		...assistant("text"),
		content: [...assistant("text").content, { type: "toolCall" as const, id: "1", name: "bash", arguments: {} }],
	};
	assert.equal(summaryFromMessage(withTool), undefined);
});

it("adds a cache breakpoint to the message that ended the previous request", () => {
	type Block = { type: string; text: string; cache_control?: unknown };
	const payload: { messages: { role: string; content: string | Block[] }[] } = {
		messages: [
			{ role: "user", content: "earlier" },
			{ role: "user", content: [{ type: "text", text: "old last" }] },
			{ role: "assistant", content: [{ type: "text", text: "answer" }] },
			{
				role: "user",
				content: [{ type: "text", text: "summary instruction", cache_control: { type: "ephemeral" } }],
			},
		],
	};
	const marker = { type: "ephemeral" };
	addCachedPrefixBreakpoint(payload);
	const anchor = payload.messages[1]?.content;
	assert.ok(Array.isArray(anchor));
	assert.deepEqual(anchor[0], { type: "text", text: "old last", cache_control: marker });
	const instruction = payload.messages[3]?.content;
	assert.ok(Array.isArray(instruction));
	assert.deepEqual((instruction[0] as Block).cache_control, marker);
});
