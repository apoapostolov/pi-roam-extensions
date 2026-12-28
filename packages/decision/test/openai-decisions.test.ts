import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import type { Question } from "../contract.ts";
import {
	buildOpenAiDecisionsRequest,
	openAiDecisionsAdapter,
	readOpenAiDecisionsResponse,
} from "../protocols/openai-decisions.ts";
import { AdapterError } from "../protocols/types.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});

const CONNECTION = {
	preset: "openai",
	protocol: "openai-decisions",
	baseUrl: "https://api.openai.com/v1",
	accountId: "",
};

const QUESTIONS: Record<string, Question> = {
	urgent: { type: "bool", instructions: "Is it urgent?", criteria: { true: "Needs action now.", false: "Can wait." } },
	team: { type: "choice", instructions: "Which team?", criteria: { billing: "Payments.", tech: "Product." } },
	severity: { type: "score", instructions: "How severe?", criteria: ["Low", "Medium", "High"] },
};

it("builds an OpenAI Decisions request: predicate, choice and score questions as an array, images as input parts", () => {
	const request = buildOpenAiDecisionsRequest(CONNECTION, "oa-key", "gpt-6-luna", {
		state: { message: "Charged twice" },
		questions: QUESTIONS,
		images: [{ type: "image", data: "aGVsbG8=", mimeType: "image/png" }],
	});
	assert.equal(request.url, "https://api.openai.com/v1/decisions");
	assert.equal(request.headers.authorization, "Bearer oa-key");
	const wire = request.body.questions as Record<string, unknown>[];
	assert.deepEqual(
		wire.map((question) => [question.name, question.type]),
		[
			["urgent", "predicate"],
			["team", "choice"],
			["severity", "score"],
		],
	);
	assert.match(String(wire[0]?.instructions), /True means: Needs action now\./);
	assert.match(String(wire[0]?.instructions), /False means: Can wait\./);
	assert.deepEqual(wire[1]?.choices, [
		{ value: "billing", description: "Payments." },
		{ value: "tech", description: "Product." },
	]);
	assert.deepEqual(wire[2]?.levels, [
		{ label: "0", description: "Low" },
		{ label: "1", description: "Medium" },
		{ label: "2", description: "High" },
	]);
	const input = request.body.input as { role: string; content: { type: string }[] }[];
	assert.equal(input[0]?.role, "user");
	assert.deepEqual(
		input[0]?.content.map((part) => part.type),
		["input_text", "input_image"],
	);
});

it("reads OpenAI's answers array into our shape with usage, and fails a refusal", () => {
	const product = readOpenAiDecisionsResponse(
		{
			model: "gpt-6-luna",
			answers: [
				{ type: "predicate", name: "urgent", probability: 0.87 },
				{
					type: "choice",
					name: "team",
					choice: "billing",
					confidence: 0.9,
					probabilities: [
						{ value: "billing", probability: 0.9 },
						{ value: "tech", probability: 0.1 },
					],
				},
				{ type: "score", name: "severity", score: 1.4, confidence: 0.7, probabilities: [] },
			],
			usage: { input_tokens: 96, output_tokens: 0 },
		},
		QUESTIONS,
		"gpt-6-luna",
	);
	assert.deepEqual(product.answers.urgent, { type: "bool", probability: 0.87 });
	assert.equal(product.answers.team?.type, "choice");
	assert.equal(product.answers.severity?.type, "score");
	assert.equal(product.usage?.inputTokens, 96);
	assert.throws(
		() =>
			readOpenAiDecisionsResponse(
				{ answers: [{ type: "refusal", name: "urgent" }] },
				{ urgent: QUESTIONS.urgent! },
				"gpt-6-luna",
			),
		(error: unknown) => error instanceof AdapterError && error.kind === "refused",
	);
});

it("does not retry a 504 from the OpenAI Decisions gateway", async () => {
	let attempts = 0;
	globalThis.fetch = (async () => {
		attempts += 1;
		return new Response("gateway timeout", { status: 504 });
	}) as typeof fetch;
	await assert.rejects(
		() =>
			openAiDecisionsAdapter.call(
				CONNECTION,
				"oa-key",
				"gpt-6-luna",
				{ state: "x", questions: { urgent: QUESTIONS.urgent! } },
				{ timeoutMs: 5000 },
			),
		(error: unknown) => error instanceof AdapterError && error.kind === "request-failed",
	);
	assert.equal(attempts, 1);
});
