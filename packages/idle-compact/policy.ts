// The idle-compact policy: when an idle conversation's cache goes cold, how large its context must be before
// background compaction is worth it, and what a cache-warm summary saved against a stock cold compaction. All the
// numbers and pure calculations live here so the worker facet and the tests share one source.

import {
	type Api,
	type CompactionPolicy,
	type CompactionSettings,
	calculateCost,
	type Model,
	type ModelRef,
	type Usage,
} from "@earendil-works/pi-roam/v1/worker";
import { ttlSecondsForModelName } from "./model-ttl.ts";

/** The timer never fires sooner than a minute after the turn. */
export const MIN_DELAY_MS = 60_000;

/** Fire this long before the cache entry's lifetime ends, for the request's own latency and timer jitter. */
export const SCHEDULE_MARGIN_MS = 30_000;

/**
 * Upper bound on the idle wait, analogous to Hermes' evicted-agent cache TTL: a sleeping task keeps the session's
 * worker alive, so never hold one for more than an hour.
 */
export const MAX_DELAY_MS = 3_600_000;

/** Prompt cache lifetime of a model: pi-ai's tier where known, else the measured model-name table. */
export function promptCacheTtlMs(model: Model<Api> | undefined, modelId: string): number {
	const tiers = model?.promptCache;
	if (tiers?.short !== undefined) return tiers.short * 1000;
	if (tiers?.long !== undefined) return tiers.long * 1000;
	return ttlSecondsForModelName(modelId) * 1000;
}

/**
 * Delay before the idle timer fires: shortly before the prompt cache expires, never below a minute and never more
 * than the one-hour cap.
 */
export function scheduleDelayMs(ttlMs: number): number {
	return Math.max(MIN_DELAY_MS, Math.min(ttlMs, MAX_DELAY_MS) - SCHEDULE_MARGIN_MS);
}

/** The conversation's effective compaction policy, field by field, as Durable resolves it. */
export function resolveCompactionPolicy(
	settings: CompactionPolicy & Pick<CompactionSettings, "modelOverrides">,
	own: CompactionSettings | undefined,
	ref: ModelRef | undefined,
): CompactionPolicy {
	const key = ref === undefined ? "" : `${ref.provider}/${ref.modelId}`;
	const modelOverride = key === "" ? undefined : own?.modelOverrides?.[key];
	const harnessOverride = key === "" ? undefined : settings.modelOverrides?.[key];
	const layers: readonly (Partial<CompactionPolicy> | undefined)[] = [modelOverride, harnessOverride, own];
	const field = <K extends keyof CompactionPolicy>(name: K): CompactionPolicy[K] => {
		for (const layer of layers) {
			const value = layer?.[name];
			if (value !== undefined) return value as CompactionPolicy[K];
		}
		return settings[name];
	};
	const enabled = modelOverride?.enabled ?? (own?.enabled === false ? false : field("enabled"));
	return {
		enabled,
		reserveTokens: field("reserveTokens"),
		keepRecentTokens: field("keepRecentTokens"),
		backgroundTokens: field("backgroundTokens"),
	};
}

/**
 * The context size (tokens) at which an idle compaction runs: `percent` of the model's context window, rounded to the
 * nearest token (at least one). The plugin's default is 60% from its settings.
 */
export function computeGate(model: Model<Api>, percent: number): number {
	const clamped = Math.max(1, Math.min(100, percent));
	return Math.max(1, Math.round((model.contextWindow * clamped) / 100));
}

function copyUsage(usage: Usage): Usage {
	return {
		input: usage.input,
		output: usage.output,
		cacheRead: usage.cacheRead,
		cacheWrite: usage.cacheWrite,
		...(usage.cacheWrite1h === undefined ? {} : { cacheWrite1h: usage.cacheWrite1h }),
		...(usage.reasoning === undefined ? {} : { reasoning: usage.reasoning }),
		...(usage.imageOutput === undefined ? {} : { imageOutput: usage.imageOutput }),
		totalTokens: usage.totalTokens,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	};
}

function costOf(model: Model<Api>, usage: Usage): number {
	return calculateCost(model, copyUsage(usage)).total;
}

/** Estimated billed price of one model request from the model's catalog rates (never mutates `usage`). */
export function usageCostUsd(model: Model<Api>, usage: Usage): number {
	return costOf(model, usage);
}

/** What one warm summary cost, what the same summary would have cost cold, and the difference. */
export type CompactionSavings = {
	/** Estimated billed price of the warm summary request from the model's catalog rates. */
	readonly warmUsd: number;
	/** Estimated price of a stock cold compaction over the same before-tokens (all input fresh). */
	readonly coldUsd: number;
	/** coldUsd - warmUsd; positive means the warm path saved money. */
	readonly savedUsd: number;
};

/** Compute a warm summary's savings against a stock cold compaction over the same before-tokens. */
export function computeCompactionSavings(model: Model<Api>, beforeTokens: number, usage: Usage): CompactionSavings {
	const warmUsd = costOf(model, usage);
	const coldUsage: Usage = {
		input: Math.max(0, beforeTokens),
		output: usage.output,
		cacheRead: 0,
		cacheWrite: 0,
		totalTokens: Math.max(0, beforeTokens) + usage.output,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	};
	const coldUsd = costOf(model, coldUsage);
	return { warmUsd, coldUsd, savedUsd: coldUsd - warmUsd };
}
