// The System One protocol (TypeSafe Jev, OpenCode Go/Zen, Vercel AI Gateway, Baseten, and any compatible endpoint):
// POST <base>/systemone with `{ model, state, questions }`; our `bool` goes out as the wire's `noul`, and System One's
// `noul` comes back as our `bool`. Images ride as `assets` referenced from the state (with TypeSafe's opt-in header
// on presets that need it). TypeSafe additionally lists its models at GET <base>/models.

import type { ImageBlock, ModelEntry, Question } from "../contract.ts";
import { getJson, requestJson } from "./http.ts";
import { TYPESAFE_MODELS } from "./models.ts";
import { presetOf } from "./presets.ts";
import {
	assetFormat,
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

const LABEL = "System One";

/** The endpoint of a System One provider: `<base>/systemone`, with or without a trailing slash on the base. */
export function systemOneEndpoint(connection: Connection): string {
	return withPath(connection.baseUrl, "systemone");
}

/** The request a System One provider is sent for `model` and `input`. */
export function buildSystemOneRequest(
	connection: Connection,
	key: string,
	model: string,
	input: CallInput,
): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
	const preset = presetOf(connection.preset);
	refuseMedia(input.media, LABEL);
	const questions = toSystemOneQuestions(input.questions);
	const images = input.images ?? [];
	const headers: Record<string, string> = { "content-type": "application/json" };
	if (key !== "") headers.authorization = `Bearer ${key}`;
	let state: unknown = input.state;
	let assets: Record<string, { type: "image"; format: "png" | "jpeg"; data_base64: string }> | undefined;
	if (images.length > 0) {
		if ((preset?.imageInput ?? "assets") === "none") {
			throw new AdapterError("media-unsupported", `${LABEL} preset ${connection.preset} does not send images`);
		}
		assets = {};
		images.forEach((image: ImageBlock, index) => {
			assets![`<image-${index + 1}>`] = {
				type: "image",
				format: assetFormat(image),
				data_base64: image.data,
			};
		});
		state = [...Object.keys(assets), input.state];
		if (preset?.sendImageOptInHeader === true) headers["TypeSafe-Danger-Zone-Images"] = "true";
	}
	return {
		url: systemOneEndpoint(connection),
		headers,
		body: {
			model,
			state,
			questions,
			...(assets === undefined ? {} : { assets }),
		},
	};
}

/** Reads a System One provider's response (TypeSafe, OpenCode Go/Zen, Vercel, Baseten, a custom endpoint). */
export function readSystemOneResponse(json: unknown, questions: Record<string, Question>): CallProduct {
	if (!isRecord(json)) throw new AdapterError("unreadable-response", `${LABEL} returned an unexpected response`);
	const answers = readSystemOneAnswers(LABEL, json.answers, questions);
	const usage = readUsage(json.usage);
	return {
		answers,
		...(usage === undefined ? {} : { usage }),
		...(typeof json.id === "string" && json.id !== "" ? { responseId: json.id } : {}),
		...(typeof json.model === "string" && json.model !== "" ? { model: json.model } : {}),
	};
}

/** TypeSafe's live classifier model list at GET <base>/models, enriched with the bundled limits and prices. */
async function typeSafeCatalog(
	connection: Connection,
	key: string,
	options: { readonly timeoutMs: number; readonly signal?: AbortSignal },
): Promise<ModelEntry[]> {
	const headers: Record<string, string> = {};
	if (key !== "") headers.authorization = `Bearer ${key}`;
	const json = await getJson(withPath(connection.baseUrl, "models"), headers, {
		timeoutMs: options.timeoutMs,
		label: "TypeSafe models",
		...(options.signal === undefined ? {} : { signal: options.signal }),
	});
	if (!isRecord(json) || !Array.isArray(json.models)) {
		throw new AdapterError("unreadable-response", "TypeSafe models returned an unexpected response");
	}
	const models: ModelEntry[] = [];
	for (const item of json.models) {
		if (!isRecord(item) || typeof item.name !== "string" || item.name === "") continue;
		const id = item.name;
		const bundled = TYPESAFE_MODELS.find((model) => model.id === id);
		const price = bundled?.pricePerMTok ?? (id.includes("1.16") || id === "jev-preview" ? 0.021 : 0.042);
		models.push({
			id,
			name: bundled?.name ?? id,
			input: [...(bundled?.input ?? ["text", "image"])],
			contextWindow: bundled?.contextWindow ?? 64_000,
			maxQuestions: bundled?.maxQuestions ?? 0,
			maxChoices: bundled?.maxChoices ?? 255,
			maxLevels: bundled?.maxLevels ?? 10,
			pricePerMTok: price,
			free: false,
			source: "discovered",
		});
	}
	if (models.length === 0) {
		throw new AdapterError("request-failed", "TypeSafe listed no classifier models for this key");
	}
	return models.sort((a, b) => a.id.localeCompare(b.id));
}

/** The System One adapter: one request shape for TypeSafe Jev, OpenCode Go/Zen, Vercel and Baseten. */
export const systemOneAdapter: ProtocolAdapter = {
	id: "system-one",
	name: "System One",
	endpoint: systemOneEndpoint,
	async call(connection, key, model, input, options: CallOptions): Promise<CallProduct> {
		const request = buildSystemOneRequest(connection, key, model, input);
		const json = await requestJson("POST", request.url, request.headers, {
			timeoutMs: options.timeoutMs,
			label: LABEL,
			body: request.body,
			...(options.signal === undefined ? {} : { signal: options.signal }),
		});
		return readSystemOneResponse(json, input.questions);
	},
	async catalog(connection, key, options) {
		if (connection.preset !== "typesafe") {
			throw new AdapterError("request-failed", "This System One provider has no model catalog endpoint");
		}
		return typeSafeCatalog(connection, key, options);
	},
};
