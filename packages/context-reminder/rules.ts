// When an agent is reminded: by the size of its model's window, never by the model's name. Pure.

/** The first reminder and the step to each next one, in tokens. */
export type Rule = { readonly first: number; readonly step: number };

/** The owner's two rules: windows of about a million tokens, and of about 250 thousand. */
export type Rules = { readonly large: Rule; readonly small: Rule };

export const RULES: Rules = {
	large: { first: 250_000, step: 50_000 },
	small: { first: 190_000, step: 15_000 },
};

/** Which windows the owner's rules are for (both ends in). */
const LARGE_FROM = 800_000;
const SMALL_FROM = 240_000;
const SMALL_TO = 320_000;

/** Below this window nobody is reminded: the prompt and a summary alone would pass any mark. */
export const LEAST_WINDOW = 100_000;

/** How far below the window Pi begins to compact by itself (Durable's `reserveTokens` and `backgroundTokens`). */
export const COMPACTS_BELOW = 16_384 + 32_768;

const thousands = (tokens: number) => Math.floor(tokens / 1000) * 1000;

/** The rule for a window; `undefined`: no reminders. */
export function ruleFor(window: number, rules: Rules): Rule | undefined {
	if (window >= LARGE_FROM) return rules.large;
	if (window >= SMALL_FROM && window <= SMALL_TO) return rules.small;
	if (!(window >= LEAST_WINDOW)) return undefined;
	// Another size: a tenth before Pi compacts by itself, and never later than in a window of a million.
	return {
		first: Math.min(rules.large.first, thousands((window - COMPACTS_BELOW) * 0.9)),
		step: Math.min(rules.large.step, thousands(window * 0.06)),
	};
}

/** The highest mark `tokens` has reached; `undefined` before the first. */
export function markAt(tokens: number, { first, step }: Rule): number | undefined {
	if (!(tokens >= first)) return undefined;
	return first + Math.floor((tokens - first) / step) * step;
}

/** The marks a context reaches before Pi begins to compact a window of `window` tokens by itself. */
export function marksBefore(window: number, { first, step }: Rule): readonly number[] {
	const marks: number[] = [];
	for (let mark = first; mark < window - COMPACTS_BELOW; mark += step) marks.push(mark);
	return marks;
}

/** Ready sets of both rules, for the settings. "Balanced" is what the plugin starts with. */
export const PRESETS = {
	early: { large: { first: 150_000, step: 50_000 }, small: { first: 100_000, step: 30_000 } },
	balanced: RULES,
	late: { large: { first: 500_000, step: 100_000 }, small: { first: 195_000, step: 15_000 } },
} satisfies Readonly<Record<string, Rules>>;
export type PresetName = keyof typeof PRESETS;
