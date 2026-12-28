// The consent tool's pure rules: canonical action identity, input validation, answer validation (typed phrase for
// high-risk actions), result text and grant matching by scope and expiry.

import type {
	ConsentAction,
	ConsentAnswer,
	ConsentInput,
	ConsentResult,
	ConsentRisk,
	ConsentScope,
} from "./contract.ts";

/** The default lifetime of a place-scoped grant: 24 hours. */
export const PLACE_GRANT_MS = 24 * 60 * 60 * 1000;

/** The usage text `consent({})` answers with. */
export const CONSENT_USAGE =
	"consent({ action: { kind, summary, details }, impacts, risk, scopes?, phrase? }) asks a person to allow or deny " +
	"one exact consequential action. `action.kind` is command, edit, http or other; `summary` names the action and " +
	"`details` shows the exact command, diff or request. `impacts` is 1–8 short consequence bullets; `risk` is low, " +
	"medium (default) or high. `scopes` chooses the options offered: once (default), session (default) and place " +
	"(only when explicitly asked for, 24 hours). High-risk actions require typing `phrase` (default: the action summary) " +
	'to allow. Returns `{ status: "resolved", text }` with the decision and scope, or how the request ended.';

const SHA256_K = [
	0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98,
	0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
	0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8,
	0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
	0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819,
	0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
	0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
	0xc67178f2,
];

/** Synchronous SHA-256 (UTF-8), kept dependency-free so pages bundle the contract without Node built-ins. */
function sha256Hex(text: string): string {
	const bytes = new TextEncoder().encode(text);
	const bitLength = bytes.length * 8;
	const paddedSize = Math.ceil((bytes.length + 9) / 64) * 64;
	const data = new Uint8Array(paddedSize);
	data.set(bytes);
	data[bytes.length] = 0x80;
	const view = new DataView(data.buffer);
	view.setUint32(paddedSize - 8, Math.floor(bitLength / 0x100000000), false);
	view.setUint32(paddedSize - 4, bitLength >>> 0, false);
	const hash = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
	const words = new Uint32Array(64);
	const rotr = (value: number, shift: number) => (value >>> shift) | (value << (32 - shift));
	for (let offset = 0; offset < paddedSize; offset += 64) {
		for (let i = 0; i < 16; i += 1) words[i] = view.getUint32(offset + i * 4, false);
		for (let i = 16; i < 64; i += 1) {
			const s0 = rotr(words[i - 15]!, 7) ^ rotr(words[i - 15]!, 18) ^ (words[i - 15]! >>> 3);
			const s1 = rotr(words[i - 2]!, 17) ^ rotr(words[i - 2]!, 19) ^ (words[i - 2]! >>> 10);
			words[i] = (words[i - 16]! + s0 + words[i - 7]! + s1) >>> 0;
		}
		let [a, b, c, d, e, f, g, h] = hash as [number, number, number, number, number, number, number, number];
		for (let i = 0; i < 64; i += 1) {
			const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
			const ch = (e & f) ^ (~e & g);
			const temp1 = (h + S1 + ch + SHA256_K[i]! + words[i]!) >>> 0;
			const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
			const maj = (a & b) ^ (a & c) ^ (b & c);
			const temp2 = (S0 + maj) >>> 0;
			h = g;
			g = f;
			f = e;
			e = (d + temp1) >>> 0;
			d = c;
			c = b;
			b = a;
			a = (temp1 + temp2) >>> 0;
		}
		hash[0] = (hash[0]! + a) >>> 0;
		hash[1] = (hash[1]! + b) >>> 0;
		hash[2] = (hash[2]! + c) >>> 0;
		hash[3] = (hash[3]! + d) >>> 0;
		hash[4] = (hash[4]! + e) >>> 0;
		hash[5] = (hash[5]! + f) >>> 0;
		hash[6] = (hash[6]! + g) >>> 0;
		hash[7] = (hash[7]! + h) >>> 0;
	}
	return hash.map((value) => value.toString(16).padStart(8, "0")).join("");
}

/** The canonical SHA-256 identity of an action: what a grant is keyed to. */
export function consentActionKey(action: ConsentAction): string {
	return sha256Hex(
		JSON.stringify({ kind: action.kind, summary: action.summary.trim(), details: action.details.trim() }),
	);
}

export type ConsentParse =
	| { readonly kind: "ok"; readonly input: ConsentInput }
	| { readonly kind: "usage" }
	| { readonly kind: "refused"; readonly problem: string };

const KINDS = new Set(["command", "edit", "http", "other"]);
const RISKS = new Set(["low", "medium", "high"]);
const SCOPES = new Set(["once", "session", "place"]);

/** Checks the tool arguments and fills the consent input's defaults. */
export function toConsentInput(args: unknown): ConsentParse {
	if (typeof args !== "object" || args === null || Array.isArray(args)) {
		return { kind: "refused", problem: "expected an object" };
	}
	const record = args as Record<string, unknown>;
	if (record.action === undefined) return { kind: "usage" };
	if (typeof record.action !== "object" || record.action === null || Array.isArray(record.action)) {
		return { kind: "refused", problem: "action must be an object" };
	}
	const raw = record.action as Record<string, unknown>;
	const kind = typeof raw.kind === "string" && KINDS.has(raw.kind) ? (raw.kind as ConsentAction["kind"]) : "";
	if (kind === "") return { kind: "refused", problem: "action.kind must be command, edit, http or other" };
	const summary = typeof raw.summary === "string" ? raw.summary.trim() : "";
	if (summary === "" || summary.length > 300)
		return { kind: "refused", problem: "action.summary is required (1–300)" };
	const details = typeof raw.details === "string" ? raw.details.trim() : "";
	if (details.length > 4000) return { kind: "refused", problem: "action.details is too long" };
	const action: ConsentAction = { kind, summary, details };

	const rawImpacts = Array.isArray(record.impacts) ? record.impacts : [];
	const impacts = rawImpacts
		.filter((one): one is string => typeof one === "string")
		.map((one) => one.trim())
		.filter((one) => one !== "");
	if (impacts.length === 0 || impacts.length > 8 || impacts.some((one) => one.length > 500)) {
		return { kind: "refused", problem: "impacts must be 1–8 short lines" };
	}
	const risk = typeof record.risk === "string" ? record.risk : "medium";
	if (!RISKS.has(risk)) return { kind: "refused", problem: "risk must be low, medium or high" };
	const rawScopes = record.scopes === undefined ? ["once", "session"] : record.scopes;
	if (!Array.isArray(rawScopes) || rawScopes.length === 0) {
		return { kind: "refused", problem: "scopes must be a non-empty list" };
	}
	const scopes: ConsentScope[] = [];
	for (const scope of rawScopes) {
		if (typeof scope !== "string" || !SCOPES.has(scope)) return { kind: "refused", problem: "unknown scope" };
		if (!scopes.includes(scope as ConsentScope)) scopes.push(scope as ConsentScope);
	}
	const givenPhrase = typeof record.phrase === "string" ? record.phrase.trim() : "";
	if (givenPhrase.length > 120) return { kind: "refused", problem: "phrase is at most 120 characters" };
	const phrase = risk === "high" ? givenPhrase || summary : givenPhrase;
	return {
		kind: "ok",
		input: { action, impacts, risk: risk as ConsentRisk, scopes, phrase },
	};
}

/** Checks a consent answer against the request: scope offered, and the typed phrase for an allowed high-risk action. */
export function validateConsentAnswer(input: ConsentInput, answer: ConsentAnswer): void {
	if (!input.scopes.includes(answer.scope)) {
		throw new Error(`consent: scope "${answer.scope}" was not offered`);
	}
	if (answer.decision === "allow" && input.risk === "high" && answer.typed.trim() !== input.phrase) {
		throw new Error("consent: the typed confirmation phrase does not match");
	}
}

/** The result text for a consent decision. */
export function consentResultText(input: ConsentInput, answer: ConsentAnswer): string {
	if (answer.decision === "deny") {
		const reason = answer.reason.trim();
		return `Consent denied: ${input.action.summary}${reason === "" ? "" : ` — ${reason}`}`;
	}
	if (answer.scope === "once") return `Consent granted (once): ${input.action.summary}`;
	if (answer.scope === "session") return `Consent granted (session): ${input.action.summary}`;
	return `Consent granted (place, 24h): ${input.action.summary}`;
}

/** Builds the settled result from an answer, or undefined while none was given. */
export function decideConsent(input: ConsentInput, answer: ConsentAnswer | undefined): ConsentResult | undefined {
	if (answer === undefined) return undefined;
	return {
		text: consentResultText(input, answer),
		decision: answer.decision,
		scope: answer.scope,
		actionKey: consentActionKey(input.action),
	};
}

/** One stored grant row as server matching reads it. */
export type ConsentGrantRow = {
	readonly id: string;
	readonly actionKey: string;
	readonly kind: string;
	readonly summary: string;
	readonly scope: "session" | "place";
	readonly session: string;
	readonly place: string;
	readonly createdAt: number;
	readonly expiresAt: number;
};

/** Whether a stored grant is live for this action, session and place at `now`. */
export function grantAllows(
	grants: readonly ConsentGrantRow[],
	actionKey: string,
	session: string,
	place: string,
	now: number,
): ConsentGrantRow | undefined {
	const live = grants.filter((row) => {
		if (row.actionKey !== actionKey) return false;
		if (row.scope === "session") return row.session === session && row.session !== "";
		if (row.scope === "place") {
			return row.place === place && row.place !== "" && (row.expiresAt === 0 || row.expiresAt > now);
		}
		return false;
	});
	return live.find((row) => row.scope === "session") ?? live[0];
}

/** The grant row id for one action in a session or at a place. */
export function grantId(scope: "session" | "place", actionKey: string, session: string, place: string): string {
	return `${scope}:${actionKey}:${scope === "session" ? session : place}`;
}
