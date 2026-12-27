// Prompt cache lifetimes by model name, for models whose pi-ai definition carries no `promptCache` tiers.
// Migrated from Hermes idle-compact's `model_ttl.py`: models renewed through an OpenAI-compatible relay
// (opencode-go, deepseek, ...) cache prompts automatically, but their catalog entries do not state how long a cached
// prefix lives. Where pi-ai knows the tier (`model.promptCache.short` / `.long`), that value wins; this table is
// only the fallback. The longest matching substring wins. Unknown models get a day, so the timer's own cap decides.

/** Unknown model: the table does not limit it (the scheduler caps the delay). */
export const DEFAULT_TTL_SECONDS = 86_400;

/** Model-name substring -> prompt cache lifetime in seconds. Longest match wins. */
export const TTL_BY_MODEL_SUBSTR: Readonly<Record<string, number>> = {
	deepseek: 5100,
	hy4: 3600,
	"muse-ember": 290,
	"muse-spark": 600,
	spark: 600,
	gpt: 600,
	openai: 600,
	gemini: 600,
	google: 600,
	claude: 300,
	anthropic: 300,
	kimi: 300,
	moonshot: 300,
	qwen: 300,
	dashscope: 300,
	minimax: 300,
	glm: 300,
	zhipu: 300,
	mistral: 300,
	grok: 300,
	xai: 300,
};

/** Prompt cache lifetime in seconds for a model name, by longest matching substring. */
export function ttlSecondsForModelName(model: string): number {
	const name = (model ?? "").trim().toLowerCase();
	let best = -1;
	let ttl = DEFAULT_TTL_SECONDS;
	for (const [sub, value] of Object.entries(TTL_BY_MODEL_SUBSTR)) {
		if (name.includes(sub) && sub.length > best) {
			best = sub.length;
			ttl = value;
		}
	}
	return ttl;
}
