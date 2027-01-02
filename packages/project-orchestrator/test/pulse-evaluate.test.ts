import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { PullState } from "../contract.ts";
import {
	evaluatePulseGoal,
	PULSE_PULL_FRESH_MS,
	type PulseGoal,
	type PulseProjectSnapshot,
} from "../src/pulse/evaluate.ts";

const main = "https://github.com/acme/app/pull/42";
const other = "https://github.com/acme/app/pull/43";
const now = 1_800_000_000_000;

const failures = (url: string) => ({ kind: "pull-checks-failed", url }) as const;
const state = (url: string, value: "open" | "draft" | "merged" | "closed") =>
	({ kind: "pull-state", url, state: value }) as const;
const goal = (
	condition: PulseGoal["condition"],
	review: readonly PulseGoal["condition"][] = [],
	completion: readonly PulseGoal["condition"][] = [],
): PulseGoal => ({
	instruction: "Observe the release PR.",
	condition,
	review: review.map((condition) => ({ instruction: "Require this before escalating.", condition })),
	completion: completion.map((condition) => ({ instruction: "Require this before finishing.", condition })),
});
function observed(state: PullState["state"], checks: PullState["checks"], at = now) {
	return { at: at as EpochMs, is: { state, checks, title: "Untrusted description" } };
}
function snapshot(pulls: PulseProjectSnapshot["pulls"], tracked = [main, other]): PulseProjectSnapshot {
	return { now, pulls, outputs: { thread: { files: [], pulls: tracked } } };
}

it("reports Active only when the goal and every review gate pass", () => {
	const evidence = snapshot({ [main]: observed("open", "failed"), [other]: observed("merged", "passed") });
	const active = evaluatePulseGoal(goal(failures(main), [state(main, "open"), state(other, "merged")]), evidence);
	assert.equal(active.outcome, "active");
	assert.deepEqual(
		active.review.map(({ verdict }) => verdict),
		["pass", "pass"],
	);
	assert.equal(active.completed, false);
	assert.deepEqual(active.goal, { verdict: "pass", url: main, observedAt: now, value: "failed" });
	assert.doesNotMatch(JSON.stringify(active), /Untrusted description|Observe the release PR/);

	const refused = evaluatePulseGoal(goal(failures(main), [state(main, "draft"), state(other, "merged")]), evidence);
	assert.equal(refused.outcome, "silent");
	assert.deepEqual(
		refused.review.map(({ verdict }) => verdict),
		["fail", "pass"],
	);
});

it("distinguishes unavailable, untracked, stale, and inconclusive PR facts from a negative result", () => {
	const checks = goal(failures(main));
	for (const [evidence, reason] of [
		[snapshot({}), "not-observed"],
		[snapshot({ [main]: observed("open", "failed") }, []), "not-tracked"],
		[snapshot({ [main]: observed("open", "failed", now - PULSE_PULL_FRESH_MS - 1) }), "stale"],
		[snapshot({ [main]: observed("open", "failed", now + 1) }), "invalid-observation"],
		[snapshot({ [main]: observed("unknown", "failed") }), "unknown-state"],
		[snapshot({ [main]: observed("open", "none") }), "checks-inconclusive"],
		[snapshot({ [main]: observed("open", "running") }), "checks-inconclusive"],
	] as const) {
		const answer = evaluatePulseGoal(checks, evidence);
		assert.equal(answer.outcome, "needs-input", reason);
		assert.deepEqual(answer.goal, { verdict: "unknown", url: main, reason });
	}
	const conclusive = evaluatePulseGoal(
		checks,
		snapshot({ [main]: observed("open", "passed", now - PULSE_PULL_FRESH_MS) }),
	);
	assert.equal(conclusive.outcome, "silent");
	assert.equal(conclusive.goal.verdict, "fail");
});

it("needs input for an unknown necessary review gate but records Silence after a conclusive refusal", () => {
	const evidence = snapshot({ [main]: observed("open", "failed") });
	const unknown = evaluatePulseGoal(goal(failures(main), [state(main, "open"), state(other, "merged")]), evidence);
	assert.equal(unknown.outcome, "needs-input");
	assert.equal(unknown.review[1]?.verdict, "unknown");
	const refused = evaluatePulseGoal(goal(failures(main), [state(main, "draft"), state(other, "merged")]), evidence);
	assert.equal(refused.outcome, "silent");
	assert.equal(refused.review[1]?.verdict, "unknown");
});

it("completes only with a nonempty list of passing completion gates, independent of review", () => {
	// The existing PR cache stops refreshing a merged PR. A recorded merge is an irreversible state observation.
	const merge = observed("merged", "none", now - 86_400_000);
	const evidence = snapshot({ [main]: merge, [other]: observed("open", "failed") });
	const completed = evaluatePulseGoal(
		goal(state(main, "merged"), [state(other, "draft")], [state(main, "merged"), state(other, "open")]),
		evidence,
	);
	assert.equal(completed.outcome, "silent");
	assert.equal(completed.completed, true);
	assert.deepEqual(
		completed.completion.map(({ verdict }) => verdict),
		["pass", "pass"],
	);
	const incomplete = evaluatePulseGoal(
		goal(state(main, "merged"), [], [state(main, "merged"), state(other, "closed")]),
		evidence,
	);
	assert.equal(incomplete.outcome, "active");
	assert.equal(incomplete.completed, false);
	const unknown = evaluatePulseGoal(
		goal(state(main, "merged"), [], [state(main, "merged"), failures(other)]),
		snapshot({ [main]: merge }),
	);
	assert.equal(unknown.outcome, "active", "completion is not a review gate");
	assert.equal(unknown.completed, false);
	assert.equal(unknown.completion[1]?.verdict, "unknown");
	const final = evaluatePulseGoal(goal(state(main, "merged"), [], [state(main, "merged")]), evidence);
	assert.equal(final.outcome, "active");
	assert.equal(final.completed, true);
	assert.equal(evaluatePulseGoal(goal(state(main, "merged")), evidence).completed, false);
	assert.equal(
		evaluatePulseGoal(goal(failures(main)), evidence).outcome,
		"needs-input",
		"old merge does not make old checks current",
	);
});
