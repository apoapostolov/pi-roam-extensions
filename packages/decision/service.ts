// The decision service on the server: listing classifier models, resolving the selected (or named) model, validating
// a call, sending it through its protocol adapter with the provider's key read from Pi's vault, and answering every
// outcome as a ClassifierResult (a provider's error is no throw). Also refreshes a provider's classifier model catalog
// and tests one model.

import { type Ctx, epochNow, type PiRoamPrincipal, type ThingId } from "@earendil-works/pi-roam/v1";
import { isJsonValue } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import {
	type Answer,
	type ClassifierResult,
	type ClassifyInput,
	DEFAULT_TIMEOUT_MS,
	type ErrorKind,
	type ModelEntry,
	type ModelInfo,
	type ModelInput,
	type ProviderState,
	type Question,
	type StopReason,
	type TestResult,
	type Usage,
} from "./contract.ts";
import { providerReady } from "./own.server.ts";
import { adapterOf } from "./protocols/index.ts";
import { presetOf } from "./protocols/presets.ts";
import { AdapterError, asAdapterError, type CallInput, type Connection } from "./protocols/types.ts";
import { DecisionStore } from "./store.ts";

/** How long a catalog refresh or a model test may take (milliseconds). */
export const CATALOG_TIMEOUT_MS = 15_000;
const TEST_TIMEOUT_MS = 15_000;

type Base = { provider: string; providerName: string; protocol: string; model: string };

function emptyResult(base: Base, started: number): ClassifierResult {
	return {
		provider: base.provider,
		providerName: base.providerName,
		protocol: base.protocol,
		model: base.model,
		answers: {},
		latencyMs: Math.max(0, Date.now() - started),
		stopReason: "stop",
		timestamp: epochNow(),
	};
}

function failed(
	base: Base,
	started: number,
	kind: ErrorKind,
	message: string,
	stopReason: StopReason = "error",
): ClassifierResult {
	return {
		...emptyResult(base, started),
		stopReason,
		errorKind: kind,
		errorMessage: message,
		timestamp: epochNow(),
	};
}

/** Whether `state` is a string or a JSON value (object, array, number, boolean, null). */
function checkState(state: unknown): void {
	if (typeof state === "string") return;
	if (!isJsonValue(state))
		throw new AdapterError("invalid-request", "decision: state must be a string or a JSON value");
}

/** Checks the questions against the model's limits (question count, choice options, score levels). */
function checkQuestions(questions: Record<string, Question>, model: ModelEntry): void {
	const entries = Object.entries(questions);
	if (entries.length === 0) throw new AdapterError("invalid-request", "decision: ask at least one question");
	if (model.maxQuestions > 0 && entries.length > model.maxQuestions) {
		throw new AdapterError(
			"invalid-request",
			`decision: ${model.name} takes at most ${model.maxQuestions} questions, got ${entries.length}`,
		);
	}
	for (const [id, question] of entries) {
		if (id.trim() === "") throw new AdapterError("invalid-request", "decision: question ids must not be empty");
		if (question.instructions.trim() === "") {
			throw new AdapterError("invalid-request", `decision: question "${id}" needs instructions`);
		}
		if (question.type === "choice") {
			const labels = Object.keys(question.criteria);
			if (labels.length === 0) {
				throw new AdapterError("invalid-request", `decision: choice "${id}" needs at least one option`);
			}
			if (labels.some((label) => label.trim() === "")) {
				throw new AdapterError("invalid-request", `decision: choice "${id}" has an empty option label`);
			}
			if (model.maxChoices > 0 && labels.length > model.maxChoices) {
				throw new AdapterError(
					"invalid-request",
					`decision: choice "${id}" has ${labels.length} options, over ${model.name}'s ${model.maxChoices}`,
				);
			}
		} else if (question.type === "score") {
			if (question.criteria.length === 0) {
				throw new AdapterError("invalid-request", `decision: score "${id}" needs at least one level`);
			}
			if (model.maxLevels > 0 && question.criteria.length > model.maxLevels) {
				throw new AdapterError(
					"invalid-request",
					`decision: score "${id}" has ${question.criteria.length} levels, over ${model.name}'s ${model.maxLevels}`,
				);
			}
		}
	}
}

/** Checks that the images and media sent are kinds this model reads. */
function checkMedia(input: ClassifyInput, model: ModelEntry): void {
	const images = input.images ?? [];
	if (images.length > 0 && !model.input.includes("image")) {
		throw new AdapterError("media-unsupported", `decision: ${model.name} does not read images`);
	}
	for (const item of input.media ?? []) {
		const kind = item.type === "document" ? "pdf" : item.type;
		if (!model.input.includes(kind)) {
			throw new AdapterError("media-unsupported", `decision: ${model.name} does not read ${item.type} files`);
		}
	}
}

/** Reads provider `provider`'s vaulted key (decoded text) under `token`; empty when no key is saved. */
export async function readProviderKey(ctx: Ctx<PiRoamPrincipal>, provider: string, token: string): Promise<string> {
	if (token === "") return "";
	const secrets = await ctx.get(Secrets, {});
	return await withSecret(
		secrets,
		{ thing: provider as unknown as ThingId, token },
		(bytes) => new TextDecoder().decode(bytes),
		ctx,
	);
}

function connectionOf(state: ProviderState, preset: string, protocol: string): Connection {
	return { preset, protocol, baseUrl: state.baseUrl, accountId: state.accountId };
}

/** Lists the classifier models of every configured provider, optionally filtered by query and input kind. */
export async function listModels(
	ctx: Ctx<PiRoamPrincipal>,
	args: { query?: string | undefined; input?: ModelInput | undefined },
): Promise<ModelInfo[]> {
	const store = await ctx.get(DecisionStore, {});
	const rows = await store.listProviders({}, ctx);
	const words = (args.query ?? "")
		.toLowerCase()
		.split(/\s+/)
		.filter((word) => word !== "");
	const out: ModelInfo[] = [];
	for (const row of rows) {
		const ready = providerReady(row.preset, row.keySet, row.accountId);
		for (const model of row.models) {
			if (args.input !== undefined && !model.input.includes(args.input)) continue;
			if (words.length > 0) {
				const haystack =
					`${row.name} ${row.preset} ${row.provider} ${model.name} ${model.id} ${row.name}/${model.name} ${row.name}/${model.id} ${row.preset}/${model.id}`.toLowerCase();
				const parts = haystack.split(/\s+/).filter((part) => part !== "");
				const tokens = parts.flatMap((part) => part.split(/[^a-z0-9]+/).filter((token) => token !== ""));
				if (
					!words.every(
						(word) =>
							parts.some((part) => part.startsWith(word)) || tokens.some((token) => token.startsWith(word)),
					)
				)
					continue;
			}
			out.push({
				provider: row.provider,
				providerName: row.name,
				protocol: row.protocol,
				model: model.id,
				name: model.name,
				input: [...model.input],
				contextWindow: model.contextWindow,
				maxQuestions: model.maxQuestions,
				maxChoices: model.maxChoices,
				maxLevels: model.maxLevels,
				pricePerMTok: model.pricePerMTok,
				free: model.free,
				ready,
			});
		}
	}
	return out.sort(
		(a, b) =>
			a.providerName.localeCompare(b.providerName) || a.name.localeCompare(b.name) || a.model.localeCompare(b.model),
	);
}

/** The selected classifier model and request timeout (empty provider/model when nothing is selected). */
export async function selectedInfo(ctx: Ctx<PiRoamPrincipal>) {
	const store = await ctx.get(DecisionStore, {});
	return await store.selection({}, ctx);
}

/** Classifies `input` with the named model, or the selected one; a provider's error is answered as a result. */
export async function classify(ctx: Ctx<PiRoamPrincipal>, input: ClassifyInput): Promise<ClassifierResult> {
	const started = Date.now();
	const store = await ctx.get(DecisionStore, {});
	const selection = await store.selection({}, ctx);
	const base: Base = { provider: "", providerName: "", protocol: "", model: "" };
	try {
		const selected = input.model === undefined;
		const providerId = input.model?.provider ?? selection.provider;
		const modelId = input.model?.model ?? selection.model;
		base.provider = providerId;
		base.model = modelId;
		if (providerId === "" || modelId === "") {
			return failed(
				base,
				started,
				"no-model-selected",
				"decision: no classifier model is selected in Decision settings",
			);
		}
		const call = await store.call({ provider: providerId }, ctx);
		if (call === null) {
			return failed(
				base,
				started,
				selected ? "selection-invalid" : "unknown-model",
				`decision: the provider "${providerId}" does not exist`,
			);
		}
		base.providerName = call.state.label;
		base.protocol = call.state.protocol;
		const entry = call.state.models.find((model) => model.id === modelId);
		if (entry === undefined) {
			return failed(
				base,
				started,
				selected ? "selection-invalid" : "unknown-model",
				selected
					? "decision: the selected classifier model is no longer one of the provider's models"
					: `decision: "${modelId}" is not one of the provider's classifier models`,
			);
		}
		if (!providerReady(call.state.preset, call.token !== "", call.state.accountId)) {
			return failed(base, started, "provider-not-ready", "decision: the provider has no key yet");
		}
		const preset = presetOf(call.state.preset);
		const adapter = adapterOf(call.state.protocol);
		if (preset === undefined || adapter === undefined) {
			return failed(base, started, "provider-not-ready", "decision: the provider's protocol is not available");
		}
		checkState(input.state);
		checkQuestions(input.questions, entry);
		checkMedia(input, entry);
		const key = await readProviderKey(ctx, providerId, call.token);
		const callInput: CallInput = {
			state: input.state,
			questions: input.questions,
			...(input.images === undefined || input.images.length === 0 ? {} : { images: input.images }),
			...(input.media === undefined || input.media.length === 0 ? {} : { media: input.media }),
		};
		const timeoutMs = input.timeoutMs ?? selection.timeoutMs ?? DEFAULT_TIMEOUT_MS;
		const product = await adapter.call(
			connectionOf(call.state, call.state.preset, call.state.protocol),
			key,
			modelId,
			callInput,
			{ timeoutMs, ...(ctx.abortSignal === undefined ? {} : { signal: ctx.abortSignal }) },
		);
		let usage: Usage | undefined = product.usage;
		if (usage !== undefined && usage.costUsd === undefined && entry.pricePerMTok > 0 && usage.inputTokens > 0) {
			usage = { ...usage, costUsd: (usage.inputTokens / 1_000_000) * entry.pricePerMTok };
		}
		const result = emptyResult({ ...base, model: product.model ?? modelId }, started);
		const answers: Record<string, Answer> = { ...product.answers };
		return {
			...result,
			answers,
			...(usage === undefined ? {} : { usage }),
			...(product.responseId === undefined ? {} : { responseId: product.responseId }),
			timestamp: epochNow(),
		};
	} catch (error) {
		const err = asAdapterError(error);
		const aborted = ctx.abortSignal?.aborted === true || err.kind === "aborted";
		return failed(base, started, aborted ? "aborted" : err.kind, err.message, aborted ? "aborted" : "error");
	}
}

/** Adds a custom classifier model id to a provider's catalog; answers the models now kept. */
export async function addProviderModel(
	ctx: Ctx<PiRoamPrincipal>,
	provider: string,
	args: { id: string; name?: string | undefined; input?: ModelInput[] | undefined },
): Promise<ModelEntry[]> {
	const store = await ctx.get(DecisionStore, {});
	const call = await store.call({ provider }, ctx);
	if (call === null) throw new Error("decision: that provider no longer exists");
	const id = args.id.trim();
	if (id === "") throw new Error("decision: a classifier model needs an id");
	if (call.state.models.some((model) => model.id === id)) {
		throw new Error(`decision: "${id}" is already one of the provider's classifier models`);
	}
	const entry: ModelEntry = {
		id,
		name: args.name?.trim() || id,
		input: args.input !== undefined && args.input.length > 0 ? [...args.input] : ["text"],
		contextWindow: 0,
		maxQuestions: 0,
		maxChoices: 0,
		maxLevels: 0,
		pricePerMTok: 0,
		free: false,
		source: "custom",
	};
	const models = [...call.state.models, entry];
	await store.setModels({ provider, models, modelsAt: epochNow() }, ctx);
	return models;
}

/** Removes classifier model `id` from a provider's catalog; clears the selection when it named it. Answers the models now kept. */
export async function removeProviderModel(
	ctx: Ctx<PiRoamPrincipal>,
	provider: string,
	id: string,
): Promise<ModelEntry[]> {
	const store = await ctx.get(DecisionStore, {});
	const call = await store.call({ provider }, ctx);
	if (call === null) throw new Error("decision: that provider no longer exists");
	if (!call.state.models.some((model) => model.id === id)) {
		throw new Error(`decision: "${id}" is not one of the provider's classifier models`);
	}
	const models = call.state.models.filter((model) => model.id !== id);
	await store.setModels({ provider, models, modelsAt: epochNow() }, ctx);
	const selection = await store.selection({}, ctx);
	if (selection.provider === provider && selection.model === id) await store.clearSelection({}, ctx);
	return models;
}

/**
 * Refreshes a provider's classifier model catalog: the provider's live catalog where its preset discovers models
 * (OpenRouter, TypeSafe, Gemini), else the preset's bundled list; custom models already added stay. Records the last
 * error on the provider and rethrows on failure.
 */
export async function refreshProviderModels(
	ctx: Ctx<PiRoamPrincipal>,
	provider: string,
	options?: { key?: string | undefined },
): Promise<ModelEntry[]> {
	const store = await ctx.get(DecisionStore, {});
	const call = await store.call({ provider }, ctx);
	if (call === null) throw new Error("decision: that provider no longer exists");
	const preset = presetOf(call.state.preset);
	const adapter = adapterOf(call.state.protocol);
	if (preset === undefined || adapter === undefined) {
		throw new Error("decision: the provider's protocol is not available");
	}
	const connection: Connection = {
		preset: call.state.preset,
		protocol: call.state.protocol,
		baseUrl: call.state.baseUrl,
		accountId: call.state.accountId,
	};
	try {
		let base: ModelEntry[];
		if (preset.discoversModels && adapter.catalog !== undefined) {
			const key = options?.key ?? (await readProviderKey(ctx, provider, call.token));
			if (preset.requiresKey && key === "") {
				throw new AdapterError("provider-not-ready", "decision: the provider has no key yet");
			}
			const found = await adapter.catalog(connection, key, {
				timeoutMs: CATALOG_TIMEOUT_MS,
				...(ctx.abortSignal === undefined ? {} : { signal: ctx.abortSignal }),
			});
			base = found.map((model) => ({ ...model }));
		} else {
			base = preset.models.map((model) => ({ ...model }));
		}
		const custom = call.state.models.filter(
			(model) => model.source === "custom" && !base.some((entry) => entry.id === model.id),
		);
		const models = [...base, ...custom];
		await store.setModels({ provider, models, modelsAt: epochNow() }, ctx);
		await store.setError({ provider, error: "" }, ctx);
		return models;
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		await store.setError({ provider, error: message }, ctx).catch(() => {});
		throw error;
	}
}

/** Sends one small yes/no question to a model of `provider` (the first when none is named) and answers how it went. */
export async function testProviderModel(
	ctx: Ctx<PiRoamPrincipal>,
	provider: string,
	requested?: string | undefined,
): Promise<TestResult> {
	const started = Date.now();
	const store = await ctx.get(DecisionStore, {});
	const call = await store.call({ provider }, ctx);
	if (call === null) throw new Error("decision: that provider no longer exists");
	const id = requested ?? call.state.models[0]?.id ?? "";
	if (id === "") throw new Error("decision: this provider has no classifier models yet");
	const entry = call.state.models.find((model) => model.id === id);
	if (entry === undefined) throw new Error(`decision: "${id}" is not one of the provider's classifier models`);
	if (!providerReady(call.state.preset, call.token !== "", call.state.accountId)) {
		return {
			ok: false,
			model: id,
			latencyMs: 0,
			stopReason: "error",
			errorKind: "provider-not-ready",
			errorMessage: "decision: the provider has no key yet",
		};
	}
	const adapter = adapterOf(call.state.protocol);
	if (adapter === undefined) {
		return {
			ok: false,
			model: id,
			latencyMs: 0,
			stopReason: "error",
			errorKind: "provider-not-ready",
			errorMessage: "decision: the provider's protocol is not available",
		};
	}
	const questions: Record<string, Question> = {
		yes: {
			type: "bool",
			instructions: "Is the statement true?",
			criteria: { true: "The statement holds.", false: "The statement does not hold." },
		},
	};
	try {
		const key = await readProviderKey(ctx, provider, call.token);
		const product = await adapter.call(
			connectionOf(call.state, call.state.preset, call.state.protocol),
			key,
			id,
			{ state: "The sky is blue on a clear day.", questions },
			{ timeoutMs: TEST_TIMEOUT_MS, ...(ctx.abortSignal === undefined ? {} : { signal: ctx.abortSignal }) },
		);
		const answer = product.answers.yes;
		const probability = answer?.type === "bool" ? answer.probability : undefined;
		let usage: Usage | undefined = product.usage;
		if (usage !== undefined && usage.costUsd === undefined && entry.pricePerMTok > 0 && usage.inputTokens > 0) {
			usage = { ...usage, costUsd: (usage.inputTokens / 1_000_000) * entry.pricePerMTok };
		}
		return {
			ok: true,
			model: product.model ?? id,
			latencyMs: Math.max(0, Date.now() - started),
			stopReason: "stop",
			...(probability === undefined ? {} : { probability }),
			...(usage === undefined ? {} : { usage }),
		};
	} catch (error) {
		const err = asAdapterError(error);
		const aborted = ctx.abortSignal?.aborted === true || err.kind === "aborted";
		return {
			ok: false,
			model: id,
			latencyMs: Math.max(0, Date.now() - started),
			stopReason: aborted ? "aborted" : "error",
			errorKind: aborted ? "aborted" : err.kind,
			errorMessage: err.message,
		};
	}
}
