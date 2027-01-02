import { arr, int, obj, oneOf, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { type Outputs, type Pulls, PullUrl } from "../../contract.ts";

export const PULSE_GATES_MAX = 8;
/** Mutable PR facts older than this do not support either escalation or quiet evidence. */
export const PULSE_PULL_FRESH_MS = 5 * 60_000;

export const PulseCondition = union([
	obj({ kind: oneOf("pull-state"), url: PullUrl, state: oneOf("open", "draft", "merged", "closed") }),
	obj({ kind: oneOf("pull-checks-failed"), url: PullUrl }),
]);
export type PulseCondition = Static<typeof PulseCondition>;
const Gate = obj({ instruction: str({ min: 1, max: 400 }), condition: PulseCondition });
/** Only the explicit condition is executable. Instructions are annotation for the person, never a prompt. */
export const PulseGoal = obj({
	instruction: str({ min: 1, max: 1_500 }),
	condition: PulseCondition,
	review: arr(Gate, { max: PULSE_GATES_MAX }),
	completion: arr(Gate, { max: PULSE_GATES_MAX }),
});
export type PulseGoal = Static<typeof PulseGoal>;

/** Already authorized, stored project facts. Passing them in cannot start a refresh. */
export type PulseProjectSnapshot = {
	readonly now: number;
	readonly outputs: Outputs;
	readonly pulls: Pulls;
};

const UnknownReason = oneOf(
	"not-tracked",
	"not-observed",
	"invalid-observation",
	"stale",
	"unknown-state",
	"checks-inconclusive",
);
type UnknownReason = Static<typeof UnknownReason>;
const Decision = union([
	obj({ verdict: oneOf("unknown"), url: PullUrl, reason: UnknownReason }),
	obj({
		verdict: oneOf("pass", "fail"),
		url: PullUrl,
		observedAt: int({ min: 1 }),
		value: oneOf("open", "draft", "merged", "closed", "passed", "failed"),
	}),
]);
export const PulseEvidence = obj({
	goal: Decision,
	review: arr(Decision, { max: PULSE_GATES_MAX }),
	completion: arr(Decision, { max: PULSE_GATES_MAX }),
});
export type PulseDecision = Static<typeof Decision>;
export type PulseEvidence = Static<typeof PulseEvidence>;
export type PulseEvaluation = PulseEvidence & {
	readonly outcome: "active" | "silent" | "needs-input";
	/** Eligibility only. The store decides whether the card may change state. */
	readonly completed: boolean;
};

function decide(
	condition: PulseCondition,
	snapshot: PulseProjectSnapshot,
	tracked: ReadonlySet<string>,
): PulseDecision {
	const { url } = condition;
	const unknown = (reason: UnknownReason): PulseDecision => ({ verdict: "unknown", url, reason });
	if (!tracked.has(url)) return unknown("not-tracked");
	const pull = snapshot.pulls[url];
	if (pull === undefined) return unknown("not-observed");
	const {
		at: observedAt,
		is: { state, checks },
	} = pull;
	if (!Number.isSafeInteger(observedAt) || observedAt <= 0 || observedAt > snapshot.now)
		return unknown("invalid-observation");
	if (state === "unknown") return unknown("unknown-state");
	// The cache intentionally stops refreshing a merged PR. That state is final, but its check rollup is not fresh.
	const immutable = condition.kind === "pull-state" && state === "merged";
	if (!immutable && snapshot.now - observedAt > PULSE_PULL_FRESH_MS) return unknown("stale");
	if (condition.kind === "pull-state") {
		return { verdict: state === condition.state ? "pass" : "fail", url, observedAt, value: state };
	}
	if (checks === "running" || checks === "none") return unknown("checks-inconclusive");
	return { verdict: checks === "failed" ? "pass" : "fail", url, observedAt, value: checks };
}

/** Evaluate each configured predicate against the same snapshot. No prose, network, tools or delivery. */
export function evaluatePulseGoal(goal: PulseGoal, snapshot: PulseProjectSnapshot): PulseEvaluation {
	const targets = new Set([
		goal.condition.url,
		...goal.review.map(({ condition }) => condition.url),
		...goal.completion.map(({ condition }) => condition.url),
	]);
	const tracked = new Set<string>();
	for (const output of Object.values(snapshot.outputs)) {
		for (const url of output.pulls) if (targets.delete(url)) tracked.add(url);
		if (targets.size === 0) break;
	}
	return determinePulseResult({
		goal: decide(goal.condition, snapshot, tracked),
		review: goal.review.map(({ condition }) => decide(condition, snapshot, tracked)),
		completion: goal.completion.map(({ condition }) => decide(condition, snapshot, tracked)),
	});
}

export function determinePulseResult({ goal, review, completion }: PulseEvidence): PulseEvaluation {
	let outcome: PulseEvaluation["outcome"];
	if (goal.verdict === "unknown") outcome = "needs-input";
	// An explicit veto is conclusive regardless of the other review gates. Without a veto, all must pass.
	else if (goal.verdict === "fail" || review.some(({ verdict }) => verdict === "fail")) outcome = "silent";
	else if (review.some(({ verdict }) => verdict === "unknown")) outcome = "needs-input";
	else outcome = "active";
	return {
		outcome,
		goal,
		review,
		completion,
		completed: completion.length > 0 && completion.every(({ verdict }) => verdict === "pass"),
	};
}
