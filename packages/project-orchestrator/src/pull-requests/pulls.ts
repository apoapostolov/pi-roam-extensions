// Pull requests' state, read on the server's machine with the GitHub CLI a person signed in there (`gh`). Without it, or
// where it may not read one, a pull request shows by its number alone.

import { execFile } from "node:child_process";
import type { PullState } from "../../contract.ts";
import type { PullNow } from "./news.ts";

/** Where `gh` may be: an app started from the desktop has none of the shell's PATH. */
const PLACES = ["gh", "/opt/homebrew/bin/gh", "/usr/local/bin/gh", "/home/linuxbrew/.linuxbrew/bin/gh"];

const FIELDS = "state,isDraft,title,statusCheckRollup,headRefOid,mergeable,author,comments,reviews";
const TIMEOUT_MS = 15_000;
const TITLE_MAX = 300;

/** The state of the pull request at `url` (one `PullUrl` takes), or `unknown`. */
async function readPull(url: string, signal?: AbortSignal): Promise<PullNow> {
	for (const program of PLACES) {
		signal?.throwIfAborted();
		const answer = await run(program, ["pr", "view", url, "--json", FIELDS], signal);
		signal?.throwIfAborted();
		if (answer.kind === "answered") return pullNow(answer.text);
		if (answer.kind === "failed") return UNKNOWN;
	}
	return UNKNOWN;
}

/** How many are asked for at once: each is a program started and a request to GitHub. */
const AT_ONCE = 6;

/** The states of the pull requests at `urls`. */
export async function readPulls(urls: readonly string[], signal?: AbortSignal): Promise<ReadonlyMap<string, PullNow>> {
	signal?.throwIfAborted();
	const left = [...urls];
	const read = new Map<string, PullNow>();
	const next = async () => {
		for (let url = left.shift(); url !== undefined; url = left.shift()) read.set(url, await readPull(url, signal));
	};
	await Promise.all(Array.from({ length: Math.min(AT_ONCE, urls.length) }, next));
	return read;
}

const UNKNOWN: PullNow = {
	is: { state: "unknown", checks: "none", title: "" },
	head: "",
	conflict: false,
	said: undefined,
};

/** `gh`'s answer, read. */
export function pullNow(text: string): PullNow {
	let answer: unknown;
	try {
		answer = JSON.parse(text);
	} catch {
		return UNKNOWN;
	}
	if (!isRecord(answer)) return UNKNOWN;
	const { state, isDraft, title, statusCheckRollup, headRefOid, mergeable, author, comments, reviews } = answer;
	const is: PullState = {
		state:
			state === "MERGED"
				? "merged"
				: state === "CLOSED"
					? "closed"
					: state !== "OPEN"
						? "unknown"
						: isDraft === true
							? "draft"
							: "open",
		checks: checksOf(recordsOf(statusCheckRollup)),
		title: typeof title === "string" ? title.slice(0, TITLE_MAX) : "",
	};
	return {
		is,
		head: typeof headRefOid === "string" ? headRefOid : "",
		conflict: mergeable === "CONFLICTING",
		said: newestWord(loginOf(author), [...recordsOf(comments), ...recordsOf(reviews)]),
	};
}

type DataRecord = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is DataRecord {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function recordsOf(value: unknown): readonly DataRecord[] {
	return Array.isArray(value) ? value.filter(isRecord) : [];
}

/** Who may write to a repository, as GitHub says how someone belongs to it. */
const TRUSTED = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);

/**
 * The newest review or comment by someone trusted who isn't the pull request's author: threads answer there as that
 * author, and must not wake themselves.
 */
function newestWord(author: string, words: readonly DataRecord[]): PullNow["said"] {
	return words
		.flatMap((word) => {
			const by = loginOf(word.author);
			const at = word.submittedAt ?? word.createdAt;
			if (typeof at !== "string" || by === "" || by === author) return [];
			return typeof word.authorAssociation === "string" && TRUSTED.has(word.authorAssociation) ? [{ at, by }] : [];
		})
		.sort((a, b) => b.at.localeCompare(a.at))[0];
}

function loginOf(author: unknown): string {
	return isRecord(author) && typeof author.login === "string" ? author.login.slice(0, 100) : "";
}

const FAILED = new Set(["FAILURE", "ERROR", "TIMED_OUT", "STARTUP_FAILURE", "ACTION_REQUIRED"]);
const PASSED = new Set(["SUCCESS", "NEUTRAL", "SKIPPED", "CANCELLED", "STALE"]);

/** A check run ends with a conclusion; a commit status has a state alone. One failure is a failure. */
function checksOf(checks: readonly DataRecord[]): PullState["checks"] {
	const ends = checks.map(({ conclusion, state }) =>
		typeof conclusion === "string" && conclusion !== "" ? conclusion : typeof state === "string" ? state : "",
	);
	if (ends.length === 0) return "none";
	if (ends.some((end) => FAILED.has(end))) return "failed";
	return ends.every((end) => PASSED.has(end)) ? "passed" : "running";
}

type Run = { readonly kind: "answered"; readonly text: string } | { readonly kind: "missing" | "failed" };

function run(program: string, args: readonly string[], signal?: AbortSignal): Promise<Run> {
	return new Promise((done) => {
		execFile(program, [...args], { timeout: TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, signal }, (error, stdout) => {
			if (error === null) done({ kind: "answered", text: stdout });
			else done({ kind: error.code === "ENOENT" ? "missing" : "failed" });
		});
	});
}
