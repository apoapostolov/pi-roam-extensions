// Node-only intercom capabilities: the server issues the secret, the worker derives per-sender and retry HMAC
// capabilities. Kept out of shared/intercom.ts so the browser-facing contract (which imports its schemas) never pulls
// node:crypto into a web build.

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";

/** A fresh server-secret for one session worker binding. */
export function intercomNewSecret(): string {
	return randomBytes(24).toString("hex");
}

/** The capability proving a sender conversation key to the server boundary (bound to the worker secret). */
export function intercomSenderToken(secret: string, sender: ConversationKey): string {
	return createHmac("sha256", secret).update(`intercom:sender:${sender}`).digest("hex");
}

/** The capability for the authenticated worker retry pass (the only caller allowed bodies through due/claimRetry). */
export function intercomRetryToken(secret: string): string {
	return createHmac("sha256", secret).update("intercom:retry").digest("hex");
}

/** Constant-time capability comparison (length-safe). */
export function intercomTokenMatches(actual: string | undefined, expected: string): boolean {
	if (actual === undefined) return false;
	const a = Buffer.from(actual);
	const b = Buffer.from(expected);
	return a.length === b.length && timingSafeEqual(a, b);
}
