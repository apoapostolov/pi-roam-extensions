// The Hemmingway client: the one request the preservation pass sends (hemmingway-1, thinking off, temperature 1.0, the
// fixed system prompt, a capped answer), the cost worked out from the usage, and what an error answers.

import assert from "node:assert/strict";
import { it } from "node:test";
import {
	estimateCost,
	HEMMINGWAY_MODEL,
	HEMMINGWAY_MODELS_URL,
	HEMMINGWAY_SYSTEM,
	HEMMINGWAY_URL,
	listModels,
	outputCap,
	rewrite,
	rewriteBody,
	usageOf,
} from "../hemmingway.ts";

it("caps the answer at a small floor, 1.6 tokens a word, never past 8192", () => {
	assert.equal(outputCap("one two three"), 256, "a short text takes the floor");
	assert.equal(outputCap("word ".repeat(400)), 640, "400 words take 640 tokens");
	assert.equal(outputCap("word ".repeat(20_000)), 8192, "a long text stops at the ceiling");
	assert.equal(outputCap("word ".repeat(400), true), 1600, "thinking takes four tokens a word");
});

it("sends the preservation pass's one request", () => {
	const body = rewriteBody("The loader is fast.");
	assert.equal(body.model, HEMMINGWAY_MODEL);
	assert.equal(body.temperature, 1.0);
	assert.equal(body.enable_thinking, false);
	assert.equal(body.max_tokens, 256);
	assert.deepEqual(body.messages, [
		{ role: "system", content: HEMMINGWAY_SYSTEM },
		{ role: "user", content: "The loader is fast." },
	]);
});

it("works the cost out from the tokens, cached input at its own rate", () => {
	assert.equal(estimateCost({ promptTokens: 0, cachedTokens: 0, completionTokens: 0 }), 0);
	const cost = estimateCost({ promptTokens: 1_000_000, cachedTokens: 0, completionTokens: 0 });
	assert.ok(Math.abs(cost - 0.72) < 1e-9);
	const cached = estimateCost({ promptTokens: 1_000_000, cachedTokens: 1_000_000, completionTokens: 0 });
	assert.ok(Math.abs(cached - 0.072) < 1e-9);
	const both = estimateCost({ promptTokens: 2_000_000, cachedTokens: 1_000_000, completionTokens: 1_000_000 });
	assert.ok(Math.abs(both - (0.72 + 0.072 + 2.7)) < 1e-9);
	assert.deepEqual(
		usageOf({ usage: { prompt_tokens: 12, completion_tokens: 5, prompt_tokens_details: { cached_tokens: 3 } } }),
		{
			promptTokens: 12,
			cachedTokens: 3,
			completionTokens: 5,
		},
	);
	assert.deepEqual(usageOf(null), { promptTokens: 0, cachedTokens: 0, completionTokens: 0 });
});

it("answers the rewritten text with the model and the cost", async () => {
	const seen: { url?: string; init?: RequestInit } = {};
	const stand: typeof fetch = async (input, init) => {
		seen.url = String(input);
		seen.init = init;
		return new Response(
			JSON.stringify({
				model: "hemmingway-1",
				choices: [{ message: { content: "The loader is quick." } }],
				usage: { prompt_tokens: 30, completion_tokens: 8, prompt_tokens_details: { cached_tokens: 10 } },
			}),
			{ status: 200 },
		);
	};
	const outcome = await rewrite({ text: "The loader is fast.", key: " sk-test-12345678 ", fetchImpl: stand });
	assert.equal(outcome.ok, true);
	assert.equal(seen.url, HEMMINGWAY_URL);
	assert.equal(
		new Headers(seen.init?.headers).get("authorization"),
		"Bearer sk-test-12345678",
		"the key is trimmed and sent as a bearer",
	);
	const body = JSON.parse(String(seen.init?.body)) as { messages: { content: string }[] };
	assert.equal(body.messages[1]?.content, "The loader is fast.");
	if (outcome.ok) {
		assert.equal(outcome.text, "The loader is quick.");
		assert.equal(outcome.model, "hemmingway-1");
		assert.deepEqual(outcome.usage, { promptTokens: 30, cachedTokens: 10, completionTokens: 8 });
		assert.ok(Math.abs(outcome.costUsd - (20 * 0.72 + 10 * 0.072 + 8 * 2.7) / 1e6) < 1e-12);
	}
});

it("answers why a rewrite did not run: no key, empty text, an HTTP error, a network error, no content", async () => {
	const never: typeof fetch = async () => {
		throw new Error("the network must not be asked");
	};
	assert.deepEqual(await rewrite({ text: "hi", key: "  ", fetchImpl: never }), {
		ok: false,
		error: "No Hemmingway API key is set.",
	});
	assert.deepEqual(await rewrite({ text: "  ", key: "sk-1", fetchImpl: never }), {
		ok: false,
		error: "Nothing to rewrite: the text is empty.",
	});
	const denied: typeof fetch = async () =>
		new Response(JSON.stringify({ error: { message: "invalid api key" } }), { status: 401 });
	const refused = await rewrite({ text: "hi", key: "sk-1", fetchImpl: denied });
	assert.equal(refused.ok, false);
	if (!refused.ok) assert.match(refused.error, /HTTP 401: invalid api key/);
	const offline: typeof fetch = async () => {
		throw new Error("getaddrinfo ENOTFOUND hemmingway.io");
	};
	const unreachable = await rewrite({ text: "hi", key: "sk-1", fetchImpl: offline });
	assert.equal(unreachable.ok, false);
	if (!unreachable.ok) assert.match(unreachable.error, /could not be reached: getaddrinfo/);
	const hollow: typeof fetch = async () => new Response(JSON.stringify({ choices: [] }), { status: 200 });
	const empty = await rewrite({ text: "hi", key: "sk-1", fetchImpl: hollow });
	assert.equal(empty.ok, false);
	if (!empty.ok) assert.match(empty.error, /no text/);
});

it("sends the chosen model and thinking level: off is enable_thinking false, any other level a reasoning_effort", () => {
	const off = rewriteBody("The loader is fast.", "hemmingway-1.5", "off");
	assert.equal(off.model, "hemmingway-1.5");
	assert.equal(off.enable_thinking, false);
	assert.equal(off.reasoning_effort, undefined);
	assert.equal(off.max_tokens, 256);

	const thinking = rewriteBody("The loader is fast.", "hemmingway-1.5", "xhigh");
	assert.equal(thinking.model, "hemmingway-1.5");
	assert.equal(thinking.reasoning_effort, "xhigh");
	assert.equal(thinking.enable_thinking, undefined, "thinking on is reasoning_effort, not enable_thinking");
	assert.equal(thinking.max_tokens, 768, "thinking takes four tokens a word, never fewer than 768");

	assert.equal(rewriteBody("x", "  ", "off").model, HEMMINGWAY_MODEL, "a blank model falls back to the pass's own");
	for (const level of ["low", "medium", "xhigh"] as const) {
		assert.equal(rewriteBody("x", "hemmingway-1", level).reasoning_effort, level);
	}
});

it("lists the account's models from GET /v1/models, in the order the API gives them, with the key", async () => {
	const seen: { url?: string; authorization?: string | null } = {};
	const stand: typeof fetch = async (input, init) => {
		seen.url = String(input);
		seen.authorization = new Headers(init?.headers).get("authorization");
		return new Response(
			JSON.stringify({
				object: "list",
				data: [
					{ id: "hemmingway-1.5" },
					{ id: "hemmingway-1" },
					{ id: "hemmingway-27b" },
					{ id: "Hemmingway-Script" },
					{ id: "hemmingway-1" },
					{ id: "" },
				],
			}),
			{ status: 200 },
		);
	};
	const listed = await listModels({ key: " sk-test-1 ", fetchImpl: stand });
	assert.equal(listed.ok, true);
	assert.equal(seen.url, HEMMINGWAY_MODELS_URL);
	assert.equal(seen.authorization, "Bearer sk-test-1");
	if (listed.ok)
		assert.deepEqual(listed.models, ["hemmingway-1.5", "hemmingway-1", "hemmingway-27b", "Hemmingway-Script"]);

	const denied = await listModels({
		key: "sk-1",
		fetchImpl: async () => new Response(JSON.stringify({ error: { message: "invalid api key" } }), { status: 401 }),
	});
	assert.equal(denied.ok, false);
	if (!denied.ok) assert.match(denied.error, /HTTP 401: invalid api key/);
	const offline = await listModels({
		key: "sk-1",
		fetchImpl: async () => {
			throw new Error("offline");
		},
	});
	assert.equal(offline.ok, false);
	if (!offline.ok) assert.match(offline.error, /could not be reached: offline/);
	const noKey = await listModels({ key: "  " });
	assert.equal(noKey.ok, false);
});
