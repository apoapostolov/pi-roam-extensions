// Helpers the adapters share: JSON shape checks, probability and number checks, question translation between our
// choice/score/bool shape and System One's choice/score/noul (and OpenAI's predicate), image data URLs, usage parsing
// and the system-one answer reader.

import type { Answer, ErrorKind, ImageBlock, MediaBlock, ModelEntry, Question, Usage } from "../contract.ts";
import { AdapterError } from "./types.ts";

/** Whether `value` is a plain object (not null, not an array). */
export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `value` as a finite number, or an answer-mismatch failure naming `field`. */
export function requiredNumber(label: string, field: string, value: unknown): number {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		throw new AdapterError("answer-mismatch", `${label} returned an invalid ${field}`);
	}
	return value;
}

/** `value` as a probability (0 to 1), or an answer-mismatch failure. */
export function requiredProbability(label: string, field: string, value: unknown): number {
	const number = requiredNumber(label, field, value);
	if (number < 0 || number > 1) {
		throw new AdapterError("answer-mismatch", `${label} returned an out-of-range ${field}: ${number}`);
	}
	return number;
}

/** A probabilities object whose keys are exactly `labels` and whose values are probabilities. */
export function requiredProbabilities(
	label: string,
	field: string,
	value: unknown,
	labels: readonly string[],
): Record<string, number> {
	if (!isRecord(value))
		throw new AdapterError("answer-mismatch", `${label} returned invalid probabilities for ${field}`);
	const keys = Object.keys(value);
	if (keys.length !== labels.length || !labels.every((name) => Object.hasOwn(value, name))) {
		throw new AdapterError(
			"answer-mismatch",
			`${label} returned probabilities for ${field} that do not match its options`,
		);
	}
	const out: Record<string, number> = {};
	for (const name of labels) out[name] = requiredProbability(label, `probability for ${field}.${name}`, value[name]);
	return out;
}

/** An image as a data URL (base64 data, MIME type). */
export function imageDataUrl(image: ImageBlock): string {
	return `data:${image.mimeType};base64,${image.data}`;
}

/** The bytes format System One assets name: png or jpeg only. */
export function assetFormat(image: ImageBlock): "png" | "jpeg" {
	if (image.mimeType === "image/png") return "png";
	if (image.mimeType === "image/jpeg" || image.mimeType === "image/jpg") return "jpeg";
	throw new AdapterError(
		"media-unsupported",
		`This model reads PNG and JPEG images only, got ${image.mimeType || "an unknown type"}`,
	);
}

/** Refuses media blocks a protocol does not read. */
export function refuseMedia(media: readonly MediaBlock[] | undefined, protocolName: string): void {
	if (media !== undefined && media.length > 0) {
		throw new AdapterError("media-unsupported", `${protocolName} reads images only, not documents, audio or video`);
	}
}

/** Our questions as System One questions: `bool` maps to the wire's `noul`. */
export function toSystemOneQuestions(questions: Record<string, Question>): Record<string, unknown> {
	return Object.fromEntries(
		Object.entries(questions).map(([id, question]) => [
			id,
			question.type === "bool" ? { ...question, type: "noul" } : question,
		]),
	);
}

/**
 * Reads System One's answers (TypeSafe, OpenRouter, OpenCode Go/Zen, Vercel, Baseten, Cloudflare): a choice with its
 * probabilities and confidence, a score on its rubric, a noul as our bool. Every question must be answered with the
 * matching shape and valid labels/range; anything else is an answer-mismatch failure.
 */
export function readSystemOneAnswers(
	label: string,
	raw: unknown,
	questions: Record<string, Question>,
): Record<string, Answer> {
	if (!isRecord(raw)) throw new AdapterError("unreadable-response", `${label} returned an unexpected response`);
	const answers: Record<string, Answer> = {};
	for (const [id, question] of Object.entries(questions)) {
		const answer = raw[id];
		if (!isRecord(answer)) throw new AdapterError("answer-mismatch", `${label} did not answer "${id}"`);
		if (question.type === "choice") {
			if (answer.type !== "choice" || typeof answer.choice !== "string") {
				throw new AdapterError("answer-mismatch", `${label} did not return a choice answer for "${id}"`);
			}
			const labels = Object.keys(question.criteria);
			if (!Object.hasOwn(question.criteria, answer.choice)) {
				throw new AdapterError(
					"answer-mismatch",
					`${label} picked "${answer.choice}" for "${id}", not one of its options`,
				);
			}
			answers[id] = {
				type: "choice",
				choice: answer.choice,
				probabilities: requiredProbabilities(label, id, answer.probabilities, labels),
				confidence: requiredProbability(label, `confidence for ${id}`, answer.confidence),
			};
		} else if (question.type === "score") {
			if (answer.type !== "score") {
				throw new AdapterError("answer-mismatch", `${label} did not return a score answer for "${id}"`);
			}
			const score = requiredNumber(label, `score for ${id}`, answer.score);
			const highest = question.criteria.length - 1;
			if (score < 0 || score > highest) {
				throw new AdapterError(
					"answer-mismatch",
					`${label} returned score ${score} for "${id}", outside 0–${highest}`,
				);
			}
			answers[id] = {
				type: "score",
				score,
				confidence: requiredProbability(label, `confidence for ${id}`, answer.confidence),
			};
		} else {
			const field = answer.type === "noul" ? answer.noul : answer.type === "bool" ? answer.probability : undefined;
			if (field === undefined) {
				throw new AdapterError("answer-mismatch", `${label} did not return a yes/no answer for "${id}"`);
			}
			answers[id] = { type: "bool", probability: requiredProbability(label, `probability for ${id}`, field) };
		}
	}
	return answers;
}

/** Reads a System One usage object (`{ input_tokens, output_tokens }`); undefined when it is absent or malformed. */
export function readUsage(value: unknown, extra?: { costUsd?: number }): Usage | undefined {
	if (!isRecord(value)) return undefined;
	const input = typeof value.input_tokens === "number" && Number.isFinite(value.input_tokens) ? value.input_tokens : 0;
	const output =
		typeof value.output_tokens === "number" && Number.isFinite(value.output_tokens) ? value.output_tokens : 0;
	if (value.input_tokens === undefined && value.output_tokens === undefined) return undefined;
	const usage: Usage = {
		inputTokens: Math.max(0, Math.round(input)),
		outputTokens: Math.max(0, Math.round(output)),
	};
	if (extra?.costUsd !== undefined && Number.isFinite(extra.costUsd) && extra.costUsd >= 0) {
		usage.costUsd = extra.costUsd;
	}
	return usage;
}

/** The extra per-call cost a provider reports itself (OpenRouter's `usage.cost`, in credits = USD). */
export function providerReportedCost(usage: unknown): number | undefined {
	if (!isRecord(usage)) return undefined;
	const cost = usage.cost;
	return typeof cost === "number" && Number.isFinite(cost) && cost >= 0 ? cost : undefined;
}

/** A bundled model entry: the fields the preset's catalog states, the rest 0/false/"bundled". */
export function bundledModel(
	entry: Pick<ModelEntry, "id" | "name"> & Partial<Omit<ModelEntry, "id" | "name">>,
): ModelEntry {
	return {
		id: entry.id,
		name: entry.name,
		input: [...(entry.input ?? ["text"])],
		contextWindow: entry.contextWindow ?? 0,
		maxQuestions: entry.maxQuestions ?? 0,
		maxChoices: entry.maxChoices ?? 0,
		maxLevels: entry.maxLevels ?? 0,
		pricePerMTok: entry.pricePerMTok ?? 0,
		free: entry.free ?? (entry.pricePerMTok ?? 0) === 0,
		source: entry.source ?? "bundled",
	};
}

/** `base` with a path segment appended (the base URL's trailing slash optional). */
export function withPath(baseUrl: string, path: string): string {
	const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
	return new URL(path, base).toString();
}

/** A provider failure thrown from a response reader: an answer that does not fit the question, as an AdapterError. */
export function fail(kind: ErrorKind, message: string): never {
	throw new AdapterError(kind, message);
}
