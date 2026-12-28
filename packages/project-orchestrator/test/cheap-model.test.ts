// Choosing a cheaper offered model from provider cost data: no hard-coded model ids, no upgrades.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { cheaperModel, cheapThinking, tokenCost } from "../src/agents/cheap-model.ts";

/** One model in a provider's row, as `SessionModels.list` gives it. */
const info = (
	model: string,
	cost: readonly [number, number],
	thinkingLevels: readonly ModelChoice["thinking"][] = ["off"],
): ProviderRows["models"][number] => ({
	model: model as ProviderRows["models"][number]["model"],
	name: model,
	reasoning: thinkingLevels.length > 1,
	thinkingLevels: [...thinkingLevels],
	contextWindow: 100_000,
	cost: { input: cost[0], output: cost[1], cacheRead: 0, cacheWrite: 0 },
});

/** A provider's row as `SessionModels.list` gives it. */
const row = (provider: string, models: readonly ProviderRows["models"][number][]): ProviderRows => ({
	provider: provider as ProviderRows["provider"],
	name: provider,
	providerName: provider,
	models: [...models],
});

const choice = (provider: string, model: string, thinking: ModelChoice["thinking"] = "off"): ModelChoice => ({
	provider: provider as ModelChoice["provider"],
	model: model as ModelChoice["model"],
	thinking,
});

it("picks the cheapest offered model strictly cheaper than the current one", () => {
	const flagship = info("flagship", [15, 75], ["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
	const rows = [
		row("p1", [flagship, info("mid", [3, 12])]),
		row("p2", [
			info("small", [0.2, 0.8], ["off", "minimal", "low"]),
			info("same", [0.2, 0.8], ["off", "minimal", "low"]),
		]),
	];
	assert.equal(tokenCost(rows[0]!.models[0]!), 90);
	assert.deepEqual(
		cheaperModel(rows, choice("p1", "flagship", "high")),
		choice("p2", "small", "minimal"),
		"lowest price, cheapest thinking level it supports",
	);
	assert.equal(cheaperModel(rows, choice("p2", "small")), undefined, "nothing is cheaper than the cheapest");
	assert.deepEqual(cheaperModel(rows, choice("p1", "mid")), choice("p2", "small", "minimal"));
	assert.equal(
		cheaperModel(rows, choice("p3", "unknown")),
		undefined,
		"current model's price unknown: leave it alone",
	);
	assert.deepEqual(cheaperModel(rows.slice(0, 1), choice("p1", "flagship", "high")), choice("p1", "mid", "off"));
	assert.equal(cheapThinking(flagship), "minimal");
	assert.equal(cheapThinking(info("plain", [1, 1])), "off");
});
