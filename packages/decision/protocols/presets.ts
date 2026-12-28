// The built-in provider presets: which protocol a provider speaks, its default endpoint, whether it needs a key or an
// account id, how it sends images, whether the provider lists its own classifier models, and the classifier models
// bundled with it. Service code resolves a preset by id; the page builds its picker from the same table.

import type { ModelEntry } from "../contract.ts";
import {
	BASETEN_MODELS,
	CLOUDFLARE_MODELS,
	GEMINI_MODELS,
	OPENAI_MODELS,
	OPENCODE_GO_MODELS,
	OPENCODE_ZEN_MODELS,
	TYPESAFE_MODELS,
	VERCEL_MODELS,
} from "./models.ts";

/** The input kinds a classifier model may read. */
export const MODEL_INPUTS = ["text", "image", "audio", "video", "pdf"] as const;

/** How a System One preset sends images: as TypeSafe `assets` (with or without the opt-in header), or not at all. */
export type ImageInput = "assets" | "none";

/** One built-in provider preset. */
export type Preset = {
	/** The preset's id, stored on the provider thing ("typesafe", "openrouter", …). */
	readonly id: string;
	/** The protocol adapter's id ("system-one", "openrouter", "openai-decisions", "gemini-decisions", "cloudflare-system-one"). */
	readonly protocol: string;
	/** The default base URL; the preset's endpoint prefix. */
	readonly baseUrl: string;
	/** Whether a key is needed before the provider can be called (−: not for a local System One endpoint). */
	readonly requiresKey: boolean;
	/** Whether Cloudflare Workers AI's account id is needed too. */
	readonly needsAccountId: boolean;
	/** How the System One protocol sends images for this preset. */
	readonly imageInput: ImageInput;
	/** Whether images on this preset need TypeSafe's `TypeSafe-Danger-Zone-Images: true` opt-in header. */
	readonly sendImageOptInHeader: boolean;
	/** Whether refreshing asks the provider for its live classifier model catalog (else the bundled list stays). */
	readonly discoversModels: boolean;
	/** The classifier models bundled with the preset (classifier models only). */
	readonly models: ModelEntry[];
};

/** Every built-in preset, in the order the Add provider form shows them. */
export const PRESETS: readonly Preset[] = [
	{
		id: "typesafe",
		protocol: "system-one",
		baseUrl: "https://api.typesafe.ai/v1/",
		requiresKey: true,
		needsAccountId: false,
		imageInput: "assets",
		sendImageOptInHeader: true,
		discoversModels: true,
		models: TYPESAFE_MODELS,
	},
	{
		id: "openrouter",
		protocol: "openrouter",
		baseUrl: "https://openrouter.ai/api/v1",
		requiresKey: true,
		needsAccountId: false,
		imageInput: "none",
		sendImageOptInHeader: false,
		discoversModels: true,
		models: [],
	},
	{
		id: "opencode-go",
		protocol: "system-one",
		baseUrl: "https://opencode.ai/inference/go/systemone/v1",
		requiresKey: true,
		needsAccountId: false,
		imageInput: "assets",
		sendImageOptInHeader: true,
		discoversModels: false,
		models: OPENCODE_GO_MODELS,
	},
	{
		id: "opencode-zen",
		protocol: "system-one",
		baseUrl: "https://opencode.ai/inference/systemone/v1",
		requiresKey: true,
		needsAccountId: false,
		imageInput: "assets",
		sendImageOptInHeader: true,
		discoversModels: false,
		models: OPENCODE_ZEN_MODELS,
	},
	{
		id: "gemini",
		protocol: "gemini-decisions",
		baseUrl: "https://generativelanguage.googleapis.com/v1beta",
		requiresKey: true,
		needsAccountId: false,
		imageInput: "none",
		sendImageOptInHeader: false,
		discoversModels: true,
		models: GEMINI_MODELS,
	},
	{
		id: "openai",
		protocol: "openai-decisions",
		baseUrl: "https://api.openai.com/v1",
		requiresKey: true,
		needsAccountId: false,
		imageInput: "none",
		sendImageOptInHeader: false,
		discoversModels: false,
		models: OPENAI_MODELS,
	},
	{
		id: "cloudflare",
		protocol: "cloudflare-system-one",
		baseUrl: "https://api.cloudflare.com/client/v4",
		requiresKey: true,
		needsAccountId: true,
		imageInput: "none",
		sendImageOptInHeader: false,
		discoversModels: false,
		models: CLOUDFLARE_MODELS,
	},
	{
		id: "vercel",
		protocol: "system-one",
		baseUrl: "https://ai-gateway.vercel.sh/typesafe/v1",
		requiresKey: true,
		needsAccountId: false,
		imageInput: "assets",
		sendImageOptInHeader: true,
		discoversModels: false,
		models: VERCEL_MODELS,
	},
	{
		id: "baseten",
		protocol: "system-one",
		baseUrl: "https://inference.baseten.co/v1",
		requiresKey: true,
		needsAccountId: false,
		imageInput: "assets",
		sendImageOptInHeader: true,
		discoversModels: false,
		models: BASETEN_MODELS,
	},
	{
		id: "custom",
		protocol: "system-one",
		baseUrl: "",
		requiresKey: false,
		needsAccountId: false,
		imageInput: "assets",
		sendImageOptInHeader: false,
		discoversModels: false,
		models: [],
	},
];

/** The presets by id. */
const BY_ID = new Map(PRESETS.map((preset) => [preset.id, preset]));

/** Preset `id`, or undefined when no built-in preset has it. */
export function presetOf(id: string): Preset | undefined {
	return BY_ID.get(id);
}
