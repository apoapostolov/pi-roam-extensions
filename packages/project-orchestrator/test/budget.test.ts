// A model's effective context budget, and cheap-worker routing skipping a model whose window can't hold the task.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import {
	BASE_SYSTEM_TOKENS,
	effectiveBudget,
	estimateTokens,
	fitsNeed,
	fitsTask,
	measuredSpawnTokens,
	REPLY_TOKENS,
	SYSTEM_TOKENS,
	spawnTokens,
} from "../src/agents/budget.ts";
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
	assert.equal(fitsTask(model(100_000), 50_000), true, "the need is reserved once: 50k + 10k margin fits 100k");
	assert.equal(fitsTask(model(100_000), 90_000), true, "exactly the window with the margin taken still fits");
	assert.equal(fitsTask(model(100_000), 90_001), false, "one token past the margin does not");
	assert.equal(fitsTask(model(100_000), 95_000), false, "the margin is kept");
	assert.equal(fitsNeed(model(6_000), 3_002), true);
	assert.equal(fitsNeed(model(3_000), 3_002), false);
	assert.equal(estimateTokens("12345"), 2);
	assert.equal(spawnTokens("abcd"), 1 + SYSTEM_TOKENS);
});

it("measures a spawn from its task, the rendered project section and any extra text instead of a fixed guess", () => {
	// A 4,000-character section (~1,000 tokens) costs more than the old fixed 2,000-token reserve left for it.
	const small = measuredSpawnTokens({ task: "Cut it", section: "s".repeat(4_000) });
	assert.equal(small, estimateTokens("Cut it") + 1_000 + BASE_SYSTEM_TOKENS + REPLY_TOKENS);
	// The same task on a section twice as long needs measurably more, and a playbook adds its own share.
	const bigger = measuredSpawnTokens({ task: "Cut it", section: "s".repeat(8_000) });
	assert.equal(bigger - small, 1_000);
	const playbook = measuredSpawnTokens({ task: "Cut it", section: "s".repeat(4_000), extra: "p".repeat(2_000) });
	assert.equal(playbook - small, 500);
	// The measurement is what cheap-worker routing screens with, reserved once: the 3,002-token spawn plus the
	// 10% margin (600) fits a 6,000-token window (3,602 <= 6,000), and does not fit a 3,000-token one (3,302 > 3,000).
	assert.equal(small, 3_002);
	assert.equal(fitsNeed(model(6_000), small), true, "no double subtraction: a 6,000-token model can hold it");
	assert.equal(fitsNeed(model(3_000), small), false, "a 3,000-token model cannot");
	// The old fixed 2,000-token estimate would have sent the spawn to the 3,000-token model; the measured one skips it
	// and the 6,000-token model beside it is chosen (no false skip).
	const narrowRows: ProviderRows[] = [
		{
			provider: "p" as ProviderRows["provider"],
			name: "p",
			providerName: "p",
			models: [info("flagship", [15, 75], 128_000), info("narrow", [0.2, 0.8], 3_000)],
		},
	];
	const flagship = choice("p", "flagship");
	assert.ok(
		cheaperModel(narrowRows, flagship, spawnTokens("Cut it")) !== undefined,
		"the fixed estimate chose the 3,000-token model",
	);
	assert.equal(
		cheaperModel(narrowRows, flagship, small),
		undefined,
		"the measured spawn skips it: nothing cheaper fits",
	);
	const fitRows: ProviderRows[] = [
		{
			provider: "p" as ProviderRows["provider"],
			name: "p",
			providerName: "p",
			models: [info("flagship", [15, 75], 128_000), info("six-thousand", [0.5, 1], 6_000)],
		},
	];
	assert.deepEqual(
		cheaperModel(fitRows, flagship, small),
		choice("p", "six-thousand"),
		"a 6,000-token model holds the measured spawn: the need is not subtracted twice",
	);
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
