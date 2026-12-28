// The decision plugin's public API (data only: every facet imports it): the two kinds — a configured classifier
// provider (`apo.decision.provider`) and the seeded Decision settings holding the selected classifier model
// (`apo.decision.settings`) — and the `Classifiers` remote other plugins call to list classifier models and classify
// with them. Only classifier (decision) models ever pass through these shapes.

import {
	admin,
	arr,
	bool,
	EpochMs,
	editor,
	type IdOf,
	int,
	lit,
	map,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	Server,
	type Static,
	str,
	union,
	unknown,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { decisionPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

/** The default request timeout (milliseconds): 10 seconds. */
export const DEFAULT_TIMEOUT_MS = 10_000;
/** The lowest request timeout a call or the setting may name. */
export const MIN_TIMEOUT_MS = 500;
/** The highest request timeout a call or the setting may name. */
export const MAX_TIMEOUT_MS = 120_000;

/** What a classifier model reads: text always, and the media its provider accepts beside it. */
export const ModelInput = oneOf("text", "image", "audio", "video", "pdf");
/** A classifier model's input kind (see `ModelInput`). */
export type ModelInput = Static<typeof ModelInput>;

/**
 * One classifier model of a provider: its id there, its name, what it reads, its context window and limits (0: not
 * stated), its price per million input tokens (0 when free or unknown), and where the entry came from — the preset's
 * bundled catalog, a provider's live catalog, or a person's own model id.
 */
export const ModelEntry = obj({
	id: str({ min: 1, max: 200 }),
	name: str({ max: 200 }),
	input: arr(ModelInput, { max: 5 }),
	contextWindow: int({ min: 0 }),
	maxQuestions: int({ min: 0 }),
	maxChoices: int({ min: 0 }),
	maxLevels: int({ min: 0 }),
	pricePerMTok: num({ min: 0 }),
	free: bool(),
	source: oneOf("bundled", "discovered", "custom"),
});
/** One classifier model of a provider (see `ModelEntry`). */
export type ModelEntry = Static<typeof ModelEntry>;

/** A provider's safe state as its Settings face reads it: no key, only whether one is set and its last characters. */
export const ProviderState = obj({
	label: str(),
	preset: str(),
	protocol: str(),
	baseUrl: str(),
	accountId: str(),
	keySet: bool(),
	keyHint: str(),
	models: arr(ModelEntry),
	modelsAt: EpochMs,
	lastError: str(),
});
/** A provider's safe state (see `ProviderState`). */
export type ProviderState = Static<typeof ProviderState>;

/** One configured provider as the Decision Settings list shows it: its thing id and name, endpoint, key state and classifier models. */
export const ProviderSummary = obj({
	provider: str(),
	name: str(),
	preset: str(),
	protocol: str(),
	baseUrl: str(),
	accountId: str(),
	keySet: bool(),
	keyHint: str(),
	models: arr(ModelEntry),
	modelsAt: EpochMs,
	lastError: str(),
});
/** One configured provider (see ProviderSummary). */
export type ProviderSummary = Static<typeof ProviderSummary>;

/** A provider make's input: its preset, endpoint and an optional key (put straight into Pi's vault, never stored in state). */
export const ProviderInput = obj({
	name: str({ min: 1, max: 80 }),
	preset: str({ min: 1, max: 40 }),
	baseUrl: str({ max: 300 }),
	accountId: str({ max: 100 }),
	key: str({ max: 400 }),
});
/** A provider make's input (see `ProviderInput`). */
export type ProviderInput = Static<typeof ProviderInput>;

/** What testing one classifier model of a provider answered. */
export const TestResult = obj({
	ok: bool(),
	model: str(),
	latencyMs: int({ min: 0 }),
	stopReason: oneOf("stop", "error", "aborted"),
	errorKind: opt(str()),
	errorMessage: opt(str()),
	probability: opt(num()),
	usage: opt(obj({ inputTokens: int({ min: 0 }), outputTokens: int({ min: 0 }), costUsd: opt(num()) })),
});
/** What testing one classifier model answered (see `TestResult`). */
export type TestResult = Static<typeof TestResult>;

/**
 * A classifier provider: one configured account or endpoint (configuration, shared through its place). Read shows
 * its label, preset, endpoint, whether a key is set and its last characters, its classifier models and its last error.
 * Connect (people only) sets the key and endpoint; Manage changes the label, refreshes or edits the model catalog and
 * tests a model. Keys live in Pi's vault (Secrets), bound to this thing; a changed endpoint clears the key.
 */
export const DecisionProviderKind = decisionPlugin.thing("provider", {
	version: 1,
	make: { atLeast: editor, for: "people" },
	state: {
		label: str(),
		preset: str(),
		protocol: str(),
		baseUrl: str(),
		accountId: str(),
		keySet: bool(),
		keyHint: str(),
		models: arr(ModelEntry),
		modelsAt: EpochMs,
		lastError: str(),
	},
	methods: {
		/** Changes the endpoint (base URL and, for Cloudflare, account id) and removes the stored key. */
		setEndpoint: method(obj({ baseUrl: str({ max: 300 }), accountId: str({ max: 100 }) }), nul()),
		/** Saves the trimmed API key in Pi's vault, replacing an earlier one. */
		setKey: method(obj({ key: str({ min: 8, max: 400 }) }), nul()),
		/** Removes the stored API key. */
		removeKey: method(obj({}), nul()),
		/** Refreshes the classifier model catalog from the provider (or its preset); answers the models now kept. */
		refreshModels: method(obj({}), arr(ModelEntry)),
		/** Adds a custom classifier model id to the provider's catalog; answers the models now kept. */
		addModel: method(
			obj({
				id: str({ min: 1, max: 200 }),
				name: opt(str({ max: 200 })),
				input: opt(arr(ModelInput, { max: 5 })),
			}),
			arr(ModelEntry),
		),
		/** Removes a classifier model from the provider's catalog; answers the models now kept. */
		removeModel: method(obj({ id: str({ min: 1, max: 200 }) }), arr(ModelEntry)),
		/** Sends one small yes/no question to a model of this provider (the first when none is named) and answers how it went. */
		test: method(obj({ model: opt(str({ max: 200 })) }), TestResult),
	},
	ticks: {
		read: {
			label: messages.message("providerTickRead"),
			gives: [
				"label",
				"preset",
				"protocol",
				"baseUrl",
				"accountId",
				"keySet",
				"keyHint",
				"models",
				"modelsAt",
				"lastError",
			],
			atLeast: viewer,
		},
		connect: {
			label: messages.message("providerTickConnect"),
			for: "people",
			gives: ["read", "setKey", "removeKey", "setEndpoint"],
			atLeast: editor,
		},
		manage: {
			label: messages.message("providerTickManage"),
			gives: ["read", "refreshModels", "addModel", "removeModel", "test"],
			atLeast: { people: editor, agents: admin },
		},
	},
	input: ProviderInput,
});
/** A decision provider thing's id. */
export type DecisionProviderId = IdOf<typeof DecisionProviderKind>;
/** A decision provider thing's id as a schema. */
export const DecisionProviderId = str<DecisionProviderId>();

/**
 * The Decision settings: one seeded thing in Pi (`apo.decision.settings`) holding the selected classifier model and
 * the request timeout. Selected/provider model ids are `""` when nothing is chosen. Only classifier models of a
 * configured provider may be selected; the server validates the choice against the provider's catalog.
 */
export const DecisionSettingsKind = decisionPlugin.thing("settings", {
	version: 1,
	state: {
		provider: str(),
		model: str(),
		timeoutMs: int({ min: MIN_TIMEOUT_MS, max: MAX_TIMEOUT_MS }),
		providers: arr(ProviderSummary),
	},
	methods: {
		/** Selects provider `provider`'s classifier model `model` as the default; refused when it is not one of that provider's classifier models or the provider has no key. */
		select: method(obj({ provider: str(), model: str({ max: 200 }) }), nul()),
		/** Clears the selection: calls must name a model until one is selected again. */
		clearSelection: method(obj({}), nul()),
		/** Sets how long one classifier request may take, in milliseconds (500–120000). */
		setTimeoutMs: method(obj({ ms: int({ min: MIN_TIMEOUT_MS, max: MAX_TIMEOUT_MS }) }), nul()),
	},
	ticks: {
		read: {
			label: messages.message("settingsTickRead"),
			gives: ["provider", "model", "timeoutMs", "providers"],
			atLeast: viewer,
		},
		edit: {
			label: messages.message("settingsTickEdit"),
			gives: ["read", "select", "clearSelection", "setTimeoutMs"],
			atLeast: { people: editor, agents: admin },
		},
	},
	input: obj({}),
	seed: { name: "Decision API", input: {} },
});
/** The Decision settings thing's id. */
export type DecisionSettingsId = IdOf<typeof DecisionSettingsKind>;
/** The Decision settings thing's id as a schema. */
export const DecisionSettingsId = str<DecisionSettingsId>();

// ── Classifier calls ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A classifier question, by its id: a `choice` among labelled options (`criteria` maps each label to its meaning),
 * a `score` on ordered rubric levels (lowest first), or a `bool` yes/no with the meaning of true and false. All
 * three are answered against the same state in one request; a question never sees another's answer.
 */
export const Question = union([
	obj({ type: lit("choice"), instructions: str(), criteria: map(str()) }),
	obj({ type: lit("score"), instructions: str(), criteria: arr(str(), { min: 1 }) }),
	obj({ type: lit("bool"), instructions: str(), criteria: obj({ true: str(), false: str() }) }),
]);
/** A classifier question (see `Question`). */
export type Question = Static<typeof Question>;

/**
 * One answer: a `choice` with the picked label, every option's probability and a confidence; a `score` with the
 * expected level index (0 to the highest level) and a confidence; a `bool` with the probability that it is true.
 */
export const Answer = union([
	obj({ type: lit("choice"), choice: str(), probabilities: map(num()), confidence: num() }),
	obj({ type: lit("score"), score: num(), confidence: num() }),
	obj({ type: lit("bool"), probability: num() }),
]);
/** One answer (see `Answer`). */
export type Answer = Static<typeof Answer>;

/** A model named by its decision provider (the provider thing's id) and its id there. */
export const ModelRef = obj({ provider: str(), model: str({ min: 1, max: 200 }) });
/** A model named by its provider and id (see `ModelRef`). */
export type ModelRef = Static<typeof ModelRef>;

/** An image block sent with a classification: base64 data and its MIME type (PNG, JPEG or another the model reads). */
export const ImageBlock = obj({ type: lit("image"), data: str(), mimeType: str({ max: 100 }) });
/** An image block (see `ImageBlock`). */
export type ImageBlock = Static<typeof ImageBlock>;

/** A document, audio or video block sent with a classification (only models whose `input` lists that kind read it). */
export const MediaBlock = obj({
	type: oneOf("document", "audio", "video"),
	data: str(),
	mimeType: str({ max: 100 }),
	resolution: opt(oneOf("low", "medium", "high")),
});
/** A media block (see `MediaBlock`). */
export type MediaBlock = Static<typeof MediaBlock>;

/** What one classification call asks: the state, the questions, optional images/media, and an optional model override. */
export const ClassifyInput = obj({
	state: unknown(),
	questions: map(Question),
	images: opt(arr(ImageBlock, { max: 16 })),
	media: opt(arr(MediaBlock, { max: 8 })),
	model: opt(ModelRef),
	timeoutMs: opt(int({ min: MIN_TIMEOUT_MS, max: MAX_TIMEOUT_MS })),
});
/** What one classification call asks (see `ClassifyInput`). */
export type ClassifyInput = Static<typeof ClassifyInput>;

/** Token usage of one call and its cost in USD when known (computed from the model's catalog price or reported by the provider). */
export const Usage = obj({
	inputTokens: int({ min: 0 }),
	outputTokens: int({ min: 0 }),
	costUsd: opt(num({ min: 0 })),
});
/** Token usage (see `Usage`). */
export type Usage = Static<typeof Usage>;

/** Why a classification call failed, beyond the provider's message: reads `stopReason: "error"` and this. */
export const ErrorKind = oneOf(
	"no-model-selected",
	"selection-invalid",
	"unknown-model",
	"provider-not-ready",
	"invalid-request",
	"unauthorized",
	"out-of-credits",
	"rate-limited",
	"timeout",
	"aborted",
	"request-too-large",
	"media-unsupported",
	"refused",
	"unreadable-response",
	"answer-mismatch",
	"request-failed",
);
/** Why a classification call failed (see `ErrorKind`). */
export type ErrorKind = Static<typeof ErrorKind>;

/** How one classification call ended: answered (`stop`), failed (`error`), or stopped by the caller's abort. */
export const StopReason = oneOf("stop", "error", "aborted");
/** How one classification call ended (see `StopReason`). */
export type StopReason = Static<typeof StopReason>;

/**
 * What a classification call answers: the provider and model that answered, one answer per question by id, usage and
 * cost when known, latency, and how it ended. A provider's error never throws: read `stopReason`, then
 * `errorKind`/`errorMessage`.
 */
export const ClassifierResult = obj({
	provider: str(),
	providerName: str(),
	protocol: str(),
	model: str(),
	answers: map(Answer),
	usage: opt(Usage),
	latencyMs: int({ min: 0 }),
	stopReason: StopReason,
	errorKind: opt(ErrorKind),
	errorMessage: opt(str()),
	responseId: opt(str()),
	timestamp: EpochMs,
});
/** What a classification call answers (see `ClassifierResult`). */
export type ClassifierResult = Static<typeof ClassifierResult>;

/** A classifier model of a configured provider, as `models()` lists it: classifier models only. */
export const ModelInfo = obj({
	provider: str(),
	providerName: str(),
	protocol: str(),
	model: str(),
	name: str(),
	input: arr(ModelInput, { max: 5 }),
	contextWindow: int({ min: 0 }),
	maxQuestions: int({ min: 0 }),
	maxChoices: int({ min: 0 }),
	maxLevels: int({ min: 0 }),
	pricePerMTok: num({ min: 0 }),
	free: bool(),
	ready: bool(),
});
/** A classifier model of a configured provider (see `ModelInfo`). */
export type ModelInfo = Static<typeof ModelInfo>;

/** The current selection, as `selected()` answers it (empty strings when nothing is selected). */
export const SelectionInfo = obj({
	provider: str(),
	model: str(),
	timeoutMs: int({ min: MIN_TIMEOUT_MS, max: MAX_TIMEOUT_MS }),
});
/** The current selection (see `SelectionInfo`). */
export type SelectionInfo = Static<typeof SelectionInfo>;

/**
 * The classifiers API other plugins call (`@earendil-works/pi-roam` plugins import `Classifiers` from this package's
 * contract): `models()` lists every configured provider's classifier models, `selected()` answers the selected one,
 * and `classify()` asks the selected model — or the `model` named in the call — typed questions about a state. Served
 * on the server; callable from server code and from session workers through a Chord context (`chord((ctx) =>
 * ctx.get(Classifiers, {}).then((api) => api.classify(input, ctx)), context)`). Keys never leave the server; an error
 * of a provider is no throw (check `stopReason`).
 */
export const Classifiers = decisionPlugin.remote("classifiers", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/** Lists the classifier models of every configured provider; `query` filters by provider/model name (words as prefixes), `input` keeps models that read that kind. */
		models: method(obj({ query: opt(str({ max: 200 })), input: opt(ModelInput) }), arr(ModelInfo)),
		/** The selected classifier model and timeout (empty provider/model when nothing is selected). */
		selected: method(obj({}), SelectionInfo),
		/** Asks the selected classifier model — or `model` when given — questions about `state` (and images/media). */
		classify: method(ClassifyInput, ClassifierResult),
	},
});
