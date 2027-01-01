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
	needsVerification,
	type RevisionInput,
	resultFingerprint,
	SELF_VERIFY,
	shouldAutoArchive,
	threadNamed,
	type Verdict,
	verdictState,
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
	// A just-started thread with no ready status and no open pull never archives.
	assert.equal(
		shouldAutoArchive({
			...base,
			row: row({ lastActivityAt: 0 as SubagentRow["lastActivityAt"] }),
		}),
		false,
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
