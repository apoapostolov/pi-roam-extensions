import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type ThingId, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner,
	type PagePerson,
	type TestServer,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { Classifiers, type ClassifyInput, DecisionProviderKind } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

const realFetch = globalThis.fetch;
let requests = 0;
let answer: (body: Record<string, unknown>) => Response = () => new Response("{}", { status: 200 });

async function standIn(input: string | URL | Request, init?: RequestInit): Promise<Response> {
	const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
	requests += 1;
	if (url === "https://api.openai.com/v1/decisions") {
		return answer(JSON.parse(String(init?.body)) as Record<string, unknown>);
	}
	return new Response("not found", { status: 404 });
}

let server: TestServer;
let pi: WorkspaceId;
let provider: ThingId;

beforeEach(async () => {
	requests = 0;
	globalThis.fetch = standIn as typeof fetch;
	server = await testServer({ plugins: [ROOT] }, context);
	await server.host.root(async (ctx) => {
		const vault = (await ctx.get(OneThing, { kind: FileVaultKind.name })).thing;
		await until(vault, (id) => id !== "", within("the file vault", ctx));
	}, context);
	const store = await thingsStore(server.host, context);
	pi = store.pi;
	const me: PagePerson = await owner(server, context);
	const made = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		return await makeThing(
			things,
			DecisionProviderKind,
			{
				workspace: pi,
				name: "OpenAI",
				input: { name: "OpenAI", preset: "openai", baseUrl: "", accountId: "", key: "" },
				by: { kind: "person", person: me.person },
			},
			ctx,
		);
	}, context);
	provider = made.thing as unknown as ThingId;
});

afterEach(async () => {
	await server.close(context);
	globalThis.fetch = realFetch;
});

const QUESTIONS = {
	urgent: { type: "bool" as const, instructions: "Urgent?", criteria: { true: "Yes.", false: "No." } },
};

/** Runs `classify` as the owner (the API is admitted to any caller in the Pi). */
async function classify(input: Record<string, unknown>) {
	const me: PagePerson = await owner(server, context);
	const client = await server.client(me, context);
	return client.root(async (ctx) => {
		const api = await ctx.get(Classifiers, {});
		return await api.classify!(input as unknown as ClassifyInput, ctx);
	}, context);
}

async function setKey(): Promise<void> {
	const me: PagePerson = await owner(server, context);
	const client = await server.client(me, context);
	await client.root(async (ctx) => {
		const ref = await ctx.get(DecisionProviderKind.contract, { workspace: pi, thing: provider });
		try {
			await ref.setKey!({ key: "oa-test-key-1234" }, ctx);
			await until(ref.keySet!, (on) => on === true, within("the key saved", ctx));
		} finally {
			ref.release();
		}
	}, context);
}

it("refuses an over-limit question count before any request (gpt-6-luna takes at most 400)", async () => {
	await setKey();
	const questions: Record<string, unknown> = {};
	for (let at = 0; at < 401; at += 1) {
		questions[`q${at}`] = { type: "bool", instructions: "Yes?", criteria: { true: "Yes.", false: "No." } };
	}
	const result = await classify({
		state: "x",
		questions,
		model: { provider: String(provider), model: "gpt-6-luna" },
	});
	assert.equal(result?.stopReason, "error");
	assert.equal(result?.errorKind, "invalid-request");
	assert.match(result?.errorMessage ?? "", /at most 400 questions/);
	assert.equal(requests, 0, "nothing was sent");
});

it("refuses media a model does not read before any request", async () => {
	await setKey();
	const pdf = await classify({
		state: "x",
		questions: QUESTIONS,
		media: [{ type: "document", data: "cGRm", mimeType: "application/pdf" }],
		model: { provider: String(provider), model: "gpt-6-luna" },
	});
	assert.equal(pdf?.errorKind, "media-unsupported");
	assert.equal(requests, 0);
});

it("sends images and maps an OpenAI answer, keeping cost from the model's price", async () => {
	answer = (body) => {
		const typed = body as { questions: { name: string; type: string }[]; input: unknown };
		assert.equal(typed.questions[0]?.type, "predicate");
		const input = typed.input as { content: { type: string }[] }[];
		assert.deepEqual(
			input[0]?.content.map((part) => part.type),
			["input_text", "input_image"],
		);
		return new Response(
			JSON.stringify({
				model: "gpt-6-luna",
				answers: [{ type: "predicate", name: "urgent", probability: 0.75 }],
				usage: { input_tokens: 200, output_tokens: 0 },
			}),
			{ status: 200, headers: { "content-type": "application/json" } },
		);
	};
	await setKey();
	const result = await classify({
		state: { message: "Charged twice" },
		questions: QUESTIONS,
		images: [{ type: "image", data: "aGVsbG8=", mimeType: "image/png" }],
		model: { provider: String(provider), model: "gpt-6-luna" },
	});
	assert.equal(result?.stopReason, "stop");
	assert.equal(result?.answers.urgent?.type === "bool" ? result.answers.urgent.probability : 0, 0.75);
	assert.ok(result?.usage?.costUsd !== undefined && Math.abs(result.usage.costUsd - 0.00002) < 1e-12);
});

it("answers an invalid provider response as answer-mismatch and an HTTP error as its kind", async () => {
	await setKey();
	answer = () =>
		new Response(JSON.stringify({ answers: [{ type: "predicate", name: "other", probability: 0.5 }] }), {
			status: 200,
			headers: { "content-type": "application/json" },
		});
	const mismatch = await classify({
		state: "x",
		questions: QUESTIONS,
		model: { provider: String(provider), model: "gpt-6-luna" },
	});
	assert.equal(mismatch?.stopReason, "error");
	assert.equal(mismatch?.errorKind, "answer-mismatch");
	answer = () => new Response("invalid api key", { status: 401 });
	const unauthorized = await classify({
		state: "x",
		questions: QUESTIONS,
		model: { provider: String(provider), model: "gpt-6-luna" },
	});
	assert.equal(unauthorized?.errorKind, "unauthorized");
});
