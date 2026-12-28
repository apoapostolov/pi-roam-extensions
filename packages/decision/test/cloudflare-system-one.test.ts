import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import type { Question } from "../contract.ts";
import {
	buildCloudflareRequest,
	cloudflareAdapter,
	readCloudflareResponse,
} from "../protocols/cloudflare-system-one.ts";
import { AdapterError } from "../protocols/types.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});

const CONNECTION = {
	preset: "cloudflare",
	protocol: "cloudflare-system-one",
	baseUrl: "https://api.cloudflare.com/client/v4",
	accountId: "acct123",
};

const QUESTIONS: Record<string, Question> = {
	urgent: { type: "bool", instructions: "Urgent?", criteria: { true: "Yes.", false: "No." } },
};

it("builds a Workers AI request: Clef takes images as data URLs, Jev as assets referenced from the state", () => {
	const clef = buildCloudflareRequest(CONNECTION, "cf-key", "@cf/cloudflare/clef-flash", {
		state: "x",
		questions: QUESTIONS,
		images: [{ type: "image", data: "aGVsbG8=", mimeType: "image/png" }],
	});
	assert.equal(clef.url, "https://api.cloudflare.com/client/v4/accounts/acct123/ai/run");
	assert.equal(clef.headers.authorization, "Bearer cf-key");
	assert.equal(clef.body.model, "@cf/cloudflare/clef-flash");
	const clefInput = clef.body.input as {
		state: unknown;
		questions: Record<string, Record<string, unknown>>;
		images?: string[];
	};
	assert.equal(clefInput.state, "x");
	assert.equal(clefInput.questions.urgent?.type, "noul");
	assert.equal(clefInput.images?.[0], "data:image/png;base64,aGVsbG8=");
	const jev = buildCloudflareRequest(CONNECTION, "cf-key", "typesafe/jev", {
		state: "x",
		questions: QUESTIONS,
		images: [{ type: "image", data: "aGVsbG8=", mimeType: "image/jpeg" }],
	});
	const jevInput = jev.body.input as { state: unknown; assets?: Record<string, { format: string }> };
	assert.deepEqual(jevInput.state, ["<image-1>", "x"]);
	assert.equal(jevInput.assets?.["<image-1>"]?.format, "jpeg");
});

it("reads Clef's direct envelope and the third-party run-record envelope", () => {
	const direct = readCloudflareResponse(
		{
			success: true,
			result: {
				model: "@cf/cloudflare/clef",
				answers: { urgent: { type: "noul", noul: 0.7 } },
				usage: { input_tokens: 20, output_tokens: 0 },
			},
		},
		QUESTIONS,
		"@cf/cloudflare/clef",
	);
	assert.equal(direct.answers.urgent?.type, "bool");
	assert.equal(direct.usage?.inputTokens, 20);
	const run = readCloudflareResponse(
		{
			success: true,
			result: {
				state: "Completed",
				result: { answers: { urgent: { type: "noul", noul: 0.4 } }, usage: { input_tokens: 14, output_tokens: 0 } },
			},
		},
		QUESTIONS,
		"typesafe/jev",
	);
	assert.equal(run.answers.urgent?.type === "bool" ? run.answers.urgent.probability : 0, 0.4);
});

it("fails a Workers AI envelope with success false or an incomplete run", () => {
	assert.throws(
		() =>
			readCloudflareResponse(
				{ success: false, errors: [{ message: "Invalid token" }] },
				QUESTIONS,
				"@cf/cloudflare/clef",
			),
		(error: unknown) =>
			error instanceof AdapterError && error.kind === "request-failed" && /Invalid token/.test(error.message),
	);
	assert.throws(
		() => readCloudflareResponse({ success: true, result: { state: "Queued" } }, QUESTIONS, "typesafe/jev"),
		(error: unknown) => error instanceof AdapterError && error.kind === "request-failed",
	);
});

it("calls Workers AI through fetch", async () => {
	let seen = "";
	globalThis.fetch = (async (input: string | URL | Request) => {
		seen = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
		return new Response(
			JSON.stringify({ success: true, result: { answers: { urgent: { type: "noul", noul: 0.9 } } } }),
			{ status: 200, headers: { "content-type": "application/json" } },
		);
	}) as typeof fetch;
	const product = await cloudflareAdapter.call(
		CONNECTION,
		"cf-key",
		"@cf/cloudflare/clef",
		{ state: "x", questions: QUESTIONS },
		{ timeoutMs: 5000 },
	);
	assert.equal(seen, "https://api.cloudflare.com/client/v4/accounts/acct123/ai/run");
	assert.equal(product.answers.urgent?.type === "bool" ? product.answers.urgent.probability : 0, 0.9);
});
