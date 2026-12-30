// The Hemmingway writing model, called over its OpenAI-compatible API: the same one call the hemmingway skill's
// hemmingway-pass.js makes (one fixed system prompt, one request per text), with the model, the thinking level and
// the cost taken from what the owner chose and what the API reports. Pure: the fetch is passed in, so a test stands
// in for the network.

/** Where chat completions answer: Hemmingway AI's OpenAI-compatible endpoint. */
export const HEMMINGWAY_URL = "https://hemmingway.io/v1/chat/completions";

/** Where the account's models are listed; the list is fetched with the saved key, never guessed. */
export const HEMMINGWAY_MODELS_URL = "https://hemmingway.io/v1/models";

/** The platform portal, where the account's remaining credit shows (the API does not report it). */
export const HEMMINGWAY_PORTAL_URL = "https://hemmingway.io/platform";

/** The model the preservation pass uses (the skill's level 1), also the first of the vendor's list. */
export const HEMMINGWAY_MODEL = "hemmingway-1";

/** The thinking levels the API takes: off (`enable_thinking: false`), or a `reasoning_effort` of low, medium or xhigh. */
export const THINKING_LEVELS = ["off", "low", "medium", "xhigh"] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];
export const DEFAULT_THINKING: ThinkingLevel = "off";

/** The one system prompt the pass uses; it never changes with the text. */
export const HEMMINGWAY_SYSTEM =
	"Rewrite the user text so it reads like a person wrote it. Keep its meaning and facts. Return only the rewritten text.";

/** Hemmingway's published rates, USD per million tokens. */
export const INPUT_PER_M = 0.72;
export const CACHED_INPUT_PER_M = 0.072;
export const OUTPUT_PER_M = 2.7;

/** What one answer is billed at: its tokens and the estimated dollars. */
export type RewriteUsage = {
	readonly promptTokens: number;
	readonly cachedTokens: number;
	readonly completionTokens: number;
};

/** One rewrite: the rewritten text, the model that answered and what it cost. */
export type RewriteOutcome =
	| {
			readonly ok: true;
			readonly text: string;
			readonly model: string;
			readonly usage: RewriteUsage;
			readonly costUsd: number;
	  }
	| { readonly ok: false; readonly error: string };

/** The account's models, or why they could not be listed. */
export type ModelsOutcome =
	| { readonly ok: true; readonly models: string[] }
	| { readonly ok: false; readonly error: string };

/** Whether the model thinks before answering at `thinking`. */
export function thinks(thinking: ThinkingLevel): boolean {
	return thinking !== "off";
}

/** The most tokens the answer may take: a small floor, 1.6 tokens a word (4 when thinking), never past 8192. */
export function outputCap(text: string, thinking: ThinkingLevel | boolean = false): number {
	const on = typeof thinking === "boolean" ? thinking : thinks(thinking);
	const words = (text.match(/\b\w+\b/g) ?? []).length;
	const ratio = on ? 4 : 1.6;
	const floor = on ? 768 : 256;
	return Math.min(8192, Math.max(floor, Math.ceil((words * ratio) / 64) * 64));
}

/** The estimated dollars one answer cost: uncached input, cached input and output at their own rates. */
export function estimateCost(usage: RewriteUsage): number {
	const uncached = Math.max(0, usage.promptTokens - usage.cachedTokens);
	return (
		(uncached * INPUT_PER_M + usage.cachedTokens * CACHED_INPUT_PER_M + usage.completionTokens * OUTPUT_PER_M) / 1e6
	);
}

/** The request body one rewrite sends: the chosen model, the chosen thinking level and the capped answer. */
export function rewriteBody(
	text: string,
	model = HEMMINGWAY_MODEL,
	thinking: ThinkingLevel = DEFAULT_THINKING,
): Record<string, unknown> {
	const body: Record<string, unknown> = {
		model: model.trim() === "" ? HEMMINGWAY_MODEL : model.trim(),
		temperature: 1.0,
		max_tokens: outputCap(text, thinking),
		messages: [
			{ role: "system", content: HEMMINGWAY_SYSTEM },
			{ role: "user", content: text },
		],
	};
	if (thinks(thinking)) body.reasoning_effort = thinking;
	else body.enable_thinking = false;
	return body;
}

function numberOr0(value: unknown): number {
	const number = Number(value);
	return Number.isFinite(number) && number > 0 ? number : 0;
}

/** The usage from an answer's JSON, as the API reports it. */
export function usageOf(data: unknown): RewriteUsage {
	const usage = (data !== null && typeof data === "object" ? (data as { usage?: unknown }).usage : undefined) ?? {};
	const record = usage as {
		prompt_tokens?: unknown;
		completion_tokens?: unknown;
		prompt_tokens_details?: { cached_tokens?: unknown };
	};
	return {
		promptTokens: numberOr0(record.prompt_tokens),
		cachedTokens: numberOr0(record.prompt_tokens_details?.cached_tokens),
		completionTokens: numberOr0(record.completion_tokens),
	};
}

/** What one rewrite needs: the text, the API key, the model and the thinking level; the fetch is a test's to stand in. */
export type RewriteOptions = {
	readonly text: string;
	readonly key: string;
	readonly model?: string;
	readonly thinking?: ThinkingLevel;
	readonly fetchImpl?: typeof fetch;
	readonly signal?: AbortSignal;
};

/** Rewrites `text` once through the Hemmingway model, answering the text, the model and the cost. */
export async function rewrite(options: RewriteOptions): Promise<RewriteOutcome> {
	const text = options.text;
	if (text.trim() === "") return { ok: false, error: "Nothing to rewrite: the text is empty." };
	const key = options.key.trim();
	if (key === "") return { ok: false, error: "No Hemmingway API key is set." };
	const fetchImpl = options.fetchImpl ?? fetch;
	let response: Response;
	try {
		response = await fetchImpl(HEMMINGWAY_URL, {
			method: "POST",
			headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
			body: JSON.stringify(rewriteBody(text, options.model, options.thinking)),
			...(options.signal === undefined ? {} : { signal: options.signal }),
		});
	} catch (error) {
		return {
			ok: false,
			error: `Hemmingway could not be reached: ${error instanceof Error ? error.message : String(error)}`,
		};
	}
	let data: unknown;
	try {
		data = await response.json();
	} catch {
		return { ok: false, error: `Hemmingway answered HTTP ${response.status} with no readable body.` };
	}
	if (!response.ok) {
		const detail = (data as { error?: { message?: unknown } } | null)?.error?.message;
		const said = typeof detail === "string" && detail !== "" ? detail : JSON.stringify(data).slice(0, 200);
		return { ok: false, error: `Hemmingway answered HTTP ${response.status}: ${said}` };
	}
	const answer = data as {
		model?: unknown;
		choices?: { message?: { content?: unknown } }[];
	};
	const rewritten = answer.choices?.[0]?.message?.content;
	if (typeof rewritten !== "string") return { ok: false, error: "Hemmingway answered with no text." };
	const usage = usageOf(data);
	const asked = options.model?.trim() ?? "";
	return {
		ok: true,
		text: rewritten,
		model: typeof answer.model === "string" && answer.model !== "" ? answer.model : asked || HEMMINGWAY_MODEL,
		usage,
		costUsd: estimateCost(usage),
	};
}

/** Lists the account's models from `GET /v1/models`, in the order the API gives them. */
export async function listModels(options: {
	readonly key: string;
	readonly fetchImpl?: typeof fetch;
	readonly signal?: AbortSignal;
}): Promise<ModelsOutcome> {
	const key = options.key.trim();
	if (key === "") return { ok: false, error: "No Hemmingway API key is set." };
	const fetchImpl = options.fetchImpl ?? fetch;
	let response: Response;
	try {
		response = await fetchImpl(HEMMINGWAY_MODELS_URL, {
			method: "GET",
			headers: { Authorization: `Bearer ${key}` },
			...(options.signal === undefined ? {} : { signal: options.signal }),
		});
	} catch (error) {
		return {
			ok: false,
			error: `Hemmingway could not be reached: ${error instanceof Error ? error.message : String(error)}`,
		};
	}
	let data: unknown;
	try {
		data = await response.json();
	} catch {
		return { ok: false, error: `Hemmingway answered HTTP ${response.status} with no readable body.` };
	}
	if (!response.ok) {
		const detail = (data as { error?: { message?: unknown } } | null)?.error?.message;
		const said = typeof detail === "string" && detail !== "" ? detail : JSON.stringify(data).slice(0, 200);
		return { ok: false, error: `Hemmingway answered HTTP ${response.status}: ${said}` };
	}
	const listed = (data as { data?: { id?: unknown }[] } | null)?.data;
	const models = Array.isArray(listed)
		? listed.map((entry) => entry?.id).filter((id): id is string => typeof id === "string" && id.trim() !== "")
		: [];
	return { ok: true, models: [...new Set(models)] };
}
