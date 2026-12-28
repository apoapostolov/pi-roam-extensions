import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import type { Question } from "../contract.ts";
import { buildOpenRouterRequest, openRouterAdapter, readOpenRouterResponse } from "../protocols/openrouter.ts";
import { AdapterError } from "../protocols/types.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});

const CONNECTION = {
	preset: "openrouter",
	protocol: "openrouter",
	baseUrl: "https://openrouter.ai/api/v1",
	accountId: "",
};

it("builds an OpenRouter Decisions request with noul, bearer auth and image parts in the state", () => {
	const questions: Record<string, Question> = {
		urgent: { type: "bool", instructions: "Urgent?", criteria: { true: "Yes.", false: "No." } },
	};
	const request = buildOpenRouterRequest(CONNECTION, "or-key", "typesafe/jev-1.16", {
		state: { message: "Help" },
		questions,
		images: [{ type: "image", data: "aGVsbG8=", mimeType: "image/png" }],
	});
	assert.equal(request.url, "https://openrouter.ai/api/v1/decisions");
	assert.equal(request.headers.authorization, "Bearer or-key");
	const state = request.body.state as unknown[];
	assert.equal(state.length, 2);
	assert.equal((state[0] as { type: string }).type, "image_url");
	assert.match(String((state[0] as { image_url?: { url?: string } }).image_url?.url), /^data:image\/png;base64,/);
	const wire = request.body.questions as Record<string, Record<string, unknown>>;
	assert.equal(wire.urgent?.type, "noul");
});

it("reads OpenRouter answers, reported cost and the resolved model", () => {
	const questions: Record<string, Question> = {
		team: { type: "choice", instructions: "Team?", criteria: { billing: "Pay", tech: "Product" } },
	};
	const product = readOpenRouterResponse(
		{
			id: "gen-dec-1",
			model: "typesafe/jev-1.16",
			answers: {
				team: { type: "choice", choice: "billing", probabilities: { billing: 0.9, tech: 0.1 }, confidence: 0.9 },
			},
			usage: { input_tokens: 100, output_tokens: 0, cost: 0.000021 },
		},
		questions,
		"typesafe/jev-1.16",
	);
	assert.equal(product.responseId, "gen-dec-1");
	assert.equal(product.usage?.inputTokens, 100);
	assert.equal(product.usage?.costUsd, 0.000021);
	assert.equal(product.model, "typesafe/jev-1.16");
});

it("fails a refusal answer as refused", () => {
	assert.throws(
		() =>
			readOpenRouterResponse(
				{ answers: { secret: { type: "refusal" } } },
				{ secret: { type: "bool", instructions: "Secret?", criteria: { true: "Yes.", false: "No." } } },
				"typesafe/jev-1.16",
			),
		(error: unknown) => error instanceof AdapterError && error.kind === "refused",
	);
});

it("lists OpenRouter's decision models from output_modalities=decisions with modalities, context and pricing", async () => {
	let askedUrl = "";
	globalThis.fetch = (async (input: string | URL | Request) => {
		askedUrl = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
		return new Response(
			JSON.stringify({
				data: [
					{
						id: "google/gemini-decision-2",
						name: "Google: Gemini Decision 2",
						architecture: { input_modalities: ["text", "image", "audio", "video", "file"] },
						context_length: 262144,
						pricing: { prompt: "0.0000001" },
					},
					{
						id: "langchain/raven-1:free",
						name: "LangChain: raven-1 (free)",
						architecture: { input_modalities: ["text"] },
						context_length: 5000000,
						pricing: { prompt: "0" },
					},
				],
			}),
			{ status: 200, headers: { "content-type": "application/json" } },
		);
	}) as typeof fetch;
	const models = await openRouterAdapter.catalog!(CONNECTION, "or-key", { timeoutMs: 5000 });
	assert.equal(askedUrl, "https://openrouter.ai/api/v1/models?output_modalities=decisions");
	assert.deepEqual(
		models.map((model) => model.id),
		["google/gemini-decision-2", "langchain/raven-1:free"],
	);
	const gemini = models[0];
	assert.deepEqual(gemini?.input, ["text", "image", "audio", "video", "pdf"]);
	assert.equal(gemini?.contextWindow, 262144);
	assert.ok(gemini !== undefined && Math.abs(gemini.pricePerMTok - 0.1) < 1e-9);
	const free = models[1];
	assert.equal(free?.free, true);
	assert.equal(free?.source, "discovered");
});
