import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type ThingId, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner,
	type PagePerson,
	person,
	type TestServer,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import {
	type ClassifierResult,
	Classifiers,
	DecisionProviderKind,
	DecisionSettingsKind,
	type Question,
} from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

const QUESTIONS: Record<string, Question> = {
	urgent: {
		type: "bool",
		instructions: "Is it urgent?",
		criteria: { true: "Needs action today.", false: "Can wait." },
	},
	team: { type: "choice", instructions: "Which team?", criteria: { billing: "Payments.", tech: "Product." } },
	severity: { type: "score", instructions: "How severe?", criteria: ["Low", "Medium", "High"] },
};

const realFetch = globalThis.fetch;
let calls: { url: string; method: string; auth: string | null; body: Record<string, unknown> | undefined }[] = [];

/** Answers TypeSafe's System One and models endpoints from a stand-in (no real network); 401 for an unknown key. */
async function standInFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
	const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
	const method = init?.method ?? "GET";
	const headers = new Headers(init?.headers);
	const auth = headers.get("authorization");
	const body = init?.body === undefined ? undefined : (JSON.parse(String(init.body)) as Record<string, unknown>);
	calls.push({ url, method, auth, body });
	if (url === "https://api.typesafe.ai/v1/models") {
		if (auth !== "Bearer ts-test-key-1234") return new Response("unauthorized", { status: 401 });
		return new Response(JSON.stringify({ models: [{ name: "jev-1.16.0" }, { name: "jev-1.14.0" }] }), {
			status: 200,
			headers: { "content-type": "application/json" },
		});
	}
	if (url === "https://api.typesafe.ai/v1/systemone") {
		if (auth !== "Bearer ts-test-key-1234") return new Response("unauthorized", { status: 401 });
		const questions = (body?.questions ?? {}) as Record<string, { type: string; criteria?: unknown }>;
		const answers: Record<string, unknown> = {};
		for (const [id, question] of Object.entries(questions)) {
			if (question.type === "noul") {
				answers[id] = { type: "noul", noul: 0.8 };
			} else if (question.type === "choice") {
				const labels = Object.keys(question.criteria as Record<string, string>);
				const probabilities = Object.fromEntries(labels.map((label, at) => [label, at === 0 ? 0.9 : 0.1]));
				answers[id] = { type: "choice", choice: labels[0], probabilities, confidence: 0.9 };
			} else if (question.type === "score") {
				answers[id] = { type: "score", score: 1, confidence: 0.7 };
			}
		}
		return new Response(
			JSON.stringify({
				model: body?.model ?? "jev-1.16.0",
				answers,
				usage: { input_tokens: 120, output_tokens: 0 },
			}),
			{ status: 200, headers: { "content-type": "application/json" } },
		);
	}
	return new Response("not found", { status: 404 });
}

let server: TestServer;
let pi: WorkspaceId;
let decision: ThingId;
let provider: ThingId;

beforeEach(async () => {
	calls = [];
	globalThis.fetch = standInFetch as typeof fetch;
	server = await testServer({ plugins: [ROOT] }, context);
	await server.host.root(async (ctx) => {
		const vault = (await ctx.get(OneThing, { kind: FileVaultKind.name })).thing;
		await until(vault, (id) => id !== "", within("the file vault", ctx));
	}, context);
	const store = await thingsStore(server.host, context);
	pi = store.pi;
	const seeded = (await store.placesIn(pi, context)).find((row) => row.kind === DecisionSettingsKind.name);
	assert.ok(seeded !== undefined, "the Decision API settings thing is seeded in Pi");
	assert.equal(seeded.name, "Decision API");
	decision = seeded.thing;
	// A TypeSafe provider thing made by the owner, as the page makes one.
	const me: PagePerson = await owner(server, context);
	const made = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		return await makeThing(
			things,
			DecisionProviderKind,
			{
				workspace: pi,
				name: "TypeSafe",
				input: { name: "TypeSafe", preset: "typesafe", baseUrl: "", accountId: "", key: "" },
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

async function getProviderRef(client: Awaited<ReturnType<TestServer["client"]>>) {
	return await client.root(async (ctx) => {
		return await ctx.get(DecisionProviderKind.contract, { workspace: pi, thing: provider });
	}, context);
}

it("makes a provider thing with the preset's classifier model catalog and safe state (no key)", async () => {
	const me: PagePerson = await owner(server, context);
	const client = await server.client(me, context);
	const ref = await getProviderRef(client);
	assert.ok(ref !== undefined);
	assert.equal(ref.label?.value, "TypeSafe");
	assert.equal(ref.preset?.value, "typesafe");
	assert.equal(ref.protocol?.value, "system-one");
	assert.equal(ref.keySet?.value, false);
	const models = ref.models?.value ?? [];
	assert.ok(
		models.some((model) => model.id === "jev-1.16.0"),
		"bundled classifier models are there",
	);
	assert.ok(models.every((model) => model.source === "bundled"));
	ref.release();
});

it("puts a key typed in the make straight into Pi's vault and refreshes the live models", async () => {
	const me: PagePerson = await owner(server, context);
	const made = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		return await makeThing(
			things,
			DecisionProviderKind,
			{
				workspace: pi,
				name: "TypeSafe Keyed",
				input: {
					name: "TypeSafe Keyed",
					preset: "typesafe",
					baseUrl: "",
					accountId: "",
					key: "ts-test-key-1234",
				},
				by: { kind: "person", person: me.person },
			},
			ctx,
		);
	}, context);
	const keyed = made.thing as unknown as ThingId;
	const client = await server.client(me, context);
	await client.root(async (ctx) => {
		const ref = await ctx.get(DecisionProviderKind.contract, { workspace: pi, thing: keyed });
		try {
			assert.equal(ref.keySet?.value, true);
			assert.equal(ref.keyHint?.value, "1234");
			const models = ref.models?.value ?? [];
			assert.ok(models.some((model) => model.id === "jev-1.16.0" && model.source === "discovered"));
			assert.equal(ref.lastError?.value, "");
		} finally {
			ref.release();
		}
	}, context);
	const modelsCall = calls.find((call) => call.url === "https://api.typesafe.ai/v1/models");
	assert.ok(modelsCall !== undefined, "the TypeSafe models endpoint was asked");
	assert.equal(modelsCall.auth, "Bearer ts-test-key-1234");
});

it("saves a key into Pi's vault (state keeps only its hint) and refreshes TypeSafe's live models", async () => {
	const me: PagePerson = await owner(server, context);
	const client = await server.client(me, context);
	await client.root(async (ctx) => {
		const ref = await ctx.get(DecisionProviderKind.contract, { workspace: pi, thing: provider });
		try {
			await ref.setKey!({ key: "ts-test-key-1234" }, ctx);
			await until(ref.keySet!, (on) => on === true, within("the key saved", ctx));
			assert.equal(ref.keyHint!.value, "1234");
			const models = ref.models!.value;
			assert.ok(models.some((model) => model.id === "jev-1.16.0" && model.source === "discovered"));
			assert.equal(ref.lastError!.value, "");
		} finally {
			ref.release();
		}
	}, context);
	const modelsCall = calls.find((call) => call.url === "https://api.typesafe.ai/v1/models");
	assert.ok(modelsCall !== undefined, "the TypeSafe models endpoint was asked");
	assert.equal(modelsCall.auth, "Bearer ts-test-key-1234");
});

it("selects a classifier model (refusing a chat/unknown model) and classifies through the Classifiers API", async () => {
	const me: PagePerson = await owner(server, context);
	const client = await server.client(me, context);
	await client.root(async (ctx) => {
		const providerRef = await ctx.get(DecisionProviderKind.contract, { workspace: pi, thing: provider });
		try {
			await providerRef.setKey!({ key: "ts-test-key-1234" }, ctx);
			await until(providerRef.keySet!, (on) => on === true, within("the key saved", ctx));
		} finally {
			providerRef.release();
		}
		const settings = await ctx.get(DecisionSettingsKind.contract, { workspace: pi, thing: decision });
		try {
			await assert.rejects(() => settings.select!({ provider: String(provider), model: "gpt-6-luna" }, ctx));
			assert.equal(settings.model!.value, "");
			await settings.select!({ provider: String(provider), model: "jev-1.16.0" }, ctx);
		} finally {
			settings.release();
		}
		const api = await ctx.get(Classifiers, {});
		const result = (await api.classify!(
			{ state: { message: "Charged twice" }, questions: QUESTIONS },
			ctx,
		)) as ClassifierResult;
		assert.equal(result.stopReason, "stop");
		assert.equal(result.provider, String(provider));
		assert.equal(result.providerName, "TypeSafe");
		assert.equal(result.protocol, "system-one");
		assert.equal(result.model, "jev-1.16.0");
		assert.equal(result.answers.urgent?.type === "bool" ? result.answers.urgent.probability : 0, 0.8);
		const team = result.answers.team;
		assert.equal(team?.type === "choice" ? team.choice : "", "billing");
		const severity = result.answers.severity;
		assert.equal(severity?.type === "score" ? severity.score : 0, 1);
		assert.equal(result.usage?.inputTokens, 120);
		assert.ok(
			result.usage?.costUsd !== undefined && Math.abs(result.usage.costUsd - (120 / 1_000_000) * 0.021) < 1e-12,
		);
	}, context);
	const posted = calls.find((call) => call.method === "POST");
	assert.ok(posted !== undefined);
	assert.equal(posted.url, "https://api.typesafe.ai/v1/systemone");
	assert.equal(posted.auth, "Bearer ts-test-key-1234");
	assert.equal(posted.body?.model, "jev-1.16.0");
	const questions = posted.body?.questions as Record<string, { type: string }>;
	assert.equal(questions.urgent?.type, "noul");
});

it("uses an explicit model override, lists classifier models only, and answers errors as results", async () => {
	const me: PagePerson = await owner(server, context);
	const client = await server.client(me, context);
	await client.root(async (ctx) => {
		const providerRef = await ctx.get(DecisionProviderKind.contract, { workspace: pi, thing: provider });
		try {
			await providerRef.setKey!({ key: "ts-test-key-1234" }, ctx);
			await until(providerRef.keySet!, (on) => on === true, within("the key saved", ctx));
		} finally {
			providerRef.release();
		}
		const api = await ctx.get(Classifiers, {});
		const models = await api.models!({}, ctx);
		assert.ok(models.length >= 2);
		assert.ok(models.every((model) => model.provider === String(provider) && model.ready));
		const filtered = await api.models!({ query: "jev-1.16" }, ctx);
		assert.deepEqual(
			filtered.map((model) => model.model),
			["jev-1.16.0"],
		);
		const chosen = await api.classify!(
			{
				state: "A short ticket",
				questions: { urgent: QUESTIONS.urgent! },
				model: { provider: String(provider), model: "jev-1.14.0" },
			},
			ctx,
		);
		assert.equal(chosen?.stopReason, "stop");
		assert.equal(chosen?.model, "jev-1.14.0");
		const posted = calls.filter((call) => call.method === "POST").at(-1);
		assert.equal(posted?.body?.model, "jev-1.14.0");
		const unknown = await api.classify!(
			{ state: "x", questions: { urgent: QUESTIONS.urgent! }, model: { provider: String(provider), model: "nope" } },
			ctx,
		);
		assert.equal(unknown?.stopReason, "error");
		assert.equal(unknown?.errorKind, "unknown-model");
		const selected = await api.selected!({}, ctx);
		assert.equal(selected?.provider, "");
		const none = await api.classify!({ state: "x", questions: { urgent: QUESTIONS.urgent! } }, ctx);
		assert.equal(none?.stopReason, "error");
		assert.equal(none?.errorKind, "no-model-selected");
	}, context);
});

it("reports provider-not-ready without a key, clears the key on an endpoint change, and drops keys/secrets on delete", async () => {
	const me: PagePerson = await owner(server, context);
	const client = await server.client(me, context);
	await client.root(async (ctx) => {
		const settings = await ctx.get(DecisionSettingsKind.contract, { workspace: pi, thing: decision });
		const providerRef = await ctx.get(DecisionProviderKind.contract, { workspace: pi, thing: provider });
		try {
			await assert.rejects(() => settings.select!({ provider: String(provider), model: "jev-1.16.0" }, ctx));
			await providerRef.setKey!({ key: "ts-test-key-1234" }, ctx);
			await until(providerRef.keySet!, (on) => on === true, within("the key saved", ctx));
			await settings.select!({ provider: String(provider), model: "jev-1.16.0" }, ctx);
			await providerRef.setEndpoint!({ baseUrl: "https://api.typesafe.ai/v2", accountId: "" }, ctx);
			await until(providerRef.baseUrl!, (url) => url.endsWith("/v2"), within("the endpoint changed", ctx));
			assert.equal(providerRef.keySet!.value, false, "an endpoint change drops the saved key");
			const api = await ctx.get(Classifiers, {});
			const result = await api.classify!({ state: "x", questions: { urgent: QUESTIONS.urgent! } }, ctx);
			assert.equal(result?.stopReason, "error");
			assert.equal(result?.errorKind, "provider-not-ready");
		} finally {
			providerRef.release();
			settings.release();
		}
	}, context);
	// Deleting the provider removes its row and clears the selection that named it.
	await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		await things.remove({ thing: provider }, ctx);
	}, context);
	await client.root(async (ctx) => {
		const settings = await ctx.get(DecisionSettingsKind.contract, { workspace: pi, thing: decision });
		try {
			await until(settings.providers!, (providers) => providers.length === 0, within("the provider removed", ctx));
			await until(settings.provider!, (id) => id === "", within("the selection cleared", ctx));
		} finally {
			settings.release();
		}
	}, context);
});

it("gives a viewer read only: the key and endpoint methods are not granted", async () => {
	const ann = await person(server, { name: "Ann", in: [pi], role: "viewer" }, context);
	const client = await server.client(ann, context);
	await client.root(async (ctx) => {
		const ref = await ctx.get(DecisionProviderKind.contract, { workspace: pi, thing: provider });
		try {
			assert.equal(ref.label?.value, "TypeSafe");
			assert.equal(ref.setKey, undefined);
			assert.equal(ref.setEndpoint, undefined);
			assert.ok((ref.models?.value ?? []).length > 0, "the viewer reads the classifier models");
		} finally {
			ref.release();
		}
	}, context);
});
