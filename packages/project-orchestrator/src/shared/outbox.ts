// The durable notice outbox as data and pure state machine: one pending notice/report intent is stored before any
// send, retried with the same stable request id (so Pi's submission admission takes a retry once), and marked sent
// only after the send succeeded. A permanent failure (or the attempt cap) dead-letters it; bounded retention keeps
// pending rows and the newest settled ones. Pure: the server's methods, the worker's report tool and the tests share
// it.

import { arr, type EpochMs, int, isChordError, obj, oneOf, opt, type Static, str } from "@earendil-works/pi-roam/v1";
import { ConversationKey, InputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { NoticeKind } from "./notices.ts";

/** The longest text an outbox row keeps: a report's head plus its details (the notice keeps a shorter clip). */
export const OUTBOX_TEXT_MAX = 4_400;

/** The most pending reports a project keeps: enqueueing past it is refused, never silently dropped. */
export const OUTBOX_PENDING_MAX = 50;

/** How many settled (sent or dead) rows a project keeps, the newest, and how long they are kept. */
export const OUTBOX_SETTLED_KEPT = 30;
export const OUTBOX_RETENTION_MS = 24 * 60 * 60 * 1_000;

/** How many attempts a transient failure gets before the row dead-letters. */
export const OUTBOX_ATTEMPTS_MAX = 5;

/** The retry backoff: full jitter under an exponential ceiling starting at 15 seconds, capped at 5 minutes. */
export const OUTBOX_BACKOFF_BASE_MS = 15_000;
export const OUTBOX_BACKOFF_CAP_MS = 5 * 60 * 1_000;

/** How many due rows one sweep pass tries at most, so one backlog cannot stall the other sweep work. */
export const OUTBOX_PER_PASS = 10;

/** The longest error text kept on a row. */
export const OUTBOX_ERROR_MAX = 300;

/** What an outbox row is: waiting to send, acknowledged after a successful send, or dead-lettered. */
export const OutboxState = oneOf("pending", "sent", "dead");
export type OutboxState = Static<typeof OutboxState>;

/**
 * One durable outbox row: the stable event id, its notice kind and target thread (when about one), the bounded text,
 * the author and busy policy to send it with, delivery state, attempts, last error, due time and timestamps.
 */
export const OutboxEntry = obj({
	id: str({ min: 1, max: 160 }),
	kind: NoticeKind,
	conversation: opt(ConversationKey),
	text: str({ min: 1, max: OUTBOX_TEXT_MAX }),
	author: InputAuthor,
	whenBusy: oneOf("steer", "followUp"),
	state: OutboxState,
	attempts: int({ min: 0, max: 1_000 }),
	lastError: opt(str({ max: OUTBOX_ERROR_MAX })),
	dueAt: int<EpochMs>({ min: 0 }),
	createdAt: int<EpochMs>({ min: 0 }),
	updatedAt: int<EpochMs>({ min: 0 }),
	sentAt: opt(int<EpochMs>({ min: 0 })),
});
export type OutboxEntry = Static<typeof OutboxEntry>;

/** A project's outbox: pending rows plus its newest settled rows, bounded. */
export const Outbox = arr(OutboxEntry, { max: OUTBOX_PENDING_MAX + OUTBOX_SETTLED_KEPT });
export type Outbox = Static<typeof Outbox>;

/** What enqueueing a row needs: the stable event id, its notice shape and how to send it. */
export type OutboxDraft = {
	readonly id: string;
	readonly kind: OutboxEntry["kind"];
	readonly conversation?: ConversationKey;
	readonly text: string;
	readonly author: InputAuthor;
	readonly whenBusy: OutboxEntry["whenBusy"];
};

/**
 * `outbox` with settled rows older than retention or past the settled cap dropped; pending rows are always kept.
 * Preserves the order of what remains.
 */
export function trimOutbox(outbox: readonly OutboxEntry[], now: number): Outbox {
	const settled = outbox
		.filter((entry) => entry.state !== "pending")
		.filter((entry) => now - (entry.sentAt ?? entry.updatedAt) < OUTBOX_RETENTION_MS)
		.sort((a, b) => (b.sentAt ?? b.updatedAt) - (a.sentAt ?? a.updatedAt))
		.slice(0, OUTBOX_SETTLED_KEPT);
	const keep = new Set(settled.map((entry) => entry.id));
	return outbox.filter((entry) => entry.state === "pending" || keep.has(entry.id));
}

/**
 * Stores a pending row for `draft.id` unless a row with that id exists already (a replay); a full pending queue
 * reports `full` instead of dropping either the new row or an older pending one.
 */
export function enqueueOutbox(
	outbox: readonly OutboxEntry[],
	draft: OutboxDraft,
	now: number,
): { readonly outbox: Outbox; readonly fresh: boolean; readonly full: boolean } {
	const trimmed = trimOutbox(outbox, now);
	if (trimmed.some((entry) => entry.id === draft.id)) return { outbox: trimmed, fresh: false, full: false };
	if (trimmed.filter((entry) => entry.state === "pending").length >= OUTBOX_PENDING_MAX)
		return { outbox: trimmed, fresh: false, full: true };
	const entry: OutboxEntry = {
		id: draft.id,
		kind: draft.kind,
		...(draft.conversation === undefined ? {} : { conversation: draft.conversation }),
		text: draft.text,
		author: draft.author,
		whenBusy: draft.whenBusy,
		state: "pending",
		attempts: 0,
		dueAt: now as EpochMs,
		createdAt: now as EpochMs,
		updatedAt: now as EpochMs,
	};
	return { outbox: [...trimmed, entry], fresh: true, full: false };
}

/** Pending rows whose due time has come, oldest first, at most `limit`. */
export function dueOutbox(outbox: readonly OutboxEntry[], now: number, limit = OUTBOX_PER_PASS): OutboxEntry[] {
	return outbox
		.filter((entry) => entry.state === "pending" && entry.dueAt <= now)
		.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
		.slice(0, limit);
}

/** Marks `id` sent after a successful send; already sent is a no-op and an unknown id is not found. */
export function succeedOutbox(
	outbox: readonly OutboxEntry[],
	id: string,
	now: number,
): { readonly outbox: Outbox; readonly found: boolean; readonly changed: boolean } {
	const at = outbox.findIndex((entry) => entry.id === id);
	if (at === -1) return { outbox: [...outbox], found: false, changed: false };
	const entry = outbox[at]!;
	if (entry.state === "sent") return { outbox: [...outbox], found: true, changed: false };
	const { lastError: _lastError, ...rest } = entry;
	const sent: OutboxEntry = { ...rest, state: "sent", sentAt: now as EpochMs, updatedAt: now as EpochMs };
	return { outbox: trimOutbox(outbox.with(at, sent), now), found: true, changed: true };
}

/** The backoff delay for attempt `attempts` (1-based) with full jitter under an exponential ceiling. */
export function outboxDelayMs(attempts: number, random: () => number = Math.random): number {
	const ceiling = Math.min(OUTBOX_BACKOFF_CAP_MS, OUTBOX_BACKOFF_BASE_MS * 2 ** Math.max(0, attempts - 1));
	return Math.floor(random() * ceiling);
}

/** `error` as one bounded line for the row. */
export function outboxErrorMessage(error: unknown): string {
	const text =
		typeof error === "string"
			? error
			: error instanceof Error
				? error.message
				: typeof error === "object" && error !== null && "message" in error && typeof error.message === "string"
					? error.message
					: String(error);
	return text.length <= OUTBOX_ERROR_MAX ? text : `${text.slice(0, OUTBOX_ERROR_MAX - 1)}…`;
}

// Older send paths throw plain errors for a missing target. A closed link or ended hold is not a missing target.
const MISSING_TARGET = /\b(?:session(?:'s)? work ended|(?:no|unknown) (?:conversation|session))\b/i;

/** Whether a send failure is permanent for this row (gone target, denied, or invalid) rather than transient. */
export function classifyOutboxError(error: unknown): "permanent" | "transient" {
	if (isChordError(error)) {
		return error.code === "gone" ||
			error.code === "forbidden" ||
			error.code === "invalid" ||
			error.code === "too_large"
			? "permanent"
			: "transient";
	}
	return MISSING_TARGET.test(outboxErrorMessage(error)) ? "permanent" : "transient";
}

/**
 * Records a failed send: attempts + 1, the bounded error, and either a dead row (permanent error or the attempt cap)
 * or a pending row due after exponential full-jitter backoff.
 */
export function failOutbox(
	outbox: readonly OutboxEntry[],
	id: string,
	failure: {
		readonly now: number;
		readonly error: string;
		readonly permanent: boolean;
		readonly random?: () => number;
	},
): { readonly outbox: Outbox; readonly found: boolean; readonly state: OutboxState | "missing" } {
	const at = outbox.findIndex((entry) => entry.id === id);
	if (at === -1) return { outbox: [...outbox], found: false, state: "missing" };
	const entry = outbox[at]!;
	if (entry.state !== "pending") return { outbox: [...outbox], found: true, state: entry.state };
	const attempts = entry.attempts + 1;
	const dead = failure.permanent || attempts >= OUTBOX_ATTEMPTS_MAX;
	const lastError = outboxErrorMessage(failure.error);
	const next: OutboxEntry = {
		...entry,
		attempts,
		lastError,
		state: dead ? "dead" : "pending",
		dueAt: dead ? entry.dueAt : ((failure.now + outboxDelayMs(attempts, failure.random)) as EpochMs),
		updatedAt: failure.now as EpochMs,
	};
	return {
		outbox: trimOutbox(outbox.with(at, next), failure.now),
		found: true,
		state: dead ? "dead" : "pending",
	};
}

/** How Pi's SessionControl scopes a request id by its author (mirrored so worker submits and server retries agree). */
export function outboxAuthorKey(author: InputAuthor): string {
	switch (author.kind) {
		case "person":
			return `person:${author.person}`;
		case "agent":
			return `agent:${author.session}`;
		case "subagent":
		case "conversation":
			return `conversation:${author.conversation}`;
		case "plugin":
			return `plugin:${author.plugin}`;
	}
}

/** The request id given to SessionControl for a row: Pi prefixes it with the author's key for Durable dedupe. */
export function outboxWireRequestId(id: string): string {
	return `projects:${id}`;
}

/**
 * The request id the server sweep's retry passes to `SessionControl.send` for row `id` (the server adds the author key
 * prefix). The worker's direct send uses `outboxSubmissionRequestId`, which must be the same effective id.
 */
export function outboxRetryRequestId(id: string): string {
	return outboxWireRequestId(id);
}

/**
 * The effective Durable request id a worker's direct conversation submit must use so that it dedupes with a later
 * server SessionControl retry of the same row (SessionControl builds `inputs:<authorKey>:<requestId>`).
 */
export function outboxSubmissionRequestId(author: InputAuthor, id: string): string {
	return `inputs:${outboxAuthorKey(author)}:${outboxWireRequestId(id)}`;
}
