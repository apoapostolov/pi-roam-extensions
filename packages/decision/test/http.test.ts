import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { getJson, requestJson } from "../protocols/http.ts";
import { AdapterError } from "../protocols/types.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});

const ok = (body: unknown) =>
	new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

it("retries a retryable status once and then succeeds", async () => {
	let attempts = 0;
	globalThis.fetch = (async () => {
		attempts += 1;
		return attempts === 1 ? new Response("busy", { status: 503 }) : ok({ fine: true });
	}) as typeof fetch;
	const json = await requestJson("POST", "https://example.test/x", {}, { timeoutMs: 5000, label: "Test", body: {} });
	assert.deepEqual(json, { fine: true });
	assert.equal(attempts, 2);
});

it("never retries a status it is told not to, and maps statuses to error kinds", async () => {
	const cases: [number, string, string][] = [
		[401, "unauthorized", "nope"],
		[402, "out-of-credits", "nope"],
		[413, "request-too-large", "nope"],
		[400, "unauthorized", "API_KEY_INVALID"],
		[400, "request-failed", "bad request"],
	];
	for (const [status, kind, body] of cases) {
		let attempts = 0;
		globalThis.fetch = (async () => {
			attempts += 1;
			return new Response(body, { status });
		}) as typeof fetch;
		await assert.rejects(
			() => requestJson("POST", "https://example.test/x", {}, { timeoutMs: 5000, label: "Test", body: {} }),
			(error: unknown) => error instanceof AdapterError && error.kind === kind && error.status === status,
		);
		assert.equal(attempts, 1, `status ${status} is not retried`);
	}
	let attempts = 0;
	globalThis.fetch = (async () => {
		attempts += 1;
		return new Response("gateway timeout", { status: 504 });
	}) as typeof fetch;
	await assert.rejects(
		() =>
			requestJson(
				"POST",
				"https://example.test/x",
				{},
				{
					timeoutMs: 5000,
					label: "Test",
					body: {},
					noRetryStatuses: [504],
				},
			),
		(error: unknown) => error instanceof AdapterError && error.kind === "request-failed",
	);
	assert.equal(attempts, 1);
});

it("waits for a short Retry-After and asks again, then maps the rate limit", async () => {
	let attempts = 0;
	globalThis.fetch = (async () => {
		attempts += 1;
		return attempts === 1
			? new Response("slow down", { status: 429, headers: { "retry-after": "0" } })
			: ok({ fine: true });
	}) as typeof fetch;
	const json = await requestJson("POST", "https://example.test/x", {}, { timeoutMs: 2000, label: "Test", body: {} });
	assert.deepEqual(json, { fine: true });
	assert.equal(attempts, 2);
});

it("answers timeout when the deadline runs out and aborted when the caller aborts", async () => {
	globalThis.fetch = (async (_input: string | URL | Request, init?: RequestInit) =>
		await new Promise<Response>((_resolve, reject) => {
			init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
		})) as typeof fetch;
	await assert.rejects(
		() => getJson("https://example.test/x", {}, { timeoutMs: 30, label: "Test" }),
		(error: unknown) => error instanceof AdapterError && error.kind === "timeout",
	);
	const controller = new AbortController();
	controller.abort();
	await assert.rejects(
		() => getJson("https://example.test/x", {}, { timeoutMs: 1000, label: "Test", signal: controller.signal }),
		(error: unknown) => error instanceof AdapterError && error.kind === "aborted",
	);
});

it("answers unreadable-response for an empty or non-JSON body", async () => {
	globalThis.fetch = (async () => new Response("not json", { status: 200 })) as typeof fetch;
	await assert.rejects(
		() => getJson("https://example.test/x", {}, { timeoutMs: 1000, label: "Test" }),
		(error: unknown) => error instanceof AdapterError && error.kind === "unreadable-response",
	);
});
