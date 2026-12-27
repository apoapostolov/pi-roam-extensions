// Token estimates for a conversation's model context, mirroring `@earendil-works/pi-ai/utils/estimate` closely
// enough to gate idle compaction: the newest successful assistant's reported usage plus estimates of what followed.
// Third-party plugins may not import pi-ai's internal estimate module through the public `/v1` entries, so the
// small arithmetic lives here.

import type { ContextView, Message, Usage } from "@earendil-works/pi-roam/v1/worker";

const CHARS_PER_TOKEN = 3.5;
const IMAGE_CHARS = 4800;

/** The context tokens a `Usage` reports: its total, else input + output + cache read + cache write. */
export function contextTokensOf(usage: Usage | undefined): number {
	if (usage === undefined) return 0;
	return usage.totalTokens > 0 ? usage.totalTokens : usage.input + usage.output + usage.cacheRead + usage.cacheWrite;
}

function safeJson(value: unknown): string {
	try {
		return JSON.stringify(value) ?? "undefined";
	} catch {
		return "[unserializable]";
	}
}

function contentChars(content: unknown): number {
	if (typeof content === "string") return content.length;
	if (!Array.isArray(content)) return 0;
	let chars = 0;
	for (const block of content) {
		if (typeof block !== "object" || block === null) continue;
		const entry = block as { type?: string; text?: string };
		if (entry.type === "text") chars += (entry.text ?? "").length;
		else if (entry.type === "image") chars += IMAGE_CHARS;
	}
	return chars;
}

/** Estimated tokens of one model message. */
export function estimateMessageTokens(message: Message): number {
	if (message.role === "system") {
		return Math.ceil(safeJson(message).length / CHARS_PER_TOKEN);
	}
	if (message.role === "user" || message.role === "toolResult") {
		return Math.ceil(contentChars(message.content) / CHARS_PER_TOKEN);
	}
	let chars = 0;
	for (const block of message.content) {
		if (block.type === "text") chars += block.text.length;
		else if (block.type === "thinking") chars += block.thinking.length;
		else chars += block.name.length + safeJson(block.arguments).length;
	}
	return Math.ceil(chars / CHARS_PER_TOKEN);
}

/**
 * Estimated tokens of a conversation's model context: the newest successful assistant usage after the newest reset
 * marker, plus an estimate of every message after it; estimates of every message when no usage applies. Mirrors
 * pi-ai's `estimateContextTokens` so the gate agrees with what a request will cost.
 */
export function estimateContextTokens(messages: readonly Message[]): number {
	let latestPrefixTimestamp = Number.NEGATIVE_INFINITY;
	let usageInfo: { usage: Usage; index: number } | undefined;
	for (let index = 0; index < messages.length; index++) {
		const message = messages[index];
		if (message?.role === "assistant") {
			const applies = message.timestamp >= latestPrefixTimestamp;
			const tokens = contextTokensOf(message.usage);
			if (applies && message.stopReason !== "aborted" && message.stopReason !== "error" && tokens > 0) {
				usageInfo = { usage: message.usage, index };
			}
		}
		latestPrefixTimestamp = Math.max(latestPrefixTimestamp, message?.timestamp ?? 0);
	}
	if (usageInfo !== undefined) {
		let tokens = contextTokensOf(usageInfo.usage);
		for (let index = usageInfo.index + 1; index < messages.length; index++) {
			const message = messages[index];
			if (message !== undefined) tokens += estimateMessageTokens(message);
		}
		return tokens;
	}
	let tokens = 0;
	for (const message of messages) tokens += estimateMessageTokens(message);
	return tokens;
}

/** Sum of estimates of every message (no measured usage). */
export function estimateMessagesTokens(messages: readonly Message[]): number {
	let tokens = 0;
	for (const message of messages) tokens += estimateMessageTokens(message);
	return tokens;
}

/**
 * Estimated context tokens of a Durable context view, as Durable itself estimates it: an assistant's reported usage
 * counts only when it was appended after the newest compaction head marker. A kept assistant message from before a
 * compaction carries the usage of the large request that produced it, not the shrunken context; ignoring it avoids
 * reporting the pre-compaction size right after a summary is placed.
 */
export function contextSizeOfView(view: ContextView): number {
	if (view.head !== undefined) {
		const headId = view.head.id;
		let measured = false;
		for (let index = 0; index < view.entries.length && !measured; index++) {
			const entry = view.entries[index];
			if (entry === undefined || entry.id <= headId) continue;
			const contribution = view.contributions[index] ?? [];
			measured = contribution.some(
				(message) =>
					message.role === "assistant" &&
					message.stopReason !== "aborted" &&
					message.stopReason !== "error" &&
					contextTokensOf(message.usage) > 0,
			);
		}
		if (!measured) return estimateMessagesTokens(view.messages);
	}
	return estimateContextTokens(view.messages);
}

/** Estimated tokens of the leading system prompt (sections and tool declarations), the head compaction keeps. */
export function leadingSystemTokens(messages: readonly Message[]): number {
	let tokens = 0;
	for (const message of messages) {
		if (message.role !== "system") break;
		tokens += estimateMessageTokens(message);
	}
	return tokens;
}
