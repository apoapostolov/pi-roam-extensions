import assert from "node:assert/strict";
import { it } from "node:test";
import { pullNow, readPulls } from "../src/pull-requests/pulls.ts";

it("treats a non-object CLI response as an unknown pull request", () => {
	assert.equal(pullNow("null").is.state, "unknown");
	assert.equal(pullNow("[]").is.state, "unknown");
});

it("keeps valid check and review data when other entries are malformed", () => {
	const review = { author: { login: "reviewer" }, authorAssociation: "MEMBER", submittedAt: "2026-04-04T00:00:00Z" };
	const result = pullNow(
		JSON.stringify({
			state: "OPEN",
			statusCheckRollup: [null, { conclusion: "SUCCESS" }],
			comments: [null, false],
			reviews: [null, review],
		}),
	);
	assert.equal(result.is.state, "open");
	assert.equal(result.is.checks, "passed");
	assert.deepEqual(result.said, { at: review.submittedAt, by: "reviewer" });
});

it("stops a cancelled pull lookup before returning data for a stale refresh", async () => {
	const reason = new Error("refresh cancelled");
	await assert.rejects(readPulls([], AbortSignal.abort(reason)), (error) => error === reason);
});
