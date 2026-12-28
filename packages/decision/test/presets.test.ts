import assert from "node:assert/strict";
import { it } from "node:test";
import { prepareProvider, providerReady, runsOfProvider } from "../own.server.ts";
import { PROTOCOLS } from "../protocols/index.ts";
import { MODEL_INPUTS, PRESETS, presetOf } from "../protocols/presets.ts";

it("every preset has a unique id, a known protocol and classifier models only", () => {
	const ids = new Set<string>();
	for (const preset of PRESETS) {
		assert.ok(!ids.has(preset.id), `preset ${preset.id} is listed once`);
		ids.add(preset.id);
		assert.ok(PROTOCOLS.has(preset.protocol), `preset ${preset.id} names a known protocol`);
		for (const model of preset.models) {
			assert.ok(model.id !== "", `preset ${preset.id} models have ids`);
			assert.equal(model.source, "bundled");
			assert.ok(model.input.every((input) => MODEL_INPUTS.includes(input)));
			assert.ok(model.input.includes("text"), `${model.id} reads text`);
		}
	}
});

it("bundles the named classifier providers with their classifier models", () => {
	assert.ok(presetOf("typesafe")?.models.some((model) => model.id === "jev-1.16.0"));
	assert.ok(presetOf("typesafe")?.discoversModels);
	assert.ok(presetOf("openrouter")?.discoversModels);
	assert.deepEqual(presetOf("openrouter")?.models, []);
	assert.deepEqual(
		presetOf("openai")?.models.map((model) => model.id),
		["gpt-6-luna"],
	);
	assert.deepEqual(
		presetOf("gemini")
			?.models.map((model) => model.id)
			.sort(),
		["gemini-decision-1", "gemini-decision-2"],
	);
	assert.ok(presetOf("cloudflare")?.needsAccountId);
	assert.ok(presetOf("opencode-go")?.models.some((model) => model.id === "jev-1.16"));
	assert.ok(presetOf("custom")?.models.length === 0);
});

it("prepares a provider: default endpoint, required Cloudflare account id, http(s) only, optional key never in prepared", () => {
	const prepared = prepareProvider({
		name: "  My TypeSafe  ",
		preset: "typesafe",
		baseUrl: "",
		accountId: "ignored",
		key: "",
	});
	assert.equal(prepared.name, "My TypeSafe");
	assert.equal(prepared.baseUrl, "https://api.typesafe.ai/v1/");
	assert.equal(prepared.accountId, "");
	assert.equal(prepared.endpoint, "https://api.typesafe.ai/v1/systemone");
	assert.equal("key" in prepared, false);
	assert.deepEqual(runsOfProvider(prepared), { kind: "url", url: "https://api.typesafe.ai/v1/systemone" });
	const keyed = prepareProvider({
		name: "Keyed",
		preset: "typesafe",
		baseUrl: "",
		accountId: "",
		key: "  ts-test-key-1234  ",
	});
	assert.equal("key" in keyed, false);
	assert.throws(() =>
		prepareProvider({ name: "Short", preset: "typesafe", baseUrl: "", accountId: "", key: "short" }),
	);
	assert.throws(() => prepareProvider({ name: "X", preset: "nope", baseUrl: "", accountId: "", key: "" }));
	assert.throws(() =>
		prepareProvider({ name: "X", preset: "custom", baseUrl: "ftp://host/v1", accountId: "", key: "" }),
	);
	assert.throws(() => prepareProvider({ name: "X", preset: "custom", baseUrl: "", accountId: "", key: "" }));
	assert.throws(() => prepareProvider({ name: "X", preset: "cloudflare", baseUrl: "", accountId: "", key: "" }));
	const cloudflare = prepareProvider({
		name: "CF",
		preset: "cloudflare",
		baseUrl: "",
		accountId: "acct123",
		key: "",
	});
	assert.equal(cloudflare.endpoint, "https://api.cloudflare.com/client/v4/accounts/acct123/ai/run");
	assert.equal(
		prepareProvider({
			name: "Local",
			preset: "custom",
			baseUrl: "http://localhost:8000/v1",
			accountId: "",
			key: "",
		}).endpoint,
		"http://localhost:8000/v1/systemone",
	);
});

it("says when a provider is ready: key for keyed presets, account id for Cloudflare, nothing for a custom endpoint", () => {
	assert.equal(providerReady("typesafe", false, ""), false);
	assert.equal(providerReady("typesafe", true, ""), true);
	assert.equal(providerReady("cloudflare", true, ""), false);
	assert.equal(providerReady("cloudflare", true, "acct123"), true);
	assert.equal(providerReady("custom", false, ""), true);
	assert.equal(providerReady("nope", true, ""), false);
});
