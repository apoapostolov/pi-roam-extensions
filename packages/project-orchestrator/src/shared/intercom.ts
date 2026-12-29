// Peer intercom shared logic and schemas: bounded one-way follow-ups between a project's threads (and its
// orchestrator), a safe shareable roster projection, and the durable per-recipient outbox state machine. No server or
// worker imports here: pure functions over plain data, so the worker tools, the server remote, the sweep and the tests
// share one set of rules.

import {
	arr,
	bool,
	type EpochMs,
	int,
	nul,
	obj,
	oneOf,
	opt,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey, InputAuthor, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ConversationInfo, SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import type { Notes, Outputs, Pulls, Worktree } from "../../contract.ts";
import { type Admissions, EMPTY_ADMISSIONS, executingNow } from "./admission.ts";
import { outboxWireRequestId } from "./outbox.ts";

/** The longest message a follow-up may carry (characters, after sanitizing). */
export const INTERCOM_TEXT_MAX = 2_000;
/** The accepted input length bound (the schema), before the plain length refusal in the shared rules. */
export const INTERCOM_TEXT_INPUT_MAX = 8_000;
/** The most events one follow-up may reach: an explicit list, never a broadcast. */
export const INTERCOM_RECIPIENTS_MAX = 8;
/** The longest shareable assignment summary (the thread's own note). */
export const INTERCOM_SUMMARY_MAX = 160;
export const INTERCOM_NAME_MAX = 200;
export const INTERCOM_ID_MAX = 160;
export const INTERCOM_BATCH_MAX = 160;
export const INTERCOM_REASON_MAX = 300;
export const INTERCOM_ERROR_MAX = 300;
export const INTERCOM_OP_MAX = 80;
/** The most reply links allowed in one chain (inReplyTo). */
export const INTERCOM_CHAIN_MAX = 4;
/** The most rows kept per session. */
export const INTERCOM_ROWS_MAX = 600;
/** The most pending peer rows a session keeps; new ones past it are refused. */
export const INTERCOM_PENDING_MAX = 100;
/** The newest settled rows kept (sent, dead or refused). */
export const INTERCOM_SETTLED_KEPT = 300;
export const INTERCOM_RETENTION_MS = 24 * 60 * 60 * 1_000;
export const INTERCOM_ATTEMPTS_MAX = 5;
export const INTERCOM_BACKOFF_BASE_MS = 15_000;
export const INTERCOM_BACKOFF_CAP_MS = 5 * 60 * 1_000;
/** Anti-loop and budget windows: deliveries counted by sender and by session per minute. */
export const INTERCOM_WINDOW_MS = 60_000;
export const INTERCOM_SENDER_WINDOW_MAX = 20;
export const INTERCOM_SESSION_WINDOW_MAX = 80;
export const INTERCOM_RECIPIENT_PENDING_MAX = 8;
export const INTERCOM_SENDER_PENDING_MAX = 24;
/** Identical text to the same pair inside this window is refused (and the reverse direction is a ping-pong refusal). */
export const INTERCOM_DEDUPE_WINDOW_MS = 60_000;
/** How many due rows one sweep pass tries. */
export const INTERCOM_PER_PASS = 10;

/** A stored peer outbox row's state. */
export const IntercomMessageState = oneOf("pending", "sent", "dead", "refused");
export type IntercomMessageState = Static<typeof IntercomMessageState>;

/** What a sender sees for one recipient: an admission state, never read/delivered/answered. */
export const IntercomReceiptState = oneOf("queued", "admitted", "refused", "failed");
export type IntercomReceiptState = Static<typeof IntercomReceiptState>;

/** One durable peer outbox row, stored server-private (keyed by session), never in project state. */
export const IntercomMessage = obj({
	id: str({ min: 1, max: INTERCOM_ID_MAX }),
	batch: str({ min: 1, max: INTERCOM_BATCH_MAX }),
	project: str({ min: 1, max: 200 }),
	sender: ConversationKey,
	senderName: str({ max: INTERCOM_NAME_MAX }),
	target: opt(ConversationKey),
	targetName: str({ max: INTERCOM_NAME_MAX }),
	text: opt(str({ max: INTERCOM_TEXT_MAX })),
	textHash: str({ min: 1, max: 32 }),
	state: IntercomMessageState,
	attempts: int({ min: 0, max: 1_000 }),
	lastError: opt(str({ max: INTERCOM_ERROR_MAX })),
	dueAt: int<EpochMs>({ min: 0 }),
	createdAt: int<EpochMs>({ min: 0 }),
	updatedAt: int<EpochMs>({ min: 0 }),
	sentAt: opt(int<EpochMs>({ min: 0 })),
	replyTo: opt(str({ min: 1, max: INTERCOM_ID_MAX })),
	depth: int({ min: 0, max: INTERCOM_CHAIN_MAX }),
	author: InputAuthor,
});
export type IntercomMessage = Static<typeof IntercomMessage>;

/** One session's stored peer outbox. */
export const IntercomDoc = obj({ messages: arr(IntercomMessage, { max: INTERCOM_ROWS_MAX }) });
export type IntercomDoc = Static<typeof IntercomDoc>;

/** One target as the server resolved it (or why it was refused before storage). */
export const IntercomTarget = obj({
	to: str({ min: 1, max: INTERCOM_NAME_MAX }),
	target: union([ConversationKey, nul()]),
	refusal: union([str({ max: INTERCOM_REASON_MAX }), nul()]),
});
export type IntercomTarget = Static<typeof IntercomTarget>;

/** What one enqueue transaction receives. */
export const IntercomBatchRequest = obj({
	session: SessionId,
	project: str({ min: 1, max: 200 }),
	batch: str({ min: 1, max: INTERCOM_BATCH_MAX }),
	sender: ConversationKey,
	senderName: str({ max: INTERCOM_NAME_MAX }),
	author: InputAuthor,
	text: str({ min: 1, max: INTERCOM_TEXT_MAX }),
	replyTo: opt(str({ min: 1, max: INTERCOM_ID_MAX })),
	targets: arr(IntercomTarget, { min: 1, max: 32 }),
});
export type IntercomBatchRequest = Static<typeof IntercomBatchRequest>;

/** One recipient's receipt, as the send tool and status answer it. */
export const IntercomReceipt = obj({
	to: str({ min: 1, max: INTERCOM_NAME_MAX }),
	conversation: union([ConversationKey, nul()]),
	id: union([str({ min: 1, max: INTERCOM_ID_MAX }), nul()]),
	requestId: union([str({ min: 1, max: 300 }), nul()]),
	state: IntercomReceiptState,
	reason: union([str({ max: INTERCOM_REASON_MAX }), nul()]),
});
export type IntercomReceipt = Static<typeof IntercomReceipt>;

/** The send tool's structured answer: per-recipient receipts only (no automatic reply or read receipt). */
export const IntercomSendOutputSchema = obj({
	batch: str({ min: 1, max: INTERCOM_BATCH_MAX }),
	sender: ConversationKey,
	results: arr(IntercomReceipt, { max: 32 }),
});

/** Arguments of the server's `intercom` remote `send` method. */
export const IntercomSendArgs = obj({
	project: str({ min: 1, max: 200 }),
	sender: ConversationKey,
	op: str({ min: 1, max: INTERCOM_OP_MAX }),
	to: arr(str({ min: 1, max: INTERCOM_NAME_MAX }), { min: 1, max: 32 }),
	text: str({ min: 1, max: INTERCOM_TEXT_INPUT_MAX }),
	inReplyTo: opt(str({ min: 1, max: INTERCOM_ID_MAX })),
});
export type IntercomSendArgs = Static<typeof IntercomSendArgs>;

/** Answer of the remote `send` method: the batch, the sender's derived author and one admission receipt per target. */
export const IntercomSendResult = obj({
	batch: str({ min: 1, max: INTERCOM_BATCH_MAX }),
	sender: ConversationKey,
	senderName: str({ max: INTERCOM_NAME_MAX }),
	author: InputAuthor,
	results: arr(IntercomReceipt, { max: 32 }),
});
export type IntercomSendResult = Static<typeof IntercomSendResult>;

export const IntercomAckArgs = obj({
	sender: ConversationKey,
	id: str({ min: 1, max: INTERCOM_ID_MAX }),
});
export type IntercomAckArgs = Static<typeof IntercomAckArgs>;

export const IntercomFailArgs = obj({
	sender: ConversationKey,
	id: str({ min: 1, max: INTERCOM_ID_MAX }),
	error: str({ min: 1, max: 1_000 }),
	permanent: opt(bool()),
});
export type IntercomFailArgs = Static<typeof IntercomFailArgs>;

export const IntercomStatusArgs = obj({
	sender: ConversationKey,
	batch: opt(str({ min: 1, max: INTERCOM_BATCH_MAX })),
	requestId: opt(str({ min: 1, max: 300 })),
});
export type IntercomStatusArgs = Static<typeof IntercomStatusArgs>;

/** One status line of a sender's own peer message. No body is returned. */
export const IntercomStatusEntry = obj({
	batch: str({ min: 1, max: INTERCOM_BATCH_MAX }),
	to: str({ min: 1, max: INTERCOM_NAME_MAX }),
	conversation: union([ConversationKey, nul()]),
	id: union([str({ min: 1, max: INTERCOM_ID_MAX }), nul()]),
	requestId: union([str({ min: 1, max: 300 }), nul()]),
	state: IntercomReceiptState,
	reason: union([str({ max: INTERCOM_REASON_MAX }), nul()]),
	at: int<EpochMs>({ min: 0 }),
	updatedAt: int<EpochMs>({ min: 0 }),
	sentAt: union([int<EpochMs>({ min: 0 }), nul()]),
});
export type IntercomStatusEntry = Static<typeof IntercomStatusEntry>;

export const IntercomStatusResult = obj({
	batch: union([str({ min: 1, max: INTERCOM_BATCH_MAX }), nul()]),
	results: arr(IntercomStatusEntry, { max: 50 }),
});
export type IntercomStatusResult = Static<typeof IntercomStatusResult>;

/** Names that mean broadcast or a wildcard; refused plainly, never resolved as threads. */
const WILDCARD_NAMES = new Set([
	"all",
	"all-workers",
	"all-threads",
	"all-open-workers",
	"any",
	"anyone",
	"everyone",
	"everybody",
	"broadcast",
	"@all",
]);

/** Whether `name` is a broadcast or wildcard target (refused; no broadcast primitive exists). */
export function isWildcardRecipient(name: string): boolean {
	const lower = name.trim().toLowerCase();
	return WILDCARD_NAMES.has(lower) || /[*?[\]{}]/.test(name);
}

/** Strips control characters except newlines and tabs, redacts obvious credential material and trims. */
export function sanitizeIntercomText(
	raw: string,
	max: number,
	options: { readonly singleLine?: boolean; readonly truncate?: boolean } = {},
): string {
	let text = raw.replace(/\r\n?/g, "\n");
	let kept = "";
	for (const character of text) {
		const code = character.codePointAt(0) ?? 0;
		if (code === 9 || code === 10 || (code >= 32 && code !== 127)) kept += character;
	}
	text = kept;
	text = text.replace(
		/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/gi,
		"[redacted private key]",
	);
	text = text.replace(/\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{8,}\b/g, "[redacted]");
	text = text.replace(/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, "[redacted]");
	text = text.replace(/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, "[redacted]");
	text = text.replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, "[redacted]");
	text = text.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}\b/gi, "Bearer [redacted]");
	text = text.replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[redacted]");
	text = text.replace(
		/\b(password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|authorization)\s*([:=])\s*("[^"\n]*"|'[^'\n]*'|[^\s,;]+)/gi,
		"$1$2[redacted]",
	);
	if (options.singleLine === true) text = text.replace(/\s+/g, " ").trim();
	else
		text = text
			.replace(/[ \t]+\n/g, "\n")
			.replace(/\n{3,}/g, "\n\n")
			.trim();
	const chars = Array.from(text);
	if (chars.length <= max) return text;
	if (options.truncate !== true) return text;
	return `${chars
		.slice(0, Math.max(0, max - 1))
		.join("")
		.trimEnd()}…`;
}

/** Sanitizes a message body; refuses nothing itself (the length check is separate and plain). */
export function sanitizeIntercomMessage(raw: string): string {
	return sanitizeIntercomText(raw, INTERCOM_TEXT_MAX, {});
}

/** Sanitizes a one-line shareable summary (a thread note) to the fixed bound. */
export function sanitizeIntercomSummary(raw: string): string {
	return sanitizeIntercomText(raw, INTERCOM_SUMMARY_MAX, { singleLine: true, truncate: true });
}

/** Sanitizes an internal reason/error line to the stored bound. */
export function sanitizeIntercomReason(raw: string): string {
	return sanitizeIntercomText(raw, INTERCOM_REASON_MAX, { singleLine: true, truncate: true });
}

/** `op` made safe as a stable operation key (never arbitrary control characters). */
export function sanitizeIntercomOp(raw: string): string {
	const clean = raw.trim().replace(/[^A-Za-z0-9._:-]/g, "_");
	return clean.slice(0, INTERCOM_OP_MAX);
}

/** A deterministic short content hash for duplicate/loop checks (not a secret). */
export function intercomTextHash(text: string): string {
	const normal = text.trim().replace(/\s+/g, " ").toLowerCase();
	let h1 = 0x811c9dc5;
	let h2 = 0x1b873593;
	for (let at = 0; at < normal.length; at++) {
		const code = normal.charCodeAt(at);
		h1 = Math.imul(h1 ^ code, 0x01000193);
		h2 = Math.imul(h2 + code, 0x85ebca6b) ^ (h2 >>> 13);
	}
	return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

/** The stable batch id of a sender's operation key. */
export function intercomBatchId(sender: ConversationKey, op: string): string {
	return `intercom:${sender}:${op}`.slice(0, INTERCOM_BATCH_MAX);
}

/** The stable row id of one target in a batch (target key, or a positional fallback for an unresolved name). */
export function intercomRowId(batch: string, target: string): string {
	return `${batch}:${target}`.slice(0, INTERCOM_ID_MAX);
}

/** The receipt state a stored row maps to (never read/delivered/answered). */
export function intercomReceiptState(state: IntercomMessageState): IntercomReceiptState {
	switch (state) {
		case "pending":
			return "queued";
		case "sent":
			return "admitted";
		case "dead":
			return "failed";
		case "refused":
			return "refused";
	}
}

/** The receipt of one stored row. */
export function intercomReceiptOf(row: IntercomMessage): IntercomReceipt {
	return {
		to: row.targetName,
		conversation: row.target ?? null,
		id: row.id,
		requestId: outboxWireRequestId(row.id),
		state: intercomReceiptState(row.state),
		reason: row.lastError === undefined ? null : sanitizeIntercomReason(row.lastError),
	};
}

/** The status line of one stored row (no body). */
export function intercomStatusEntryOf(row: IntercomMessage): IntercomStatusEntry {
	return {
		batch: row.batch,
		to: row.targetName,
		conversation: row.target ?? null,
		id: row.id,
		requestId: outboxWireRequestId(row.id),
		state: intercomReceiptState(row.state),
		reason: row.lastError === undefined ? null : sanitizeIntercomReason(row.lastError),
		at: row.createdAt,
		updatedAt: row.updatedAt,
		sentAt: row.sentAt ?? null,
	};
}

/** Drops old settled rows and keeps pending rows plus the newest settled ones, preserving order. */
export function trimIntercomMessages(messages: readonly IntercomMessage[], now: number): IntercomMessage[] {
	const pending = messages.filter((row) => row.state === "pending");
	const settled = messages
		.filter((row) => row.state !== "pending")
		.filter((row) => now - row.updatedAt < INTERCOM_RETENTION_MS)
		.sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt)
		.slice(0, INTERCOM_SETTLED_KEPT);
	const keep = new Set([...pending, ...settled].map((row) => row.id));
	return messages.filter((row) => keep.has(row.id)).slice(-INTERCOM_ROWS_MAX);
}

/** The retry delay for attempt `attempts` (1-based) with full jitter under an exponential ceiling. */
export function intercomDelayMs(
	attempts: number,
	random: () => number = Math.random,
	baseMs = INTERCOM_BACKOFF_BASE_MS,
	capMs = INTERCOM_BACKOFF_CAP_MS,
): number {
	const ceiling = Math.min(capMs, baseMs * 2 ** Math.max(0, attempts - 1));
	return Math.floor(random() * ceiling);
}

/** Limits overridable by tests (all default to the constants above). */
export type IntercomLimits = {
	readonly windowMs?: number;
	readonly senderWindowMax?: number;
	readonly sessionWindowMax?: number;
	readonly recipientPendingMax?: number;
	readonly senderPendingMax?: number;
	readonly pendingMax?: number;
	readonly dedupeWindowMs?: number;
	readonly chainMax?: number;
};

export type IntercomEnqueueOutcome =
	| {
			readonly ok: true;
			readonly messages: IntercomMessage[];
			readonly results: IntercomReceipt[];
			readonly changed: boolean;
	  }
	| { readonly ok: false; readonly error: string };

/**
 * The durable enqueue transaction: an existing batch is returned as it is (a replay never expands or redirects the
 * audience); otherwise validates reply chains, sanitizes the body, applies rate/pending/dedupe/anti-loop controls and
 * stores one row per target before any delivery is attempted. Refused targets are kept as rows so status shows them.
 */
export function enqueueIntercomBatch(
	messages: readonly IntercomMessage[],
	request: Omit<IntercomBatchRequest, "session">,
	now: number,
	limits: IntercomLimits = {},
): IntercomEnqueueOutcome {
	const chainMax = limits.chainMax ?? INTERCOM_CHAIN_MAX;
	const windowMs = limits.windowMs ?? INTERCOM_WINDOW_MS;
	const senderWindowMax = limits.senderWindowMax ?? INTERCOM_SENDER_WINDOW_MAX;
	const sessionWindowMax = limits.sessionWindowMax ?? INTERCOM_SESSION_WINDOW_MAX;
	const recipientPendingMax = limits.recipientPendingMax ?? INTERCOM_RECIPIENT_PENDING_MAX;
	const senderPendingMax = limits.senderPendingMax ?? INTERCOM_SENDER_PENDING_MAX;
	const pendingMax = limits.pendingMax ?? INTERCOM_PENDING_MAX;
	const dedupeWindowMs = limits.dedupeWindowMs ?? INTERCOM_DEDUPE_WINDOW_MS;

	const existing = messages.filter((row) => row.batch === request.batch);
	if (existing.length > 0) {
		const results = request.targets.map((target): IntercomReceipt => {
			const found =
				existing.find((row) => row.targetName === target.to) ??
				(target.target === null ? undefined : existing.find((row) => row.target === target.target));
			if (found !== undefined) return intercomReceiptOf(found);
			return {
				to: target.to,
				conversation: target.target,
				id: null,
				requestId: null,
				state: "refused",
				reason: "this request id was already used for a different message",
			};
		});
		return { ok: true, messages: [...messages], results, changed: false };
	}

	const text = sanitizeIntercomMessage(request.text);
	if (text === "") return { ok: false, error: "projects: the message is empty" };
	if (Array.from(text).length > INTERCOM_TEXT_MAX)
		return {
			ok: false,
			error: `projects: the message is too long (max ${INTERCOM_TEXT_MAX} characters)`,
		};
	const textHash = intercomTextHash(text);

	let depth = 0;
	if (request.replyTo !== undefined) {
		if (request.targets.length !== 1)
			return { ok: false, error: "projects: inReplyTo names one sender's message: send one reply at a time" };
		const parent = messages.find((row) => row.id === request.replyTo);
		if (parent === undefined)
			return { ok: false, error: "projects: inReplyTo does not name an intercom message in this session" };
		if (parent.state === "refused")
			return { ok: false, error: "projects: inReplyTo names a message that was refused" };
		const target = request.targets[0];
		if (target === undefined || target.target === null || target.refusal !== null)
			return { ok: false, error: "projects: inReplyTo needs a resolved thread recipient" };
		if (parent.sender !== target.target || parent.target !== request.sender)
			return { ok: false, error: "projects: inReplyTo must name a message that recipient sent to you" };
		depth = parent.depth + 1;
		if (depth > chainMax)
			return { ok: false, error: `projects: the reply chain is too long (max ${chainMax} replies)` };
	}

	const prior = messages.filter((row) => row.state !== "refused");
	const windowStart = now - windowMs;
	let senderDeliveries = prior.filter((row) => row.sender === request.sender && row.createdAt >= windowStart).length;
	let sessionDeliveries = prior.filter((row) => row.createdAt >= windowStart).length;
	let senderPending = messages.filter((row) => row.state === "pending" && row.sender === request.sender).length;
	let pendingTotal = messages.filter((row) => row.state === "pending").length;

	const next: IntercomMessage[] = [...messages];
	const results: IntercomReceipt[] = [];
	const targetPending = new Map<string, number>();
	for (const row of messages) {
		if (row.state === "pending" && row.target !== undefined)
			targetPending.set(row.target, (targetPending.get(row.target) ?? 0) + 1);
	}

	const refusedReason = (target: IntercomTarget, reason: string, index: number): IntercomReceipt => {
		const clean = sanitizeIntercomReason(reason);
		const id = intercomRowId(request.batch, target.target ?? `x${index}`);
		const row: IntercomMessage = {
			id,
			batch: request.batch,
			project: request.project,
			sender: request.sender,
			senderName: request.senderName,
			...(target.target === null ? {} : { target: target.target }),
			targetName: target.to,
			textHash,
			state: "refused",
			attempts: 0,
			lastError: clean,
			dueAt: now as EpochMs,
			createdAt: now as EpochMs,
			updatedAt: now as EpochMs,
			depth: 0,
			author: request.author,
		};
		next.push(row);
		const receipt = intercomReceiptOf(row);
		results.push(receipt);
		return receipt;
	};

	for (const [index, target] of request.targets.entries()) {
		if (target.refusal !== null) {
			refusedReason(target, target.refusal, index);
			continue;
		}
		const targetKey = target.target;
		if (targetKey === null) {
			refusedReason(target, `no open thread named "${target.to}" in this session`, index);
			continue;
		}
		if (targetKey === request.sender) {
			refusedReason(target, "cannot message yourself", index);
			continue;
		}
		if (senderPending >= senderPendingMax) {
			refusedReason(target, `too many pending messages from this sender (max ${senderPendingMax})`, index);
			continue;
		}
		if ((targetPending.get(targetKey) ?? 0) >= recipientPendingMax) {
			refusedReason(target, `recipient has too many pending messages (max ${recipientPendingMax})`, index);
			continue;
		}
		if (pendingTotal >= pendingMax) {
			refusedReason(target, `the intercom queue is full (max ${pendingMax} pending)`, index);
			continue;
		}
		if (senderDeliveries >= senderWindowMax) {
			refusedReason(target, `sender rate limit reached (max ${senderWindowMax} messages per minute)`, index);
			continue;
		}
		if (sessionDeliveries >= sessionWindowMax) {
			refusedReason(target, `session rate limit reached (max ${sessionWindowMax} messages per minute)`, index);
			continue;
		}
		const dedupeStart = now - dedupeWindowMs;
		const same = prior.find(
			(row) =>
				row.sender === request.sender &&
				row.target === targetKey &&
				row.textHash === textHash &&
				row.createdAt >= dedupeStart,
		);
		if (same !== undefined) {
			refusedReason(target, "identical message sent to this thread recently", index);
			continue;
		}
		const reverse = prior.find(
			(row) =>
				row.sender === targetKey &&
				row.target === request.sender &&
				row.textHash === textHash &&
				row.createdAt >= dedupeStart,
		);
		if (reverse !== undefined) {
			refusedReason(target, "possible ping-pong loop: the recipient recently sent the same text", index);
			continue;
		}
		const id = intercomRowId(request.batch, targetKey);
		const row: IntercomMessage = {
			id,
			batch: request.batch,
			project: request.project,
			sender: request.sender,
			senderName: request.senderName,
			target: targetKey,
			targetName: target.to,
			text,
			textHash,
			state: "pending",
			attempts: 0,
			dueAt: now as EpochMs,
			createdAt: now as EpochMs,
			updatedAt: now as EpochMs,
			...(request.replyTo === undefined ? {} : { replyTo: request.replyTo }),
			depth,
			author: request.author,
		};
		next.push(row);
		results.push(intercomReceiptOf(row));
		senderDeliveries++;
		sessionDeliveries++;
		senderPending++;
		pendingTotal++;
		targetPending.set(targetKey, (targetPending.get(targetKey) ?? 0) + 1);
	}

	return { ok: true, messages: trimIntercomMessages(next, now), results, changed: true };
}

/** Marks a pending row sent (admitted by Pi) and drops its body; already settled rows do not change. */
export function ackIntercomMessage(
	messages: readonly IntercomMessage[],
	id: string,
	now: number,
): { readonly messages: IntercomMessage[]; readonly changed: boolean } {
	const at = messages.findIndex((row) => row.id === id);
	if (at === -1) return { messages: [...messages], changed: false };
	const row = messages[at]!;
	if (row.state !== "pending") return { messages: [...messages], changed: false };
	const { text: _text, lastError: _lastError, ...rest } = row;
	const sent: IntercomMessage = {
		...rest,
		state: "sent",
		sentAt: now as EpochMs,
		updatedAt: now as EpochMs,
	};
	return { messages: trimIntercomMessages(messages.with(at, sent), now), changed: true };
}

/** Records a failed delivery attempt: retry with backoff or dead-letter; the body is dropped on death. */
export function failIntercomMessage(
	messages: readonly IntercomMessage[],
	id: string,
	failure: {
		readonly now: number;
		readonly error: string;
		readonly permanent: boolean;
		readonly random?: () => number;
		readonly backoffBaseMs?: number;
		readonly backoffCapMs?: number;
	},
): {
	readonly messages: IntercomMessage[];
	readonly changed: boolean;
	readonly state: IntercomMessageState | "missing";
} {
	const at = messages.findIndex((row) => row.id === id);
	if (at === -1) return { messages: [...messages], changed: false, state: "missing" };
	const row = messages[at]!;
	if (row.state !== "pending") return { messages: [...messages], changed: false, state: row.state };
	const attempts = row.attempts + 1;
	const dead = failure.permanent || attempts >= INTERCOM_ATTEMPTS_MAX;
	const lastError = sanitizeIntercomReason(failure.error);
	const { text: _text, ...rest } = row;
	const nextRow: IntercomMessage = dead
		? {
				...rest,
				attempts,
				lastError,
				state: "dead",
				updatedAt: failure.now as EpochMs,
			}
		: {
				...row,
				attempts,
				lastError,
				state: "pending",
				dueAt: (failure.now +
					intercomDelayMs(
						attempts,
						failure.random,
						failure.backoffBaseMs ?? INTERCOM_BACKOFF_BASE_MS,
						failure.backoffCapMs ?? INTERCOM_BACKOFF_CAP_MS,
					)) as EpochMs,
				updatedAt: failure.now as EpochMs,
			};
	return {
		messages: trimIntercomMessages(messages.with(at, nextRow), failure.now),
		changed: true,
		state: dead ? "dead" : "pending",
	};
}

/** Pending rows of `project` due at `now`, oldest first, at most `limit`. */
export function dueIntercomMessages(
	messages: readonly IntercomMessage[],
	options: { readonly now: number; readonly project: string; readonly limit?: number },
): IntercomMessage[] {
	return messages
		.filter(
			(row) =>
				row.state === "pending" &&
				row.project === options.project &&
				row.dueAt <= options.now &&
				row.text !== undefined,
		)
		.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
		.slice(0, options.limit ?? INTERCOM_PER_PASS);
}

/** A sender's status view: its own rows only, no bodies. */
export function intercomStatusOf(
	messages: readonly IntercomMessage[],
	options: { readonly sender: ConversationKey; readonly batch?: string; readonly requestId?: string },
): IntercomStatusEntry[] {
	const wanted = options.requestId;
	return messages
		.filter((row) => row.sender === options.sender)
		.filter((row) => (options.batch === undefined ? true : row.batch === options.batch))
		.filter((row) => (wanted === undefined ? true : outboxWireRequestId(row.id) === wanted || row.id === wanted))
		.sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt)
		.slice(0, 50)
		.map(intercomStatusEntryOf);
}

/** A safe, shareable view of one thread for the worker roster. */
export const IntercomRosterEntrySchema = obj({
	conversation: ConversationKey,
	name: str({ max: INTERCOM_NAME_MAX }),
	role: union([str({ max: 60 }), nul()]),
	roleKnown: bool(),
	model: union([ModelChoice, nul()]),
	modelSource: oneOf("role", "thread", "inherited", "unknown"),
	assignment: obj({
		summary: union([str({ max: INTERCOM_SUMMARY_MAX }), nul()]),
		source: oneOf("thread-note", "unknown"),
		at: union([int({ min: 0 }), nul()]),
	}),
	run: oneOf("working", "idle", "failed", "stopped", "unknown"),
	status: union([oneOf("ready", "waiting"), nul()]),
	reviewReady: union([bool(), nul()]),
	needsPerson: union([bool(), nul()]),
	worktree: union([obj({ branch: str({ max: 200 }), base: str({ max: 200 }) }), nul()]),
	worktreeKnown: bool(),
	lastActivityAt: union([int({ min: 0 }), nul()]),
	messageable: bool(),
	messageableReason: str({ max: INTERCOM_REASON_MAX }),
	observedAt: int({ min: 0 }),
});

export type IntercomRosterEntry = Static<typeof IntercomRosterEntrySchema>;

export const IntercomRosterOutputSchema = obj({
	observedAt: int({ min: 0 }),
	caller: ConversationKey,
	main: ConversationKey,
	count: int({ min: 0 }),
	threads: arr(IntercomRosterEntrySchema, { max: 100 }),
});

export type IntercomRosterOutput = Static<typeof IntercomRosterOutputSchema>;

/** The sources the roster and target policy read (worker and server build the same shape). */
export type IntercomRosterSource = {
	readonly main: ConversationKey;
	readonly caller: ConversationKey;
	readonly open: readonly SubagentRow[];
	readonly archived: readonly SubagentRow[];
	readonly conversations: readonly ConversationInfo[];
	readonly roles?: ReadonlyMap<ConversationKey, string>;
	readonly conversationSettings?: ReadonlyMap<ConversationKey, { readonly model?: ModelChoice | null }>;
	readonly known: boolean;
	readonly notes: Notes;
	readonly outputs: Outputs;
	readonly pulls: Pulls;
	readonly worktrees: readonly Worktree[];
	readonly asked: ReadonlyMap<ConversationKey, { readonly request?: string }>;
	readonly admissions: Admissions;
	readonly maxExecuting: number;
	readonly now: number;
};

/** Whether a thread rests ready for review: idle and its own status ready (or none with an open pull). */
function reviewReadyOf(row: SubagentRow, output: Outputs[string] | undefined, pulls: Pulls): boolean {
	if (row.run.kind !== "idle") return false;
	if (output?.status !== undefined) return output.status === "ready";
	return (output?.pulls ?? []).some((url) => pulls[url]?.is.state === "open");
}

function runOf(row: SubagentRow): IntercomRosterEntry["run"] {
	switch (row.run.kind) {
		case "busy":
			return "working";
		case "idle":
			return "idle";
		case "failed":
			return "failed";
		case "stopped":
			return "stopped";
		default:
			return "unknown";
	}
}

function busyKeys(source: IntercomRosterSource): string[] {
	const busy = new Set<string>();
	for (const row of source.conversations) {
		if (row.conversation !== source.main && row.run.kind === "busy") busy.add(row.conversation as string);
	}
	for (const row of source.open) {
		if (row.run.kind === "busy") busy.add(row.conversation as string);
	}
	return [...busy];
}

function wakeSlots(source: IntercomRosterSource): number {
	if (source.maxExecuting <= 0) return Number.POSITIVE_INFINITY;
	const clean: Admissions = source.admissions ?? EMPTY_ADMISSIONS;
	const inventory = {
		open: source.open.length,
		openNames: source.open.map((row) => row.name),
		busy: busyKeys(source),
		openConversations: source.open.map((row) => row.conversation as string),
	};
	return Math.max(0, source.maxExecuting - executingNow(clean, inventory));
}

type Eligibility = { readonly messageable: boolean; readonly reason: string; readonly wakes: boolean };

function eligibility(
	source: IntercomRosterSource,
	entry: Pick<IntercomRosterEntry, "run" | "reviewReady" | "needsPerson">,
	remainingSlots: number,
): Eligibility {
	if (entry.run === "failed")
		return {
			messageable: false,
			reason: "failed; the orchestrator decides whether to restart or message it",
			wakes: false,
		};
	if (entry.run === "stopped")
		return {
			messageable: false,
			reason: "stopped; the orchestrator decides whether to restart it",
			wakes: false,
		};
	if (entry.reviewReady === true)
		return { messageable: false, reason: "ready for review; a follow-up would wake it", wakes: false };
	if (entry.needsPerson === true)
		return { messageable: false, reason: "waiting on a person; a follow-up would wake it", wakes: false };
	const working = entry.run === "working";
	if (!working) {
		if (remainingSlots <= 0)
			return {
				messageable: false,
				reason: `executing limit (${source.maxExecuting}) reached; waking another thread is blocked`,
				wakes: true,
			};
		return {
			messageable: true,
			reason:
				entry.run === "idle"
					? "open and idle; a follow-up starts a new run (admitted, not read)"
					: "open; a follow-up starts a new run (admitted, not read)",
			wakes: true,
		};
	}
	return {
		messageable: true,
		reason: "working; a follow-up queues behind its current run without steering it",
		wakes: false,
	};
}

function entryOf(source: IntercomRosterSource, row: SubagentRow, remainingSlots: number): IntercomRosterEntry {
	const conversation = row.conversation as ConversationKey;
	const note = source.notes[conversation];
	const output = source.outputs[conversation];
	const role = source.roles?.get(conversation) ?? null;
	const roleKnown = source.roles !== undefined;
	const ownModel = source.conversationSettings?.get(conversation)?.model;
	let modelSource: IntercomRosterEntry["modelSource"] = "unknown";
	if (role !== null) modelSource = "role";
	else if (ownModel !== undefined && ownModel !== null) modelSource = "thread";
	else if (row.model !== null) modelSource = "inherited";
	const run = runOf(row);
	const status = output?.status ?? null;
	const reviewReady = source.known ? reviewReadyOf(row, output, source.pulls) : null;
	const needsPerson = source.known ? source.asked.has(conversation) : null;
	const rawWorktree = source.known
		? [...source.worktrees]
				.filter((one) => one.owner === conversation && one.state !== "released")
				.sort((a, b) => (b.boundAt ?? b.at) - (a.boundAt ?? a.at))[0]
		: undefined;
	const worktree =
		rawWorktree === undefined
			? null
			: {
					branch: sanitizeIntercomText(rawWorktree.branch, 200, { singleLine: true, truncate: true }),
					base: sanitizeIntercomText(rawWorktree.base, 200, { singleLine: true, truncate: true }),
				};
	const base: Pick<IntercomRosterEntry, "run" | "reviewReady" | "needsPerson"> = {
		run,
		reviewReady,
		needsPerson,
	};
	const elig = eligibility(source, base, remainingSlots);
	return {
		conversation,
		name: sanitizeIntercomText(row.name, INTERCOM_NAME_MAX, { singleLine: true, truncate: true }),
		role: role === null ? null : sanitizeIntercomText(role, 60, { singleLine: true, truncate: true }),
		roleKnown,
		model: row.model,
		modelSource,
		assignment:
			note === undefined
				? { summary: null, source: "unknown", at: null }
				: {
						summary: sanitizeIntercomSummary(note.line),
						source: "thread-note",
						at: note.at,
					},
		run,
		status,
		reviewReady,
		needsPerson,
		worktree,
		worktreeKnown: source.known,
		lastActivityAt: row.lastActivityAt > 0 ? row.lastActivityAt : null,
		messageable: elig.messageable,
		messageableReason: sanitizeIntercomReason(elig.reason),
		observedAt: source.now,
	};
}

/** The roster: open sibling threads (never self, main or archived), with safe shareable metadata only. */
export function intercomRoster(source: IntercomRosterSource): IntercomRosterEntry[] {
	const slots = wakeSlots(source);
	return source.open
		.filter((row) => row.conversation !== source.main && row.conversation !== source.caller)
		.map((row) => entryOf(source, row, slots))
		.sort((a, b) => a.name.localeCompare(b.name));
}

export type IntercomTargetPlan =
	| {
			readonly to: string;
			readonly ok: true;
			readonly target: ConversationKey;
			readonly wakes: boolean;
	  }
	| {
			readonly to: string;
			readonly ok: false;
			readonly target: ConversationKey | null;
			readonly reason: string;
	  };

/**
 * Resolves explicit recipient names against the same-session open threads and applies the wake policy: not self,
 * not main, not archived, not review-ready/needs-person/failed/stopped while idle, and never over the project's
 * executing cap when an idle wake would start a new run. Duplicate names are removed (first kept).
 */
export function planIntercomTargets(source: IntercomRosterSource, names: readonly string[]): IntercomTargetPlan[] {
	const openByName = new Map(source.open.map((row) => [row.name, row]));
	const archivedNames = new Set(source.archived.map((row) => row.name));
	const seen = new Set<string>();
	const plans: IntercomTargetPlan[] = [];
	let remainingSlots = wakeSlots(source);
	for (const raw of names) {
		const to = raw.trim();
		if (to === "" || seen.has(to)) continue;
		seen.add(to);
		if (isWildcardRecipient(to)) {
			plans.push({ to, ok: false, target: null, reason: "broadcast and wildcard recipients are not supported" });
			continue;
		}
		if (to === "main") {
			plans.push({
				to,
				ok: false,
				target: null,
				reason:
					source.caller === source.main
						? "main is yourself, not a thread"
						: "main is the orchestrator, not a thread: use report to the orchestrator or native send",
			});
			continue;
		}
		const row = openByName.get(to);
		if (row === undefined) {
			if (archivedNames.has(to)) {
				plans.push({
					to,
					ok: false,
					target: null,
					reason: "thread is archived; only the orchestrator can restore it",
				});
			} else {
				plans.push({ to, ok: false, target: null, reason: `no open thread named "${to}" in this session` });
			}
			continue;
		}
		const conversation = row.conversation as ConversationKey;
		if (conversation === source.caller) {
			plans.push({ to, ok: false, target: conversation, reason: "cannot message yourself" });
			continue;
		}
		const output = source.outputs[conversation];
		const reviewReady = source.known ? reviewReadyOf(row, output, source.pulls) : null;
		const needsPerson = source.known ? source.asked.has(conversation) : null;
		const run = runOf(row);
		const elig = eligibility(source, { run, reviewReady, needsPerson }, remainingSlots);
		if (!elig.messageable) {
			plans.push({ to, ok: false, target: conversation, reason: elig.reason });
			continue;
		}
		if (elig.wakes && Number.isFinite(remainingSlots)) remainingSlots = Math.max(0, remainingSlots - 1);
		plans.push({ to, ok: true, target: conversation, wakes: elig.wakes });
	}
	return plans;
}
