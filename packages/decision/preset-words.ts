// The words for each built-in preset in the page: its title and one-line note, from the message catalog.

import type { messages } from "./messages.ts";

/** A message key of the plugin's catalog. */
export type MessageKey = Parameters<typeof messages.message>[0];

/** Each built-in preset's title and note keys. */
export const PRESET_WORDS: Readonly<Record<string, readonly [MessageKey, MessageKey]>> = {
	typesafe: ["presetTypesafe", "presetTypesafeNote"],
	openrouter: ["presetOpenrouter", "presetOpenrouterNote"],
	"opencode-go": ["presetOpencodeGo", "presetOpencodeGoNote"],
	"opencode-zen": ["presetOpencodeZen", "presetOpencodeZenNote"],
	gemini: ["presetGemini", "presetGeminiNote"],
	openai: ["presetOpenai", "presetOpenaiNote"],
	cloudflare: ["presetCloudflare", "presetCloudflareNote"],
	vercel: ["presetVercel", "presetVercelNote"],
	baseten: ["presetBaseten", "presetBasetenNote"],
	custom: ["presetCustom", "presetCustomNote"],
};

/** Preset `id`'s title and note keys; an unknown preset reads as the custom endpoint. */
export function presetWords(id: string): readonly [MessageKey, MessageKey] {
	return PRESET_WORDS[id] ?? ["presetCustom", "presetCustomNote"];
}

/** The words for one model input modality. */
export function inputWord(input: string): MessageKey {
	if (input === "image") return "inputImage";
	if (input === "audio") return "inputAudio";
	if (input === "video") return "inputVideo";
	if (input === "pdf") return "inputPdf";
	return "inputText";
}
