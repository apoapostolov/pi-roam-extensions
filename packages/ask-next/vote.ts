// Pure rules for the vote ask tool: the tool arguments to the request input, ballot validation, live tally ordering
// (most votes first, ties in the choices' original order) and the result text an agent reads.

import { invalid } from "@earendil-works/pi-roam/v1";
import type { VoteAnswer, VoteInput, VoteResult } from "./contract.ts";

/** What the `vote` tool takes. */
export type VoteArgs = {
	readonly title?: string | undefined;
	readonly body?: string | undefined;
	readonly choices: readonly { readonly label: string; readonly description?: string | undefined }[];
	readonly multiple?: boolean | undefined;
	readonly voters?: readonly string[] | undefined;
	readonly quorum?: number | undefined;
	readonly showVoters?: boolean | undefined;
};

/** What the tool's arguments became: the request input, or why they are refused. */
export type VoteParsed =
	| { readonly kind: "ok"; readonly input: VoteInput }
	| { readonly kind: "refused"; readonly problem: string };

/** `vote({})` answers this text instead of asking. */
export const VOTE_USAGE =
	"vote({ title, body?, choices, multiple?, voters?, quorum?, showVoters? })\n" +
	"choices: 2 to 12 `{ label, description? }` options, unique labels.\n" +
	"multiple: true lets a ballot pick several choices (default one).\n" +
	"voters: optional person ids who may vote (default: anyone who can answer at this place).\n" +
	"quorum: close as soon as this many ballots are cast (default 0: close on the timeout).\n" +
	"showVoters: show voter names beside counts (default false: anonymous counts).\n" +
	"Options order live by votes, most selected first. Returns the ordered tally when closed.";

/** What a vote response is, structurally: a ballot, or a decline. */
export type VoteResponse =
	| { readonly kind: "answer"; readonly answer: VoteAnswer | null | undefined; readonly person?: string | undefined }
	| { readonly kind: "decline"; readonly person?: string | undefined };

/** The tool's arguments as the vote request's input. Labels are trimmed, unique and bounded. */
export function toVoteInput(args: VoteArgs): VoteParsed {
	const title = (args.title ?? "").trim();
	if (title === "") return { kind: "refused", problem: "title is empty" };
	if (title.length > 300) return { kind: "refused", problem: "title is longer than 300 characters" };
	const raw = args.choices;
	if (!Array.isArray(raw)) return { kind: "refused", problem: "choices is missing" };
	if (raw.length < 2) return { kind: "refused", problem: `offer at least 2 choices (got ${raw.length})` };
	if (raw.length > 12) return { kind: "refused", problem: `offer at most 12 choices (got ${raw.length})` };
	const choices: VoteInput["choices"] = [];
	const seen = new Set<string>();
	for (let index = 0; index < raw.length; index += 1) {
		const label = (raw[index]?.label ?? "").trim();
		if (label === "") return { kind: "refused", problem: `choice ${index + 1} is empty` };
		if (label.length > 200) return { kind: "refused", problem: `choice ${index + 1} label is too long` };
		if (seen.has(label)) return { kind: "refused", problem: `choice ${index + 1} repeats "${label}"` };
		seen.add(label);
		choices.push({
			label,
			description: (raw[index]?.description ?? "").trim().slice(0, 600),
		});
	}
	const voters = [...new Set((args.voters ?? []).map((id) => id.trim()).filter((id) => id !== ""))];
	if (voters.some((id) => id.length > 120)) return { kind: "refused", problem: "a voter id is too long" };
	const quorum = args.quorum ?? 0;
	if (!Number.isInteger(quorum) || quorum < 0 || quorum > 100) {
		return { kind: "refused", problem: `quorum must be an integer from 0 to 100 (got ${String(args.quorum)})` };
	}
	return {
		kind: "ok",
		input: {
			title,
			body: (args.body ?? "").trim().slice(0, 4000),
			choices,
			multiple: args.multiple ?? false,
			voters,
			quorum,
			showVoters: args.showVoters ?? false,
		},
	};
}

/** Throws `invalid` when a ballot is not one this vote allows. */
export function validateVoteAnswer(input: VoteInput, answer: VoteAnswer): void {
	if (!Array.isArray(answer.picks) || answer.picks.length === 0) {
		throw invalid("member", "vote: pick at least one choice");
	}
	if (!input.multiple && answer.picks.length !== 1) {
		throw invalid("member", "vote: pick exactly one choice");
	}
	if (answer.picks.length > input.choices.length) {
		throw invalid("member", "vote: more picks than choices");
	}
	const known = new Set(input.choices.map((choice) => choice.label));
	const seen = new Set<string>();
	for (const pick of answer.picks) {
		if (!known.has(pick)) throw invalid("member", `vote: unknown choice "${pick}"`);
		if (seen.has(pick)) throw invalid("member", `vote: choice "${pick}" picked twice`);
		seen.add(pick);
	}
}

/** The ballots in `responses`, each one's picked labels. */
export function ballotsOf(responses: readonly VoteResponse[]): string[][] {
	const ballots: string[][] = [];
	for (const response of responses) {
		if (response.kind !== "answer") continue;
		const picks = response.answer?.picks;
		if (Array.isArray(picks) && picks.length > 0) ballots.push([...picks]);
	}
	return ballots;
}

/** The live tally for `ballots`: choices ordered by votes desc, ties kept in the input's order. */
export function tallyVotes(input: VoteInput, ballots: readonly (readonly string[])[]): VoteResult {
	const counts = new Map<string, number>(input.choices.map((choice) => [choice.label, 0]));
	for (const ballot of ballots) {
		for (const pick of ballot) {
			if (counts.has(pick)) counts.set(pick, (counts.get(pick) ?? 0) + 1);
		}
	}
	const order = input.choices
		.map((choice, index) => ({ label: choice.label, votes: counts.get(choice.label) ?? 0, index }))
		.sort((a, b) => b.votes - a.votes || a.index - b.index)
		.map(({ label, votes }) => ({ label, votes }));
	return { text: composeVoteText(input, order, ballots.length), order, ballots: ballots.length };
}

/** The answer text for a vote's ordered tally. */
export function composeVoteText(input: VoteInput, order: VoteResult["order"], ballots: number): string {
	const lines = [`Vote: ${input.title}`];
	if (ballots === 0) {
		lines.push("No votes were cast.");
	} else {
		order.forEach((entry, index) => {
			lines.push(`${index + 1}. ${entry.label} — ${entry.votes} ${entry.votes === 1 ? "vote" : "votes"}`);
		});
	}
	lines.push(`${ballots} ${ballots === 1 ? "ballot" : "ballots"} · ${input.choices.length} choices`);
	return lines.join("\n");
}

/**
 * The vote's resolver: resolves when the quorum is reached, when every fixed voter has answered or declined, or at
 * expiry (with the tally so far, even zero votes).
 */
export function decideVote(
	input: VoteInput,
	responses: readonly VoteResponse[],
	expired: boolean,
): VoteResult | undefined {
	const ballots = ballotsOf(responses);
	if (expired) return tallyVotes(input, ballots);
	if (input.quorum > 0 && ballots.length >= input.quorum) return tallyVotes(input, ballots);
	if (input.voters.length > 0) {
		const answered = new Set<string>();
		for (const response of responses) {
			if (response.kind === "answer" || response.kind === "decline") {
				if (response.person !== undefined) answered.add(response.person);
			}
		}
		if (answered.size >= input.voters.length) return tallyVotes(input, ballots);
	}
	return undefined;
}
