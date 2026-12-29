// The Decision API's `Classifiers` remote (`apo.decision.classifiers`, version 1) as Project Orchestrator uses it.
//
// A local copy of the contract's declaration (kept in sync with packages/decision/contract.ts, the plugin that serves
// it): Project Orchestrator imports no runtime code from that workspace package, because the Chord bundler refuses an
// import that resolves through a workspace symlink to a file outside node_modules ("resolves outside the node_modules
// its package.json installs to"), and the plugin's source checkout has no physical copy of its siblings in its own
// node_modules. The names come from `plugin("apo.decision")` so the contract is `apo.decision.classifiers` exactly as
// the Decision plugin serves it; tests run it against the real Decision plugin. `ClassifyInput` is the type callers use.

import {
	arr,
	bool,
	EpochMs,
	int,
	lit,
	map,
	method,
	num,
	obj,
	oneOf,
	opt,
	plugin,
	Server,
	type Static,
	str,
	union,
	unknown,
} from "@earendil-works/pi-roam/v1";

const MIN_TIMEOUT_MS = 500;
const MAX_TIMEOUT_MS = 120_000;

/** What a classifier model reads: text always, and the media its provider accepts beside it. */
export const ModelInput = oneOf("text", "image", "audio", "video", "pdf");
/** A classifier model's input kind (see `ModelInput`). */
export type ModelInput = Static<typeof ModelInput>;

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
/** The Decision API remote (same name, version and declaration as the Decision plugin's `Classifiers`). */
const decisionContractPlugin = plugin("apo.decision");

export const Classifiers = decisionContractPlugin.remote("classifiers", {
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
