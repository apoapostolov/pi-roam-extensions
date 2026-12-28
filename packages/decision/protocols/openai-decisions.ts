// OpenAI's Decisions API: POST <base>/decisions with `{ model, input, questions }`. The state is text (a string or
// its JSON); images become `input_image` parts of one user message. Questions go as an array: `predicate` (our
// `bool`, with the meanings of true and false appended to the instructions), `choice` (`choices` as value/description
// objects) or `score` (`levels` as label/description objects). Answers come as an array keyed by `name`; a `refusal`
// answer fails the call as `refused`. Only `gpt-6-luna` is supported; 504 is not retried (a huge input times out at
// the gateway).

import type { ImageBlock, Question } from "../contract.ts";
import { requestJson } from "./http.ts";
import {
	imageDataUrl,
	isRecord,
	readUsage,
	refuseMedia,
	requiredNumber,
	requiredProbabilities,
	requiredProbability,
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

const LABEL = "OpenAI Decisions";

/** The endpoint of an OpenAI Decisions provider: `<base>/decisions`. */
export function openAiDecisionsEndpoint(connection: Connection): string {
	return withPath(connection.baseUrl, "decisions");
}

function predicateInstructions(question: { instructions: string; criteria: { true: string; false: string } }): string {
	const meanings: string[] = [];
	if (question.criteria.true !== "") meanings.push(`True means: ${question.criteria.true}`);
	if (question.criteria.false !== "") meanings.push(`False means: ${question.criteria.false}`);
	return meanings.length === 0 ? question.instructions : `${question.instructions}\n\n${meanings.join("\n")}`;
}

/** Our questions as OpenAI's array of named `predicate`, `choice` and `score` questions. */
export function toOpenAiQuestions(questions: Record<string, Question>): Record<string, unknown>[] {
	return Object.entries(questions).map(([name, question]) => {
		if (question.type === "choice") {
			return {
				type: "choice",
				name,
				instructions: question.instructions,
				choices: Object.entries(question.criteria).map(([value, description]) => ({
					value,
					...(description === "" ? {} : { description }),
				})),
			};
		}
		if (question.type === "score") {
			return {
				type: "score",
				name,
				instructions: question.instructions,
				levels: question.criteria.map((description, index) => ({
					label: String(index),
					...(description === "" ? {} : { description }),
				})),
			};
		}
		return { type: "predicate", name, instructions: predicateInstructions(question) };
	});
}

/** The request OpenAI's Decisions API is sent for `model` and `input`. */
export function buildOpenAiDecisionsRequest(
	connection: Connection,
	key: string,
	model: string,
	input: CallInput,
): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
	refuseMedia(input.media, LABEL);
	const stateText = typeof input.state === "string" ? input.state : JSON.stringify(input.state);
	const images = input.images ?? [];
	const content =
		images.length === 0
			? stateText
			: [
					{
						role: "user",
						content: [
							{ type: "input_text", text: stateText },
							...images.map((image: ImageBlock) => ({
								type: "input_image",
								image_url: imageDataUrl(image),
							})),
						],
					},
				];
	return {
		url: openAiDecisionsEndpoint(connection),
		headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
		body: { model, input: content, questions: toOpenAiQuestions(input.questions) },
	};
}

function choiceProbabilities(
	label: string,
	id: string,
	value: unknown,
	criteria: Record<string, string>,
): Record<string, number> {
	if (!Array.isArray(value)) {
		throw new AdapterError("answer-mismatch", `${label} returned invalid probabilities for "${id}"`);
	}
	const raw: Record<string, unknown> = {};
	for (const item of value) {
		if (!isRecord(item) || typeof item.value !== "string") {
			throw new AdapterError("answer-mismatch", `${label} returned invalid probabilities for "${id}"`);
		}
		raw[item.value] = item.probability;
	}
	return requiredProbabilities(label, id, raw, Object.keys(criteria));
}

/** Reads one OpenAI Decisions response. */
export function readOpenAiDecisionsResponse(
	json: unknown,
	questions: Record<string, Question>,
	model: string,
): CallProduct {
	if (!isRecord(json)) throw new AdapterError("unreadable-response", `${LABEL} returned an unexpected response`);
	if (!Array.isArray(json.answers)) {
		throw new AdapterError("unreadable-response", `${LABEL} returned no answers`);
	}
	const byName = new Map<string, Record<string, unknown>>();
	for (const answer of json.answers) {
		if (isRecord(answer) && typeof answer.name === "string") byName.set(answer.name, answer);
	}
	const answers: CallProduct["answers"] = {};
	for (const [id, question] of Object.entries(questions)) {
		const answer = byName.get(id);
		if (answer === undefined) throw new AdapterError("answer-mismatch", `${LABEL} did not answer "${id}"`);
		if (answer.type === "refusal") throw new AdapterError("refused", `${LABEL} refused to answer "${id}"`);
		if (question.type === "choice") {
			if (answer.type !== "choice" || typeof answer.choice !== "string") {
				throw new AdapterError("answer-mismatch", `${LABEL} did not return a choice answer for "${id}"`);
			}
			if (!Object.hasOwn(question.criteria, answer.choice)) {
				throw new AdapterError(
					"answer-mismatch",
					`${LABEL} picked "${answer.choice}" for "${id}", not one of its options`,
				);
			}
			answers[id] = {
				type: "choice",
				choice: answer.choice,
				probabilities: choiceProbabilities(LABEL, id, answer.probabilities, question.criteria),
				confidence: requiredProbability(LABEL, `confidence for ${id}`, answer.confidence),
			};
		} else if (question.type === "score") {
			if (answer.type !== "score") {
				throw new AdapterError("answer-mismatch", `${LABEL} did not return a score answer for "${id}"`);
			}
			const score = requiredNumber(LABEL, `score for ${id}`, answer.score);
			const highest = question.criteria.length - 1;
			if (score < 0 || score > highest) {
				throw new AdapterError(
					"answer-mismatch",
					`${LABEL} returned score ${score} for "${id}", outside 0–${highest}`,
				);
			}
			answers[id] = {
				type: "score",
				score,
				confidence: requiredProbability(LABEL, `confidence for ${id}`, answer.confidence),
			};
		} else {
			if (answer.type !== "predicate") {
				throw new AdapterError("answer-mismatch", `${LABEL} did not return a predicate answer for "${id}"`);
			}
			answers[id] = {
				type: "bool",
				probability: requiredProbability(LABEL, `probability for ${id}`, answer.probability),
			};
		}
	}
	const usage = readUsage(json.usage);
	return {
		answers,
		...(usage === undefined ? {} : { usage }),
		model: typeof json.model === "string" && json.model !== "" ? json.model : model,
	};
}

/** The OpenAI Decisions adapter. */
export const openAiDecisionsAdapter: ProtocolAdapter = {
	id: "openai-decisions",
	name: "OpenAI Decisions",
	endpoint: openAiDecisionsEndpoint,
	async call(connection, key, model, input, options: CallOptions): Promise<CallProduct> {
		const request = buildOpenAiDecisionsRequest(connection, key, model, input);
		const json = await requestJson("POST", request.url, request.headers, {
			timeoutMs: options.timeoutMs,
			label: LABEL,
			body: request.body,
			noRetryStatuses: [504],
			...(options.signal === undefined ? {} : { signal: options.signal }),
		});
		return readOpenAiDecisionsResponse(json, input.questions, model);
	},
};
