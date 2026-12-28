// Resource governance: context budget maths, compaction thresholds and limit checks (spec §11, §17). Pure functions
// over the configuration and observed usage. A bounded context window is not a bounded cost: the two are counted
// apart (context tokens now vs tokens spent in total).

import { DEFAULT_CONFIG, mergeConfig, validateConfig } from "./config.ts";
import type { ConductorConfigShape, StateRecord } from "./types.ts";

// Configuration defaults, merging and validation live in config.ts; re-exported here for the modules and tests that
// imported them from budget.ts before configuration version 2.
export { DEFAULT_CONFIG, mergeConfig, validateConfig };

/**
 * The effective context budget (spec §11): `min(configured ceiling, model context limit) - reserved output tokens -
 * reinjection budget - safety margin`, never below zero. `modelLimit` absent (unknown model): the configured ceiling.
 */
export function effectiveContextBudget(config: ConductorConfigShape, modelLimit?: number | null): number {
	const ceiling = config.context.targetCeilingTokens;
	const limit =
		modelLimit !== undefined && modelLimit !== null && modelLimit > 0 ? Math.min(ceiling, modelLimit) : ceiling;
	const reserved =
		config.context.reservedOutputTokens + config.context.reinjectionTokens + config.context.safetyMarginTokens;
	return Math.max(0, limit - reserved);
}

/** How urgent a compaction is for a context of `tokens` against an effective budget. */
export type CompactionUrgency = "none" | "soft" | "hard";

/** Compaction urgency from explicit ratios (a model override can change them). */
export function compactionUrgencyAt(
	tokens: number,
	effectiveBudget: number,
	softRatio: number,
	hardRatio: number,
): CompactionUrgency {
	if (effectiveBudget <= 0) return "hard";
	const ratio = tokens / effectiveBudget;
	if (ratio >= hardRatio) return "hard";
	if (ratio >= softRatio) return "soft";
	return "none";
}

/**
 * Proactive compaction decision: `hard` at or above `hardRatio` of the effective budget (the deterministic runtime
 * must not be allowed to exhaust the context), `soft` at or above `softRatio` (compact when the next step is costly).
 */
export function compactionUrgency(
	tokens: number,
	effectiveBudget: number,
	config: ConductorConfigShape,
): CompactionUrgency {
	return compactionUrgencyAt(tokens, effectiveBudget, config.context.softRatio, config.context.hardRatio);
}

/** The context shape in effect for a model: ceiling, effective budget and urgency ratios after any model override. */
export type ModelContext = {
	readonly ceiling: number;
	readonly effectiveBudget: number;
	readonly softRatio: number;
	readonly hardRatio: number;
};

/**
 * Applies context.modelOverrides to the project context for `model` (an exact provider/modelId match wins over a
 * provider or model-id match; an override's ceiling, contextWindow and ratios each replace the project's own only when
 * set). Without a model or a matching override, the project's context applies.
 */
export function contextForModel(
	config: ConductorConfigShape,
	model?: { readonly provider: string; readonly modelId: string } | null,
): ModelContext {
	let ceiling = config.context.targetCeilingTokens;
	let modelLimit: number | null = null;
	let softRatio = config.context.softRatio;
	let hardRatio = config.context.hardRatio;
	if (model !== undefined && model !== null) {
		const key = `${model.provider}/${model.modelId}`;
		const override =
			config.context.modelOverrides.find((one) => one.match === key) ??
			config.context.modelOverrides.find((one) => one.match === model.provider) ??
			config.context.modelOverrides.find((one) => one.match === model.modelId);
		if (override !== undefined) {
			if (override.ceiling !== null) ceiling = override.ceiling;
			if (override.contextWindow !== null) modelLimit = override.contextWindow;
			if (override.softRatio !== null) softRatio = override.softRatio;
			if (override.hardRatio !== null) hardRatio = override.hardRatio;
		}
	}
	const limit = modelLimit === null ? ceiling : Math.min(ceiling, modelLimit);
	const reserved =
		config.context.reservedOutputTokens + config.context.reinjectionTokens + config.context.safetyMarginTokens;
	return { ceiling, effectiveBudget: Math.max(0, limit - reserved), softRatio, hardRatio };
}

/** A rough token estimate of text: `charsPerToken` characters to a token (default four), rounded up. */
export function estimateTokens(text: string, charsPerToken = 4): number {
	return Math.ceil([...text].length / Math.max(1, charsPerToken));
}

/** Observed use the limits are checked against. */
export type BudgetSnapshot = {
	readonly totalTokens: number;
	readonly taskTokens: number;
	readonly agentTokens: number;
	readonly activeAgents: number;
	readonly now: number;
	/** Cost in USD from the ledger, when reliable; checked against `budgets.maxCostUsd`. */
	readonly costUsd?: number;
	/** Compactions completed or failed in this objective; checked against `budgets.maxCompactions`. */
	readonly compactions?: number;
};

/** Why the budget is exhausted, or none. */
export type BudgetExhaustion = {
	readonly exhausted: boolean;
	readonly reasons: readonly string[];
};

/**
 * Checks every configured limit against `snapshot`: total tokens spent, a task's tokens, an agent's, cost, compactions,
 * concurrent agents, and the execution's duration from `state.createdAt`.
 */
export function checkBudgets(
	config: ConductorConfigShape,
	state: Pick<StateRecord, "createdAt">,
	snapshot: BudgetSnapshot,
): BudgetExhaustion {
	const reasons: string[] = [];
	const { budgets } = config;
	if (budgets.maxTotalTokens !== null && snapshot.totalTokens >= budgets.maxTotalTokens) {
		reasons.push(`total tokens ${snapshot.totalTokens} reached the limit ${budgets.maxTotalTokens}`);
	}
	if (budgets.maxTaskTokens !== null && snapshot.taskTokens >= budgets.maxTaskTokens) {
		reasons.push(`task tokens ${snapshot.taskTokens} reached the limit ${budgets.maxTaskTokens}`);
	}
	if (budgets.maxAgentTokens !== null && snapshot.agentTokens >= budgets.maxAgentTokens) {
		reasons.push(`agent tokens ${snapshot.agentTokens} reached the limit ${budgets.maxAgentTokens}`);
	}
	if (
		budgets.maxCostUsd !== null &&
		budgets.suspendOnCostOverflow &&
		snapshot.costUsd !== undefined &&
		snapshot.costUsd >= budgets.maxCostUsd
	) {
		reasons.push(`cost $${snapshot.costUsd.toFixed(2)} reached the limit $${budgets.maxCostUsd.toFixed(2)}`);
	}
	if (
		budgets.maxCompactions !== null &&
		snapshot.compactions !== undefined &&
		snapshot.compactions >= budgets.maxCompactions
	) {
		reasons.push(`compactions ${snapshot.compactions} reached the limit ${budgets.maxCompactions}`);
	}
	if (snapshot.activeAgents > config.scheduling.maxConcurrentAgents) {
		reasons.push(`${snapshot.activeAgents} active agents exceed the limit ${config.scheduling.maxConcurrentAgents}`);
	}
	if (budgets.maxExecutionMs !== null && snapshot.now - state.createdAt >= budgets.maxExecutionMs) {
		reasons.push(`execution time ${snapshot.now - state.createdAt}ms reached the limit ${budgets.maxExecutionMs}ms`);
	}
	return { exhausted: reasons.length > 0, reasons };
}

/** Remaining tokens of a limit (`null`: unlimited), never negative. */
export function remaining(limit: number | null, used: number): number | null {
	return limit === null ? null : Math.max(0, limit - used);
}

/**
 * Soft budget warnings: limits that have reached `budgets.softWarningRatio` of their allowance without being exhausted.
 * Empty when everything is comfortably under or already exhausted (the exhaustion itself is the warning then).
 */
export function budgetWarnings(
	config: ConductorConfigShape,
	state: Pick<StateRecord, "createdAt">,
	snapshot: BudgetSnapshot,
): string[] {
	if (checkBudgets(config, state, snapshot).exhausted) return [];
	const ratio = config.budgets.softWarningRatio;
	const warnings: string[] = [];
	const at = (limit: number | null, used: number, what: string): void => {
		if (limit !== null && limit > 0 && used / limit >= ratio) {
			warnings.push(`${what} is at ${Math.round((used / limit) * 100)}% of its limit ${limit}`);
		}
	};
	at(config.budgets.maxTotalTokens, snapshot.totalTokens, "total tokens");
	at(config.budgets.maxTaskTokens, snapshot.taskTokens, "task tokens");
	at(config.budgets.maxAgentTokens, snapshot.agentTokens, "agent tokens");
	at(config.budgets.maxCostUsd, snapshot.costUsd ?? 0, "cost");
	at(config.budgets.maxCompactions, snapshot.compactions ?? 0, "compactions");
	at(config.budgets.maxExecutionMs, snapshot.now - state.createdAt, "execution time");
	at(config.scheduling.maxConcurrentAgents, snapshot.activeAgents, "active agents");
	return warnings;
}
