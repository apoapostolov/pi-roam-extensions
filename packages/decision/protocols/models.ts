// The classifier model catalogs bundled with the built-in presets: classifier (decision) models only. Live catalogs
// (OpenRouter, TypeSafe, Gemini where the provider lists them) replace these when a provider refreshes its models;
// these lists come from provider docs and the pi-ai 1.12 provider data (December 2026).

import type { ModelEntry } from "../contract.ts";
import { bundledModel } from "./shared.ts";

/** TypeSafe's Jev models and aliases (docs.typesafe.ai/models, December 2026). */
export const TYPESAFE_MODELS: ModelEntry[] = [
	bundledModel({
		id: "jev-1.16.0",
		name: "Jev 1.16",
		input: ["text", "image"],
		contextWindow: 64_000,
		maxChoices: 255,
		maxLevels: 10,
		pricePerMTok: 0.021,
	}),
	bundledModel({
		id: "jev-1.14.0",
		name: "Jev 1.14",
		input: ["text", "image"],
		contextWindow: 64_000,
		maxChoices: 255,
		maxLevels: 10,
		pricePerMTok: 0.042,
	}),
	bundledModel({
		id: "jev-1.13.0",
		name: "Jev 1.13",
		input: ["text", "image"],
		contextWindow: 64_000,
		maxChoices: 255,
		maxLevels: 10,
		pricePerMTok: 0.042,
	}),
	bundledModel({
		id: "jev-latest",
		name: "Jev Latest (alias)",
		input: ["text", "image"],
		contextWindow: 64_000,
		maxChoices: 255,
		maxLevels: 10,
		pricePerMTok: 0.042,
	}),
	bundledModel({
		id: "jev-preview",
		name: "Jev Preview (alias)",
		input: ["text", "image"],
		contextWindow: 64_000,
		maxChoices: 255,
		maxLevels: 10,
		pricePerMTok: 0.021,
	}),
];

/** The classifier models OpenCode Go serves on its System One endpoint (pi-ai opencode-go data, December 2026). */
export const OPENCODE_GO_MODELS: ModelEntry[] = [
	bundledModel({
		id: "jev-1.16",
		name: "Jev 1.16",
		input: ["text", "image"],
		contextWindow: 64_000,
		pricePerMTok: 0.021,
	}),
	bundledModel({
		id: "jev-1.14",
		name: "Jev 1.14",
		input: ["text", "image"],
		contextWindow: 64_000,
		pricePerMTok: 0.042,
	}),
	bundledModel({
		id: "gemini-decision-2",
		name: "Gemini Decision 2",
		input: ["text", "image"],
		contextWindow: 262_144,
		pricePerMTok: 0.1,
	}),
	bundledModel({
		id: "gemini-decision-1",
		name: "Gemini Decision 1",
		input: ["text", "image"],
		contextWindow: 262_144,
		pricePerMTok: 0.1,
	}),
	bundledModel({
		id: "gpt-6-luna-decision",
		name: "GPT-6 Luna Decision",
		input: ["text", "image"],
		contextWindow: 922_000,
		pricePerMTok: 0.1,
	}),
];

/** The classifier models OpenCode Zen serves (pi-ai opencode data, December 2026). */
export const OPENCODE_ZEN_MODELS: ModelEntry[] = [
	...OPENCODE_GO_MODELS.filter((model) => model.id !== "jev-1.16"),
	bundledModel({
		id: "jev-1.16",
		name: "Jev 1.16",
		input: ["text", "image"],
		contextWindow: 64_000,
		pricePerMTok: 0.021,
	}),
	bundledModel({
		id: "jev-1.13",
		name: "Jev 1.13",
		input: ["text", "image"],
		contextWindow: 64_000,
		pricePerMTok: 0.042,
	}),
	bundledModel({
		id: "jev-1.13-free",
		name: "Jev 1.13 Free",
		input: ["text", "image"],
		contextWindow: 64_000,
		pricePerMTok: 0,
		free: true,
	}),
];

/** Gemini Decision models on the Gemini Decisions API (ai.google.dev/gemini-api/docs/decisions, December 2026). */
export const GEMINI_MODELS: ModelEntry[] = [
	bundledModel({
		id: "gemini-decision-2",
		name: "Gemini Decision 2",
		input: ["text", "image", "audio", "video", "pdf"],
		contextWindow: 262_144,
		maxQuestions: 1000,
		maxChoices: 255,
		maxLevels: 255,
		pricePerMTok: 0.1,
	}),
	bundledModel({
		id: "gemini-decision-1",
		name: "Gemini Decision 1",
		input: ["text", "image", "audio", "video", "pdf"],
		contextWindow: 262_144,
		maxQuestions: 1000,
		maxChoices: 255,
		maxLevels: 255,
		pricePerMTok: 0.1,
	}),
];

/** OpenAI's Decisions API (only `gpt-6-luna`; developers.openai.com/api/docs/guides/decisions, December 2026). */
export const OPENAI_MODELS: ModelEntry[] = [
	bundledModel({
		id: "gpt-6-luna",
		name: "GPT-6 Luna Decisions",
		input: ["text", "image"],
		contextWindow: 1_050_000,
		maxQuestions: 400,
		pricePerMTok: 0.1,
	}),
];

/** Clef and Jev on Cloudflare Workers AI (developers.cloudflare.com/workers-ai, December 2026). */
export const CLOUDFLARE_MODELS: ModelEntry[] = [
	bundledModel({
		id: "@cf/cloudflare/clef",
		name: "Clef",
		input: ["text", "image"],
		contextWindow: 65_536,
		maxQuestions: 64,
		pricePerMTok: 0.24,
	}),
	bundledModel({
		id: "@cf/cloudflare/clef-2",
		name: "Clef 2",
		input: ["text", "image"],
		contextWindow: 65_536,
		maxQuestions: 64,
		pricePerMTok: 0.24,
	}),
	bundledModel({
		id: "@cf/cloudflare/clef-flash",
		name: "Clef Flash",
		input: ["text", "image"],
		contextWindow: 24_576,
		maxQuestions: 64,
		pricePerMTok: 0.038,
	}),
	bundledModel({
		id: "@cf/cloudflare/clef-omni",
		name: "Clef Omni",
		input: ["text", "image", "audio", "video"],
		contextWindow: 64_000,
		maxQuestions: 64,
		pricePerMTok: 0.15,
	}),
	bundledModel({
		id: "typesafe/jev",
		name: "Jev (Workers AI)",
		input: ["text", "image"],
		contextWindow: 32_000,
		maxChoices: 255,
		maxLevels: 10,
		pricePerMTok: 0.042,
	}),
	bundledModel({
		id: "typesafe/jev-1.14.0",
		name: "Jev 1.14 (Workers AI)",
		input: ["text", "image"],
		contextWindow: 32_000,
		maxChoices: 255,
		maxLevels: 10,
		pricePerMTok: 0.042,
	}),
];

/** Classifier models Vercel AI Gateway serves (pi-ai vercel-ai-gateway data, December 2026). */
export const VERCEL_MODELS: ModelEntry[] = [
	bundledModel({ id: "baseten/bison-1", name: "Bison-1", input: ["text"], contextWindow: 131_072, pricePerMTok: 0.1 }),
	bundledModel({
		id: "baseten/elephant-1",
		name: "Elephant-1",
		input: ["text"],
		contextWindow: 16_384,
		pricePerMTok: 0.035,
	}),
	bundledModel({
		id: "baseten/groundhog-1",
		name: "Groundhog-1",
		input: ["text"],
		contextWindow: 131_072,
		pricePerMTok: 0.035,
	}),
	bundledModel({ id: "baseten/joey-1", name: "Joey-1", input: ["text"], contextWindow: 16_384, pricePerMTok: 0.01 }),
	bundledModel({
		id: "baseten/mammoth-1",
		name: "Mammoth-1",
		input: ["text"],
		contextWindow: 16_384,
		pricePerMTok: 0.1,
	}),
	bundledModel({
		id: "convaiinnovations/laya",
		name: "Laya",
		input: ["text"],
		contextWindow: 8_192,
		pricePerMTok: 0.0105,
	}),
	bundledModel({
		id: "google/gemini-decision-1",
		name: "Gemini Decision 1",
		input: ["text"],
		contextWindow: 262_144,
		pricePerMTok: 0.1,
	}),
	bundledModel({
		id: "google/gemini-decision-2",
		name: "Gemini Decision 2",
		input: ["text"],
		contextWindow: 262_144,
		pricePerMTok: 0.1,
	}),
	bundledModel({
		id: "heygen/heygen-decision-1",
		name: "HeyGen Decision 1",
		input: ["text"],
		contextWindow: 131_072,
		pricePerMTok: 0.14,
	}),
	bundledModel({
		id: "heygen/heygen-decision-1-turbo",
		name: "HeyGen Decision 1 Turbo",
		input: ["text"],
		contextWindow: 262_144,
		pricePerMTok: 0.09,
	}),
	bundledModel({
		id: "langchain/raven-1",
		name: "raven-1",
		input: ["text"],
		contextWindow: 5_000_000,
		pricePerMTok: 0,
	}),
	bundledModel({ id: "liquid/d1.2", name: "Liquid d1.2", input: ["text"], contextWindow: 65_536, pricePerMTok: 0.02 }),
	bundledModel({
		id: "liquid/d1.2-ultra",
		name: "Liquid d1.2 Ultra",
		input: ["text"],
		contextWindow: 65_536,
		pricePerMTok: 0.042,
	}),
	bundledModel({
		id: "liquid/d1.3-ultra",
		name: "Liquid d1.3 Ultra",
		input: ["text"],
		contextWindow: 65_536,
		pricePerMTok: 0.042,
	}),
	bundledModel({
		id: "microsoft/decision-1.1",
		name: "Decision-1.1",
		input: ["text"],
		contextWindow: 4_096,
		pricePerMTok: 0.042,
	}),
	bundledModel({
		id: "microsoft/microsoft-decision-1",
		name: "Decision-1",
		input: ["text"],
		contextWindow: 32_768,
		pricePerMTok: 0.042,
	}),
	bundledModel({ id: "modaic/mo", name: "Mo", input: ["text"], contextWindow: 262_144, pricePerMTok: 0.04 }),
	bundledModel({
		id: "nace-ai/drex-max-v2",
		name: "Drex Max v2",
		input: ["text"],
		contextWindow: 262_144,
		pricePerMTok: 0.035,
	}),
	bundledModel({
		id: "openai/gpt-6-luna-decisions",
		name: "GPT-6 Luna Decisions",
		input: ["text"],
		contextWindow: 1_050_000,
		pricePerMTok: 0.1,
	}),
	bundledModel({
		id: "parallel/parallel-decisions-fast",
		name: "Decisions Fast",
		input: ["text"],
		contextWindow: 32_000,
		pricePerMTok: 0,
	}),
	bundledModel({
		id: "perplexity/pplx-decider-flash-v1.2",
		name: "Decider Flash V1.2 4B",
		input: ["text"],
		contextWindow: 262_144,
		pricePerMTok: 0.01,
	}),
	bundledModel({
		id: "perplexity/pplx-decider-flash-v1.3",
		name: "Decider Flash V1.3",
		input: ["text"],
		contextWindow: 262_144,
		pricePerMTok: 0.01,
	}),
	bundledModel({
		id: "perplexity/pplx-decider-v1.2",
		name: "Decider V1.2 27B",
		input: ["text"],
		contextWindow: 262_144,
		pricePerMTok: 0.02,
	}),
	bundledModel({
		id: "perplexity/pplx-decider-v1.3",
		name: "Decider V1.3",
		input: ["text"],
		contextWindow: 262_144,
		pricePerMTok: 0.02,
	}),
	bundledModel({
		id: "scaledown/scaledown-classify-1",
		name: "Classify-1",
		input: ["text"],
		contextWindow: 4_096,
		pricePerMTok: 0.05,
	}),
	bundledModel({
		id: "subquadratic/subq-snap-1.3",
		name: "SubQ Snap 1.3",
		input: ["text"],
		contextWindow: 393_216,
		pricePerMTok: 0.02,
	}),
	bundledModel({ id: "typesafe-ai/jev", name: "Jev", input: ["text"], contextWindow: 32_000, pricePerMTok: 0.042 }),
	bundledModel({
		id: "typesafe-ai/jev-1.13.0",
		name: "Jev 1.13.0",
		input: ["text"],
		contextWindow: 32_000,
		pricePerMTok: 0.042,
	}),
	bundledModel({
		id: "typesafe-ai/jev-1.14.0",
		name: "Jev 1.14.0",
		input: ["text"],
		contextWindow: 32_000,
		pricePerMTok: 0.042,
	}),
	bundledModel({
		id: "typesafe-ai/jev-1.16.0",
		name: "Jev 1.16.0",
		input: ["text"],
		contextWindow: 32_000,
		pricePerMTok: 0.021,
	}),
];

/** Classifier models Baseten serves (pi-ai baseten data, December 2026). */
export const BASETEN_MODELS: ModelEntry[] = [
	bundledModel({
		id: "decision-models/baseten-bison-latest",
		name: "bison-1",
		input: ["text", "image"],
		contextWindow: 135_168,
		pricePerMTok: 0.1,
	}),
	bundledModel({
		id: "decision-models/baseten-elephant-9b-latest",
		name: "elephant-1",
		input: ["text", "image"],
		contextWindow: 16_384,
		pricePerMTok: 0.035,
	}),
	bundledModel({
		id: "decision-models/baseten-groundhog-latest",
		name: "groundhog-1",
		input: ["text", "image"],
		contextWindow: 131_072,
		pricePerMTok: 0.035,
	}),
	bundledModel({
		id: "decision-models/baseten-joey-2b-latest",
		name: "joey-1",
		input: ["text", "image"],
		contextWindow: 16_384,
		pricePerMTok: 0.01,
	}),
	bundledModel({
		id: "decision-models/baseten-mammoth-27b-latest",
		name: "mammoth-1",
		input: ["text", "image"],
		contextWindow: 16_384,
		pricePerMTok: 0.1,
	}),
];
