// The verification gate before a thread is resolved, and who a verdict or a knowledge entry is by: the orchestrator or
// the thread that called the tool. Pure: the worker's tools and hooks and the tests share them.

import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import type { Outputs, Pulls, ReviewRecord, VerifiedWrite } from "../../contract.ts";
import { sha256Hex } from "../shared/sha256.ts";

/** A session's known settings, as far as identity needs them. */
export type KnownCallers = {
	readonly main: ConversationKey;
	readonly conversations: ReadonlyMap<ConversationKey, { readonly name?: string }>;
};

/** Who a call is by, as the project records it: `Orchestrator` for the main conversation, else the thread's name. */
export function byOf(now: KnownCallers, caller: ConversationKey): string {
	if (caller === now.main) return "Orchestrator";
	return now.conversations.get(caller)?.name ?? "thread";
}

/** The refusal of a thread verifying its own work. */
export const SELF_VERIFY =
	"projects: a thread cannot verify its own work: another thread or the orchestrator has to check its result and evidence.";

/** The longest fingerprint a verdict keeps: a hash of the result revision. */
export const FINGERPRINT_MAX = 200;

/** One output file in a result revision fingerprint. */
export type FingerprintFile = { readonly machine: string; readonly path: string };

/** What a passed verdict binds to: the target thread's current result revision. */
export type RevisionInput = {
	readonly conversation: ConversationKey;
	/** The terminal run: its kind, and its reason when failed or stopped. */
	readonly run: string;
	readonly lastActivityAt: number;
	readonly status?: "ready" | "waiting";
	readonly files: readonly FingerprintFile[];
	readonly pulls: readonly string[];
	readonly pullStates: Readonly<Record<string, { readonly state: string; readonly checks: string } | undefined>>;
	/** The thread's latest note and report times, when it wrote either. */
	readonly noteAt?: number;
	readonly reportAt?: number;
};

/**
 * A stable fingerprint of a thread's result revision: its conversation key, its run's terminal state, its newest
 * activity time, its output status, its files, and its pull requests with the GitHub state/checks last observed.
 *
 * Limits: Pi exposes no commit SHA or PR head through this plugin's pull state, and no immutable per-run id, so a new
 * commit that leaves the observed checks/state unchanged and adds no transcript activity is not distinguished here;
 * the fingerprint is a conservative binding to what the session and project expose, not a Git attestation.
 */
export function resultFingerprint(input: RevisionInput): string {
	const canonical = JSON.stringify({
		v: 1,
		conversation: input.conversation,
		run: input.run,
		at: input.lastActivityAt,
		status: input.status ?? null,
		noteAt: input.noteAt ?? null,
		reportAt: input.reportAt ?? null,
		files: input.files.map((file) => [file.machine, file.path]),
		pulls: input.pulls.map((url) => {
			const is = input.pullStates[url];
			return [url, is?.state ?? null, is?.checks ?? null];
		}),
	});
	return `v1:${sha256Hex(canonical)}`;
}

/**
 * A stable fingerprint of a thread's own work revision for review grouping: the conversation key, run state, last
 * activity, output status, files, pull request addresses and note/report times — never the external pull request state
 * or checks, so GitHub changing while a thread is held or sent back does not end the hold or a failed review. New work,
 * a new note, a new pull request, files or status change it.
 */
export function workFingerprint(input: RevisionInput): string {
	const canonical = JSON.stringify({
		v: 1,
		conversation: input.conversation,
		run: input.run,
		at: input.lastActivityAt,
		status: input.status ?? null,
		noteAt: input.noteAt ?? null,
		reportAt: input.reportAt ?? null,
		files: input.files.map((file) => [file.machine, file.path]),
		pulls: input.pulls,
	});
	return `w1:${sha256Hex(canonical)}`;
}

/**
 * The exact revision after a passed review settles an archived thread: the reviewed revision with only a `ready` output
 * status cleared. Derived from the reviewed revision itself, never from state re-read after the work may have changed.
 */
export function settledRevisionInput(reviewed: RevisionInput): RevisionInput {
	if (reviewed.status !== "ready") return reviewed;
	const { status: _ready, ...settled } = reviewed;
	return settled;
}

/** Whether two review records are the same write identity (at plus fields), both absent/null counting equal. */
export function sameReviewWrite(a: ReviewRecord | null | undefined, b: ReviewRecord | null | undefined): boolean {
	const left = a ?? null;
	const right = b ?? null;
	if (left === null || right === null) return left === right;
	return (
		left.kind === right.kind &&
		left.reason === right.reason &&
		left.by === right.by &&
		left.fingerprint === right.fingerprint &&
		left.at === right.at
	);
}

/** Whether two verification verdicts are the same write identity (at plus verdict/fingerprint), null counting none. */
export function sameVerifiedWrite(a: VerifiedWrite | null | undefined, b: VerifiedWrite | null | undefined): boolean {
	const left = a ?? null;
	const right = b ?? null;
	if (left === null || right === null) return left === right;
	return (
		left.at === right.at &&
		left.verdict === right.verdict &&
		(left.fingerprint ?? undefined) === (right.fingerprint ?? undefined)
	);
}

/**
 * Whether the current review/hold and verdict write identities are still the original decision's ones. A newer
 * same-fingerprint hold or verdict has a newer monotonic `at` and fails this fence; the original decision must not
 * adopt fresh identities for a stale review.
 */
export function reviewDecisionMatches(
	a: { readonly review?: ReviewRecord | null; readonly verified?: VerifiedWrite | null },
	b: { readonly review?: ReviewRecord | null; readonly verified?: VerifiedWrite | null },
): boolean {
	return sameReviewWrite(a.review, b.review) && sameVerifiedWrite(a.verified, b.verified);
}

/** A run's terminal key in a result revision fingerprint. */
export function runKeyOf(run: { readonly kind: string; readonly reason?: string }): string {
	if (run.kind === "failed") return `failed:${run.reason ?? ""}`;
	if (run.kind === "stopped") return `stopped:${run.reason ?? ""}`;
	return run.kind;
}

/** The revision input of one thread as the worker records it and the panel recomputes it (see `resultFingerprint`). */
export function revisionOf(args: {
	readonly conversation: ConversationKey;
	readonly row: Pick<SubagentRow, "run" | "lastActivityAt">;
	readonly output: Outputs[string] | undefined;
	readonly pulls: Pulls;
	readonly noteAt?: number;
	readonly reportAt?: number;
}): RevisionInput {
	const { conversation, row, output, pulls, noteAt, reportAt } = args;
	const pullStates = Object.fromEntries(
		(output?.pulls ?? []).map((url) => {
			const is = pulls[url]?.is;
			return [url, is === undefined ? undefined : { state: is.state, checks: is.checks }];
		}),
	);
	return {
		conversation,
		run: runKeyOf(row.run),
		lastActivityAt: row.lastActivityAt,
		...(output?.status === undefined ? {} : { status: output.status }),
		files: output?.files ?? [],
		pulls: output?.pulls ?? [],
		pullStates,
		...(noteAt === undefined ? {} : { noteAt }),
		...(reportAt === undefined ? {} : { reportAt }),
	};
}

/** A stored verdict as freshness reads it. */
export type Verdict = {
	readonly verdict: "passed" | "failed";
	readonly evidence: string;
	readonly by: string;
	readonly at: number;
	readonly verifier?: ConversationKey;
	readonly fingerprint?: string;
	readonly legacy?: true;
};

/** How a stored verdict stands against the thread's current result revision. */
export type VerdictState = "fresh-pass" | "stale" | "failed" | "none";

/**
 * Whether a stored verdict is a fresh pass for `currentFingerprint`: only a passed, bound verdict whose fingerprint
 * matches. A failed verdict is never a pass; a legacy (migrated, unbound) verdict or one whose fingerprint differs is
 * stale; missing is none.
 */
export function verdictState(record: Verdict | undefined, currentFingerprint: string | undefined): VerdictState {
	if (record === undefined) return "none";
	if (record.verdict === "failed") return "failed";
	if (record.legacy === true || record.fingerprint === undefined || record.verifier === undefined) return "stale";
	if (currentFingerprint === undefined) return "stale";
	return record.fingerprint === currentFingerprint ? "fresh-pass" : "stale";
}

/** Whether a passed verdict may resolve the thread at its current revision. */
export function canResolveThread(record: Verdict | undefined, currentFingerprint: string | undefined): boolean {
	return verdictState(record, currentFingerprint) === "fresh-pass";
}

/**
 * Whether a failed verdict applies to the thread's current result revision: only a failed verdict bound to the exact
 * current fingerprint moves a ready thread out of Ready into idle rework. A failed verdict for an earlier result (new
 * work since) or a legacy unbound one does not suppress a fresh ready claim.
 */
export function failedAtRevision(record: Verdict | undefined, currentFingerprint: string | undefined): boolean {
	return (
		record?.verdict === "failed" &&
		record.fingerprint !== undefined &&
		currentFingerprint !== undefined &&
		currentFingerprint !== "" &&
		record.fingerprint === currentFingerprint
	);
}

/**
 * Whether a settled revision is still the exact one this verification produced: the thread must still be archived
 * and its current full and work fingerprints must equal the expected settled ones. A restored thread (`archived:
 * false`) or any later write fails this post-settle check closed.
 */
export function settledRevisionCurrent(args: {
	readonly archived: boolean;
	readonly fingerprint: string;
	readonly work: string;
	readonly expectedFingerprint: string;
	readonly expectedWork: string;
}): boolean {
	return args.archived === true && args.fingerprint === args.expectedFingerprint && args.work === args.expectedWork;
}

/**
 * Whether a passed verdict on a thread archives it now: only a thread that rests (its run is neither busy nor failed),
 * is not archived yet, and is in the panel's ready-for-review group (status `ready`, or no status with an open pull
 * request). A waiting thread with an open pull request is on hold, not ready; a busy thread (new work started), a failed
 * run and a failed verdict leave it open.
 */
export function shouldAutoArchive(args: {
	readonly verdict: "passed" | "failed";
	readonly archived: boolean;
	readonly row: Pick<SubagentRow, "run">;
	readonly output: Outputs[string] | undefined;
	readonly pulls: Pulls;
	/** The exact result fingerprint that was reviewed; when given with `currentFingerprint`, they must match. */
	readonly reviewedFingerprint?: string;
	readonly currentFingerprint?: string;
	/** An explicit user hold keeps a pull-request-only thread in Ready even after its PR closes externally. */
	readonly held?: boolean;
}): boolean {
	if (args.verdict !== "passed" || args.archived) return false;
	// The archive fence: only the exact reviewed revision may auto-archive; any changed work fails closed.
	if (args.reviewedFingerprint !== undefined || args.currentFingerprint !== undefined) {
		if (
			args.reviewedFingerprint === undefined ||
			args.reviewedFingerprint === "" ||
			args.currentFingerprint === undefined ||
			args.currentFingerprint === "" ||
			args.reviewedFingerprint !== args.currentFingerprint
		)
			return false;
	}
	// A row reporting no activity yet (0) is unknown in fixtures, not a reason to skip a verified ready claim.
	if (args.row.run.kind === "failed" || args.row.run.kind === "busy") return false;
	const status = args.output?.status;
	if (status === "waiting") return false;
	if (status === "ready") return true;
	if (status !== undefined) return false;
	if ((args.output?.pulls ?? []).some((url) => args.pulls[url]?.is.state === "open")) return true;
	return args.held === true;
}

/** The refusal of resolving a thread that has no fresh passed verification for its current result. */
export function needsVerification(name: string, state: VerdictState = "none"): string {
	if (state === "stale")
		return `projects: resolving "${name}" needs a passed verification first: the thread changed since it was checked, so the earlier verdict is stale. Verify its current result again, then resolve it.`;
	if (state === "failed")
		return `projects: resolving "${name}" needs a passed verification first: its last verification failed. Fix what the evidence names, verify again, then resolve it.`;
	return `projects: resolving "${name}" needs a passed verification first: have another thread (or yourself if the work is small) check its result and evidence, call verify({ name, verdict: 'passed', evidence: '...' }) — or verdict 'failed' with what is wrong and send it back — then resolve.`;
}

/** The conversation of the thread named `name` in the session's settings, if there is one. */
export function threadNamed(
	now: KnownCallers,
	name: string,
): { readonly conversation: ConversationKey; readonly name?: string; readonly archived?: boolean } | undefined {
	for (const [conversation, own] of now.conversations) {
		if (conversation !== now.main && own.name === name) return { conversation, ...own };
	}
	return undefined;
}
