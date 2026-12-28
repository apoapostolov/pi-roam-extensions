// Google's Decisions API: POST <base>/decisions with `{ model, input, questions }` and the Gemini API key in
// `x-goog-api-key`. The input is text, or text plus content blocks (image, audio, video, document) as base64 data with
// their MIME type. Our `bool` goes out as `noul` with criteria named `true_description`/`false_description`; the
// answers come back in System One's shape (noul, choice, score with confidence). Only Gemini Decision models read
// documents, audio and video; every question id must be 1–64 letters, digits, \`_\` or \`-\`, with 2–255 options or
// levels.

import type { MediaBlock, ModelEntry, Question } from "../contract.ts";
import { getJson, requestJson } from "./http.ts";
import { GEMINI_MODELS } from "./models.ts";
import { isRecord, readSystemOneAnswers, readUsage, requiredProbability, withPath } from "./shared.ts";
import {
	AdapterError,
	type CallInput,
	type CallOptions,
	type CallProduct,
	type Connection,
	type ProtocolAdapter,
} from "./types.ts";

const LABEL = "Gemini Decisions";
const QUESTION_KEY = /^[A-Za-z0-9_-]{1,64}$/;

/** The endpoint of a Gemini Decisions provider: `<base>/decisions`. */
export function geminiDecisionsEndpoint(connection: Connection): string {
	return withPath(connection.baseUrl, "decisions");
}

/** Our questions as Gemini Decisions questions: `bool` becomes `noul` with `true_description`/`false_description`. */
export function toGeminiQuestions(questions: Record<string, Question>): Record<string, unknown> {
	return Object.fromEntries(
		Object.entries(questions).map(([id, question]) => {
			if (question.type !== "bool") return [id, question];
			return [
				id,
				{
					type: "noul",
					instructions: question.instructions,
					criteria: {
						true_description: question.criteria.true,
						false_description: question.criteria.false,
					},
				},
			];
		}),
	);
}

function mediaBlock(item: MediaBlock): Record<string, unknown> {
	return {
		type: item.type,
		data: item.data,
		mime_type: item.mimeType,
		...(item.resolution === undefined ? {} : { resolution: item.resolution }),
	};
}

/** The request Gemini's Decisions API is sent for `model` and `input`. */
export function buildGeminiDecisionsRequest(
	connection: Connection,
	key: string,
	model: string,
	input: CallInput,
): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
	for (const [id, question] of Object.entries(input.questions)) {
		if (!QUESTION_KEY.test(id)) {
			throw new AdapterError(
				"invalid-request",
				`Gemini Decisions question ids are 1–64 letters, digits, "_" or "-"; got "${id}"`,
			);
		}
		if (question.type === "choice") {
			const count = Object.keys(question.criteria).length;
			if (count < 2) {
				throw new AdapterError("invalid-request", `Gemini Decisions choice "${id}" needs at least 2 options`);
			}
		}
		if (question.type === "score" && question.criteria.length < 2) {
			throw new AdapterError("invalid-request", `Gemini Decisions score "${id}" needs at least 2 levels`);
		}
	}
	const text = typeof input.state === "string" ? input.state : JSON.stringify(input.state);
	const images = input.images ?? [];
	const media = input.media ?? [];
	let content: unknown = text;
	if (images.length > 0 || media.length > 0) {
		const parts: unknown[] = [{ type: "text", text }];
		for (const image of images) {
			parts.push({ type: "image", data: image.data, mime_type: image.mimeType });
		}
		media.forEach((item, index) => {
			parts.push({ type: "text", text: `\n\n<attachment-${index + 1}>:\n` });
			parts.push(mediaBlock(item));
		});
		content = parts;
	}
	return {
		url: geminiDecisionsEndpoint(connection),
		headers: { "content-type": "application/json", "x-goog-api-key": key },
		body: { model, input: content, questions: toGeminiQuestions(input.questions) },
	};
}

/** Reads one Gemini Decisions response (`answers` plus `usage.total_input_tokens` / `total_output_tokens`). */
export function readGeminiDecisionsResponse(
	json: unknown,
	questions: Record<string, Question>,
	model: string,
): CallProduct {
	if (!isRecord(json)) throw new AdapterError("unreadable-response", `${LABEL} returned an unexpected response`);
	const answers = readSystemOneAnswers(LABEL, json.answers, questions);
	// Gemini's noul answers carry a confidence too; the shared bool answer keeps only its probability.
	for (const [id, question] of Object.entries(questions)) {
		if (question.type !== "bool") continue;
		const raw = isRecord(json.answers) ? json.answers[id] : undefined;
		if (isRecord(raw) && typeof raw.confidence === "number" && raw.confidence >= 0 && raw.confidence <= 1) {
			// valid confidence; nothing to add to the shared answer shape
			void requiredProbability(LABEL, `confidence for ${id}`, raw.confidence);
		}
	}
	const rawUsage = isRecord(json.usage) ? json.usage : undefined;
	const usage =
		rawUsage === undefined
			? undefined
			: readUsage({
					input_tokens: rawUsage.total_input_tokens,
					output_tokens: rawUsage.total_output_tokens,
				});
	return {
		answers,
		...(usage === undefined ? {} : { usage }),
		model,
	};
}

/** Gemini's live classifier catalog at GET <base>/models; the bundled decision models when it lists none. */
async function geminiCatalog(
	connection: Connection,
	key: string,
	options: { readonly timeoutMs: number; readonly signal?: AbortSignal },
): Promise<ModelEntry[]> {
	const json = await getJson(
		withPath(connection.baseUrl, "models"),
		{ "x-goog-api-key": key },
		{
			timeoutMs: options.timeoutMs,
			label: "Gemini models",
			...(options.signal === undefined ? {} : { signal: options.signal }),
		},
	);
	if (!isRecord(json) || !Array.isArray(json.models)) {
		throw new AdapterError("unreadable-response", "Gemini models returned an unexpected response");
	}
	const found: ModelEntry[] = [];
	for (const item of json.models) {
		if (!isRecord(item) || typeof item.name !== "string") continue;
		const id = item.name.replace(/^models\//, "");
		if (!id.startsWith("gemini-decision-")) continue;
		const bundled = GEMINI_MODELS.find((model) => model.id === id);
		found.push(
			bundled === undefined
				? {
						id,
						name: typeof item.displayName === "string" && item.displayName !== "" ? item.displayName : id,
						input: ["text", "image", "audio", "video", "pdf"],
						contextWindow: 262_144,
						maxQuestions: 1000,
						maxChoices: 255,
						maxLevels: 255,
						pricePerMTok: 0.1,
						free: false,
						source: "discovered",
					}
				: { ...bundled, source: "discovered" },
		);
	}
	if (found.length === 0) return GEMINI_MODELS.map((model) => ({ ...model }));
	return found.sort((a, b) => a.id.localeCompare(b.id));
}

/** The Gemini Decisions adapter. */
export const geminiDecisionsAdapter: ProtocolAdapter = {
	id: "gemini-decisions",
	name: "Gemini Decisions",
	endpoint: geminiDecisionsEndpoint,
	async call(connection, key, model, input, options: CallOptions): Promise<CallProduct> {
		const request = buildGeminiDecisionsRequest(connection, key, model, input);
		const json = await requestJson("POST", request.url, request.headers, {
			timeoutMs: options.timeoutMs,
			label: LABEL,
			body: request.body,
			...(options.signal === undefined ? {} : { signal: options.signal }),
		});
		return readGeminiDecisionsResponse(json, input.questions, model);
	},
	catalog: geminiCatalog,
};
