import type { PulseEvidence } from "../src/pulse/evaluate.ts";

/** A conclusive observation for tests concerned with dispatch, not interpretation. */
export function observedGoal(verdict: "pass" | "fail"): PulseEvidence {
	return {
		goal: { verdict, url: "https://github.com/acme/film/pull/42", observedAt: Date.now(), value: "open" },
		review: [],
		completion: [],
	};
}
