// The protocol adapters by id: what a provider preset names ("system-one", "openrouter", "openai-decisions",
// "gemini-decisions", "cloudflare-system-one").

import { cloudflareAdapter } from "./cloudflare-system-one.ts";
import { geminiDecisionsAdapter } from "./gemini-decisions.ts";
import { openAiDecisionsAdapter } from "./openai-decisions.ts";
import { openRouterAdapter } from "./openrouter.ts";
import { systemOneAdapter } from "./system-one.ts";
import type { ProtocolAdapter } from "./types.ts";

/** Every built-in protocol adapter, by its id. */
export const PROTOCOLS: ReadonlyMap<string, ProtocolAdapter> = new Map(
	[systemOneAdapter, openRouterAdapter, openAiDecisionsAdapter, geminiDecisionsAdapter, cloudflareAdapter].map(
		(adapter) => [adapter.id, adapter],
	),
);

/** The adapter with id `id`, or undefined when no built-in protocol has it. */
export function adapterOf(id: string): ProtocolAdapter | undefined {
	return PROTOCOLS.get(id);
}
