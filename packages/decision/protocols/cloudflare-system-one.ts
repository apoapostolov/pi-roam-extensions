// Cloudflare Workers AI's System One endpoint: POST <base>/accounts/<accountId>/ai/run with `{ model, input }`,
// where `input` is `{ state, questions }` (our `bool` as `noul`). The response is Workers AI's envelope (`{ success,
// result }`): Clef answers directly in `result`; third-party models such as Jev add a run record
// (`result.result` with `state: "Completed"`). Clef takes images as data URLs in `images`; other models take System
// One `assets` referenced from the state.

import type { ImageBlock, Question } from "../contract.ts";
import { requestJson } from "./http.ts";
import {
	assetFormat,
	imageDataUrl,
	isRecord,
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

const LABEL = "Cloudflare Workers AI";

/** The endpoint of a Cloudflare Workers AI provider: `<base>/accounts/<accountId>/ai/run`. */
export function cloudflareEndpoint(connection: Connection): string {
	return withPath(connection.baseUrl, `accounts/${encodeURIComponent(connection.accountId)}/ai/run`);
}

/** The request Cloudflare Workers AI is sent for `model` and `input`. */
export function buildCloudflareRequest(
	connection: Connection,
	key: string,
	model: string,
	input: CallInput,
): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
	refuseMedia(input.media, LABEL);
	const questions = toSystemOneQuestions(input.questions);
	const images = input.images ?? [];
	const clef = model.startsWith("@cf/cloudflare/clef");
	let state: unknown = input.state;
	let assets: Record<string, { type: "image"; format: "png" | "jpeg"; data_base64: string }> | undefined;
	let imageUrls: string[] | undefined;
	if (images.length > 0) {
		if (clef) {
			imageUrls = images.map((image: ImageBlock) => imageDataUrl(image));
		} else {
			assets = {};
			images.forEach((image: ImageBlock, index) => {
				assets![`<image-${index + 1}>`] = {
					type: "image",
					format: assetFormat(image),
					data_base64: image.data,
				};
			});
			state = [...Object.keys(assets), input.state];
		}
	}
	return {
		url: cloudflareEndpoint(connection),
		headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
		body: {
			model,
			input: {
				state,
				questions,
				...(assets === undefined ? {} : { assets }),
				...(imageUrls === undefined ? {} : { images: imageUrls }),
			},
		},
	};
}

/** Reads one Cloudflare Workers AI response envelope. */
export function readCloudflareResponse(json: unknown, questions: Record<string, Question>, model: string): CallProduct {
	if (!isRecord(json)) throw new AdapterError("unreadable-response", `${LABEL} returned an unexpected response`);
	if (json.success === false) {
		const errors = Array.isArray(json.errors)
			? json.errors
					.map((error) => (isRecord(error) && typeof error.message === "string" ? error.message : ""))
					.filter((message) => message !== "")
			: [];
		throw new AdapterError(
			"request-failed",
			errors.length > 0 ? `${LABEL} error: ${errors.join("; ")}` : `${LABEL} request failed`,
		);
	}
	const result = json.result;
	if (!isRecord(result)) throw new AdapterError("unreadable-response", `${LABEL} returned an unexpected response`);
	let payload = result;
	if (!("answers" in result)) {
		if (result.state !== "Completed") {
			throw new AdapterError("request-failed", `${LABEL} run did not complete (state: ${String(result.state)})`);
		}
		if (!isRecord(result.result)) {
			throw new AdapterError("unreadable-response", `${LABEL} returned an unexpected response`);
		}
		payload = result.result;
	}
	const answers = readSystemOneAnswers(LABEL, payload.answers, questions);
	const usage = readUsage(payload.usage);
	return {
		answers,
		...(usage === undefined ? {} : { usage }),
		model: typeof payload.model === "string" && payload.model !== "" ? payload.model : model,
	};
}

/** The Cloudflare Workers AI System One adapter. */
export const cloudflareAdapter: ProtocolAdapter = {
	id: "cloudflare-system-one",
	name: "Cloudflare Workers AI",
	endpoint: cloudflareEndpoint,
	async call(connection, key, model, input, options: CallOptions): Promise<CallProduct> {
		const request = buildCloudflareRequest(connection, key, model, input);
		const json = await requestJson("POST", request.url, request.headers, {
			timeoutMs: options.timeoutMs,
			label: LABEL,
			body: request.body,
			...(options.signal === undefined ? {} : { signal: options.signal }),
		});
		return readCloudflareResponse(json, input.questions, model);
	},
};
