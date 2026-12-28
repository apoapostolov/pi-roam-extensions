// Pure rules of the vote ask tool: arguments to request input, ballot validation, live tally ordering (most votes
// first, ties in original order), quorum/timeout resolution and the ordered result text.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { VoteInput } from "../contract.ts";
import { decideVote, tallyVotes, toVoteInput, validateVoteAnswer } from "../vote.ts";

function inputOf(over: Partial<VoteInput> = {}): VoteInput {
	return {
		title: "Which feature next?",
		body: "",
		choices: [
			{ label: "Photos", description: "" },
			{ label: "Redline", description: "" },
			{ label: "Dashboard", description: "" },
		],
		multiple: false,
		voters: [],
		quorum: 0,
		showVoters: false,
		...over,
	};
}

it("checks choices and defaults a vote input", () => {
	const parsed = toVoteInput({
		title: " Which feature next? ",
		choices: [{ label: " Photos " }, { label: "Redline", description: " Review docs " }],
	});
	assert.equal(parsed.kind, "ok");
	if (parsed.kind !== "ok") return;
	assert.equal(parsed.input.title, "Which feature next?");
	assert.equal(parsed.input.choices[0]?.label, "Photos");
	assert.equal(parsed.input.choices[1]?.description, "Review docs");
	assert.equal(parsed.input.multiple, false);
	assert.equal(parsed.input.quorum, 0);
});

it("refuses empty titles, fewer than 2 or more than 12 choices and repeated labels", () => {
	assert.equal(toVoteInput({ title: " ", choices: [{ label: "A" }, { label: "B" }] }).kind, "refused");
	assert.equal(toVoteInput({ title: "Q", choices: [{ label: "A" }] }).kind, "refused");
	assert.equal(
		toVoteInput({ title: "Q", choices: Array.from({ length: 13 }, (_, i) => ({ label: `C${i}` })) }).kind,
		"refused",
	);
	assert.equal(toVoteInput({ title: "Q", choices: [{ label: "A" }, { label: "A" }] }).kind, "refused");
	assert.equal(toVoteInput({ title: "Q", choices: [{ label: "A" }, { label: "B" }], quorum: 101 }).kind, "refused");
});

it("validates ballots against the choices and multiple mode", () => {
	const single = inputOf();
	assert.doesNotThrow(() => validateVoteAnswer(single, { picks: ["Photos"] }));
	assert.throws(() => validateVoteAnswer(single, { picks: ["Photos", "Redline"] }));
	assert.throws(() => validateVoteAnswer(single, { picks: ["Nope"] }));
	assert.throws(() => validateVoteAnswer(single, { picks: [] }));
	const multi = inputOf({ multiple: true });
	assert.doesNotThrow(() => validateVoteAnswer(multi, { picks: ["Photos", "Dashboard"] }));
	assert.throws(() => validateVoteAnswer(multi, { picks: ["Photos", "Photos"] }));
});

it("orders options by votes, most selected first, ties in original order", () => {
	const input = inputOf({ multiple: true });
	const result = tallyVotes(input, [["Dashboard"], ["Photos", "Dashboard"], ["Photos"]]);
	assert.equal(result.ballots, 3);
	assert.deepEqual(result.order, [
		{ label: "Photos", votes: 2 },
		{ label: "Dashboard", votes: 2 },
		{ label: "Redline", votes: 0 },
	]);
	assert.equal(
		result.text,
		"Vote: Which feature next?\n1. Photos — 2 votes\n2. Dashboard — 2 votes\n3. Redline — 0 votes\n3 ballots · 3 choices",
	);
});

it("resolves on quorum, when every fixed voter responded, or at expiry", () => {
	const quorum = inputOf({ quorum: 2 });
	assert.equal(
		decideVote(quorum, [{ kind: "answer", answer: { picks: ["Photos"] }, person: "p1" }], false),
		undefined,
	);
	const decided = decideVote(
		quorum,
		[
			{ kind: "answer", answer: { picks: ["Photos"] }, person: "p1" },
			{ kind: "answer", answer: { picks: ["Photos"] }, person: "p2" },
		],
		false,
	);
	assert.equal(decided?.order[0]?.votes, 2);
	const fixed = inputOf({ voters: ["p1", "p2"] });
	assert.equal(
		decideVote(fixed, [{ kind: "answer", answer: { picks: ["Redline"] }, person: "p1" }], false),
		undefined,
	);
	const all = decideVote(
		fixed,
		[
			{ kind: "answer", answer: { picks: ["Redline"] }, person: "p1" },
			{ kind: "decline", person: "p2" },
		],
		false,
	);
	assert.equal(all?.order[0]?.label, "Redline");
	const expired = decideVote(inputOf(), [], true);
	assert.equal(expired?.ballots, 0);
	assert.equal(expired?.text, "Vote: Which feature next?\nNo votes were cast.\n0 ballots · 3 choices");
});
