// The threads list: which group a thread is in, the line it shows, search.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import type { SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import type { Place } from "../contract.ts";
import { notHere, placeLine } from "../src/agents/places.ts";
import { projectPrompt, waitsForThread } from "../src/agents/prompt.ts";
import { resultFingerprint, revisionOf, workFingerprint } from "../src/agents/verify.ts";
import { pullNow } from "../src/pull-requests/pulls.ts";
import { pullsIn } from "../src/pull-requests/pulls-in.ts";
import { activeReviewRecord, pullGroups, threadGroups, threadStanding, worktreeOf } from "../src/shared/threads.ts";

const row = (key: string, name: string, run: SubagentRow["run"], at: number): SubagentRow => ({
	conversation: key as ConversationKey,
	name,
	run,
	lastActivityAt: at as EpochMs,
	model: null,
	location: null,
	forked: false,
});

const source = {
	open: [
		row("2", "Render threads", { kind: "busy" }, 10),
		row("3", "Export comments", { kind: "idle" }, 20),
		row("4", "Test terminals", { kind: "idle" }, 30),
		row("5", "Write docs", { kind: "failed", reason: "model" }, 40),
		row("6", "Just started", { kind: "idle" }, 0),
	],
	archived: [row("7", "Data model", { kind: "idle" }, 5)],
	notes: { 3: { line: "Export works", at: 1 as EpochMs }, 4: { line: "Four layouts pass", at: 1 as EpochMs } },
	outputs: {},
	pulls: {},
	questions: new Map([
		["3", "Send resolved comments too?"],
		["7", "An old question"],
	]),
};
const tools = {
	spawn: "spawn",
	send: "send",
	stop: "stop",
	ask: "ask",
	note: "note",
	report: "report",
	addFiles: "add",
	remember: "remember",
	editMemory: "edit",
	makeWorktree: "make",
	bindWorktree: "bind",
	removeWorktree: "remove",
	verify: "verify",
	learn: "learn",
	unlearn: "unlearn",
	recallKnowledge: "recall-knowledge",
	resolveRole: "resolve-role",
	startIntent: "start-intent",
};

const names = (group: "needs" | "failed" | "working" | "idle" | "resolved", query?: string) =>
	threadGroups(source, query)
		.get(group)!
		.map(({ name }) => name);

it("groups threads by what they need", () => {
	assert.deepEqual(names("needs"), ["Export comments"]);
	assert.deepEqual(names("failed"), ["Write docs"]);
	assert.deepEqual(names("working"), ["Render threads", "Just started"]);
	assert.deepEqual(names("idle"), ["Test terminals"]);
	assert.deepEqual(names("resolved"), ["Data model"]);
});

it("shows the question over the note, and searches both names and lines", () => {
	assert.equal(threadGroups(source).get("needs")![0]!.line, "Send resolved comments too?");
	assert.deepEqual(names("idle", "layouts"), ["Test terminals"]);
	assert.deepEqual(names("working", "layouts"), []);
});

it("tells the two roles apart, and adds what a person gave the project only when there is some", () => {
	const nothing = { instructions: " ", memory: "", places: [], roles: [], pins: [], files: [] };
	const prompt = projectPrompt("orchestrator", nothing, tools);
	assert.match(prompt, /you are its orchestrator/);
	assert.doesNotMatch(prompt, /as a person wrote them|Pinned in|Also added/);
	assert.doesNotMatch(
		prompt,
		/custom view|show_artifact|tab of its own/i,
		"the removed custom-view tool is not offered",
	);
	const context = {
		instructions: "Ship it",
		memory: "- Use bun",
		places: ["hornet"],
		roles: [],
		pins: ["/w/brief.md"],
		files: ["/w/a.png"],
	};
	assert.match(
		projectPrompt("thread", context, tools),
		/You are a thread[\s\S]*Ship it[\s\S]*- Use bun[\s\S]*Pinned[\s\S]*- \/w\/brief\.md[\s\S]*- \/w\/a\.png$/,
	);
});

it("lists the project's model roles and tells the orchestrator to give a thread its role by name", () => {
	const context = {
		instructions: "",
		memory: "",
		places: [],
		roles: ["coding — Write code — default", "writing — Docs", "review — Check work (+2 backups)"],
		pins: [],
		files: [],
	};
	const text = projectPrompt("orchestrator", context, tools);
	assert.match(text, /model roles/i);
	assert.match(text, /passing `model` as the role's name/);
	assert.match(text, /backup models are tried in order/, "a role's backups are named");
	assert.match(text, /playbook/, "a role's playbook is named");
	assert.match(text, /resolve-role/, "the tool that reads a role's profile is named");
	assert.match(
		text,
		/Its model roles:\n- coding — Write code — default\n- writing — Docs\n- review — Check work \(\+2 backups\)/,
	);
	assert.match(projectPrompt("orchestrator", { ...context, roles: [] }, tools), /No model roles are set/);
	// Threads don't spawn: they are not given the role list.
	assert.doesNotMatch(projectPrompt("thread", context, tools), /Its model roles:/);
});

it("knows the calls that would hold the orchestrator", () => {
	assert.equal(waitsForThread("spawn", { once: true }, tools), true);
	assert.equal(waitsForThread("send", { wait: true }, tools), true);
	assert.equal(waitsForThread("spawn", { wait: false }, tools), false);
	assert.equal(waitsForThread("other", { wait: true }, tools), false);
});

const url = (number: number) => `https://github.com/modem-dev/hunk/pull/${number}`;
const pull = (number: number, state: "open" | "merged" | "draft") => ({
	[url(number)]: { is: { state, checks: "passed", title: `Change ${number}` } as const, at: 1 as EpochMs },
});

it("puts a resting thread where it says, or under review while a pull request of its own is open", () => {
	const with_ = (outputs: (typeof source)["outputs"], pulls: (typeof source)["pulls"] = {}) =>
		[...threadGroups({ ...source, outputs, pulls })].flatMap(([group, threads]) =>
			threads.filter(({ name }) => name === "Test terminals").map(() => group),
		);
	assert.deepEqual(with_({ 4: { status: "ready", files: [], pulls: [] } }), ["ready"]);
	assert.deepEqual(with_({ 4: { status: "waiting", files: [], pulls: [url(1)] } }, pull(1, "open")), ["waiting"]);
	assert.deepEqual(with_({ 4: { files: [], pulls: [url(1)] } }, pull(1, "open")), ["ready"]);
	assert.deepEqual(with_({ 4: { files: [], pulls: [url(1)] } }, pull(1, "merged")), ["idle"]);
});

it("names up to two pull requests of a state and counts more", () => {
	const all = [1, 2].map((n) => ({ url: url(n), number: `${n}`, is: pull(n, "open")[url(n)]!.is }));
	const merged = [3, 4, 5].map((n) => ({ url: url(n), number: `${n}`, is: pull(n, "merged")[url(n)]!.is }));
	assert.deepEqual(
		pullGroups([...merged, ...all]).map(({ state, pulls }) => [state, pulls.length]),
		[
			["open", 1],
			["open", 1],
			["merged", 3],
		],
	);
});

it("finds the pull request gh opened, and no other address", () => {
	const answer = { output: [{ type: "text", text: `Creating…\n${url(12)}\nsee ${url(9)}/files` }] };
	assert.deepEqual(pullsIn("bash", { command: "git push && gh pr create --fill" }, answer), [url(12), url(9)]);
	assert.deepEqual(pullsIn("bash", { command: "gh pr list" }, answer), []);
	assert.deepEqual(pullsIn("read", { command: "gh pr create" }, answer), []);
});

it("reads GitHub's answer, whatever it holds", () => {
	const of = (answer: object) => pullNow(JSON.stringify(answer)).is;
	assert.deepEqual(of({ state: "OPEN", isDraft: false, title: "A", statusCheckRollup: [{ conclusion: "SUCCESS" }] }), {
		state: "open",
		checks: "passed",
		title: "A",
	});
	assert.equal(of({ state: "OPEN", isDraft: true }).state, "draft");
	assert.equal(
		of({ state: "OPEN", statusCheckRollup: [{ conclusion: "", status: "IN_PROGRESS" }] }).checks,
		"running",
	);
	assert.equal(
		of({ state: "OPEN", statusCheckRollup: [{ state: "SUCCESS" }, { conclusion: "FAILURE" }] }).checks,
		"failed",
	);
	assert.equal(of({ state: "MERGED" }).state, "merged");
	assert.equal(pullNow("not json").is.state, "unknown");
});

it("keeps threads to the machines the person ticked, and says which", () => {
	const hornet = { machine: "h", name: "hornet", folder: "/home/ben" } as Place;
	assert.equal(notHere("mac", []), undefined, "none ticked: where the project runs");
	assert.equal(notHere("h", [hornet]), undefined);
	assert.match(notHere("mac", [hornet]) ?? "", /hornet: `location: \{ machine: "h", folder: "\/home\/ben" \}`/);
	assert.match(placeLine(hornet, 2), /\(2 open threads\)/);
});

it("tells only the orchestrator where to start threads", () => {
	const context = { instructions: "", memory: "", places: ["hornet: x"], roles: [], pins: [], files: [] };
	assert.doesNotMatch(projectPrompt("thread", context, tools), /hornet/);
	assert.match(projectPrompt("orchestrator", context, tools), /- hornet: x/);
});

const at = (machine: string, folder: string) => ({ machine, folder }) as Location;

it("takes a thread's own folder as its worktree, never the session's own", () => {
	const main = at("m", "/w/films");
	assert.equal(worktreeOf(null, main), undefined, "nowhere");
	assert.equal(worktreeOf(at("m", "/w/films"), main), undefined, "the session's own folder");
	assert.equal(worktreeOf(at("m", "/w/films/"), main), undefined, "spelled with a trailing separator");
	assert.deepEqual(worktreeOf(at("m", "/home/pi/.pi-projects/films/cut-trailers"), main), {
		name: "cut-trailers",
		folder: "/home/pi/.pi-projects/films/cut-trailers",
	});
	assert.deepEqual(worktreeOf(at("m", "/w/films-worktrees/fix"), main)?.name, "fix", "one a person made");
	// Another machine's plain folder is a place the person chose, not a worktree; one under the worktrees' root is.
	assert.equal(worktreeOf(at("h", "/home/ben"), main), undefined);
	assert.equal(worktreeOf(at("h", "/home/ben/.pi-projects/films/cut"), main)?.name, "cut");
	assert.equal(worktreeOf(at("m", "/home/pi/.pi-projects/.clones/acme-films"), undefined), undefined, "a clone");
	assert.equal(
		worktreeOf(at("m", "/home/pi/.pi-projects/films/cut"), undefined)?.name,
		"cut",
		"where the session works isn't known",
	);
});

it("gives a listed thread its worktree, and none to one working where the session does", () => {
	const located = (key: string, name: string, location: Location | null): SubagentRow => ({
		...row(key, name, { kind: "idle" }, 10),
		location,
	});
	const threads = threadGroups({
		...source,
		main: at("m", "/w/films"),
		open: [
			located("2", "Fix login", at("m", "/w/films")),
			located("3", "Cut trailers", at("m", "/home/pi/.pi-projects/films/cut-trailers")),
			located("4", "Nowhere", null),
		],
		archived: [],
		notes: {},
		questions: new Map(),
	}).get("idle")!;
	assert.deepEqual(
		threads.map(({ name, worktree }) => [name, worktree?.name]),
		[
			["Fix login", undefined],
			["Cut trailers", "cut-trailers"],
			["Nowhere", undefined],
		],
	);
	assert.equal(
		threads.find(({ name }) => name === "Cut trailers")?.worktree?.folder,
		"/home/pi/.pi-projects/films/cut-trailers",
	);
});

it("distinguishes awaiting AI review, a deliberate hold for the person, and failed-review rework", () => {
	const issued = row("9", "Held thread", { kind: "idle" }, 100);
	const conversation = issued.conversation;
	const output = { status: "ready" as const, files: [], pulls: [] };
	const input = revisionOf({ conversation, row: issued, output, pulls: {}, noteAt: undefined, reportAt: undefined });
	const revision = resultFingerprint(input);
	const work = workFingerprint(input);
	const hold = {
		kind: "needs-person" as const,
		reason: "Choose the design",
		by: "Orchestrator",
		fingerprint: work,
		at: 1 as EpochMs,
	};
	const failure = {
		verdict: "failed" as const,
		evidence: "Tests missing.",
		by: "Orchestrator",
		verifier: "1" as ConversationKey,
		fingerprint: revision,
		at: 1 as EpochMs,
	};
	const listed = (extra: Partial<Parameters<typeof threadGroups>[0]>) => {
		const groups = threadGroups({
			open: [issued],
			archived: [],
			notes: {},
			outputs: { [conversation]: output },
			pulls: {},
			questions: new Map(),
			...extra,
		});
		for (const [group, threads] of groups) {
			const thread = threads.find((one) => one.conversation === conversation);
			if (thread !== undefined) return { group, review: thread.review, hold: thread.hold, thread };
		}
		throw new Error("the thread was in no group");
	};
	// A thread that says ready and was not reviewed yet awaits the orchestrator's review.
	assert.equal(listed({}).group, "ready");
	assert.equal(listed({}).review, "pending");
	// A deliberate hold keeps it in Ready, marked for the person with its reason.
	const held = listed({ reviews: { [conversation]: hold } });
	assert.equal(held.group, "ready");
	assert.equal(held.review, "needs-you");
	assert.equal(held.hold?.reason, "Choose the design");
	// A failed review's changes-requested record sends it out of Ready into idle rework.
	const sentBackRecord = listed({
		reviews: {
			[conversation]: { kind: "changes-requested", by: "Orchestrator", fingerprint: work, at: 1 as EpochMs },
		},
	});
	assert.equal(sentBackRecord.group, "idle");
	assert.equal(sentBackRecord.review, "changes-requested");
	assert.equal(sentBackRecord.hold, undefined);
	// Older data without a review record: a failed verdict for the current result also sends it out of Ready.
	const sentBack = listed({ verified: { [conversation]: failure } });
	assert.equal(sentBack.group, "idle");
	assert.equal(sentBack.review, "changes-requested");
	assert.equal(sentBack.hold, undefined);
	// A failed verdict bound to an earlier result does not suppress a new ready claim (rework ready again).
	const later = listed({ verified: { [conversation]: { ...failure, fingerprint: "v1:earlier" } } });
	assert.equal(later.group, "ready");
	assert.equal(later.review, "pending");
	// A record bound to earlier work ended when that work changed: no leftover hold or failure.
	const staleHold = listed({ reviews: { [conversation]: { ...hold, fingerprint: "w1:earlier" } } });
	assert.equal(staleHold.group, "ready");
	assert.equal(staleHold.review, "pending");
	assert.equal(staleHold.hold, undefined);
	// A settled record keeps a reopened pull-request-ready thread out of Ready until new work changes its work revision.
	const settled = listed({
		reviews: { [conversation]: { kind: "settled", by: "Orchestrator", fingerprint: work, at: 1 as EpochMs } },
	});
	assert.deepEqual([settled.group, settled.review, settled.hold], ["idle", undefined, undefined]);
	// New activity changes the work revision, ending a hold and a failed review for the old result.
	const busy = { ...issued, lastActivityAt: 200 as EpochMs };
	const afterWork = threadGroups({
		open: [busy],
		archived: [],
		notes: {},
		outputs: { [conversation]: output },
		pulls: {},
		verified: { [conversation]: failure },
		reviews: {
			[conversation]: { kind: "changes-requested", by: "Orchestrator", fingerprint: work, at: 1 as EpochMs },
		},
		questions: new Map(),
	}).get("ready")![0]!;
	assert.equal(afterWork.review, "pending");
	assert.equal(afterWork.hold, undefined);
	// Waiting overrides ready, hold and a failed review; working is what its run says.
	const waitingOut = { status: "waiting" as const, files: [], pulls: [] };
	const waiting = threadStanding(
		issued,
		waitingOut,
		{},
		{ verified: failure, revision, workRevision: work, record: hold },
	);
	assert.equal(waiting.group, "waiting");
	assert.equal(waiting.review, undefined);
	const working = threadStanding(
		{ ...issued, run: { kind: "busy" } },
		output,
		{},
		{ verified: failure, revision, workRevision: work, record: hold },
	);
	assert.equal(working.group, "working");
	assert.equal(working.review, undefined);
	assert.equal(activeReviewRecord(hold, work)?.reason, "Choose the design");
	assert.equal(activeReviewRecord(hold, "w1:earlier"), undefined);
});

it("treats an open pull request as awaiting review, and a failed review or hold overrides that auto-ready", () => {
	const pull = "https://github.com/acme/films/pull/7";
	const pulls = {
		[pull]: { is: { state: "open" as const, checks: "running" as const, title: "Export" }, at: 1 as EpochMs },
	};
	const issued = row("8", "Pull thread", { kind: "idle" }, 100);
	const conversation = issued.conversation;
	const output = { files: [], pulls: [pull] };
	const input = revisionOf({ conversation, row: issued, output, pulls, noteAt: undefined, reportAt: undefined });
	const revision = resultFingerprint(input);
	const work = workFingerprint(input);
	const rest = threadStanding(issued, output, pulls, { revision, workRevision: work });
	assert.deepEqual([rest.group, rest.review], ["ready", "pending"], "no status with an open PR awaits review");
	const heldRecord = {
		kind: "needs-person" as const,
		reason: "Approve the copy",
		by: "Orchestrator",
		fingerprint: work,
		at: 1 as EpochMs,
	};
	const held = threadStanding(issued, output, pulls, { revision, workRevision: work, record: heldRecord });
	assert.deepEqual([held.group, held.review, held.hold?.reason], ["ready", "needs-you", "Approve the copy"]);
	const failedRecord = { kind: "changes-requested" as const, by: "Orchestrator", fingerprint: work, at: 1 as EpochMs };
	const failed = threadStanding(issued, output, pulls, {
		revision,
		workRevision: work,
		record: failedRecord,
		verified: {
			verdict: "failed",
			evidence: "Fails the check.",
			by: "Orchestrator",
			verifier: "1" as ConversationKey,
			fingerprint: revision,
			at: 1 as EpochMs,
		},
	});
	assert.deepEqual([failed.group, failed.review], ["idle", "changes-requested"]);
	// GitHub check state moving does not end the hold or the changes-requested state: work did not change.
	const checksMoved = {
		[pull]: { is: { state: "open" as const, checks: "passed" as const, title: "Export" }, at: 2 as EpochMs },
	};
	const movedInput = revisionOf({
		conversation,
		row: issued,
		output,
		pulls: checksMoved,
		noteAt: undefined,
		reportAt: undefined,
	});
	assert.notEqual(resultFingerprint(movedInput), revision, "external check state moves the verification fingerprint");
	assert.equal(workFingerprint(movedInput), work, "but not the thread's own work revision");
	const heldAfter = threadStanding(issued, output, checksMoved, {
		revision: resultFingerprint(movedInput),
		workRevision: workFingerprint(movedInput),
		record: heldRecord,
	});
	assert.deepEqual([heldAfter.group, heldAfter.review], ["ready", "needs-you"]);
	const failedAfter = threadStanding(issued, output, checksMoved, {
		revision: resultFingerprint(movedInput),
		workRevision: workFingerprint(movedInput),
		record: failedRecord,
	});
	assert.deepEqual([failedAfter.group, failedAfter.review], ["idle", "changes-requested"]);
	// An explicit hold on a pull-request-only ready thread stays visible in Ready after the PR closes externally while
	// the work revision is unchanged; clearing the hold is an explicit removal transition and returns it to idle.
	const closedPulls = {
		[pull]: { is: { state: "closed" as const, checks: "passed" as const, title: "Export" }, at: 3 as EpochMs },
	};
	const closedInput = revisionOf({
		conversation,
		row: issued,
		output,
		pulls: closedPulls,
		noteAt: undefined,
		reportAt: undefined,
	});
	assert.equal(workFingerprint(closedInput), work, "PR closing is not thread work");
	assert.notEqual(resultFingerprint(closedInput), revision, "but it changes the full result fingerprint");
	const heldClosed = threadStanding(issued, output, closedPulls, {
		revision: resultFingerprint(closedInput),
		workRevision: workFingerprint(closedInput),
		record: heldRecord,
	});
	assert.deepEqual(
		[heldClosed.group, heldClosed.review, heldClosed.hold?.reason],
		["ready", "needs-you", "Approve the copy"],
	);
	const clearedClosed = threadStanding(issued, output, closedPulls, {
		revision: resultFingerprint(closedInput),
		workRevision: workFingerprint(closedInput),
	});
	assert.deepEqual([clearedClosed.group, clearedClosed.review], ["idle", undefined]);
	const failedClosed = threadStanding(issued, output, closedPulls, {
		revision: resultFingerprint(closedInput),
		workRevision: workFingerprint(closedInput),
		record: failedRecord,
	});
	assert.deepEqual([failedClosed.group, failedClosed.review], ["idle", "changes-requested"]);
	// A passed archive's settled record keeps a reopened open pull request out of Ready at the same work revision.
	const settledAfter = threadStanding(issued, output, checksMoved, {
		revision: resultFingerprint(movedInput),
		workRevision: workFingerprint(movedInput),
		record: { kind: "settled", by: "Orchestrator", fingerprint: work, at: 2 as EpochMs },
	});
	assert.deepEqual([settledAfter.group, settledAfter.review, settledAfter.hold], ["idle", undefined, undefined]);
	// New work makes the settled record stale, so a reopened ready result awaits review again.
	const reworkedRow = { ...issued, lastActivityAt: 200 as EpochMs };
	const reworkedInput = revisionOf({
		conversation,
		row: reworkedRow,
		output,
		pulls: checksMoved,
		noteAt: undefined,
		reportAt: undefined,
	});
	const reworked = threadStanding(reworkedRow, output, checksMoved, {
		revision: resultFingerprint(reworkedInput),
		workRevision: workFingerprint(reworkedInput),
		record: { kind: "settled", by: "Orchestrator", fingerprint: work, at: 2 as EpochMs },
	});
	assert.deepEqual([reworked.group, reworked.review], ["ready", "pending"]);
});

it("derives Changes requested and settled readiness from the single verdict value", () => {
	const pull = "https://github.com/acme/films/pull/7";
	const openPulls = {
		[pull]: { is: { state: "open" as const, checks: "running" as const, title: "Export" }, at: 1 as EpochMs },
	};
	const closedPulls = {
		[pull]: { is: { state: "closed" as const, checks: "passed" as const, title: "Export" }, at: 2 as EpochMs },
	};
	const issued = row("12", "Verdict thread", { kind: "idle" }, 100);
	const conversation = issued.conversation;
	const output = { status: "ready" as const, files: [], pulls: [pull] };
	const openInput = revisionOf({
		conversation,
		row: issued,
		output,
		pulls: openPulls,
		noteAt: undefined,
		reportAt: undefined,
	});
	const closedInput = revisionOf({
		conversation,
		row: issued,
		output,
		pulls: closedPulls,
		noteAt: undefined,
		reportAt: undefined,
	});
	const work = workFingerprint(openInput);
	assert.equal(workFingerprint(closedInput), work, "external PR state is not thread work");
	const failedVerdict = {
		verdict: "failed" as const,
		evidence: "Missing checks.",
		by: "Orchestrator",
		verifier: "1" as ConversationKey,
		fingerprint: resultFingerprint(openInput),
		workFingerprint: work,
		at: 1 as EpochMs,
	};
	const failedAfterDrift = threadStanding(issued, output, closedPulls, {
		revision: resultFingerprint(closedInput),
		workRevision: work,
		verified: failedVerdict,
	});
	assert.deepEqual([failedAfterDrift.group, failedAfterDrift.review], ["idle", "changes-requested"]);
	const passedVerdict = {
		verdict: "passed" as const,
		evidence: "Checked.",
		by: "Orchestrator",
		verifier: "1" as ConversationKey,
		fingerprint: resultFingerprint(openInput),
		workFingerprint: work,
		at: 2 as EpochMs,
	};
	const settled = threadStanding(issued, output, openPulls, {
		revision: resultFingerprint(openInput),
		workRevision: work,
		verified: passedVerdict,
	});
	assert.deepEqual(
		[settled.group, settled.review],
		["idle", undefined],
		"fresh pass settles without clearing outputs",
	);
	const afterNewWorkInput = revisionOf({
		conversation,
		row: { ...issued, lastActivityAt: 200 as EpochMs },
		output,
		pulls: openPulls,
		noteAt: undefined,
		reportAt: undefined,
	});
	const afterNewWork = threadStanding({ ...issued, lastActivityAt: 200 as EpochMs }, output, openPulls, {
		revision: resultFingerprint(afterNewWorkInput),
		workRevision: workFingerprint(afterNewWorkInput),
		verified: passedVerdict,
	});
	assert.deepEqual([afterNewWork.group, afterNewWork.review], ["ready", "pending"]);
});
