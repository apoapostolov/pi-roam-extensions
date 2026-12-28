import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import type { Question } from "../contract.ts";
import { buildSystemOneRequest, readSystemOneResponse, systemOneAdapter } from "../protocols/system-one.ts";
import { AdapterError } from "../protocols/types.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});

const TYPE_SAFE = { preset: "typesafe", protocol: "system-one", baseUrl: "https://api.typesafe.ai/v1/", accountId: "" };

const QUESTIONS: Record<string, Question> = {
	urgent: {
		type: "bool",
		instructions: "Is it urgent?",
		criteria: { true: "Needs action today.", false: "Can wait." },
	},
	team: { type: "choice", instructions: "Which team?", criteria: { billing: "Payments.", tech: "Product." } },
	severity: { type: "score", instructions: "How severe?", criteria: ["Low", "Medium", "High"] },
};

it("builds a System One request: bool as noul, bearer auth, systemone path", () => {
	const request = buildSystemOneRequest(TYPE_SAFE, "ts-key-secret", "jev-1.16.0", {
		state: { message: "Charged twice" },
		questions: QUESTIONS,
	});
	assert.equal(request.url, "https://api.typesafe.ai/v1/systemone");
	assert.equal(request.headers.authorization, "Bearer ts-key-secret");
	assert.deepEqual(request.body.state, { message: "Charged twice" });
	const questions = request.body.questions as Record<string, Record<string, unknown>>;
	assert.equal(questions.urgent?.type, "noul");
	assert.equal(questions.team?.type, "choice");
	assert.equal(questions.severity?.type, "score");
});

it("sends images as System One assets referenced from the state, with the opt-in header on TypeSafe", () => {
	const request = buildSystemOneRequest(TYPE_SAFE, "k", "jev-1.16.0", {
		state: { message: "Mug" },
		questions: { broken: QUESTIONS.urgent! },
		images: [{ type: "image", data: "aGVsbG8=", mimeType: "image/png" }],
	});
	const assets = request.body.assets as Record<string, { format: string; data_base64: string }>;
	assert.equal(assets["<image-1>"]?.format, "png");
	assert.equal(assets["<image-1>"]?.data_base64, "aGVsbG8=");
	assert.deepEqual(request.body.state, ["<image-1>", { message: "Mug" }]);
	assert.equal(request.headers["TypeSafe-Danger-Zone-Images"], "true");
	// A custom System One endpoint gets assets without TypeSafe's opt-in header.
	const custom = buildSystemOneRequest(
		{ preset: "custom", protocol: "system-one", baseUrl: "http://localhost:8000/v1", accountId: "" },
		"k",
		"m",
		{ state: "x", questions: {}, images: [{ type: "image", data: "aGVsbG8=", mimeType: "image/jpeg" }] },
	);
	assert.equal(custom.headers["TypeSafe-Danger-Zone-Images"], undefined);
	assert.equal((custom.body.assets as Record<string, { format: string }>)["<image-1>"]?.format, "jpeg");
});

it("refuses media blocks and non-PNG/JPEG images", () => {
	assert.throws(
		() =>
			buildSystemOneRequest(TYPE_SAFE, "k", "m", {
				state: "x",
				questions: {},
				media: [{ type: "audio", data: "aGVsbG8=", mimeType: "audio/wav" }],
			}),
		(error: unknown) => error instanceof AdapterError && error.kind === "media-unsupported",
	);
	assert.throws(
		() =>
			buildSystemOneRequest(TYPE_SAFE, "k", "m", {
				state: "x",
				questions: {},
				images: [{ type: "image", data: "aGVsbG8=", mimeType: "image/webp" }],
			}),
		(error: unknown) => error instanceof AdapterError && error.kind === "media-unsupported",
	);
});

it("reads System One answers into our choice/score/bool shape with usage and model", () => {
	const product = readSystemOneResponse(
		{
			model: "jev-1.14.0",
			id: "resp_1",
			answers: {
				urgent: { type: "noul", noul: 0.93 },
				team: { type: "choice", choice: "billing", probabilities: { billing: 0.8, tech: 0.2 }, confidence: 0.8 },
				severity: { type: "score", score: 1.5, confidence: 0.6 },
			},
			usage: { input_tokens: 120, output_tokens: 0 },
		},
		QUESTIONS,
	);
	assert.deepEqual(product.answers.urgent, { type: "bool", probability: 0.93 });
	assert.deepEqual(product.answers.team, {
		type: "choice",
		choice: "billing",
		probabilities: { billing: 0.8, tech: 0.2 },
		confidence: 0.8,
	});
	assert.deepEqual(product.answers.severity, { type: "score", score: 1.5, confidence: 0.6 });
	assert.equal(product.usage?.inputTokens, 120);
	assert.equal(product.usage?.outputTokens, 0);
	assert.equal(product.model, "jev-1.14.0");
	assert.equal(product.responseId, "resp_1");
});

it("rejects answers that do not fit the questions", () => {
	const bad = (raw: unknown) =>
		assert.throws(
			() => readSystemOneResponse({ answers: raw }, QUESTIONS),
			(error: unknown) => error instanceof AdapterError && error.kind === "answer-mismatch",
		);
	bad({ team: { type: "choice", choice: "billing", probabilities: { billing: 1, tech: 0 }, confidence: 1 } });
	bad({
		urgent: { type: "noul", noul: 0.5 },
		team: { type: "choice", choice: "sales", probabilities: { billing: 0.5, tech: 0.5 }, confidence: 0.5 },
		severity: { type: "score", score: 1, confidence: 0.5 },
	});
	bad({
		urgent: { type: "noul", noul: 0.5 },
		team: { type: "choice", choice: "billing", probabilities: { billing: 0.5, tech: 0.5 }, confidence: 0.5 },
		severity: { type: "score", score: 5, confidence: 0.5 },
	});
});

it("posts through an injected fetch, retrying a 529 once and returning the parsed result", async () => {
	const calls: { url: string; auth: string | null; body: unknown }[] = [];
	globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
		const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
		calls.push({ url, auth: new Headers(init?.headers).get("authorization"), body: JSON.parse(String(init?.body)) });
		if (calls.length === 1) return new Response("overloaded", { status: 529 });
		return new Response(
			JSON.stringify({
				model: "jev-1.16.0",
				answers: { urgent: { type: "noul", noul: 0.8 } },
				usage: { input_tokens: 10, output_tokens: 0 },
			}),
			{ status: 200, headers: { "content-type": "application/json" } },
		);
	}) as typeof fetch;
	const product = await systemOneAdapter.call(
		TYPE_SAFE,
		"ts-key",
		"jev-1.16.0",
		{ state: "x", questions: { urgent: QUESTIONS.urgent! } },
		{ timeoutMs: 5000 },
	);
	assert.equal(calls.length, 2);
	assert.equal(calls[0]?.auth, "Bearer ts-key");
	assert.equal((calls[0]?.body as { model: string }).model, "jev-1.16.0");
	assert.deepEqual(product.answers.urgent, { type: "bool", probability: 0.8 });
});

it("lists TypeSafe's live models, enriched with the bundled limits and prices", async () => {
	let askedUrl = "";
	globalThis.fetch = (async (input: string | URL | Request) => {
		askedUrl = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
		return new Response(JSON.stringify({ models: [{ name: "jev-1.16.0" }, { name: "jev-latest" }] }), {
			status: 200,
			headers: { "content-type": "application/json" },
		});
	}) as typeof fetch;
	const models = await systemOneAdapter.catalog!(TYPE_SAFE, "ts-key", { timeoutMs: 5000 });
	assert.equal(askedUrl, "https://api.typesafe.ai/v1/models");
	assert.deepEqual(
		models.map((model) => model.id),
		["jev-1.16.0", "jev-latest"],
	);
	const newest = models.find((model) => model.id === "jev-1.16.0");
	assert.equal(newest?.pricePerMTok, 0.021);
	assert.equal(newest?.source, "discovered");
	assert.equal(newest?.maxChoices, 255);
});
