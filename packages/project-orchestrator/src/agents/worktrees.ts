// A git worktree per thread, on whichever machine the calling agent works on: a folder and a branch of its own, so
// threads in one repository never write over each other. Kept in the machine's home, outside every repository.
//
// Identity is canonical: the repository is keyed by the real path of its git common directory (a GitHub URL clones to
// a path hashed from its canonical remote), and the worktree folder by a hash of that repository plus an encoded
// branch, so same-named repositories and branches like `team/foo-bar` and `team-foo/bar` never collide. Provisioning
// is resumable: it inspects before acting, adopts an exact existing worktree, resumes a branch left without its folder
// only when it matches the expected base, and otherwise refuses with the conflict named.

import type { ExecutionEnv } from "@earendil-works/pi-durable/env";
import { type Context, invalid } from "@earendil-works/pi-roam/v1";
import { WORKTREE_CLAIM_TTL_MS, WORKTREE_REMOVAL_TTL_MS } from "../../contract.ts";

/** What a branch may be called: nothing git, a shell or a path would read as something else. */
export const BRANCH_PATTERN = "^[A-Za-z0-9][A-Za-z0-9._-]*(/[A-Za-z0-9][A-Za-z0-9._-]*)*$";

/** Long enough for a first clone; also the worst case of any git run here (the removal hold's TTL is longer). */
export const GIT_TIMEOUT_SECONDS = 600;
const OUTPUT_MAX = 8_000;

/** How long a spawn's claim on a worktree stays live; `PROJECT_ORCHESTRATOR_WORKTREE_CLAIM_MS` for tests. */
export function worktreeClaimTtlMs(): number {
	const given = Number(process.env.PROJECT_ORCHESTRATOR_WORKTREE_CLAIM_MS);
	return Number.isFinite(given) && given > 0 ? given : WORKTREE_CLAIM_TTL_MS;
}

/** How long a conversation's removal hold on a worktree stays live; `PROJECT_ORCHESTRATOR_WORKTREE_REMOVAL_MS` for tests. */
export function worktreeRemovalTtlMs(): number {
	const given = Number(process.env.PROJECT_ORCHESTRATOR_WORKTREE_REMOVAL_MS);
	return Number.isFinite(given) && given > 0 ? given : WORKTREE_REMOVAL_TTL_MS;
}

/**
 * How often a running removal renews its hold on the server: well under the hold's TTL, and at most a minute, so a slow
 * git never loses it; `PROJECT_ORCHESTRATOR_WORKTREE_REMOVAL_RENEW_MS` for tests.
 */
export function worktreeRemovalRenewMs(): number {
	const given = Number(process.env.PROJECT_ORCHESTRATOR_WORKTREE_REMOVAL_RENEW_MS);
	if (Number.isFinite(given) && given > 0) return given;
	return Math.max(50, Math.min(60_000, Math.floor(worktreeRemovalTtlMs() / 3)));
}

/**
 * Renews the removal hold while `work` runs. Skip a tick if the previous renewal is still pending, and stop
 * scheduling new renewals once the work settles.
 */
export async function keepingAlive<R>(
	work: () => Promise<R>,
	renew: () => Promise<void>,
	intervalMs: number,
): Promise<R> {
	let renewing = false;
	const timer = setInterval(
		async () => {
			if (renewing) return;
			renewing = true;
			try {
				await renew();
			} catch {
				// The next tick retries; removal and its completion are fenced by the hold token.
			} finally {
				renewing = false;
			}
		},
		Math.max(1, intervalMs),
	);
	try {
		return await work();
	} finally {
		clearInterval(timer);
	}
}

/** A repository's address, for one that isn't on the machine yet: GitHub's, by https or ssh. */
export const REPO_PATTERN = "^(https://github\\.com/|git@github\\.com:)[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$";

/**
 * Reads the repository (cloning a GitHub address once, caching it under `.clones` by a hash of its canonical remote),
 * fetches best effort from its origin, resolves its default base and inspects the desired branch, folder and worktree
 * registration without changing any worktree. Prints key=value lines. `$1` repository, `$2` branch, `$3` machine id
 * (may be empty), `$4` an expected base SHA to check against (may be empty).
 */
const INSPECT = `set -e
die() { printf '%s\\n' "$1" >&2; exit 1; }
input=$1
branch=$2
machine=$3
expected=$4
case "$input" in
https://github.com/*|git@github.com:*)
	slug=\${input#*github.com?}
	slug=\${slug%.git}
	norm=$(printf '%s' "$slug" | tr '[:upper:]' '[:lower:]')
	safe=$(printf '%s' "$norm" | tr '/' '-' | cut -c1-60)
	identity="github.com/$norm"
	url_hash=$(printf '%s' "$machine|$identity" | git hash-object --stdin | cut -c1-10)
	clone="$HOME/.pi-projects/.clones/$safe-$url_hash"
	if [ ! -e "$clone/.git" ]; then
		if [ -e "$clone" ]; then die "clone folder $clone exists and is not a git repository"; fi
		mkdir -p "$HOME/.pi-projects/.clones"
		git clone --quiet -- "$input" "$clone" >&2 || gh repo clone "$slug" "$clone" -- --quiet >&2 || die "could not clone $input"
	fi
	repo="$clone" ;;
*)
	repo="$input"
	[ -d "$repo" ] || die "no repository folder at $repo" ;;
esac
cd "$repo" || die "no repository at $repo"
common=$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || die "$repo is not a git repository"
common=$(cd "$common" && pwd -P)
if [ "$(basename "$common")" = ".git" ]; then root=$(dirname "$common"); else root="$common"; fi
root=$(cd "$root" && pwd -P)
fresh=no
if git -C "$root" remote get-url origin >/dev/null 2>&1; then
	if git -C "$root" fetch --quiet origin 2>/dev/null; then fresh=yes; fi
fi
if base=$(git -C "$root" symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null); then :; else base=$(git -C "$root" rev-parse --abbrev-ref HEAD); fi
[ -n "$base" ] || base=HEAD
resolved=$(git -C "$root" rev-parse "\${base}^{commit}") || die "no base commit for $base"
if [ -n "$expected" ]; then base_sha="$expected"; else base_sha="$resolved"; fi
identity="$machine|$common"
repo_hash=$(printf '%s' "$identity" | git hash-object --stdin | cut -c1-10)
repo_slug=$(basename "$root" | tr -c 'A-Za-z0-9._-' '-' | cut -c1-40)
encoded_branch=$(printf '%s' "$branch" | sed 's|/|~|g')
folder="$HOME/.pi-projects/$repo_slug-$repo_hash/$encoded_branch"
id=$(printf '%s\\n%s' "$common" "$branch" | git hash-object --stdin | cut -c1-12)
folder_exists=no; [ -e "$folder" ] && folder_exists=yes
branch_exists=no; branch_sha=""
if git -C "$root" show-ref --verify --quiet "refs/heads/$branch"; then
	branch_exists=yes
	branch_sha=$(git -C "$root" rev-parse "refs/heads/$branch")
fi
folder_in_worktrees=no; folder_wt_branch=""; branch_wt_path=""; cur=""
while IFS= read -r line; do
	case "$line" in
		"worktree "*) cur=\${line#worktree } ;;
		"branch refs/heads/"*)
			b=\${line#branch refs/heads/}
			if [ "$cur" = "$folder" ]; then folder_in_worktrees=yes; folder_wt_branch=$b; fi
			if [ "$b" = "$branch" ]; then branch_wt_path=$cur; fi ;;
		"") cur="" ;;
	esac
done <<EOF
$(git -C "$root" worktree list --porcelain)
EOF
folder_head=""; folder_has_base=no
if [ "$folder_in_worktrees" = yes ]; then
	folder_head=$(git -C "$folder" rev-parse HEAD 2>/dev/null || true)
	if [ -n "$folder_head" ] && git -C "$root" merge-base --is-ancestor "$base_sha" "$folder_head" 2>/dev/null; then folder_has_base=yes; fi
fi
branch_has_base=no
if [ "$branch_exists" = yes ] && git -C "$root" merge-base --is-ancestor "$base_sha" "$branch_sha" 2>/dev/null; then branch_has_base=yes; fi
printf '%s\\n' \\
	"repo=$common" \\
	"root=$root" \\
	"folder=$folder" \\
	"branch=$branch" \\
	"base=$base" \\
	"base_sha=$base_sha" \\
	"fresh=$fresh" \\
	"id=$id" \\
	"folder_exists=$folder_exists" \\
	"folder_in_worktrees=$folder_in_worktrees" \\
	"folder_wt_branch=$folder_wt_branch" \\
	"folder_head=$folder_head" \\
	"folder_has_base=$folder_has_base" \\
	"branch_exists=$branch_exists" \\
	"branch_sha=$branch_sha" \\
	"branch_has_base=$branch_has_base" \\
	"branch_wt_path=$branch_wt_path"
`;

/**
 * Creates or adopts the inspected worktree under a lock on the same repository and branch. `$1` canonical common
 * directory, `$2` repository root, `$3` branch, `$4` folder, `$5` expected base SHA, `$6` allow ahead (yes/no).
 * Refuses any mismatch; never overwrites a folder or branch. Prints result=created|adopted, head, folder, branch.
 * The lock is a symbolic link to the owner record (process id and a random token), taken with one atomic `ln -s`, so
 * it never exists without its owner; a live owner is waited for (past the wait refused by name) and never reclaimed,
 * a dead owner's lock is taken over by one waiter at a time, the critical section re-checks ownership before acting,
 * and only the owner holding its exact record removes it.
 */
const APPLY = `set -e
die() { printf '%s\\n' "$1" >&2; exit 1; }
common=$1
root=$2
branch=$3
folder=$4
expected=$5
allow_ahead=$6
case "$folder" in "$HOME"/.pi-projects/*/*) ;; *) die "worktree folder outside the worktrees root" ;; esac
rest=\${folder#"$HOME"/.pi-projects/}
repo_part=\${rest%%/*}
branch_part=\${rest#*/}
case "$repo_part" in ""|.*) die "not a worktree made here" ;; esac
case "$branch_part" in ""|.*|*/*) die "not a worktree made here" ;; esac
lock="$HOME/.pi-projects/.locks/$(printf '%s\\n%s' "$common" "$branch" | git hash-object --stdin | cut -c1-16)"
lock_tries=\${PROJECT_ORCHESTRATOR_WORKTREE_LOCK_TRIES:-100}
case "$lock_tries" in ''|*[!0-9]*) lock_tries=100 ;; esac
lock_rand=$(od -A n -N 4 -t u4 /dev/urandom 2>/dev/null | tr -d ' \\t\\n' || true)
[ -n "$lock_rand" ] || lock_rand=0
owner_record="$$.$lock_rand"
lock_stamp() { stat -c %Y "$1" 2>/dev/null || stat -f %m "$1" 2>/dev/null || printf '0'; }
lock_owner() { readlink "$lock" 2>/dev/null || true; }
owner_pid_of() { printf '%s' "$1" | cut -d. -f1; }
# The lock is a symbolic link whose target is this attempt's owner record (pid.random): taking the lock and publishing
# its owner are one atomic ln -s, so there is no ownerless lock to take over. A directory left by older code is read
# through its owner file, or (without one) only past a short grace.
lock_is_stale() {
	link=$(lock_owner)
	if [ -n "$link" ]; then
		holder=$(owner_pid_of "$link")
		case "$holder" in ''|*[!0-9]*) return 1 ;; esac
		kill -0 "$holder" 2>/dev/null && return 1
		return 0
	fi
	[ -e "$lock" ] || return 1
	holder=$(sed -n 's/^pid=//p' "$lock/owner" 2>/dev/null | head -n 1)
	case "$holder" in ''|*[!0-9]*) holder=0 ;; esac
	if [ "$holder" -gt 0 ]; then
		kill -0 "$holder" 2>/dev/null && return 1
		return 0
	fi
	mtime=$(lock_stamp "$lock")
	case "$mtime" in ''|*[!0-9]*) mtime=0 ;; esac
	[ "$mtime" -gt 0 ] && [ $(($(date +%s) - mtime)) -ge 2 ] && return 0
	return 1
}
take_over() {
	# One waiter at a time takes a stale lock over: a second gate makes the check and the rename one step, so two
	# waiters never remove one another's lock or a successor's.
	if ! mkdir "$lock.gate" 2>/dev/null; then
		gate_at=$(lock_stamp "$lock.gate")
		case "$gate_at" in ''|*[!0-9]*) gate_at=0 ;; esac
		if [ "$gate_at" -gt 0 ] && [ $(($(date +%s) - gate_at)) -gt 5 ]; then rm -rf "$lock.gate" 2>/dev/null || true; fi
		return 0
	fi
	if [ -e "$lock" ] || [ -L "$lock" ]; then
		if lock_is_stale; then
			tomb="$lock.stale.$$.$lock_rand"
			if mv "$lock" "$tomb" 2>/dev/null; then rm -rf "$tomb" 2>/dev/null || true; fi
		fi
	fi
	rmdir "$lock.gate" 2>/dev/null || true
}
lock_is_mine() { [ -L "$lock" ] && [ "$(lock_owner)" = "$owner_record" ]; }
release_lock() {
	# Only the exact owner record this attempt published is ever removed: move aside, re-read, put a lock that changed
	# hands back untouched.
	lock_is_mine || return 0
	tomb="$lock.released.$$.$lock_rand"
	if mv "$lock" "$tomb" 2>/dev/null; then
		if [ "$(readlink "$tomb" 2>/dev/null || true)" = "$owner_record" ]; then rm -f "$tomb" 2>/dev/null || true
		else mv "$tomb" "$lock" 2>/dev/null || true; fi
	fi
}
pause_at() {
	[ -n "$1" ] || return 0
	: > "$1"
	while [ ! -e "$1.go" ]; do sleep 0.05; done
	rm -f "$1.go"
}
mkdir -p "$(dirname "$lock")"
# Test-only pause points (PROJECT_ORCHESTRATOR_WORKTREE_TEST_PAUSE_*): let a test hold an APPLY shell before it takes
# the lock or while it owns it, and release it by creating the matching .go file.
pause_at "\${PROJECT_ORCHESTRATOR_WORKTREE_TEST_PAUSE_ACQUIRE:-}"
tries=0
stale_tries=0
while :; do
	# Taking the lock publishes the owner in the same atomic ln -s; only try it when nothing is there (an existing
	# directory an older code left would get a link inside it instead, and the attempt itself would refresh its mtime).
	if [ ! -e "$lock" ] && [ ! -L "$lock" ]; then
		if ln -s "$owner_record" "$lock" 2>/dev/null; then
			if lock_is_mine; then break; fi
			rm -f "$lock/$owner_record" 2>/dev/null || true
		fi
	fi
	if lock_is_stale; then
		stale_tries=$((stale_tries + 1))
		if [ "$stale_tries" -ge 200 ]; then die "another worktree operation is in progress for $branch (a stale lock could not be removed)"; fi
		take_over
		sleep 0.05
		continue
	fi
	tries=$((tries + 1))
	holder=$(lock_owner)
	if [ -z "$holder" ]; then holder=$(sed -n 's/^pid=//p' "$lock/owner" 2>/dev/null | head -n 1); fi
	holder=$(owner_pid_of "$holder")
	case "$holder" in ''|*[!0-9]*) holder=unknown ;; esac
	if [ "$tries" -ge "$lock_tries" ]; then die "another worktree operation is in progress for $branch (held by pid $holder)"; fi
	sleep 0.1
done
# Fence the critical section: the lock must still be the exact link this attempt published before any git runs.
lock_is_mine || die "the worktree lock was lost before acting for $branch"
trap 'release_lock' EXIT
trap 'release_lock; exit 130' INT
trap 'release_lock; exit 143' TERM
trap 'release_lock; exit 129' HUP
pause_at "\${PROJECT_ORCHESTRATOR_WORKTREE_TEST_PAUSE_OWNER:-}"
lock_is_mine || die "the worktree lock was lost before acting for $branch"
cd "$root" || die "no repository at $root"
now=$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || die "$root is not a git repository"
now=$(cd "$now" && pwd -P)
[ "$now" = "$common" ] || die "the repository changed meanwhile"
folder_in_worktrees=no; folder_wt_branch=""; branch_wt_path=""; cur=""
while IFS= read -r line; do
	case "$line" in
		"worktree "*) cur=\${line#worktree } ;;
		"branch refs/heads/"*)
			b=\${line#branch refs/heads/}
			if [ "$cur" = "$folder" ]; then folder_in_worktrees=yes; folder_wt_branch=$b; fi
			if [ "$b" = "$branch" ]; then branch_wt_path=$cur; fi ;;
		"") cur="" ;;
	esac
done <<EOF
$(git -C "$root" worktree list --porcelain)
EOF
branch_exists=no; branch_sha=""
if git -C "$root" show-ref --verify --quiet "refs/heads/$branch"; then
	branch_exists=yes
	branch_sha=$(git -C "$root" rev-parse "refs/heads/$branch")
fi
if [ "$folder_in_worktrees" = yes ]; then
	[ "$folder_wt_branch" = "$branch" ] || die "another branch ($folder_wt_branch) is already checked out at $folder"
	head=$(git -C "$folder" rev-parse HEAD)
	if [ "$allow_ahead" = yes ]; then
		if [ "$head" != "$expected" ] && ! git -C "$root" merge-base --is-ancestor "$expected" "$head" 2>/dev/null; then
			die "the worktree at $folder is on commits that do not include the expected base $expected"
		fi
	else
		[ "$head" = "$expected" ] || die "the worktree at $folder has moved past the expected base $expected"
	fi
	result=adopted
else
	[ ! -e "$folder" ] || die "folder $folder already exists and is not a worktree of this repository"
	if [ "$branch_exists" = yes ]; then
		[ -z "$branch_wt_path" ] || die "branch $branch is already checked out at $branch_wt_path"
		if [ "$branch_sha" != "$expected" ]; then
			if [ "$allow_ahead" != yes ] || ! git -C "$root" merge-base --is-ancestor "$expected" "$branch_sha" 2>/dev/null; then
				die "branch $branch already exists at $branch_sha, not at the expected base $expected"
			fi
		fi
		git -C "$root" worktree add --quiet "$folder" "$branch" >&2 || die "could not check out branch $branch"
		head=$(git -C "$root" rev-parse "refs/heads/$branch")
		result=adopted
	else
		git -C "$root" rev-parse --verify "\${expected}^{commit}" >/dev/null 2>&1 || die "base commit $expected not found"
		git -C "$root" worktree add --quiet --no-track -b "$branch" "$folder" "$expected" >&2 || die "could not make worktree $folder"
		head=$expected
		result=created
	fi
fi
printf '%s\\n' "result=$result" "head=$head" "folder=$folder" "branch=$branch"
`;

/**
 * Removes the worktree at `folder` if it is one of ours; git refuses uncommitted work, and its branch stays. Safe and
 * resumable: a folder already gone answers `$2` (the repository's folder recorded for it), and any folder not a
 * linked worktree under our worktrees root is refused. Prints the repository's folder.
 */
const REMOVE = `set -e
die() { printf '%s\\n' "$1" >&2; exit 1; }
folder=\${1%/}
fallback=$2
case "$folder" in "$HOME"/.pi-projects/*/*) ;; *) die "not a worktree made here" ;; esac
rest=\${folder#"$HOME"/.pi-projects/}
repo_part=\${rest%%/*}
branch_part=\${rest#*/}
case "$repo_part" in ""|.*) die "not a worktree made here" ;; esac
case "$branch_part" in ""|.*|*/*) die "not a worktree made here" ;; esac
if [ -e "$folder" ]; then
	[ -d "$folder" ] || die "not a worktree made here"
	top=$(cd "$folder" 2>/dev/null && git rev-parse --show-toplevel 2>/dev/null) || die "folder $folder is not a git worktree"
	top=$(cd "$top" && pwd -P)
	real=$(cd "$folder" && pwd -P)
	[ "$top" = "$real" ] || die "folder $folder is not a git worktree"
	common=$(cd "$folder" && git rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || die "folder $folder is not a git worktree"
	common=$(cd "$common" && pwd -P)
	gitdir=$(cd "$folder" && git rev-parse --path-format=absolute --git-dir 2>/dev/null) || die "folder $folder is not a git worktree"
	gitdir=$(cd "$gitdir" && pwd -P)
	[ "$gitdir" != "$common" ] || die "not a worktree made here"
	if [ "$(basename "$common")" = ".git" ]; then root=$(dirname "$common"); else root="$common"; fi
	root=$(cd "$root" && pwd -P)
	git -C "$root" worktree remove "$folder" >&2
	rmdir "$(dirname "$folder")" 2>/dev/null || true
	printf '%s\\n' "$root"
else
	[ -n "$fallback" ] || die "there is no worktree at $folder"
	rmdir "$(dirname "$folder")" 2>/dev/null || true
	printf '%s\\n' "$fallback"
fi
`;

/** What an inspection found of one repository, branch and desired worktree folder. */
export type WorktreePlan = {
	/** Canonical path of the repository's git common directory. */
	readonly repo: string;
	/** Canonical folder of the repository's main checkout. */
	readonly root: string;
	readonly folder: string;
	readonly branch: string;
	/** The base ref the worktree starts from (`origin/main`, or the current branch without a remote). */
	readonly base: string;
	/** The commit the worktree is expected to start at. */
	readonly baseSha: string;
	/** Whether the remote could be fetched (false: started from what was last fetched). */
	readonly fresh: boolean;
	/** Stable id of this repository and branch. */
	readonly id: string;
	readonly folderExists: boolean;
	readonly folderIsWorktree: boolean;
	readonly folderWorktreeBranch?: string;
	readonly folderHead?: string;
	/** Whether `baseSha` is an ancestor of (or equal to) the worktree's HEAD. */
	readonly folderHasBase: boolean;
	readonly branchExists: boolean;
	readonly branchSha?: string;
	/** Whether `baseSha` is an ancestor of (or equal to) the branch's commit. */
	readonly branchHasBase: boolean;
	readonly branchWorktreePath?: string;
};

/** A provisioned (or adopted) worktree, as the tools answer it. */
export type Worktree = {
	readonly folder: string;
	readonly base: string;
	readonly baseSha: string;
	readonly fresh: boolean;
	readonly branch: string;
	readonly repo: string;
	readonly root: string;
	readonly id: string;
	readonly adopted: boolean;
};

/** Why a plan's folder or branch is already used by something else (checked before recording any intent). */
export function worktreeStructureProblem(plan: WorktreePlan): string | undefined {
	if (plan.folderIsWorktree) {
		if (plan.folderWorktreeBranch !== plan.branch)
			return `a worktree of branch ${plan.folderWorktreeBranch ?? "unknown"} is already at ${plan.folder}`;
		return undefined;
	}
	if (plan.folderExists) return `folder ${plan.folder} already exists and is not a worktree of this repository`;
	if (plan.branchWorktreePath !== undefined && plan.branchWorktreePath !== plan.folder)
		return `branch ${plan.branch} is already checked out at ${plan.branchWorktreePath}`;
	return undefined;
}

/** Why a plan's existing worktree or branch does not match the expected base (apply still checks under the lock). */
export function worktreeBaseProblem(plan: WorktreePlan, allowAhead = false): string | undefined {
	if (plan.folderIsWorktree) {
		if (allowAhead) {
			if (!plan.folderHasBase)
				return `the worktree at ${plan.folder} is not based on the expected base ${plan.baseSha}`;
		} else if (plan.folderHead !== plan.baseSha) {
			return `the worktree at ${plan.folder} already exists at ${plan.folderHead ?? "another commit"}, not at the expected base ${plan.baseSha}`;
		}
		return undefined;
	}
	if (plan.branchExists && plan.branchWorktreePath === undefined) {
		if (allowAhead) {
			if (!plan.branchHasBase)
				return `branch ${plan.branch} already exists at ${plan.branchSha ?? "another commit"}, not at the expected base ${plan.baseSha}`;
		} else if (plan.branchSha !== plan.baseSha) {
			return `branch ${plan.branch} already exists at ${plan.branchSha ?? "another commit"}, not at the expected base ${plan.baseSha}`;
		}
	}
	return undefined;
}

/** Why a plan cannot be provisioned as asked; none when it can. */
export function worktreePlanProblem(plan: WorktreePlan, allowAhead = false): string | undefined {
	return worktreeStructureProblem(plan) ?? worktreeBaseProblem(plan, allowAhead);
}

/** Reads the repository, branch and desired worktree without changing any worktree. */
export async function inspectWorktree(
	env: ExecutionEnv,
	repo: string,
	branch: string,
	context: Context,
	options: { readonly machine?: string; readonly expectedBaseSha?: string } = {},
): Promise<WorktreePlan> {
	const fields = parseFields(
		await run(env, INSPECT, [repo, branch, options.machine ?? "", options.expectedBaseSha ?? ""], context),
	);
	const text = (key: string): string => fields[key] ?? "";
	const maybe = (key: string): { readonly value?: string } => {
		const value = fields[key];
		return value === undefined || value === "" ? {} : { value };
	};
	const folderWorktreeBranch = maybe("folder_wt_branch");
	const folderHead = maybe("folder_head");
	const branchSha = maybe("branch_sha");
	const branchWorktreePath = maybe("branch_wt_path");
	return {
		repo: text("repo"),
		root: text("root"),
		folder: text("folder"),
		branch: fields.branch ?? branch,
		base: text("base"),
		baseSha: text("base_sha"),
		fresh: fields.fresh === "yes",
		id: text("id"),
		folderExists: fields.folder_exists === "yes",
		folderIsWorktree: fields.folder_in_worktrees === "yes",
		...(folderWorktreeBranch.value === undefined ? {} : { folderWorktreeBranch: folderWorktreeBranch.value }),
		...(folderHead.value === undefined ? {} : { folderHead: folderHead.value }),
		folderHasBase: fields.folder_has_base === "yes",
		branchExists: fields.branch_exists === "yes",
		...(branchSha.value === undefined ? {} : { branchSha: branchSha.value }),
		branchHasBase: fields.branch_has_base === "yes",
		...(branchWorktreePath.value === undefined ? {} : { branchWorktreePath: branchWorktreePath.value }),
	};
}

/** Creates or adopts the worktree `plan` described, refusing any mismatch; answers its HEAD and whether it was adopted. */
export async function applyWorktree(
	env: ExecutionEnv,
	plan: WorktreePlan,
	context: Context,
	options: { readonly allowAhead?: boolean } = {},
): Promise<{ readonly head: string; readonly adopted: boolean }> {
	const fields = parseFields(
		await run(
			env,
			APPLY,
			[plan.repo, plan.root, plan.branch, plan.folder, plan.baseSha, options.allowAhead === true ? "yes" : "no"],
			context,
		),
	);
	if (fields.result !== "created" && fields.result !== "adopted")
		throw invalid("args", "projects: git answered no worktree result");
	return { head: text(fields, "head"), adopted: fields.result === "adopted" };
}

/** Makes branch `branch` in a worktree of the repository at `repo`, from its remote's default branch as it is now. */
export async function makeWorktree(
	env: ExecutionEnv,
	repo: string,
	branch: string,
	context: Context,
	options: { readonly machine?: string } = {},
): Promise<Worktree> {
	const plan = await inspectWorktree(env, repo, branch, context, options);
	const problem = worktreePlanProblem(plan, false);
	if (problem !== undefined) throw invalid("args", `projects: ${problem}`);
	const applied = await applyWorktree(env, plan, context);
	return {
		folder: plan.folder,
		base: plan.base,
		baseSha: plan.baseSha,
		fresh: plan.fresh,
		branch: plan.branch,
		repo: plan.repo,
		root: plan.root,
		id: plan.id,
		adopted: applied.adopted,
	};
}

/** Removes the worktree at `folder`; its branch stays. Answers the repository's own folder. */
export async function removeWorktree(
	env: ExecutionEnv,
	folder: string,
	context: Context,
	fallbackRoot?: string,
): Promise<string> {
	return (await run(env, REMOVE, [folder, fallbackRoot ?? ""], context)).trim();
}

function parseFields(text: string): Record<string, string> {
	const fields: Record<string, string> = {};
	for (const line of text.trim().split("\n")) {
		const at = line.indexOf("=");
		if (at > 0) fields[line.slice(0, at)] = line.slice(at + 1);
	}
	return fields;
}

function text(fields: Record<string, string>, key: string): string {
	return fields[key] ?? "";
}

/** What `script` printed, run with `args`; its error's words when it fails. */
async function run(env: ExecutionEnv, script: string, args: readonly string[], context: Context): Promise<string> {
	let stdout = "";
	let stderr = "";
	const result = await env.exec(
		["sh", "-c", script, "sh", ...args],
		{
			timeout: GIT_TIMEOUT_SECONDS,
			// Never a question nobody can answer: a password, an editor.
			env: { GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: "ssh -oBatchMode=yes" },
			onOutput: (text, _context, { stream }) => {
				if (stream === "stderr") stderr = (stderr + text).slice(-OUTPUT_MAX);
				else stdout = (stdout + text).slice(-OUTPUT_MAX);
			},
		},
		context,
	);
	if (!result.ok) throw invalid("args", `projects: git didn't run: ${result.error.message}`);
	if (result.value.exitCode !== 0) throw invalid("args", `projects: ${stderr.trim() || "git failed"}`);
	return stdout;
}
