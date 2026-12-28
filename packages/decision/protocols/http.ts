// One JSON request to a classifier provider: a deadline, the caller's abort linked in, one retry on a retryable
// status or transport error while the deadline allows it, the provider's HTTP status mapped to an error kind, and
// the body read as JSON. Keys stay in the request headers, never in an error message.

import type { ErrorKind } from "../contract.ts";
import { AdapterError } from "./types.ts";

/** Statuses worth one more try: rate limits, server errors and overload. */
const RETRYABLE = new Set([429, 500, 502, 503, 504, 529]);
/** The pause between two attempts when the provider names none. */
const RETRY_DELAY_MS = 250;
/** A provider asking for a longer pause than this is not waited for within a call's budget. */
const MAX_RETRY_DELAY_MS = 2_000;

function messageOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function pause(ms: number, signal?: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) return reject(new AdapterError("aborted", "Aborted by the caller"));
		const timer = setTimeout(done, ms);
		function done() {
			clearTimeout(timer);
			signal?.removeEventListener("abort", done);
			if (signal?.aborted) reject(new AdapterError("aborted", "Aborted by the caller"));
			else resolve();
		}
		signal?.addEventListener("abort", done, { once: true });
	});
}

/** A failed response's kind: auth, credits, rate limit, an oversized request, or a plain failure. */
function statusKind(status: number, body: string): ErrorKind {
	if (status === 401 || status === 403) return "unauthorized";
	if (status === 402) return "out-of-credits";
	if (status === 429) return "rate-limited";
	if (status === 413 || (status === 400 && /max_tokens_exceeded/.test(body))) return "request-too-large";
	// Gemini answers a bad key with 400, not 401.
	if (status === 400 && /API key not valid|API_KEY_INVALID/.test(body)) return "unauthorized";
	return "request-failed";
}

/** The pause a Retry-After header asks for (seconds or an HTTP date), in milliseconds. */
function retryDelay(header: string | null): number {
	const text = header?.trim();
	if (text === undefined || text === "") return RETRY_DELAY_MS;
	const seconds = Number(text);
	const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(text) - Date.now();
	return Number.isNaN(ms) ? RETRY_DELAY_MS : Math.max(0, ms);
}

/** Options for one request. */
export type RequestOptions = {
	/** The whole request's deadline in milliseconds, retries and pauses included. */
	readonly timeoutMs: number;
	/** The caller's abort signal, if any. */
	readonly signal?: AbortSignal;
	/** The label error messages start with ("TypeSafe System One error", …). */
	readonly label: string;
	/** Statuses not retried although they are normally retryable (OpenAI's 504 for huge inputs). */
	readonly noRetryStatuses?: readonly number[];
	/** Whether to send the caller's HTTP method and body (a GET catalog request passes none and `retry: true`). */
	readonly body?: unknown;
};

/**
 * Sends one JSON request to `url` (POST when `body` is given) and returns the parsed response body. Throws an
 * AdapterError for a failed response, a transport failure, the deadline or the caller's abort.
 */
export async function requestJson(
	method: "GET" | "POST",
	url: string,
	headers: Readonly<Record<string, string>>,
	options: RequestOptions,
): Promise<unknown> {
	const endsAt = Date.now() + options.timeoutMs;
	let attempts = 0;
	for (;;) {
		if (options.signal?.aborted) throw new AdapterError("aborted", "Aborted by the caller");
		const remainingMs = endsAt - Date.now();
		if (remainingMs <= 0) throw new AdapterError("timeout", `No answer within ${options.timeoutMs} ms`);
		const canRetry = attempts === 0;
		const timeout = AbortSignal.timeout(remainingMs);
		const signal = options.signal === undefined ? timeout : AbortSignal.any([timeout, options.signal]);
		attempts += 1;
		let response: Response;
		let text: string;
		try {
			response = await fetch(url, {
				method,
				headers: {
					accept: "application/json",
					...(options.body === undefined ? {} : { "content-type": "application/json" }),
					...headers,
				},
				...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
				signal,
			});
			text = await response.text();
		} catch (error) {
			if (options.signal?.aborted) throw new AdapterError("aborted", "Aborted by the caller");
			if (timeout.aborted) throw new AdapterError("timeout", `No answer within ${options.timeoutMs} ms`);
			if (!canRetry || RETRY_DELAY_MS >= endsAt - Date.now()) {
				throw new AdapterError("request-failed", `${options.label} error: ${messageOf(error)}`);
			}
			await pause(RETRY_DELAY_MS, options.signal);
			continue;
		}
		if (response.ok) {
			if (text.trim() === "") {
				throw new AdapterError("unreadable-response", `${options.label} returned an empty body`);
			}
			try {
				return JSON.parse(text) as unknown;
			} catch {
				throw new AdapterError(
					"unreadable-response",
					`${options.label} returned a non-JSON body: ${text.slice(0, 120)}`,
				);
			}
		}
		const status = response.status;
		const snippet = text.slice(0, 200).replace(/\s+/g, " ");
		const retryAllowed = canRetry && RETRYABLE.has(status) && !(options.noRetryStatuses ?? []).includes(status);
		if (retryAllowed) {
			const delayMs = retryDelay(response.headers.get("retry-after"));
			if (delayMs <= MAX_RETRY_DELAY_MS && delayMs < endsAt - Date.now()) {
				await pause(delayMs, options.signal);
				continue;
			}
		}
		throw new AdapterError(statusKind(status, text), `${options.label} ${status}: ${snippet}`, status);
	}
}

/** GETs a JSON document (a provider's model catalog) under the same deadline and abort rules. */
export function getJson(
	url: string,
	headers: Readonly<Record<string, string>>,
	options: Omit<RequestOptions, "body" | "noRetryStatuses">,
): Promise<unknown> {
	return requestJson("GET", url, headers, options);
}
