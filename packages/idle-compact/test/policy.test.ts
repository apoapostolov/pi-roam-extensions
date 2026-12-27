// The pure idle-compact policy: cache lifetime, timer delay, the auto-compaction gate, the compaction policy and the
// savings against a cold compaction.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { Api, Model, Usage } from "@earendil-works/pi-roam/v1/worker";
import { DEFAULT_AUTO_COMPACT_PERCENT } from "../contract.ts";
import {
	computeCompactionSavings,
	computeGate,
	MIN_DELAY_MS,
	promptCacheTtlMs,
	resolveCompactionPolicy,
	scheduleDelayMs,
	usageCostUsd,
} from "../policy.ts";

function model(fields: Partial<Model<Api>> = {}): Model<Api> {
	return {
		id: "sample",
		name: "Sample",
		api: "faux",
		provider: "faux",
		baseUrl: "http://localhost:0",
		reasoning: false,
		input: ["text"],
		cost: { input: 10, output: 30, cacheRead: 1, cacheWrite: 0 },
		contextWindow: 128_000,
		maxTokens: 8192,
		...fields,
	} as Model<Api>;
}

it("prefers pi-ai's prompt cache tiers over the model-name table", () => {
	assert.equal(
		promptCacheTtlMs(model({ promptCache: { short: 300, long: 3600 } }) as Model<Api>, "anything"),
		300_000,
	);
	assert.equal(promptCacheTtlMs(model() as Model<Api>, "hy4-flash"), 3_600_000);
	assert.equal(promptCacheTtlMs(model() as Model<Api>, "unknown-model"), 86_400_000);
});

it("fires 30 seconds before the cache expires, within a minute and an hour", () => {
	assert.equal(scheduleDelayMs(300_000), 270_000);
	assert.equal(scheduleDelayMs(20_000), MIN_DELAY_MS);
	assert.equal(scheduleDelayMs(86_400_000), 3_600_000 - 30_000);
});

it("resolves compaction policy field by field, the model override first", () => {
	const settings = {
		enabled: true,
		reserveTokens: 16_384,
		keepRecentTokens: 20_000,
		backgroundTokens: 32_768,
		modelOverrides: { "faux/sample": { reserveTokens: 4096 } },
	};
	const own = {
		keepRecentTokens: 30_000,
		modelOverrides: { "faux/sample": { keepRecentTokens: 12_000 } },
	};
	const resolved = resolveCompactionPolicy(settings, own, { provider: "faux", modelId: "sample" });
	assert.deepEqual(resolved, {
		enabled: true,
		reserveTokens: 4096,
		keepRecentTokens: 12_000,
		backgroundTokens: 32_768,
	});
	const disabled = resolveCompactionPolicy(settings, { enabled: false }, { provider: "faux", modelId: "sample" });
	assert.equal(disabled.enabled, false);
});

it("gates at the configured percentage of the model's context window (default 60%)", () => {
	const m = model({ contextWindow: 1_000_000 });
	assert.equal(DEFAULT_AUTO_COMPACT_PERCENT, 60);
	assert.equal(computeGate(m, DEFAULT_AUTO_COMPACT_PERCENT), 600_000);
	assert.equal(computeGate(model({ contextWindow: 128_000 }), 60), 76_800);
	assert.equal(computeGate(model({ contextWindow: 128_000 }), 25), 32_000);
	// Clamped to 1..100.
	assert.equal(computeGate(m, 0), 10_000);
	assert.equal(computeGate(m, 250), 1_000_000);
});

it("prices a warm summary against a cold one from the model's rates", () => {
	const m = model();
	const usage: Usage = {
		input: 1000,
		output: 2000,
		cacheRead: 900_000,
		cacheWrite: 0,
		totalTokens: 903_000,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	};
	const savings = computeCompactionSavings(m, 1_000_000, usage);
	assert.ok(Math.abs(savings.warmUsd - (0.01 + 0.9 + 0.06)) < 1e-9, `warm ${savings.warmUsd}`);
	assert.ok(Math.abs(savings.coldUsd - (10 + 0.06)) < 1e-9, `cold ${savings.coldUsd}`);
	assert.ok(Math.abs(savings.savedUsd - (10.06 - 0.97)) < 1e-9, `saved ${savings.savedUsd}`);
	assert.equal(usageCostUsd(m, usage), savings.warmUsd);
});
