// Dispatch and result receipts as data: merging the structured dispatch metadata a worker records with the live
// review request, and deciding from a thread's state what a person still needs to do. Never prompt text or transcripts.

import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { Receipt, ReceiptDispatch, Receipts, ReviewRequest } from "../../contract.ts";
import { RECEIPTS_KEPT } from "../../contract.ts";
import type { VerdictState } from "../agents/verify.ts";

/**
 * A receipt's dispatch part in `before`, with `dispatch`'s route and delegation profile replacing the old one (so a
 * role without tools, skills or a playbook clears the old ones), keeping the prior requester and start location when
 * an update does not carry them, and always keeping any review request.
 */
export function withDispatch(before: Receipt | undefined, dispatch: ReceiptDispatch, at: EpochMs): Receipt {
	const requester = dispatch.requester ?? before?.requester;
	const location = dispatch.location ?? before?.location;
	return {
		...(requester === undefined ? {} : { requester }),
		...(dispatch.route === undefined ? {} : { route: dispatch.route }),
		...(dispatch.tools === undefined ? {} : { tools: dispatch.tools }),
		...(dispatch.skills === undefined ? {} : { skills: dispatch.skills }),
		...(dispatch.playbook === undefined ? {} : { playbook: dispatch.playbook }),
		...(location === undefined ? {} : { location }),
		...(before?.review === undefined ? {} : { review: before.review }),
		at,
	};
}

/** `before` with a new review request, keeping every dispatch field; a review-only receipt when none existed. */
export function withReviewRequest(before: Receipt | undefined, review: ReviewRequest, at: EpochMs): Receipt {
	return { ...before, review, at };
}

/** `all` with `conversation`'s receipt set and the oldest dropped past `RECEIPTS_KEPT`. */
export function keepReceipt(all: Receipts, conversation: ConversationKey, receipt: Receipt): Receipts {
	const { [conversation]: _, ...others } = all;
	const entries = [...Object.entries(others), [conversation, receipt] as const];
	if (entries.length <= RECEIPTS_KEPT) return Object.fromEntries(entries);
	entries.sort(([, a], [, b]) => a.at - b.at);
	return Object.fromEntries(entries.slice(-RECEIPTS_KEPT));
}

/** What a person still needs to do about a thread, from its group and verification state. */
export type ReceiptAction =
	| "none-resolved"
	| "answer"
	| "failed"
	| "working"
	| "waiting"
	| "verify-passed"
	| "verify-failed"
	| "verify-stale"
	| "review-requested"
	| "needs-review"
	| "idle";

/** The action a receipt's summary names, from the thread's group, verification verdict state and review request. */
export function receiptAction(args: {
	readonly group: "needs" | "ready" | "failed" | "working" | "waiting" | "idle" | "resolved";
	readonly verdict: VerdictState;
	readonly reviewRequested: boolean;
}): ReceiptAction {
	const { group, verdict, reviewRequested } = args;
	if (group === "resolved") return "none-resolved";
	if (group === "needs") return "answer";
	if (group === "failed") return "failed";
	if (group === "working") return "working";
	if (group === "waiting") return "waiting";
	if (group === "idle") return verdict === "fresh-pass" ? "verify-passed" : "idle";
	if (verdict === "fresh-pass") return "verify-passed";
	if (verdict === "failed") return "verify-failed";
	if (verdict === "stale") return "verify-stale";
	return reviewRequested ? "review-requested" : "needs-review";
}
