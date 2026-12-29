// A model's effective context budget: its context window, capped by a ceiling, less what the run reserves and a margin
// for what the estimate misses. Used to keep cheap-worker routing from picking a model too small for the task.

import type { ModelInfo } from "@earendil-works/pi-roam/v1/providers";

/** What is taken off the model's context window: a ceiling, what the run keeps for itself, and a margin. */
export type BudgetParts = {
	/** The most tokens the task may use of the window; none: the whole window. */
	readonly ceiling?: number;
	/** Tokens the run needs besides the task: system prompt, task, reply. */
	readonly reserved: number;
	/** Extra margin; by default a tenth of the context window, rounded up. */
	readonly margin?: number;
};

/** The tokens a model can spend on a task: `max(0, min(window, ceiling) - max(0, reserved) - margin)`. */
export function effectiveBudget(model: Pick<ModelInfo, "contextWindow">, parts: BudgetParts): number {
	const window = model.contextWindow;
	const ceiling = parts.ceiling ?? Number.POSITIVE_INFINITY;
	const margin = parts.margin ?? Math.ceil(window * 0.1);
	return Math.max(0, Math.min(window, ceiling) - Math.max(0, parts.reserved) - margin);
}

/** Whether `model` can hold a task of `tokens`: the tokens are reserved, and the rest of the window must still fit them. */
export function fitsTask(model: Pick<ModelInfo, "contextWindow">, tokens: number, margin?: number): boolean {
	return effectiveBudget(model, { reserved: tokens, ...(margin === undefined ? {} : { margin }) }) >= tokens;
}

/** A rough token count of `text`: a character is a quarter of a token, rounded up. */
export function estimateTokens(text: string): number {
	return Math.ceil(text.length / 4);
}

/** What a thread's spawn reserves besides its task: the orchestrator's prompt, the project's context and a reply. */
export const SYSTEM_TOKENS = 2_000;

/** The tokens a spawn needs: its task's estimate plus the fixed reserve for prompt and reply. */
export function spawnTokens(task: string): number {
	return estimateTokens(task) + SYSTEM_TOKENS;
}
