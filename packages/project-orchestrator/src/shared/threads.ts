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
	VerifiedMap,
	VerifiedRecord,
	Worktree,
} from "../../contract.ts";
import { resultFingerprint, revisionOf } from "../agents/verify.ts";
import { folderName, isWorktreeFolder, sameFolder, worktreeBranchName } from "./folders.ts";

export type Group = "needs" | "ready" | "failed" | "working" | "waiting" | "idle" | "resolved";

export function threadCircleAction(group: Group): "resolve" | "reopen" | undefined {
	if (group === "idle" || group === "ready" || group === "failed") return "resolve";
	return group === "resolved" ? "reopen" : undefined;
}

/** The groups in the order the panel shows them. */
export const GROUPS: readonly Group[] = ["needs", "ready", "failed", "working", "waiting", "idle", "resolved"];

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
	readonly verified: VerifiedRecord | undefined;
	readonly revision: string;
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
	/** The project's receipts, verification verdicts and worktree records, when read. */
	readonly receipts?: Receipts;
	readonly verified?: VerifiedMap;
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
	{ notes, plans, reports, outputs, pulls, receipts, verified, worktrees, questions, main }: ThreadSource,
	archived: boolean,
): Thread {
	const question = questions.get(row.conversation);
	const output = outputs[row.conversation];
	const own = (output?.pulls ?? []).map((url) => ({ url, number: url.split("/").at(-1) ?? "", is: pulls[url]?.is }));
	const owned = (worktrees ?? []).filter((one) => one.owner === row.conversation);
	const worktreeRecord = owned.find((one) => one.state !== "released") ?? [...owned].sort((a, b) => b.at - a.at)[0];
	const verdict = verified?.[row.conversation];
	const revision =
		verdict === undefined
			? ""
			: resultFingerprint(
					revisionOf({
						conversation: row.conversation,
						row,
						output,
						pulls,
						...(notes[row.conversation]?.at === undefined ? {} : { noteAt: notes[row.conversation]!.at }),
						...(reports?.[row.conversation]?.at === undefined ? {} : { reportAt: reports[row.conversation]!.at }),
					}),
				);
	return {
		files: (output?.files ?? []).toReversed(),
		pulls: own.toReversed(),
		conversation: row.conversation,
		name: row.name,
		group: archived ? "resolved" : question !== undefined ? "needs" : restGroup(row, output?.status, own),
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
		worktreeRecord,
	};
}

/** A thread's resting group from its row, output and pull requests (resolved and waiting-on-you are the caller's). */
export function threadStand(row: SubagentRow, output: Outputs[string] | undefined, pulls: Pulls): Group {
	const own = (output?.pulls ?? []).map((url) => ({ url, number: url.split("/").at(-1) ?? "", is: pulls[url]?.is }));
	return restGroup(row, output?.status, own);
}

/** Whether a thread is in the "ready for review" group: resting, its own status ready (or none and an open pull). */
export function readyForReview(row: SubagentRow, output: Outputs[string] | undefined, pulls: Pulls): boolean {
	const own = (output?.pulls ?? []).map((url) => ({ url, number: url.split("/").at(-1) ?? "", is: pulls[url]?.is }));
	return restGroup(row, output?.status, own) === "ready";
}

/**
 * A resting thread's group: what it says, else ready while a pull request of its own is open for review. What its run
 * came to goes first.
 */
function restGroup(row: SubagentRow, status: Outputs[string]["status"], pulls: readonly ThreadPull[]): Group {
	const group = runGroup(row);
	if (group !== "idle") return group;
	return status ?? (pulls.some(({ is }) => is?.state === "open") ? "ready" : "idle");
}

/** Whether a thread is at work now. */
export const isWorking = (row: SubagentRow) => runGroup(row) === "working";

/** A thread its worker has not reported yet is starting: it works. */
function runGroup(row: SubagentRow): Group {
	if (row.run.kind === "failed") return "failed";
	return row.run.kind === "busy" || row.lastActivityAt === 0 ? "working" : "idle";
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
