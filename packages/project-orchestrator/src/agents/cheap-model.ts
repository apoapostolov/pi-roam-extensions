// How a project's threads get a cheaper model: from the session's own provider cost data, never from a hard-coded model
// id. The orchestrator keeps the model the person chose; an explicit per-thread model choice always wins.

import type { ModelChoice, ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import type { ModelInfo, ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { effectiveBudget } from "./budget.ts";

/** Thinking levels by increasing cost: prefer a little reasoning where the model has it, `off` otherwise. */
const CHEAP_LEVELS: readonly ThinkingLevel[] = ["minimal", "low", "medium", "high", "xhigh", "max", "off"];

/** The price of a million input plus a million output tokens, as the provider lists it. */
export function tokenCost(model: ModelInfo): number {
	return model.cost.input + model.cost.output;
}

/**
 * The cheapest offered model strictly cheaper than `current`, or `undefined` when the current model's cost isn't
 * listed or nothing offered is cheaper. Equal prices keep the order the providers and models are offered in. With
 * `neededTokens` given, a model whose effective context budget (see `effectiveBudget`) can't hold the task is skipped.
 */
export function cheaperModel(
	rows: readonly ProviderRows[],
	current: ModelChoice,
	neededTokens?: number,
): ModelChoice | undefined {
	const now = findModel(rows, current);
	if (now === undefined) return undefined;
	const nowCost = tokenCost(now);
	let best: { readonly choice: ModelChoice; readonly cost: number } | undefined;
	for (const row of rows) {
		for (const info of row.models) {
			const cost = tokenCost(info);
			if (!(cost < nowCost) || (best !== undefined && !(cost < best.cost))) continue;
			if (neededTokens !== undefined && effectiveBudget(info, { reserved: neededTokens }) < neededTokens) continue;
			best = { choice: { provider: row.provider, model: info.model, thinking: cheapThinking(info) }, cost };
		}
	}
	return best?.choice;
}

/** The cheapest thinking level `model` offers. */
export function cheapThinking(model: ModelInfo): ThinkingLevel {
	return CHEAP_LEVELS.find((level) => model.thinkingLevels.includes(level)) ?? "off";
}

/** The row of `choice` among `rows`, if the session offers it. */
function findModel(rows: readonly ProviderRows[], choice: ModelChoice): ModelInfo | undefined {
	return rows.find(({ provider }) => provider === choice.provider)?.models.find(({ model }) => model === choice.model);
}
