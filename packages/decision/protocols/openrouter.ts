// OpenRouter's Decisions API: POST <base>/decisions with `{ model, state, questions }`; our `bool` goes out as
// `noul`. Images ride as `image_url` parts before the state. OpenRouter lists its decision models at
// GET <base>/models?output_modalities=decisions (modalities, context and price per model), and reports its own cost in
// `usage.cost`.

import type { ImageBlock, ModelEntry, ModelInput, Question } from "../contract.ts";
import { getJson, requestJson } from "./http.ts";
import {
	imageDataUrl,
	isRecord,
	providerReportedCost,
	readSystemOneAnswers,
	readUsage,
	refuseMedia,
	toSystemOneQuestions,
	withPath,
} from "./shared.ts";
import {
	AdapterError,
	type CallInput,
	type CallOptions,
	type CallProduct,
	type Connection,
	type ProtocolAdapter,
} from "./types.ts";

const LABEL = "OpenRouter Decisions";

/** The endpoint of an OpenRouter provider: `<base>/decisions`. */
export function openRouterEndpoint(connection: Connection): string {
	return withPath(connection.baseUrl, "decisions");
}

/** The request OpenRouter's Decisions API is sent for `model` and `input`. */
export function buildOpenRouterRequest(
	connection: Connection,
	key: string,
	model: string,
	input: CallInput,
): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
	refuseMedia(input.media, LABEL);
	const questions = toSystemOneQuestions(input.questions);
	const images = input.images ?? [];
	const state: unknown =
		images.length === 0
			? input.state
			: [
					...images.map((image: ImageBlock) => ({
						type: "image_url",
						image_url: { url: imageDataUrl(image) },
					})),
					input.state,
				];
	return {
		url: openRouterEndpoint(connection),
		headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
		body: { model, state, questions },
	};
}

/** Reads one OpenRouter Decisions response; a `refusal` answer fails the call as `refused`. */
export function readOpenRouterResponse(json: unknown, questions: Record<string, Question>, model: string): CallProduct {
	if (!isRecord(json)) throw new AdapterError("unreadable-response", `${LABEL} returned an unexpected response`);
	if (isRecord(json.answers)) {
		for (const [id, answer] of Object.entries(json.answers)) {
			if (isRecord(answer) && answer.type === "refusal") {
				throw new AdapterError("refused", `${LABEL} refused to answer "${id}"`);
			}
		}
	}
	const answers = readSystemOneAnswers(LABEL, json.answers, questions);
	const usage = readUsage(json.usage, { costUsd: providerReportedCost(json.usage) });
	return {
		answers,
		...(usage === undefined ? {} : { usage }),
		...(typeof json.id === "string" && json.id !== "" ? { responseId: json.id } : {}),
		model: typeof json.model === "string" && json.model !== "" ? json.model : model,
	};
}

const INPUT_MODALITIES: Readonly<Record<string, ModelInput>> = {
	text: "text",
	image: "image",
	audio: "audio",
	video: "video",
	file: "pdf",
};

/** OpenRouter's live classifier catalog: Models API entries with `output_modalities=decisions`. */
async function openRouterCatalog(
	connection: Connection,
	key: string,
	options: { readonly timeoutMs: number; readonly signal?: AbortSignal },
): Promise<ModelEntry[]> {
	const url = `${withPath(connection.baseUrl, "models")}?output_modalities=decisions`;
	const headers: Record<string, string> = {};
	if (key !== "") headers.authorization = `Bearer ${key}`;
	const json = await getJson(url, headers, {
		timeoutMs: options.timeoutMs,
		label: "OpenRouter models",
		...(options.signal === undefined ? {} : { signal: options.signal }),
	});
	if (!isRecord(json) || !Array.isArray(json.data)) {
		throw new AdapterError("unreadable-response", "OpenRouter models returned an unexpected response");
	}
	const models: ModelEntry[] = [];
	for (const item of json.data) {
		if (!isRecord(item) || typeof item.id !== "string" || item.id === "") continue;
		const architecture = isRecord(item.architecture) ? item.architecture : {};
		const rawInput = Array.isArray(architecture.input_modalities) ? architecture.input_modalities : [];
		const input: ModelInput[] = [];
		for (const modality of rawInput) {
			if (typeof modality !== "string") continue;
			const mapped = INPUT_MODALITIES[modality];
			if (mapped !== undefined && !input.includes(mapped)) input.push(mapped);
		}
		if (input.length === 0) input.push("text");
		const pricing = isRecord(item.pricing) ? item.pricing : {};
		const promptPrice = typeof pricing.prompt === "string" ? Number(pricing.prompt) : Number(pricing.prompt);
		const pricePerMTok = Number.isFinite(promptPrice) && promptPrice >= 0 ? promptPrice * 1_000_000 : 0;
		const context = typeof item.context_length === "number" ? item.context_length : 0;
		models.push({
			id: item.id,
			name: typeof item.name === "string" && item.name !== "" ? item.name : item.id,
			input,
			contextWindow: Number.isFinite(context) && context > 0 ? Math.round(context) : 0,
			maxQuestions: 0,
			maxChoices: 0,
			maxLevels: 0,
			pricePerMTok,
			free: pricePerMTok === 0,
			source: "discovered",
		});
	}
	if (models.length === 0) {
		throw new AdapterError("request-failed", "OpenRouter listed no decision models");
	}
	return models.sort((a, b) => a.id.localeCompare(b.id));
}

/** The OpenRouter Decisions adapter. */
export const openRouterAdapter: ProtocolAdapter = {
	id: "openrouter",
	name: "OpenRouter Decisions",
	endpoint: openRouterEndpoint,
	async call(connection, key, model, input, options: CallOptions): Promise<CallProduct> {
		const request = buildOpenRouterRequest(connection, key, model, input);
		const json = await requestJson("POST", request.url, request.headers, {
			timeoutMs: options.timeoutMs,
			label: LABEL,
			body: request.body,
			...(options.signal === undefined ? {} : { signal: options.signal }),
		});
		return readOpenRouterResponse(json, input.questions, model);
	},
	catalog: openRouterCatalog,
};
