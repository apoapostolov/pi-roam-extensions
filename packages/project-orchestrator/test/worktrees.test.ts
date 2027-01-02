// A thread's worktree in a real repository: canonical identity for repositories and branches, resumable create and
// adopt, conflict refusals, and removal that keeps uncommitted work and other folders safe.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readlinkSync,
	realpathSync,
	rmSync,
	symlinkSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	applyWorktree,
	BRANCH_PATTERN,
	inspectWorktree,
	keepingAlive,
	makeWorktree,
	REPO_PATTERN,
	removeWorktree,
	worktreePlanProblem,
} from "../src/agents/worktrees.ts";

let base: string;
let origin: string;
let repo: string;
/** Extra environment for the next commands, as the lock's test overrides its wait. */
let extraEnv: Record<string, string> = {};
const git = (cwd: string, ...args: string[]) =>
	execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" }).trim();

/** An environment that runs commands here, with a home of its own. */
const env = {
	exec: async (argv: readonly string[], options: { env?: object; onOutput?: (...args: unknown[]) => void }) => {
		const [program, ...args] = argv;
		const ran = spawnSync(program!, args, {
			env: { ...process.env, ...options.env, HOME: join(base, "home"), ...extraEnv },
		});
		options.onOutput?.(String(ran.stdout), context, { stream: "stdout" });
		options.onOutput?.(String(ran.stderr), context, { stream: "stderr" });
		return { ok: true, value: { exitCode: ran.status } };
	},
} as unknown as Parameters<typeof makeWorktree>[0];

/** An environment running commands asynchronously, so two worktree operations really race; with its own env overrides. */
const envAsync = (overrides: Record<string, string> = {}) =>
	({
		exec: (argv: readonly string[], options: { env?: object; onOutput?: (...args: unknown[]) => void }) =>
			new Promise((resolve) => {
				const [program, ...args] = argv;
				const child = spawn(program!, args, {
					env: {
						...process.env,
						...options.env,
						HOME: join(base, "home"),
						...extraEnv,
						...overrides,
					},
				});
				child.stdout.on("data", (data) => options.onOutput?.(String(data), context, { stream: "stdout" }));
				child.stderr.on("data", (data) => options.onOutput?.(String(data), context, { stream: "stderr" }));
				child.on("close", (code) => resolve({ ok: true, value: { exitCode: code } }));
			}),
	}) as unknown as Parameters<typeof makeWorktree>[0];

/** The APPLY lock's name for `branch`: a hash of the repository's common dir and the branch. */
function lockName(branch: string): string {
	const common = join(repo, ".git");
	return spawnSync("git", ["hash-object", "--stdin"], {
		input: `${common}\n${branch}`,
		encoding: "utf8",
	})
		.stdout.trim()
		.slice(0, 16);
}

/** The APPLY lock's folder for `branch`, named as the script hashes the repository's common dir and the branch. */
function lockOf(branch: string): string {
	return join(base, "home/.pi-projects/.locks", lockName(branch));
}

/** A lock left by the current code: a symbolic link to its owner record `pid.random`. */
function staleLink(branch: string, pid: number, rand = 7): string {
	const lock = lockOf(branch);
	mkdirSync(dirname(lock), { recursive: true });
	symlinkSync(`${pid}.${rand}`, lock);
	return lock;
}

/** Waits (up to five seconds) until `path` exists. */
async function untilFile(path: string): Promise<void> {
	const deadline = Date.now() + 5_000;
	while (!existsSync(path)) {
		if (Date.now() > deadline) throw new Error(`timed out waiting for ${path}`);
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
}

/** Leaves a lock behind as an older operation would: the folder and, when given, its owner file (pid, token, at). */
function staleLock(
	branch: string,
	owner?: { readonly pid: number; readonly at: number; readonly token?: string },
): string {
	const lock = lockOf(branch);
	mkdirSync(lock, { recursive: true });
	if (owner !== undefined)
		writeFileSync(join(lock, "owner"), `pid=${owner.pid}\ntoken=${owner.token ?? "someone.1"}\nat=${owner.at}\n`);
	return lock;
}

/** A process id that is certainly dead: the shell that printed it has exited. */
function deadPid(): number {
	const ran = spawnSync("sh", ["-c", "echo $$"], { encoding: "utf8" });
	return Number(ran.stdout.trim());
}

beforeEach(() => {
	extraEnv = {};
	base = realpathSync(mkdtempSync(join(tmpdir(), "pi-projects-git-")));
	origin = join(base, "origin");
	execFileSync("git", ["init", "-q", "-b", "main", origin]);
	writeFileSync(join(origin, "a.txt"), "one\n");
	git(origin, "add", ".");
	git(origin, "commit", "-qm", "one");
	repo = join(base, "films");
	execFileSync("git", ["clone", "-q", origin, repo]);
	// The remote moves on, and the clone has work of its own on another branch.
	writeFileSync(join(origin, "b.txt"), "two\n");
	git(origin, "add", ".");
	git(origin, "commit", "-qm", "two");
	git(repo, "checkout", "-qb", "mine");
	writeFileSync(join(repo, "a.txt"), "changed\n");
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

it("starts from the remote's newest default branch and leaves the repository's own work alone", async () => {
	const made = await makeWorktree(env, repo, "threads/trailer", context);
	assert.equal(made.folder.startsWith(join(base, "home/.pi-projects/films-")), true);
	assert.equal(made.folder.endsWith("/threads~trailer"), true);
	assert.equal(made.base, "origin/main");
	assert.equal(made.fresh, true);
	assert.equal(made.branch, "threads/trailer");
	assert.equal(made.repo, join(base, "films/.git"));
	assert.equal(made.root, join(base, "films"));
	assert.equal(made.adopted, false);
	assert.match(made.baseSha, /^[0-9a-f]{40}$/);
	assert.ok(existsSync(join(made.folder, "b.txt")), "the newest commit");
	assert.equal(git(made.folder, "branch", "--show-current"), "threads/trailer");
	assert.equal(git(repo, "status", "--short"), "M a.txt");
	assert.equal(git(repo, "branch", "--show-current"), "mine", "the repository's own checkout stays put");
});

it("keys repositories by canonical common dir and branches by encoded path, so neither collides", async () => {
	const twin = join(base, "other", "films");
	mkdirSync(dirname(twin), { recursive: true });
	execFileSync("git", ["clone", "-q", origin, twin]);
	const slash = await makeWorktree(env, repo, "team/foo-bar", context);
	const dash = await makeWorktree(env, repo, "team-foo/bar", context);
	const elsewhere = await makeWorktree(env, twin, "team/foo-bar", context);
	assert.notEqual(slash.folder, dash.folder, "team/foo-bar and team-foo/bar are different folders");
	assert.ok(slash.folder.endsWith("/team~foo-bar"));
	assert.ok(dash.folder.endsWith("/team-foo~bar"));
	assert.notEqual(slash.id, dash.id);
	assert.notEqual(elsewhere.folder, slash.folder, "same-named repositories in different roots differ");
	assert.notEqual(elsewhere.id, slash.id);
	assert.equal(git(slash.folder, "branch", "--show-current"), "team/foo-bar");
	assert.equal(git(dash.folder, "branch", "--show-current"), "team-foo/bar");
});

it("adopts an exact existing worktree idempotently, resumes a branch at the base, and refuses mismatches", async () => {
	const first = await makeWorktree(env, repo, "retry", context);
	const again = await makeWorktree(env, repo, "retry", context);
	assert.equal(again.folder, first.folder);
	assert.equal(again.baseSha, first.baseSha);
	assert.equal(again.id, first.id);
	assert.equal(again.adopted, true, "the second call adopts the exact existing worktree");

	// A branch left without its worktree at the expected base is attached instead of refused.
	git(repo, "branch", "stranded", first.baseSha);
	const resumed = await makeWorktree(env, repo, "stranded", context);
	assert.equal(resumed.adopted, true);
	assert.equal(git(resumed.folder, "branch", "--show-current"), "stranded");

	// A folder already there, not a worktree of this repository, is never overwritten.
	const planned = await inspectWorktree(env, repo, "free", context);
	mkdirSync(planned.folder, { recursive: true });
	await assert.rejects(makeWorktree(env, repo, "free", context), /already exists and is not a worktree/);

	// A branch at another commit conflicts.
	git(repo, "branch", "stale");
	await assert.rejects(makeWorktree(env, repo, "stale", context), /branch stale already exists/);

	// Another branch's worktree at the desired folder conflicts.
	const wanted = await inspectWorktree(env, repo, "wanted", context);
	git(repo, "worktree", "add", "--quiet", "--no-track", "-b", "intruder", wanted.folder, first.baseSha);
	await assert.rejects(makeWorktree(env, repo, "wanted", context), /worktree of branch intruder is already at/);

	// A worktree with commits after its base is adopted only by an idempotent retry (allow ahead), never as new.
	const moved = await makeWorktree(env, repo, "moved", context);
	writeFileSync(join(moved.folder, "work.txt"), "work\n");
	git(moved.folder, "add", ".");
	git(moved.folder, "commit", "-qm", "work");
	await assert.rejects(makeWorktree(env, repo, "moved", context), /not at the expected base/);
	const adopting = await inspectWorktree(env, repo, "moved", context, { expectedBaseSha: moved.baseSha });
	assert.equal(
		worktreePlanProblem(adopting, true),
		undefined,
		"an existing owner may adopt commits ahead of its base",
	);
	assert.equal(worktreePlanProblem(adopting, false)?.includes("not at the expected base"), true);
	const applied = await applyWorktree(env, adopting, context, { allowAhead: true });
	assert.equal(applied.adopted, true);
});

it("removes a worktree only once its work is committed, is resumable, and never touches another folder", async () => {
	const { folder } = await makeWorktree(env, repo, "cut", context);
	writeFileSync(join(folder, "c.txt"), "three\n");
	await assert.rejects(removeWorktree(env, folder, context), /untracked|modified/);
	git(folder, "add", ".");
	git(folder, "commit", "-qm", "three");
	assert.equal(await removeWorktree(env, folder, context), repo, "back to the repository");
	assert.equal(existsSync(folder), false);
	assert.match(git(repo, "log", "-1", "--format=%s", "cut"), /three/, "the branch stays");
	assert.equal(
		await removeWorktree(env, folder, context, repo),
		repo,
		"retrying after removal returns the repository",
	);
	await assert.rejects(removeWorktree(env, folder, context), /there is no worktree/);
	await assert.rejects(removeWorktree(env, repo, context), /not a worktree made here/);
	const manual = join(base, "home/.pi-projects/plain/manual");
	mkdirSync(manual, { recursive: true });
	await assert.rejects(removeWorktree(env, manual, context), /not a git worktree/);
});

it("clones a repository named by its address, once per machine, from either spelling of the same remote", async () => {
	mkdirSync(join(base, "home"));
	// GitHub, for this test, is the repository next door.
	writeFileSync(
		join(base, "home/.gitconfig"),
		`[url "${join(base, "origin")}"]\n\tinsteadOf = https://github.com/acme/films.git\n\tinsteadOf = git@github.com:Acme/Films.git\n`,
	);
	const first = await makeWorktree(env, "https://github.com/acme/films.git", "one", context);
	assert.ok(first.folder.startsWith(join(base, "home/.pi-projects/acme-films-")));
	assert.ok(first.folder.endsWith("/one"));
	assert.ok(existsSync(join(first.folder, "b.txt")));
	const second = await makeWorktree(env, "https://github.com/acme/films.git", "two", context);
	assert.equal(git(second.folder, "branch", "--show-current"), "two");
	const ssh = await makeWorktree(env, "git@github.com:Acme/Films.git", "three", context);
	assert.equal(dirname(ssh.folder), dirname(first.folder), "the same canonical remote shares one clone");
	assert.equal(git(ssh.folder, "branch", "--show-current"), "three");
	for (const good of ["https://github.com/acme/films", "git@github.com:acme/films.git"])
		assert.match(good, new RegExp(REPO_PATTERN));
	for (const bad of ["https://evil.com/a/b", "https://github.com/a/b/../c", "ext::sh -c x"])
		assert.doesNotMatch(bad, new RegExp(REPO_PATTERN));
});

it("takes over a dead or ownerless APPLY lock, never a live owner's, and never removes another owner's lock", async () => {
	const now = Math.floor(Date.now() / 1000);
	// A dead owner's symlink lock (the current form: the owner record is the link itself) is taken over at once.
	const dead = deadPid();
	const deadLink = staleLink("dead-link", dead);
	const viaLink = await makeWorktree(env, repo, "dead-link", context);
	assert.equal(lstatSync(deadLink, { throwIfNoEntry: false }), undefined, "the dead owner's lock is gone");
	assert.equal(git(viaLink.folder, "branch", "--show-current"), "dead-link");

	// A directory lock an older code left behind: a dead owner in its owner file or no owner at all past the grace.
	const deadLock = staleLock("dead-owner", { pid: dead, at: now });
	const made = await makeWorktree(env, repo, "dead-owner", context);
	assert.equal(existsSync(deadLock), false, "the stale directory lock is gone after the operation");
	assert.equal(git(made.folder, "branch", "--show-current"), "dead-owner");

	const bareLock = staleLock("no-owner");
	const past = new Date(Date.now() - 5_000);
	utimesSync(bareLock, past, past);
	const bare = await makeWorktree(env, repo, "no-owner", context);
	assert.equal(existsSync(bareLock), false);
	assert.equal(git(bare.folder, "branch", "--show-current"), "no-owner");

	// A live owner's lock is never reclaimed, however old it looks: the waiter refuses naming the pid and leaves the
	// owner record exactly as it was, also as its own exit trap runs.
	const live = staleLink("live-owner", process.pid, 42);
	const before = readlinkSync(live);
	extraEnv = { PROJECT_ORCHESTRATOR_WORKTREE_LOCK_TRIES: "4" };
	try {
		await assert.rejects(
			makeWorktree(env, repo, "live-owner", context),
			new RegExp(`another worktree operation is in progress for live-owner \\(held by pid ${process.pid}\\)`),
		);
	} finally {
		extraEnv = {};
	}
	assert.equal(readlinkSync(live), before, "a waiter's exit does not remove another owner's lock");
	assert.equal(git(repo, "branch", "--list", "live-owner"), "", "nothing was created while the lock was held");
	rmSync(live);

	// Concurrent waiters race for one stale lock: the takeover is atomic, so both operations finish (one makes the
	// worktree, the other adopts it) and neither removes the other's lock nor leaves a gate or tombstone behind.
	for (let round = 0; round < 3; round++) {
		const branch = `raced-${round}`;
		const raced = staleLink(branch, dead);
		const [first, second] = await Promise.all([
			makeWorktree(envAsync(), repo, branch, context),
			makeWorktree(envAsync(), repo, branch, context),
		]);
		assert.equal(first.id, second.id);
		assert.equal(first.folder, second.folder);
		assert.deepEqual(
			[first.adopted, second.adopted].sort(),
			[false, true],
			"one operation created the worktree, the other adopted it",
		);
		assert.equal(lstatSync(raced, { throwIfNoEntry: false }), undefined, "no lock is left after the race");
		assert.equal(git(first.folder, "branch", "--show-current"), branch);
		const leftovers = readdirSync(join(base, "home/.pi-projects/.locks")).filter((name) =>
			name.startsWith(lockName(branch)),
		);
		assert.deepEqual(leftovers, [], `no lock, gate or tombstone left for ${branch}`);
	}
});

it("never lets a paused acquirer take over a live owner's lock or delete its successor's lock, and fences the critical section", async () => {
	const branch = "paused";
	const waitA = join(base, "pause-a");
	const waitB = join(base, "pause-b");
	// A pauses before it takes the lock (so no lock exists yet); B takes the lock and pauses while it owns it, its
	// owner record already published atomically with the ln -s (there is no ownerless lock to take over).
	const a = makeWorktree(
		envAsync({
			PROJECT_ORCHESTRATOR_WORKTREE_TEST_PAUSE_ACQUIRE: waitA,
			PROJECT_ORCHESTRATOR_WORKTREE_LOCK_TRIES: "4",
		}),
		repo,
		branch,
		context,
	);
	let aDone = false;
	void a.then(
		() => {
			aDone = true;
		},
		() => {
			aDone = true;
		},
	);
	await untilFile(waitA);
	const b = makeWorktree(envAsync({ PROJECT_ORCHESTRATOR_WORKTREE_TEST_PAUSE_OWNER: waitB }), repo, branch, context);
	await untilFile(waitB);
	const lock = lockOf(branch);
	assert.equal(lstatSync(lock).isSymbolicLink(), true, "the lock is the owner record itself");
	const heldByB = readlinkSync(lock);
	const bPid = Number(heldByB.split(".")[0]);
	assert.ok(bPid > 0, "the symlink names the owner's process");
	// Resume A while B still holds the lock: A cannot take the live lock over, must not create a worktree and its
	// exit cleanup must leave B's owner record untouched.
	writeFileSync(`${waitA}.go`, "");
	await assert.rejects(
		a,
		new RegExp(`another worktree operation is in progress for ${branch} \\(held by pid ${bPid}\\)`),
	);
	assert.equal(aDone, true);
	assert.equal(lstatSync(lock).isSymbolicLink(), true, "A did not remove B's lock");
	assert.equal(readlinkSync(lock), heldByB, "B's owner record is unchanged");
	// Resume B: it still owns its lock, finishes, and releases it.
	writeFileSync(`${waitB}.go`, "");
	const made = await b;
	assert.equal(made.adopted, false);
	assert.equal(git(made.folder, "branch", "--show-current"), branch);
	assert.equal(lstatSync(lock, { throwIfNoEntry: false }), undefined, "B released its own lock");

	// The reverse order: a waiter paused before acquiring adopts the finished owner's worktree once the lock is free.
	const secondBranch = "paused-after";
	const waitAgain = join(base, "pause-again");
	const paused = makeWorktree(
		envAsync({ PROJECT_ORCHESTRATOR_WORKTREE_TEST_PAUSE_ACQUIRE: waitAgain }),
		repo,
		secondBranch,
		context,
	);
	await untilFile(waitAgain);
	const owner = await makeWorktree(envAsync(), repo, secondBranch, context);
	assert.equal(owner.adopted, false);
	writeFileSync(`${waitAgain}.go`, "");
	const waiter = await paused;
	assert.equal(waiter.adopted, true, "the waiter adopts the worktree the first owner made");
	assert.equal(waiter.folder, owner.folder);

	// A lock replaced by a successor while this attempt is paused as owner: the fence refuses to act and the exit
	// cleanup leaves the successor's lock alone.
	const thirdBranch = "paused-successor";
	const waitFence = join(base, "pause-fence");
	const fenced = makeWorktree(
		envAsync({ PROJECT_ORCHESTRATOR_WORKTREE_TEST_PAUSE_OWNER: waitFence }),
		repo,
		thirdBranch,
		context,
	);
	await untilFile(waitFence);
	const fenceLock = lockOf(thirdBranch);
	const successor = `424242.${Date.now()}`;
	rmSync(fenceLock);
	symlinkSync(successor, fenceLock);
	writeFileSync(`${waitFence}.go`, "");
	await assert.rejects(fenced, /the worktree lock was lost before acting for paused-successor/);
	assert.equal(lstatSync(fenceLock).isSymbolicLink(), true, "the successor's lock was not removed");
	assert.equal(readlinkSync(fenceLock), successor, "the successor's owner record is untouched");
	assert.equal(git(repo, "branch", "--list", thirdBranch), "", "the fenced attempt created no worktree");
	rmSync(fenceLock);
});

it("renews a removal hold while its work runs and stops renewing once it settles", async () => {
	let renewals = 0;
	let running = true;
	const value = await keepingAlive(
		async () => {
			await new Promise((resolve) => setTimeout(resolve, 150));
			running = false;
			return "done";
		},
		async () => {
			renewals += 1;
		},
		20,
	);
	assert.equal(value, "done");
	assert.ok(renewals >= 2, `the hold was renewed while the work ran (${renewals} renewals)`);
	const atSettle = renewals;
	await new Promise((resolve) => setTimeout(resolve, 80));
	assert.equal(running, false);
	assert.equal(renewals, atSettle, "no renewal runs after the work settled");
	await assert.rejects(
		keepingAlive(
			async () => {
				throw new Error("git refused");
			},
			async () => {
				renewals += 1;
			},
			10,
		),
		/git refused/,
	);
	const afterFailure = renewals;
	await new Promise((resolve) => setTimeout(resolve, 60));
	assert.equal(renewals, afterFailure, "no renewal runs after the work failed");
});

it("never overlaps worktree hold renewals when the server is slow", async (t) => {
	t.mock.timers.enable({ apis: ["setInterval"] });
	const work = Promise.withResolvers<string>();
	const renewal = Promise.withResolvers<void>();
	let calls = 0;
	const result = keepingAlive(
		() => work.promise,
		() => {
			calls += 1;
			return renewal.promise;
		},
		10,
	);
	try {
		t.mock.timers.tick(10);
		t.mock.timers.tick(10);
		assert.equal(calls, 1, "a pending renewal already owns this tick");
		renewal.resolve();
		await Promise.resolve();
		t.mock.timers.tick(10);
		assert.equal(calls, 2, "the next tick can renew after the old one completes");
	} finally {
		renewal.resolve();
		work.resolve("done");
		await result;
	}
});

it("takes no branch git or a shell would read as something else", () => {
	const pattern = new RegExp(BRANCH_PATTERN);
	for (const good of ["fix-login", "threads/v1.2_x"]) assert.match(good, pattern);
	for (const bad of ["-D", "a b", "a;b", "../x", "a//b", "a/"]) assert.doesNotMatch(bad, pattern);
});
