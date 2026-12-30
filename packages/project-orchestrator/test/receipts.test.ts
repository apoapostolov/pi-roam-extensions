// Dispatch/result receipts as pure data: the synchronous SHA-256 matches Node's, dispatch updates keep provenance and
// clear stale profiles, a review request keeps the dispatch, receipts stay bounded, and the action names what is left.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import type { Receipt, ReceiptDispatch, Receipts, Worktree } from "../contract.ts";
import { RECEIPTS_KEPT } from "../contract.ts";
import { resultFingerprint, revisionOf, verdictState } from "../src/agents/verify.ts";
import { keepReceipt, receiptAction, withDispatch, withReviewRequest } from "../src/shared/receipts.ts";
import { sha256Hex } from "../src/shared/sha256.ts";
import { threadGroups } from "../src/shared/threads.ts";

const key = (value: string) => value as ConversationKey;
const model = (id: string): ModelChoice => ({ provider: "prov", model: id, thinking: "high" }) as ModelChoice;
const at = (value: number) => value as EpochMs;

it("hashes the same SHA-256 as Node's crypto for short, multi-block and repeated input", () => {
	assert.equal(sha256Hex(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
	assert.equal(sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
	for (const text of ["a".repeat(55), "a".repeat(56), "a".repeat(64), "x".repeat(1_000), '{"v":1,"任务":"ok"}']) {
		assert.equal(sha256Hex(text), createHash("sha256").update(text).digest("hex"));
	}
	// The revision fingerprint built on it stays a v1 hex hash and is deterministic.
	const revision = revisionOf({
		conversation: key("19"),
		row: { run: { kind: "idle" }, lastActivityAt: at(1_000) } as Pick<SubagentRow, "run" | "lastActivityAt">,
		output: { status: "ready", files: [{ machine: "m" as never, path: "/w/a" as never }], pulls: [] },
		pulls: {},
	});
	assert.match(resultFingerprint(revision), /^v1:[0-9a-f]{64}$/);
	assert.equal(verdictState(undefined, resultFingerprint(revision)), "none");
});

it("replaces a dispatch profile while keeping provenance, location and a review request", () => {
	const first: ReceiptDispatch = {
		dispatch: "spawn",
		requester: { conversation: key("1"), kind: "orchestrator" },
		route: {
			via: "explicit-role",
			role: "coding",
			requested: model("m-one"),
			chosen: model("m-two"),
			fallback: 1,
			inventory: "known",
		},
		tools: { names: ["read", "bash"], policy: "advisory" },
		skills: { names: ["requesting-code-review"], delivery: "guidance-only" },
		playbook: true,
		location: { machine: "m" as never, folder: "/w/cut" as never },
	};
	const initial = withDispatch(undefined, first, at(100));
	assert.equal(initial.at, 100);
	assert.equal(initial.dispatch, "spawn");
	assert.equal(initial.review, undefined);
	const reviewed = withReviewRequest(
		initial,
		{ at: at(150), by: { kind: "person", person: "p1" as never, name: "Ann" } },
		at(150),
	);
	const updated = withDispatch(
		reviewed,
		{
			dispatch: "update",
			requester: { conversation: key("99"), kind: "thread", name: "Updater" },
			location: { machine: "m" as never, folder: "/w/elsewhere" as never },
			route: { via: "follow-model", inventory: "unknown" },
		},
		at(200),
	);
	assert.equal(updated.dispatch, "update", "the dispatch kind follows the latest dispatch");
	assert.equal(updated.route?.via, "follow-model");
	assert.equal(updated.playbook, undefined, "an update clears the spawn-only playbook flag");
	assert.equal(updated.tools, undefined, "an old advisory tool list is cleared");
	assert.equal(updated.skills, undefined, "old skill guidance is cleared");
	assert.equal(updated.playbook, undefined);
	assert.equal(updated.location?.folder, "/w/cut", "the spawn's start location stays on an update");
	assert.equal(updated.requester?.kind, "orchestrator");
	assert.equal(updated.requester?.conversation, key("1"), "an update never overwrites the original requester");
	assert.equal(updated.review?.by?.kind, "person", "a review request survives an update");
	// A review on a thread without any receipt creates a review-only one.
	const onlyReview = withReviewRequest(undefined, { at: at(10) }, at(10));
	assert.equal(onlyReview.route, undefined);
	assert.equal(onlyReview.dispatch, undefined, "a review request is not a dispatch");
	assert.equal(onlyReview.review?.at, 10);
});

it("keeps the newest receipts and drops the oldest past the cap", () => {
	let all: Receipts = {};
	for (let n = 0; n < RECEIPTS_KEPT + 2; n++) {
		const receipt: Receipt = { at: at(n + 1) };
		all = keepReceipt(all, key(String(n)), receipt);
	}
	const keys = Object.keys(all);
	assert.equal(keys.length, RECEIPTS_KEPT);
	assert.equal(all["0"], undefined, "the oldest was dropped");
	assert.equal(all[String(RECEIPTS_KEPT + 1)]?.at, RECEIPTS_KEPT + 2, "the newest stayed");
	// Rewriting an existing conversation replaces it in place and stays within the cap.
	all = keepReceipt(all, key("1"), { at: at(9_999) });
	assert.equal(Object.keys(all).length, RECEIPTS_KEPT);
	assert.equal(all["1"]?.at, 9_999);
});

it("names what needs action from the thread's group, verification state and review request", () => {
	assert.equal(receiptAction({ group: "resolved", verdict: "none", reviewRequested: false }), "none-resolved");
	assert.equal(receiptAction({ group: "needs", verdict: "none", reviewRequested: false }), "answer");
	assert.equal(receiptAction({ group: "failed", verdict: "none", reviewRequested: false }), "failed");
	assert.equal(receiptAction({ group: "working", verdict: "none", reviewRequested: false }), "working");
	assert.equal(receiptAction({ group: "waiting", verdict: "none", reviewRequested: false }), "waiting");
	assert.equal(receiptAction({ group: "ready", verdict: "fresh-pass", reviewRequested: false }), "verify-passed");
	assert.equal(receiptAction({ group: "ready", verdict: "failed", reviewRequested: true }), "verify-failed");
	assert.equal(receiptAction({ group: "ready", verdict: "stale", reviewRequested: true }), "verify-stale");
	assert.equal(receiptAction({ group: "ready", verdict: "none", reviewRequested: true }), "review-requested");
	assert.equal(receiptAction({ group: "ready", verdict: "none", reviewRequested: false }), "needs-review");
	assert.equal(receiptAction({ group: "idle", verdict: "fresh-pass", reviewRequested: false }), "verify-passed");
	assert.equal(receiptAction({ group: "idle", verdict: "none", reviewRequested: false }), "idle");
	// A deliberate hold for the person is distinct from the generic needs-review state.
	assert.equal(
		receiptAction({ group: "ready", verdict: "none", reviewRequested: false, attention: true }),
		"needs-person",
	);
	assert.equal(
		receiptAction({ group: "ready", verdict: "none", reviewRequested: true, attention: true }),
		"needs-person",
	);
	// A failed verdict that sent a ready thread out of Ready reads as changes requested, not idle.
	assert.equal(
		receiptAction({ group: "idle", verdict: "failed", reviewRequested: false, changesRequested: true }),
		"changes-requested",
	);
	assert.equal(receiptAction({ group: "idle", verdict: "failed", reviewRequested: false }), "idle");
});

it("gives a listed thread its receipt, verdict, worktree record and current revision fingerprint", () => {
	const conversation = key("19");
	const row: SubagentRow = {
		conversation,
		name: "Cut it",
		run: { kind: "idle" },
		lastActivityAt: at(1_000),
		model: model("m-one"),
		location: { machine: "m", folder: "/w/cut" } as Location,
		forked: false,
	};
	const output = { status: "ready" as const, files: [], pulls: [] };
	const receipt: Receipt = {
		route: { via: "explicit-role", role: "coding", chosen: model("m-one"), inventory: "known" },
		review: { at: at(900) },
		at: at(800),
	};
	const verdict = {
		verdict: "passed" as const,
		evidence: "Tests green.",
		by: "Orchestrator",
		verifier: key("1"),
		fingerprint: "v1:old",
		at: at(950),
	};
	const record: Worktree = {
		id: "wt-1",
		repo: "/repos/films/.git",
		root: "/repos/films",
		branch: "cut",
		folder: "/w/cut",
		base: "origin/main",
		baseSha: "a".repeat(40),
		state: "bound",
		owner: conversation,
		by: key("1"),
		at: at(700),
		boundAt: at(750),
	};
	const threads = threadGroups({
		open: [row],
		archived: [],
		notes: {},
		outputs: { [conversation]: output },
		pulls: {},
		receipts: { [conversation]: receipt },
		verified: { [conversation]: verdict },
		worktrees: [record],
		questions: new Map(),
	}).get("ready")!;
	const thread = threads[0]!;
	assert.equal(thread.group, "ready");
	assert.deepEqual(thread.receipt, receipt);
	assert.deepEqual(thread.verified, verdict);
	assert.equal(thread.worktreeRecord?.branch, "cut");
	assert.equal(thread.model?.model, "m-one");
	assert.equal(thread.location?.folder, "/w/cut");
	const expected = resultFingerprint(
		revisionOf({ conversation, row, output, pulls: {}, noteAt: undefined, reportAt: undefined }),
	);
	assert.equal(thread.revision, expected);
	assert.equal(verdictState(thread.verified, thread.revision), "stale", "an old pass is stale after new work");
});
