// The threads list as data: a project's threads by what they need from the person.

import { type EpochMs, matchesWords } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import type {
	Notes,
	Outputs,
	Plan,
	Plans,
	ProjectFile,
	PullState,
	Pulls,
	Receipt,
	Receipts,
	Report,
	Reports,
	ReviewRecord,
	Reviews,
	VerifiedMapV8,
	VerifiedRecordV8,
	Worktree,
} from "../../contract.ts";
import { failedAtRevision, resultFingerprint, revisionOf, verdictState, workFingerprint } from "../agents/verify.ts";
import { folderName, isWorktreeFolder, sameFolder, worktreeBranchName } from "./folders.ts";

export type Group = "needs" | "ready" | "failed" | "working" | "waiting" | "idle" | "resolved";

/** The groups in the order the panel shows them. */
export const GROUPS: readonly Group[] = ["needs", "ready", "failed", "working", "waiting", "idle", "resolved"];

/**
 * How a resting thread's review stands: `pending` (ready, awaiting the orchestrator's review), `needs-you` (the
 * orchestrator deliberately held it for the person's attention), or `changes-requested` (a failed review for the
 * current result sent it out of Ready into idle rework).
 */
export type ThreadReview = "pending" | "needs-you" | "changes-requested";

/** One thread as the panel lists it. */
export type Thread = {
	readonly conversation: ConversationKey;
	readonly name: string;
	readonly group: Group;
	/** What it waits for, else its own note. */
	readonly line: string | undefined;
	/** Its steps, when it gave any. */
	readonly plan: Plan | undefined;
	/** The last report it sent the orchestrator, when it sent one. */
	readonly report: Report | undefined;
	/** Durable's code of a failed run. */
	readonly reason: string | undefined;
	readonly at: EpochMs;
	/** The machine it works on; none: nowhere. */
	readonly machine: string | undefined;
	/** The worktree of its own it works in, when it works in one (see `worktreeOf`). */
	readonly worktree: ThreadWorktree | undefined;
	/** What it made, the newest first. */
	readonly files: readonly ProjectFile[];
	readonly pulls: readonly ThreadPull[];
	/** The model and location the session's registry reports now (what the thread actually runs on). */
	readonly model: ModelChoice | null;
	readonly location: Location | null;
	/** Its compact dispatch receipt, when one was recorded. */
	readonly receipt: Receipt | undefined;
	/** Its latest verification verdict and whether it still matches the current result revision. */
	readonly verified: VerifiedRecordV8 | undefined;
	/** The current result revision fingerprint. */
	readonly revision: string;
	/** How its review stands, when it is ready or sent back to rework. */
	readonly review: ThreadReview | undefined;
	/** The active review record (the orchestrator's hold) when `review` is `needs-you`. */
	readonly hold: ReviewRecord | undefined;
	/** The worktree record bound to it, when one is. */
	readonly worktreeRecord: Worktree | undefined;
};

/** A thread's own worktree: what the panel calls it (its folder's own name) and where it is. */
export type ThreadWorktree = { readonly name: string; readonly folder: string };

/** A pull request as a thread shows it. */
export type ThreadPull = { readonly url: string; readonly number: string; readonly is: PullState | undefined };

/** What the list is made of. */
export type ThreadSource = {
	readonly open: readonly SubagentRow[];
	readonly archived: readonly SubagentRow[];
	readonly notes: Notes;
	readonly plans?: Plans;
	readonly reports?: Reports;
	readonly outputs: Outputs;
	readonly pulls: Pulls;
	/** The project's receipts, verification verdicts, review records and worktree records, when read. */
	readonly receipts?: Receipts;
	readonly verified?: VerifiedMapV8;
	readonly reviews?: Reviews;
	readonly worktrees?: readonly Worktree[];
	/** The question each conversation waits on a person for. */
	readonly questions: ReadonlyMap<string, string>;
	/** Where the session's main conversation works, once known: a thread in that folder is in no worktree of its own. */
	readonly main?: Location | null;
};

/** Every thread by group, the newest activity first; only those matching `query` when it says something. */
export function threadGroups(source: ThreadSource, query = ""): ReadonlyMap<Group, readonly Thread[]> {
	const threads = [
		...source.open.map((row) => threadOf(row, source, false)),
		...source.archived.map((row) => threadOf(row, source, true)),
	]
		.filter(
			({ name, line, pulls }) =>
				query.trim() === "" ||
				matchesWords(
					`${name} ${line ?? ""} ${pulls.map(({ number, is }) => `#${number} ${is?.title ?? ""}`).join(" ")}`,
					query,
				),
		)
		.sort((a, b) => b.at - a.at);
	return new Map(GROUPS.map((group) => [group, threads.filter((thread) => thread.group === group)]));
}

/** One thread, resolved or not; none where the session has no such thread. */
export function threadIn(source: ThreadSource, conversation: ConversationKey): Thread | undefined {
	const is = (row: SubagentRow) => row.conversation === conversation;
	const open = source.open.find(is);
	const archived = open === undefined ? source.archived.find(is) : undefined;
	return open !== undefined ? threadOf(open, source, false) : archived && threadOf(archived, source, true);
}

/**
 * The worktree a thread works in: its own folder, when that is not the folder the session works in, named by the
 * folder's last part. On another machine than the session's, only a folder under the worktrees' root counts: another
 * machine's plain folder is a place the person chose, not a worktree.
 */
export function worktreeOf(location: Location | null, main: Location | null | undefined): ThreadWorktree | undefined {
	if (location === null) return undefined;
	const name = isWorktreeFolder(location.folder) ? worktreeBranchName(location.folder) : folderName(location.folder);
	if (name === "") return undefined;
	if (main != null && main.machine === location.machine)
		return sameFolder(main.folder, location.folder) ? undefined : { name, folder: location.folder };
	return isWorktreeFolder(location.folder) ? { name, folder: location.folder } : undefined;
}

function threadOf(
	row: SubagentRow,
	{ notes, plans, reports, outputs, pulls, receipts, verified, reviews, worktrees, questions, main }: ThreadSource,
	archived: boolean,
): Thread {
	const question = questions.get(row.conversation);
	const output = outputs[row.conversation];
	const own = (output?.pulls ?? []).map((url) => ({ url, number: url.split("/").at(-1) ?? "", is: pulls[url]?.is }));
	const owned = (worktrees ?? []).filter((one) => one.owner === row.conversation);
	const worktreeRecord = owned.find((one) => one.state !== "released") ?? [...owned].sort((a, b) => b.at - a.at)[0];
	const verdict = verified?.[row.conversation];
	const noteAt = notes[row.conversation]?.at;
	const reportAt = reports?.[row.conversation]?.at;
	const revisionInput = revisionOf({
		conversation: row.conversation,
		row,
		output,
		pulls,
		...(noteAt === undefined ? {} : { noteAt }),
		...(reportAt === undefined ? {} : { reportAt }),
	});
	const revision = resultFingerprint(revisionInput);
	const workRevision = workFingerprint(revisionInput);
	const standing: ThreadStanding =
		archived || question !== undefined
			? { group: archived ? "resolved" : "needs", review: undefined, hold: undefined }
			: restingStanding(row, output, pulls, {
					verified: verdict,
					revision,
					workRevision,
					record: reviews?.[row.conversation],
				});
	return {
		files: (output?.files ?? []).toReversed(),
		pulls: own.toReversed(),
		conversation: row.conversation,
		name: row.name,
		group: standing.group,
		line: (archived ? undefined : question) ?? notes[row.conversation]?.line,
		plan: plans?.[row.conversation],
		report: reports?.[row.conversation],
		reason: row.run.kind === "failed" ? row.run.reason : undefined,
		at: row.lastActivityAt,
		machine: row.location?.machine,
		worktree: worktreeOf(row.location, main),
		model: row.model,
		location: row.location,
		receipt: receipts?.[row.conversation],
		verified: verdict,
		revision,
		review: standing.review,
		hold: standing.hold,
		worktreeRecord,
	};
}

/**
 * What a resting thread's review facts say: its verdict, its current result revision (for verification freshness), its
 * current work revision (for review grouping, ignoring external pull request state) and any stored review record.
 */
export type ReviewFacts = {
	readonly verified?: VerifiedRecordV8;
	readonly revision?: string;
	readonly workRevision?: string;
	readonly record?: ReviewRecord;
};

/** A resting thread's group and how its review stands. */
export type ThreadStanding = {
	readonly group: Group;
	readonly review: ThreadReview | undefined;
	readonly hold: ReviewRecord | undefined;
};

/**
 * The active review record for `workRevision`, when its fingerprint matches the current work revision. A record bound
 * to earlier work ended when that work changed; external pull request state changes never end it.
 */
export function activeReviewRecord(
	record: ReviewRecord | undefined,
	workRevision: string | undefined,
): ReviewRecord | undefined {
	if (record === undefined || workRevision === undefined || workRevision === "") return undefined;
	return record.fingerprint === workRevision ? record : undefined;
}

/** A thread's resting group from its row, output, pull requests and review facts (resolved/needs are the caller's). */
export function threadStand(
	row: SubagentRow,
	output: Outputs[string] | undefined,
	pulls: Pulls,
	review?: ReviewFacts,
): Group {
	return restingStanding(row, output, pulls, review ?? {}).group;
}

/** Whether a thread is in the "ready for review" group: resting, ready by its status or open pull, not in rework. */
export function readyForReview(
	row: SubagentRow,
	output: Outputs[string] | undefined,
	pulls: Pulls,
	review?: ReviewFacts,
): boolean {
	return restingStanding(row, output, pulls, review ?? {}).group === "ready";
}

/** A resting thread's group and review state from its row, output, pull requests and review facts. */
export function threadStanding(
	row: SubagentRow,
	output: Outputs[string] | undefined,
	pulls: Pulls,
	review: ReviewFacts = {},
): ThreadStanding {
	const own = (output?.pulls ?? []).map((url) => ({ url, number: url.split("/").at(-1) ?? "", is: pulls[url]?.is }));
	return restingStanding(row, output, pulls, review, own);
}

/**
 * A resting thread's group and review state: what its run came to goes first; then a `waiting` status; then the active
 * review record for the current work revision — a deliberate hold keeps the thread in Ready marked for the person even
 * if a pull request that auto-readied it closes, changes-requested stays visible in idle, and settled inhibits re-ready
 * — then a ready claim (status `ready`, or no status with an open pull request) with a failed-verdict fallback; else
 * idle.
 */
function restingStanding(
	row: SubagentRow,
	output: Outputs[string] | undefined,
	pulls: Pulls,
	facts: ReviewFacts,
	ownPulls?: readonly ThreadPull[],
): ThreadStanding {
	// A row reporting no activity yet (0) with no output is only just starting; once it has an output, a resting row
	// is not at work (fixtures may report zero activity, and a thread's result is still its own).
	const group = runGroup(row, output !== undefined);
	if (group !== "idle") return { group, review: undefined, hold: undefined };
	const status = output?.status;
	if (status === "waiting") return { group: "waiting", review: undefined, hold: undefined };
	const own =
		ownPulls ??
		(output?.pulls ?? []).map((url) => ({ url, number: url.split("/").at(-1) ?? "", is: pulls[url]?.is }));
	const record = activeReviewRecord(facts.record, facts.workRevision);
	if (record?.kind === "needs-person") return { group: "ready", review: "needs-you", hold: record };
	if (record?.kind === "changes-requested") return { group: "idle", review: "changes-requested", hold: undefined };
	if (record?.kind === "settled") return { group: "idle", review: undefined, hold: undefined };
	// Derived from the one verdict value: a failed verdict for the current work revision (independent of external PR
	// check drift) is Changes requested; a legacy record only matches its full result fingerprint.
	const verified = facts.verified;
	const failedWork =
		verified?.verdict === "failed" &&
		verified.workFingerprint !== undefined &&
		facts.workRevision !== undefined &&
		facts.workRevision !== "" &&
		verified.workFingerprint === facts.workRevision;
	if (failedWork || failedAtRevision(verified, facts.revision))
		return { group: "idle", review: "changes-requested", hold: undefined };
	const wantsReady = status === "ready" || (status === undefined && own.some(({ is }) => is?.state === "open"));
	if (!wantsReady) return { group: "idle", review: undefined, hold: undefined };
	// A fresh passed verdict derived from the same revision settles the thread: no Ready pile after a passed review,
	// even when it is reopened (metadata-only; the output status is never cleared or restored).
	if (verdictState(verified, facts.revision) === "fresh-pass")
		return { group: "idle", review: undefined, hold: undefined };
	return { group: "ready", review: "pending", hold: undefined };
}

/** Whether a thread is at work now. */
export const isWorking = (row: SubagentRow) => runGroup(row) === "working";

/** A thread its worker has not reported yet is starting: it works (unless it already has an output and rests). */
function runGroup(row: SubagentRow, hasOutput = false): Group {
	if (row.run.kind === "failed") return "failed";
	return row.run.kind === "busy" || (row.lastActivityAt === 0 && !hasOutput) ? "working" : "idle";
}

/** A thread's pull requests of one state. */
export type PullGroup = { readonly state: PullState["state"]; readonly pulls: readonly ThreadPull[] };

const PULL_STATES: readonly PullState["state"][] = ["open", "draft", "closed", "merged", "unknown"];

/** How many pull requests of one state show each by its number; more show as a count. */
const PULLS_NAMED = 2;

/** `pulls` by state, what is open first: a group of its own for each that shows by its number. */
export function pullGroups(pulls: readonly ThreadPull[]): readonly PullGroup[] {
	return PULL_STATES.flatMap((state): PullGroup[] => {
		const those = pulls.filter(({ is }) => (is?.state ?? "unknown") === state);
		if (those.length === 0) return [];
		return those.length <= PULLS_NAMED ? those.map((pull) => ({ state, pulls: [pull] })) : [{ state, pulls: those }];
	});
}
