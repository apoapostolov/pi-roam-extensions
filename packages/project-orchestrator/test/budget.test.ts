// A model's effective context budget, and cheap-worker routing skipping a model whose window can't hold the task.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { effectiveBudget, estimateTokens, fitsTask, SYSTEM_TOKENS, spawnTokens } from "../src/agents/budget.ts";
import { cheaperModel } from "../src/agents/cheap-model.ts";

const model = (contextWindow: number): { readonly contextWindow: number } => ({ contextWindow });

it("takes the window, a ceiling, the reserve and a tenth margin, never below zero", () => {
	assert.equal(effectiveBudget(model(100_000), { reserved: 10_000 }), 80_000);
	assert.equal(effectiveBudget(model(100_000), { reserved: 10_000, ceiling: 50_000 }), 30_000, "capped by a ceiling");
	assert.equal(effectiveBudget(model(100_000), { reserved: 10_000, margin: 5_000 }), 85_000);
	assert.equal(effectiveBudget(model(1_000), { reserved: 5_000 }), 0, "never negative");
	assert.equal(effectiveBudget(model(100_000), { reserved: -50 }), 90_000, "a negative reserve adds nothing");
	assert.equal(effectiveBudget(model(10), { reserved: 0 }), 9, "the margin rounds up");
	assert.equal(fitsTask(model(100_000), 40_000), true);
	assert.equal(fitsTask(model(100_000), 50_000), false, "the margin is kept");
	assert.equal(fitsTask(model(100_000), 95_000), false);
	assert.equal(estimateTokens("12345"), 2);
	assert.equal(spawnTokens("abcd"), 1 + SYSTEM_TOKENS);
});

/** One model in a provider's row, as `SessionModels.list` gives it. */
const info = (
	name: string,
	cost: readonly [number, number],
	contextWindow: number,
): ProviderRows["models"][number] => ({
	model: name as ProviderRows["models"][number]["model"],
	name,
	reasoning: false,
	thinkingLevels: ["off"],
	contextWindow,
	cost: { input: cost[0], output: cost[1], cacheRead: 0, cacheWrite: 0 },
});

const choice = (provider: string, name: string): ModelChoice => ({
	provider: provider as ModelChoice["provider"],
	model: name as ModelChoice["model"],
	thinking: "off",
});

it("skips a cheaper model whose context budget is too small for the task, and falls to the next that fits", () => {
	const rows: ProviderRows[] = [
		{
			provider: "p" as ProviderRows["provider"],
			name: "p",
			providerName: "p",
			models: [info("flagship", [15, 75], 200_000), info("tiny", [0.1, 0.4], 8_000), info("mid", [1, 3], 64_000)],
		},
	];
	assert.deepEqual(cheaperModel(rows, choice("p", "flagship")), choice("p", "tiny"), "no task given: cheapest");
	// A task of 20k tokens needs a window whose budget (window - 20k reserve - 10% window) still holds 20k: 64k does.
	assert.deepEqual(cheaperModel(rows, choice("p", "flagship"), 20_000), choice("p", "mid"));
	assert.equal(cheaperModel(rows, choice("p", "flagship"), 200_000), undefined, "nothing can hold it");
});
