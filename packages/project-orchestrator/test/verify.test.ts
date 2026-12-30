// Revision-bound verification as pure functions: a verdict binds to a thread's exact result revision, a legacy or
// mismatched pass is stale, a failed verdict never passes, and a thread cannot verify itself.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import {
	byOf,
	canResolveThread,
	FINGERPRINT_MAX,
	failedAtRevision,
	needsVerification,
	type RevisionInput,
	resultFingerprint,
	SELF_VERIFY,
	settledRevisionCurrent,
	settledRevisionInput,
	shouldAutoArchive,
	threadNamed,
	type Verdict,
	verdictState,
	workFingerprint,
} from "../src/agents/verify.ts";

const key = (value: string) => value as ConversationKey;

const revision = (overrides: Partial<RevisionInput> = {}): RevisionInput => ({
	conversation: key("19"),
	run: "idle",
	lastActivityAt: 1_000,
	files: [],
	pulls: [],
	pullStates: {},
	...overrides,
});

it("fingerprints the target conversation and every part of its result revision", () => {
	const base = revision();
	const print = resultFingerprint(base);
	assert.match(print, /^v1:[0-9a-f]{64}$/);
	assert.ok(print.length <= FINGERPRINT_MAX);
	assert.equal(resultFingerprint({ ...base }), print, "deterministic");
	const moves: [string, Partial<RevisionInput>][] = [
		["new activity", { lastActivityAt: 1_001 }],
		["run state", { run: "failed:model" }],
		["status", { status: "ready" }],
		["file output", { files: [{ machine: "m1", path: "/tmp/a" }] }],
		["pull output", { pulls: ["https://github.com/a/b/pull/1"] }],
		[
			"pull state",
			{
				pulls: ["https://github.com/a/b/pull/1"],
				pullStates: { "https://github.com/a/b/pull/1": { state: "open", checks: "passed" } },
			},
		],
	];
	for (const [what, change] of moves) {
		assert.notEqual(resultFingerprint({ ...base, ...change }), print, `${what} changes the fingerprint`);
	}
	// Two threads with identical rows and outputs still have different revisions: a pass for A never passes B.
	assert.notEqual(resultFingerprint({ ...base, conversation: key("20") }), print);
});

it("fingerprints a thread's own work revision without external pull request check state", () => {
	const pull = "https://github.com/a/b/pull/1";
	const base = revision({
		pulls: [pull],
		pullStates: { [pull]: { state: "open", checks: "running" } },
	});
	const work = workFingerprint(base);
	assert.match(work, /^w1:[0-9a-f]{64}$/);
	assert.equal(workFingerprint({ ...base }), work, "deterministic");
	// External pull request state/checks moving is not thread work: the work fingerprint stays.
	assert.equal(workFingerprint({ ...base, pullStates: { [pull]: { state: "open", checks: "passed" } } }), work);
	assert.notEqual(
		resultFingerprint({ ...base, pullStates: { [pull]: { state: "open", checks: "passed" } } }),
		resultFingerprint(base),
	);
	for (const [what, change] of [
		["new activity", { lastActivityAt: 1_001 }],
		["run state", { run: "failed:model" }],
		["status", { status: "ready" }],
		["file output", { files: [{ machine: "m1", path: "/tmp/a" }] }],
		["a new pull request", { pulls: [pull, "https://github.com/a/b/pull/2"] }],
		["a note", { noteAt: 5 }],
	] as const) {
		assert.notEqual(workFingerprint({ ...base, ...change }), work, `${what} changes the work fingerprint`);
	}
});

it("accepts only a passed verdict bound to the current revision as a fresh pass", () => {
	const print = resultFingerprint(revision());
	const passed: Verdict = {
		verdict: "passed",
		evidence: "Tests green.",
		by: "Orchestrator",
		verifier: key("1"),
		fingerprint: print,
		at: 10,
	};
	assert.equal(verdictState(passed, print), "fresh-pass");
	assert.equal(canResolveThread(passed, print), true);
	assert.equal(verdictState(passed, resultFingerprint(revision({ lastActivityAt: 1_001 }))), "stale", "new work");
	assert.equal(verdictState(passed, undefined), "stale", "unknown revision cannot be asserted fresh");
	assert.equal(verdictState({ ...passed, fingerprint: "v1:other" }, print), "stale");
	assert.equal(verdictState({ ...passed, legacy: true, fingerprint: undefined, verifier: undefined }, print), "stale");
	assert.equal(verdictState(passed, undefined), "stale");
	assert.equal(canResolveThread(passed, resultFingerprint(revision({ conversation: key("20") }))), false);

	const failed: Verdict = { ...passed, verdict: "failed", evidence: "Missing tests." };
	assert.equal(verdictState(failed, print), "failed");
	assert.equal(canResolveThread(failed, print), false, "a failed verdict never passes, even at the same revision");
	assert.equal(verdictState(undefined, print), "none");
	// A failed verdict applies to the ready group only for the exact current result revision.
	assert.equal(failedAtRevision(failed, print), true, "bound to the current revision");
	assert.equal(failedAtRevision(failed, "v1:other"), false, "new work makes the failure stale for grouping");
	assert.equal(failedAtRevision({ ...failed, fingerprint: undefined }, print), false, "unbound legacy failure");
	assert.equal(failedAtRevision(passed, print), false, "a pass is not a failure");
});

it("words the refusal for missing, stale and failed verdicts, and the self-check refusal", () => {
	assert.match(needsVerification("Cut it"), /resolving "Cut it" needs a passed verification first/);
	assert.match(needsVerification("Cut it", "stale"), /earlier verdict is stale/);
	assert.match(needsVerification("Cut it", "failed"), /last verification failed/);
	assert.match(SELF_VERIFY, /cannot verify its own work/);
});

it("auto-archives only a passed, resting, unarchived ready-for-review thread", () => {
	const row = (overrides: Partial<SubagentRow> = {}): SubagentRow =>
		({
			conversation: key("19"),
			name: "Cut it",
			model: null,
			location: null,
			run: { kind: "idle" },
			lastActivityAt: 1_000 as SubagentRow["lastActivityAt"],
			forked: false,
			...overrides,
		}) as SubagentRow;
	const base = {
		verdict: "passed" as const,
		archived: false,
		row: row(),
		output: { files: [], pulls: [] },
		pulls: {},
	};
	// No status and no pull request: idle, not ready for review.
	assert.equal(shouldAutoArchive(base), false);
	// An explicit user hold keeps it in Ready even after its PR closed, so a pass archives it (still an exact revision).
	assert.equal(shouldAutoArchive({ ...base, held: true }), true);
	// Status ready: a passed verdict archives it.
	assert.equal(shouldAutoArchive({ ...base, output: { status: "ready", files: [], pulls: [] } }), true);
	// An open pull request is ready for review too.
	const pull = "https://github.com/a/b/pull/1";
	assert.equal(
		shouldAutoArchive({
			...base,
			output: { files: [], pulls: [pull] },
			pulls: {
				[pull]: {
					is: { state: "open", checks: "passed", title: "x" },
					at: 1 as import("@earendil-works/pi-roam/v1").EpochMs,
				},
			},
		}),
		true,
	);
	// A failed verdict, an archived thread, a busy thread (new work started) or a just-started one never archives.
	assert.equal(
		shouldAutoArchive({ ...base, verdict: "failed", output: { status: "ready", files: [], pulls: [] } }),
		false,
	);
	assert.equal(
		shouldAutoArchive({ ...base, archived: true, output: { status: "ready", files: [], pulls: [] } }),
		false,
	);
	assert.equal(
		shouldAutoArchive({
			...base,
			row: row({ run: { kind: "busy" } }),
			output: { status: "ready", files: [], pulls: [] },
		}),
		false,
	);
	// A just-started thread with no ready status and no open pull never archives (zero activity is unknown).
	assert.equal(
		shouldAutoArchive({
			...base,
			row: row({ lastActivityAt: 0 as SubagentRow["lastActivityAt"] }),
		}),
		false,
	);
	// A waiting thread is on hold, not ready, even with an open pull request.
	assert.equal(
		shouldAutoArchive({
			...base,
			output: { status: "waiting", files: [], pulls: [pull] },
			pulls: {
				[pull]: {
					is: { state: "open", checks: "passed", title: "x" },
					at: 1 as import("@earendil-works/pi-roam/v1").EpochMs,
				},
			},
		}),
		false,
	);
	// A failed run never archives even with a stale ready status.
	assert.equal(
		shouldAutoArchive({
			...base,
			row: row({ run: { kind: "failed", reason: "model" } }),
			output: { status: "ready", files: [], pulls: [] },
		}),
		false,
	);
	// A stopped run rests; a ready status there archives on a pass.
	assert.equal(
		shouldAutoArchive({
			...base,
			row: row({ run: { kind: "stopped" } }),
			output: { status: "ready", files: [], pulls: [] },
		}),
		true,
	);
});

it("fails closed at the archive boundary when the reviewed revision is no longer exact", () => {
	const reviewed = revision({ status: "ready" });
	const reviewedFingerprint = resultFingerprint(reviewed);
	const changed = revision({ status: "ready", noteAt: 2, lastActivityAt: 1_001 });
	const changedFingerprint = resultFingerprint(changed);
	assert.notEqual(changedFingerprint, reviewedFingerprint);
	const row = (): SubagentRow =>
		({
			conversation: key("19"),
			name: "Cut it",
			model: null,
			location: null,
			run: { kind: "idle" },
			lastActivityAt: 1_000 as SubagentRow["lastActivityAt"],
			forked: false,
		}) as SubagentRow;
	const base = {
		verdict: "passed" as const,
		archived: false,
		row: row(),
		output: { status: "ready" as const, files: [], pulls: [] },
		pulls: {},
		reviewedFingerprint,
	};
	const newResult = revision({
		status: "ready",
		files: [{ machine: "m1", path: "/tmp/new.ts" }],
		pulls: ["https://github.com/a/b/pull/9"],
		pullStates: { "https://github.com/a/b/pull/9": { state: "open", checks: "running" } },
	});
	const newResultFingerprint = resultFingerprint(newResult);
	assert.equal(
		shouldAutoArchive({ ...base, currentFingerprint: reviewedFingerprint }),
		true,
		"exact reviewed revision",
	);
	assert.equal(shouldAutoArchive({ ...base, currentFingerprint: changedFingerprint }), false, "changed result");
	assert.equal(shouldAutoArchive({ ...base, currentFingerprint: newResultFingerprint }), false, "new result");
	assert.equal(shouldAutoArchive({ ...base, currentFingerprint: "" }), false, "missing current revision");
	assert.equal(shouldAutoArchive({ ...base }), false, "missing current fingerprint fails closed");
	// Settlement derives only from the reviewed revision (clearing its ready status), never from changed work.
	const settled = settledRevisionInput(reviewed);
	assert.equal(settled.status, undefined);
	assert.deepEqual({ ...settled, status: reviewed.status }, reviewed);
	assert.equal(
		settledRevisionInput(changed).lastActivityAt,
		1_001,
		"changed input stays changed, not used for binding",
	);
	const expected = resultFingerprint(settledRevisionInput(reviewed));
	assert.equal(resultFingerprint(settledRevisionInput(changed)), resultFingerprint({ ...changed, status: undefined }));
	assert.notEqual(expected, resultFingerprint(settledRevisionInput(changed)));
	const settledWork = workFingerprint(settledRevisionInput(reviewed));
	assert.equal(
		settledRevisionCurrent({
			archived: true,
			fingerprint: expected,
			work: settledWork,
			expectedFingerprint: expected,
			expectedWork: settledWork,
		}),
		true,
	);
	assert.equal(
		settledRevisionCurrent({
			archived: false,
			fingerprint: expected,
			work: settledWork,
			expectedFingerprint: expected,
			expectedWork: settledWork,
		}),
		false,
		"archived:false fails the post-settle check",
	);
	assert.equal(
		settledRevisionCurrent({
			archived: true,
			fingerprint: resultFingerprint(settledRevisionInput(changed)),
			work: workFingerprint(settledRevisionInput(changed)),
			expectedFingerprint: expected,
			expectedWork: settledWork,
		}),
		false,
		"changed settled revision fails the post-settle check",
	);
});

it("names the author from the calling conversation and finds a thread by name, never main", () => {
	const now = {
		main: key("1"),
		conversations: new Map<ConversationKey, { name?: string }>([
			[key("1"), { name: "Project" }],
			[key("19"), { name: "Cut it" }],
		]),
	};
	assert.equal(byOf(now, key("1")), "Orchestrator");
	assert.equal(byOf(now, key("19")), "Cut it");
	const found = threadNamed(now, "Cut it");
	assert.equal(found?.conversation, key("19"));
	assert.notEqual(found?.conversation, now.main, "the orchestrator is a distinct verifier from the target");
	assert.equal(threadNamed(now, "Project"), undefined);
});
