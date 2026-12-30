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

/**
 * Whether `model`'s context window can hold `need` tokens (the whole payload) plus the margin: one reservation,
 * `max(0, need) + margin <= window`. The payload is not subtracted twice: `need` already counts everything the spawn
 * needs (task, rendered project section, base prompt, reply), so the leftover room is the model's slack, not another
 * copy of the same need.
 */
export function fitsNeed(model: Pick<ModelInfo, "contextWindow">, need: number, margin?: number): boolean {
	const window = model.contextWindow;
	const keep = margin ?? Math.ceil(window * 0.1);
	return Math.max(0, need) + keep <= window;
}

/** Whether `model` can hold a task needing `tokens` in all (the same single reservation as `fitsNeed`). */
export function fitsTask(model: Pick<ModelInfo, "contextWindow">, tokens: number, margin?: number): boolean {
	return fitsNeed(model, tokens, margin);
}

/** A rough token count of `text`: a character is a quarter of a token, rounded up. */
export function estimateTokens(text: string): number {
	return Math.ceil(text.length / 4);
}

/**
 * Tokens a spawn reserves for what the plugin cannot measure: Pi's own system prompt and tool schemas, and a reply.
 * Kept beside the measured pieces below so the screening total is one honest number.
 */
export const BASE_SYSTEM_TOKENS = 1_000;
export const REPLY_TOKENS = 1_000;

/** What a spawn needs from the pieces the worker measures: its task, the rendered project section, any extra text. */
export type SpawnMeasurement = {
	/** The task as the thread will be given it (with any playbook or shared-work note already appended). */
	readonly task: string;
	/** The plugin's rendered project prompt section for a thread doing that task (measured, not a fixed guess). */
	readonly section: string;
	/** Any other plugin text sent with the spawn (a role playbook appended separately, a skills instruction). */
	readonly extra?: string;
};

/**
 * The tokens a spawn needs, measured: the task, the plugin's rendered project section and any extra text, each at the
 * rough quarter-character estimate, plus the fixed reserve for Pi's unmeasured base prompt and a reply.
 */
export function measuredSpawnTokens(parts: SpawnMeasurement): number {
	return (
		estimateTokens(parts.task) +
		estimateTokens(parts.section) +
		estimateTokens(parts.extra ?? "") +
		BASE_SYSTEM_TOKENS +
		REPLY_TOKENS
	);
}

/**
 * The old fixed screening reserve: the task's estimate plus 2,000 tokens for prompt and reply. Kept for callers that
 * have no measured section; the worker screens with measuredSpawnTokens instead.
 */
export const SYSTEM_TOKENS = 2_000;

/** The tokens a spawn needs: its task's estimate plus the fixed reserve for prompt and reply. */
export function spawnTokens(task: string): number {
	return estimateTokens(task) + SYSTEM_TOKENS;
}
