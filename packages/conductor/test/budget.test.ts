// Resource governance, pure: the effective context budget formula, soft/hard compaction thresholds, merging and
// validating the configuration, and every budget limit that suspends execution safely.

import assert from "node:assert/strict";
import { it } from "node:test";
import {
	budgetWarnings,
	checkBudgets,
	compactionUrgency,
	compactionUrgencyAt,
	contextForModel,
	DEFAULT_CONFIG,
	effectiveContextBudget,
	estimateTokens,
	mergeConfig,
	remaining,
	validateConfig,
} from "../budget.ts";
import type { ConductorConfigShape } from "../types.ts";

const config = (patch: Parameters<typeof mergeConfig>[1] = {}): ConductorConfigShape =>
	mergeConfig(DEFAULT_CONFIG, patch);

it("computes the effective context budget from the ceiling, the model limit, reserves and the safety margin", () => {
	// default: ceiling 250k - reserve 16k - reinjection 4k - safety 8k = 222k
	assert.equal(effectiveContextBudget(DEFAULT_CONFIG), 222_000);
	// A smaller model window wins over the configured ceiling.
	assert.equal(effectiveContextBudget(DEFAULT_CONFIG, 128_000), 100_000);
	// A bigger model window does not raise the configured ceiling.
	assert.equal(effectiveContextBudget(DEFAULT_CONFIG, 1_000_000), 222_000);
	// Never negative.
	assert.equal(effectiveContextBudget(config({ context: { targetCeilingTokens: 1_000 } })), 0);
});

it("classifies compaction urgency at the soft and hard ratios of the effective budget", () => {
	const c = DEFAULT_CONFIG;
	const effective = effectiveContextBudget(c);
	assert.equal(compactionUrgency(0, effective, c), "none");
	assert.equal(compactionUrgency(Math.floor(effective * 0.5), effective, c), "none");
	assert.equal(compactionUrgency(Math.ceil(effective * 0.75), effective, c), "soft");
	assert.equal(compactionUrgency(Math.ceil(effective * 0.9), effective, c), "hard");
	assert.equal(compactionUrgency(1, 0, c), "hard", "no effective budget means compact now");
});

it("estimates tokens from characters (four characters a token, rounded up, counted as code points)", () => {
	assert.equal(estimateTokens(""), 0);
	assert.equal(estimateTokens("abcd"), 1);
	assert.equal(estimateTokens("abcde"), 2);
	assert.equal(estimateTokens("😀😀😀😀"), 1, "an emoji is one code point, not two UTF-16 units");
});

it("merges partial configuration only where given and refuses invalid values", () => {
	const merged = mergeConfig(DEFAULT_CONFIG, { budgets: { maxTotalTokens: 50_000 }, context: { softRatio: 0.6 } });
	assert.equal(merged.budgets.maxTotalTokens, 50_000);
	assert.equal(merged.scheduling.maxConcurrentAgents, DEFAULT_CONFIG.scheduling.maxConcurrentAgents);
	assert.equal(merged.context.softRatio, 0.6);
	assert.equal(merged.context.hardRatio, DEFAULT_CONFIG.context.hardRatio);
	assert.throws(() => mergeConfig(DEFAULT_CONFIG, { scheduling: { maxConcurrentAgents: 0 } }), /maxConcurrentAgents/);
	assert.throws(
		() => mergeConfig(DEFAULT_CONFIG, { context: { softRatio: 0.95, hardRatio: 0.5 } }),
		/between softRatio/,
	);
	assert.throws(() => mergeConfig(DEFAULT_CONFIG, { context: { softRatio: 1.2 } }), /between 0 and 1/);
	assert.throws(
		() => validateConfig({ ...DEFAULT_CONFIG, scheduling: { ...DEFAULT_CONFIG.scheduling, leaseMinutes: 0 } }),
		/leaseMinutes/,
	);
});

it("reports budget exhaustion for each configured limit", () => {
	const c = config({
		scheduling: { maxConcurrentAgents: 2 },
		budgets: {
			maxTotalTokens: 1_000,
			maxTaskTokens: 500,
			maxAgentTokens: 400,
			maxCostUsd: 5,
			maxCompactions: 3,
			maxAttempts: 3,
			maxExecutionMs: 60_000,
			maxDelegationDepth: 1,
		},
	});
	const state = { createdAt: 0 };
	assert.deepEqual(
		checkBudgets(c, state, { totalTokens: 10, taskTokens: 10, agentTokens: 10, activeAgents: 0, now: 1 }),
		{
			exhausted: false,
			reasons: [],
		},
	);
	const total = checkBudgets(c, state, { totalTokens: 1_000, taskTokens: 0, agentTokens: 0, activeAgents: 0, now: 1 });
	assert.equal(total.exhausted, true);
	assert.match(total.reasons[0] ?? "", /total tokens/);
	const task = checkBudgets(c, state, { totalTokens: 0, taskTokens: 500, agentTokens: 0, activeAgents: 0, now: 1 });
	assert.match(task.reasons[0] ?? "", /task tokens/);
	const agent = checkBudgets(c, state, { totalTokens: 0, taskTokens: 0, agentTokens: 400, activeAgents: 0, now: 1 });
	assert.match(agent.reasons[0] ?? "", /agent tokens/);
	const concurrent = checkBudgets(c, state, {
		totalTokens: 0,
		taskTokens: 0,
		agentTokens: 0,
		activeAgents: 3,
		now: 1,
	});
	assert.match(concurrent.reasons[0] ?? "", /active agents/);
	const cost = checkBudgets(c, state, {
		totalTokens: 0,
		taskTokens: 0,
		agentTokens: 0,
		activeAgents: 0,
		now: 1,
		costUsd: 5,
	});
	assert.match(cost.reasons[0] ?? "", /cost \$5\.00/);
	const compactions = checkBudgets(c, state, {
		totalTokens: 0,
		taskTokens: 0,
		agentTokens: 0,
		activeAgents: 0,
		now: 1,
		compactions: 3,
	});
	assert.match(compactions.reasons[0] ?? "", /compactions 3/);
	const time = checkBudgets(c, state, { totalTokens: 0, taskTokens: 0, agentTokens: 0, activeAgents: 0, now: 60_000 });
	assert.match(time.reasons[0] ?? "", /execution time/);
	assert.equal(remaining(1_000, 250), 750);
	assert.equal(remaining(null, 250), null);
	assert.equal(remaining(100, 250), 0);
});

it("has no token, agent or time limits by default beyond three concurrent agents", () => {
	assert.equal(DEFAULT_CONFIG.budgets.maxTotalTokens, null);
	assert.equal(DEFAULT_CONFIG.budgets.maxExecutionMs, null);
	assert.equal(DEFAULT_CONFIG.scheduling.maxConcurrentAgents, 3);
	assert.equal(DEFAULT_CONFIG.context.targetCeilingTokens, 250_000);
});

it("applies model context overrides by exact model, provider or model id", () => {
	const overrides = config({
		context: {
			targetCeilingTokens: 250_000,
			modelOverrides: [
				{
					match: "anthropic/claude-sonnet",
					contextWindow: 200_000,
					ceiling: 180_000,
					softRatio: 0.6,
					hardRatio: 0.85,
				},
				{ match: "openai", contextWindow: 128_000, ceiling: null, softRatio: null, hardRatio: null },
				{ match: "faux-1", ceiling: 100_000, contextWindow: null, softRatio: 0.8, hardRatio: null },
			],
		},
	});
	// No model or no match: the project context applies (250k − 28k reserves).
	assert.equal(contextForModel(overrides).effectiveBudget, 222_000);
	assert.equal(contextForModel(overrides, { provider: "other", modelId: "m" }).effectiveBudget, 222_000);
	// Exact match: min(180k ceiling, 200k window) − 28k = 152k, with its ratios.
	const exact = contextForModel(overrides, { provider: "anthropic", modelId: "claude-sonnet" });
	assert.deepEqual(exact, { ceiling: 180_000, effectiveBudget: 152_000, softRatio: 0.6, hardRatio: 0.85 });
	// Provider match: min(250k, 128k) − 28k = 100k; ratios stay the project's.
	const provider = contextForModel(overrides, { provider: "openai", modelId: "gpt-5" });
	assert.deepEqual(provider, { ceiling: 250_000, effectiveBudget: 100_000, softRatio: 0.75, hardRatio: 0.9 });
	// Model-id match (matched after provider): ceiling 100k − 28k = 72k, soft ratio 0.8, hard the project's.
	const byModel = contextForModel(overrides, { provider: "x", modelId: "faux-1" });
	assert.deepEqual(byModel, { ceiling: 100_000, effectiveBudget: 72_000, softRatio: 0.8, hardRatio: 0.9 });
	assert.equal(compactionUrgencyAt(82_000, 100_000, 0.8, 0.9), "soft");
});

it("reports soft budget warnings under the limits and none when exhausted", () => {
	const budgetConfig = config({
		scheduling: { maxConcurrentAgents: 4 },
		budgets: { maxTotalTokens: 1_000, maxExecutionMs: 10_000, softWarningRatio: 0.8 },
	});
	const state = { createdAt: 0 };
	const under = { totalTokens: 500, taskTokens: 0, agentTokens: 0, activeAgents: 1, now: 1_000 };
	assert.deepEqual(budgetWarnings(budgetConfig, state, under), []);
	const near = { totalTokens: 850, taskTokens: 0, agentTokens: 0, activeAgents: 1, now: 1_000 };
	assert.match(budgetWarnings(budgetConfig, state, near)[0] ?? "", /total tokens is at 85% of its limit 1000/);
	assert.match(budgetWarnings(budgetConfig, state, { ...near, now: 9_000 }).join(" "), /execution time is at 90%/);
	// Exhausted is the stronger warning: no soft warnings alongside it.
	assert.deepEqual(budgetWarnings(budgetConfig, state, { ...near, totalTokens: 1_000 }), []);
	const cost = config({ budgets: { maxCostUsd: 10, softWarningRatio: 0.5 } });
	assert.match(budgetWarnings(cost, state, { ...under, costUsd: 6 }).join(" "), /cost is at 60% of its limit 10/);
});
