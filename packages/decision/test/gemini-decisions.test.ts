import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import type { Question } from "../contract.ts";
import {
	buildGeminiDecisionsRequest,
	geminiDecisionsAdapter,
	readGeminiDecisionsResponse,
} from "../protocols/gemini-decisions.ts";
import { GEMINI_MODELS } from "../protocols/models.ts";
import { AdapterError } from "../protocols/types.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});

const CONNECTION = {
	preset: "gemini",
	protocol: "gemini-decisions",
	baseUrl: "https://generativelanguage.googleapis.com/v1beta",
	accountId: "",
};

const QUESTIONS: Record<string, Question> = {
	damaged: { type: "bool", instructions: "Did it arrive damaged?", criteria: { true: "Broken.", false: "Fine." } },
	team: { type: "choice", instructions: "Which team?", criteria: { billing: "Payments.", tech: "Product." } },
	severity: { type: "score", instructions: "How severe?", criteria: ["Low", "High"] },
};

it("builds a Gemini Decisions request: noul with true/false descriptions, content blocks for media", () => {
	const request = buildGeminiDecisionsRequest(CONNECTION, "gem-key", "gemini-decision-2", {
		state: { message: "Mug arrived cracked" },
		questions: QUESTIONS,
		images: [{ type: "image", data: "aGVsbG8=", mimeType: "image/png" }],
		media: [{ type: "document", data: "cGRm", mimeType: "application/pdf", resolution: "low" }],
	});
	assert.equal(request.url, "https://generativelanguage.googleapis.com/v1beta/decisions");
	assert.equal(request.headers["x-goog-api-key"], "gem-key");
	const wire = request.body.questions as Record<string, Record<string, unknown>>;
	assert.deepEqual(wire.damaged?.criteria, { true_description: "Broken.", false_description: "Fine." });
	const input = request.body.input as { type: string; text?: string; mime_type?: string; resolution?: string }[];
	assert.equal(input[0]?.type, "text");
	assert.equal(input[1]?.type, "image");
	assert.equal(input[1]?.mime_type, "image/png");
	const documentBlock = input.find((part) => part.type === "document");
	assert.equal(documentBlock?.mime_type, "application/pdf");
	assert.equal(documentBlock?.resolution, "low");
});

it("validates Gemini's question id and option limits before sending", () => {
	assert.throws(
		() =>
			buildGeminiDecisionsRequest(CONNECTION, "k", "gemini-decision-2", {
				state: "x",
				questions: { "bad key!": QUESTIONS.damaged! },
			}),
		(error: unknown) => error instanceof AdapterError && error.kind === "invalid-request",
	);
	assert.throws(
		() =>
			buildGeminiDecisionsRequest(CONNECTION, "k", "gemini-decision-2", {
				state: "x",
				questions: { only: { type: "choice", instructions: "Pick", criteria: { one: "Only one." } } },
			}),
		(error: unknown) => error instanceof AdapterError && error.kind === "invalid-request",
	);
});

it("reads Gemini's answers and total token usage", () => {
	const product = readGeminiDecisionsResponse(
		{
			answers: {
				damaged: { type: "noul", noul: 0.97, confidence: 0.97 },
				team: { type: "choice", choice: "billing", probabilities: { billing: 0.8, tech: 0.2 }, confidence: 0.8 },
				severity: { type: "score", score: 0.6, confidence: 0.6 },
			},
			usage: { total_input_tokens: 324, total_output_tokens: 0, total_tokens: 324 },
		},
		QUESTIONS,
		"gemini-decision-2",
	);
	assert.equal(product.answers.damaged?.type, "bool");
	assert.equal(product.answers.damaged?.type === "bool" ? product.answers.damaged.probability : 0, 0.97);
	assert.equal(product.usage?.inputTokens, 324);
	assert.equal(product.usage?.outputTokens, 0);
});

it("lists Gemini Decision models from the Models API and keeps only the decision models", async () => {
	globalThis.fetch = (async () =>
		new Response(
			JSON.stringify({
				models: [
					{ name: "models/gemini-decision-2", displayName: "Gemini Decision 2" },
					{ name: "models/gemini-2.5-pro", displayName: "Gemini Pro" },
				],
			}),
			{ status: 200, headers: { "content-type": "application/json" } },
		)) as typeof fetch;
	const models = await geminiDecisionsAdapter.catalog!(CONNECTION, "gem-key", { timeoutMs: 5000 });
	assert.deepEqual(
		models.map((model) => model.id),
		["gemini-decision-2"],
	);
	assert.equal(models[0]?.source, "discovered");
	// No decision model in the list: the bundled Gemini Decision models stay the catalog.
	globalThis.fetch = (async () =>
		new Response(JSON.stringify({ models: [{ name: "models/gemini-2.5-pro" }] }), {
			status: 200,
			headers: { "content-type": "application/json" },
		})) as typeof fetch;
	const fallback = await geminiDecisionsAdapter.catalog!(CONNECTION, "gem-key", { timeoutMs: 5000 });
	assert.deepEqual(
		fallback.map((model) => model.id),
		GEMINI_MODELS.map((model) => model.id),
	);
});
