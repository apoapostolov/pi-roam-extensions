// What a decision protocol adapter is: how one wire protocol (System One, OpenRouter Decisions, OpenAI Decisions,
// Gemini Decisions, Cloudflare Workers AI) turns our questions into a request, reads the answers back, and — where the
// provider has one — fetches its classifier model catalog. Errors are AdapterError values, never thrown raw.

import type { Answer, ErrorKind, ImageBlock, MediaBlock, ModelEntry, Question, Usage } from "../contract.ts";

/** A provider's connection, as stored on its thing and checked by device policy. */
export type Connection = {
	/** The preset that made the provider ("typesafe", "openrouter", …; "custom" for a System One endpoint of one's own). */
	readonly preset: string;
	/** The protocol adapter's id. */
	readonly protocol: string;
	/** The provider's base URL (the endpoint prefix, never the full request URL). */
	readonly baseUrl: string;
	/** Cloudflare Workers AI's account id; empty for every other protocol. */
	readonly accountId: string;
};

/** What one classification asks: the state, the questions by id, and the images and media sent beside them. */
export type CallInput = {
	readonly state: unknown;
	readonly questions: Record<string, Question>;
	readonly images?: readonly ImageBlock[];
	readonly media?: readonly MediaBlock[];
};

/** What an adapter read from a provider's response. */
export type CallProduct = {
	readonly answers: Record<string, Answer>;
	readonly usage?: Usage;
	readonly responseId?: string;
	/** The model that answered, when the provider names one (it may resolve an alias). */
	readonly model?: string;
};

/** One call's options: its whole deadline and the caller's abort signal. */
export type CallOptions = {
	readonly timeoutMs: number;
	readonly signal?: AbortSignal;
};

/** A protocol adapter: the wire protocol's own request, response and catalog code. */
export type ProtocolAdapter = {
	/** The protocol's id, as a preset names it ("system-one", "openrouter", "openai-decisions", "gemini-decisions", "cloudflare-system-one"). */
	readonly id: string;
	/** The protocol's name, for messages. */
	readonly name: string;
	/** The URL the provider thing connects to for `connection` (device policy's runsOf and the request path). */
	endpoint(connection: Connection): string;
	/** Calls `model` with `input`: builds the request, posts it and reads the response. Throws AdapterError. */
	call(
		connection: Connection,
		key: string,
		model: string,
		input: CallInput,
		options: CallOptions,
	): Promise<CallProduct>;
	/** Fetches the provider's current classifier model catalog; absent: the preset's bundled catalog is the catalog. */
	catalog?(
		connection: Connection,
		key: string,
		options: { readonly timeoutMs: number; readonly signal?: AbortSignal },
	): Promise<ModelEntry[]>;
};

/** A protocol failure: its kind (the result's `errorKind`) and the provider's or our parser's message. */
export class AdapterError extends Error {
	readonly kind: ErrorKind;
	readonly status: number | undefined;
	constructor(kind: ErrorKind, message: string, status?: number) {
		super(message);
		this.name = "AdapterError";
		this.kind = kind;
		this.status = status;
	}
}

/** `error` as an AdapterError: its own kind, or `request-failed` for anything else thrown on the way. */
export function asAdapterError(error: unknown): AdapterError {
	if (error instanceof AdapterError) return error;
	return new AdapterError("request-failed", error instanceof Error ? error.message : String(error));
}
