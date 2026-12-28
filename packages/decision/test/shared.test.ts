import assert from "node:assert/strict";
import { it } from "node:test";
import type { ModelEntry, Question } from "../contract.ts";
import {
	bundledModel,
	imageDataUrl,
	providerReportedCost,
	readSystemOneAnswers,
	readUsage,
	requiredProbabilities,
	withPath,
} from "../protocols/shared.ts";
import { AdapterError, asAdapterError } from "../protocols/types.ts";

it("maps a plain object to a classified model entry with defaults", () => {
	const entry: ModelEntry = bundledModel({ id: "m", name: "Model", input: ["text", "image"], pricePerMTok: 0.1 });
	assert.equal(entry.source, "bundled");
	assert.equal(entry.free, false);
	assert.equal(entry.maxQuestions, 0);
	const free = bundledModel({ id: "f", name: "Free", pricePerMTok: 0 });
	assert.equal(free.free, true);
});

it("validates probability maps and reads usage and reported cost", () => {
	const probabilities = requiredProbabilities("Test", "q", { a: 0.7, b: 0.3 }, ["a", "b"]);
	assert.deepEqual(probabilities, { a: 0.7, b: 0.3 });
	assert.throws(
		() => requiredProbabilities("Test", "q", { a: 0.7 }, ["a", "b"]),
		(error: unknown) => error instanceof AdapterError && error.kind === "answer-mismatch",
	);
	assert.deepEqual(readUsage({ input_tokens: 10, output_tokens: 0 }), { inputTokens: 10, outputTokens: 0 });
	assert.equal(readUsage({ input_tokens: 10, output_tokens: 0 }, { costUsd: 0.5 })?.costUsd, 0.5);
	assert.equal(readUsage(undefined), undefined);
	assert.equal(providerReportedCost({ cost: 0.00002 }), 0.00002);
	assert.equal(providerReportedCost({}), undefined);
});

it("reads answers by question shape and refuses mismatches", () => {
	const questions: Record<string, Question> = {
		yes: { type: "bool", instructions: "Yes?", criteria: { true: "Yes.", false: "No." } },
	};
	assert.deepEqual(readSystemOneAnswers("Test", { yes: { type: "noul", noul: 0.4 } }, questions).yes, {
		type: "bool",
		probability: 0.4,
	});
	assert.throws(
		() => readSystemOneAnswers("Test", {}, questions),
		(error: unknown) => error instanceof AdapterError && error.kind === "answer-mismatch",
	);
});

it("joins base URLs with a path, makes image data URLs and wraps unknown errors", () => {
	assert.equal(withPath("https://example.test/v1", "systemone"), "https://example.test/v1/systemone");
	assert.equal(
		imageDataUrl({ type: "image", data: "aGVsbG8=", mimeType: "image/png" }),
		"data:image/png;base64,aGVsbG8=",
	);
	assert.equal(asAdapterError(new Error("boom")).kind, "request-failed");
	const own = new AdapterError("timeout", "slow");
	assert.equal(asAdapterError(own), own);
});
