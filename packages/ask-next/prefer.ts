// The pairwise preference tool's pure rules: pairs of images/styles, A/B/Tie/Neither choices with optional comments,
// completeness validation and the returned preference profile text.

import type { PreferAnswer, PreferInput, PreferPick } from "./contract.ts";

/** The usage text `prefer({})` answers with. */
export const PREFER_USAGE =
	"prefer({ title, intro?, pairs }) asks a person to compare pairs one at a time and returns a preference profile. " +
	"Each pair is `{ a, b }` where an item is `{ path?, label, description? }`: a full image path on the session's " +
	"machine, or a labelled style/taste card when there is no path. For each pair the person picks A, B, Tie or " +
	'Neither (keys 1–4) and may leave a comment. 1–12 pairs. Returns `{ status: "resolved", text }` with the picks, ' +
	"comments and tally, or how the request ended.";

export const PREFER_PAIRS_MAX = 12;

export type PreferParse =
	| { readonly kind: "ok"; readonly input: PreferInput }
	| { readonly kind: "usage" }
	| { readonly kind: "refused"; readonly problem: string };

export function toPreferInput(args: unknown): PreferParse {
	if (typeof args !== "object" || args === null || Array.isArray(args)) {
		return { kind: "refused", problem: "expected an object" };
	}
	const record = args as Record<string, unknown>;
	if (record.pairs === undefined && record.title === undefined) return { kind: "usage" };
	const title = typeof record.title === "string" ? record.title.trim() : "";
	if (title === "" || title.length > 200) return { kind: "refused", problem: "title is required (1–200 characters)" };
	const intro = typeof record.intro === "string" ? record.intro.trim() : "";
	if (intro.length > 2000) return { kind: "refused", problem: "intro is at most 2000 characters" };
	if (!Array.isArray(record.pairs) || record.pairs.length === 0 || record.pairs.length > PREFER_PAIRS_MAX) {
		return { kind: "refused", problem: `pairs must hold 1–${PREFER_PAIRS_MAX} entries` };
	}
	const pairs: PreferInput["pairs"] = [];
	const rawItem = (value: unknown): PreferInput["pairs"][number]["a"] | undefined => {
		if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
		const item = value as Record<string, unknown>;
		const label = typeof item.label === "string" ? item.label.trim() : "";
		if (label === "" || label.length > 200) return undefined;
		const description = typeof item.description === "string" ? item.description.trim() : "";
		if (description.length > 600) return undefined;
		const path = typeof item.path === "string" ? item.path.trim() : "";
		if (path.length > 2048) return undefined;
		return { path, label, description };
	};
	for (const raw of record.pairs) {
		if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
			return { kind: "refused", problem: "a pair must be an object" };
		}
		const pair = raw as Record<string, unknown>;
		const a = rawItem(pair.a);
		const b = rawItem(pair.b);
		if (a === undefined || b === undefined) {
			return { kind: "refused", problem: "a pair needs a and b, each with a label" };
		}
		pairs.push({ a, b });
	}
	return { kind: "ok", input: { title, intro, pairs } };
}

export type PreferChoice = "a" | "b" | "tie" | "neither";

/** Whether every pair has one pick. */
export function preferComplete(picks: readonly PreferPick[], total: number): boolean {
	if (picks.length !== total) return false;
	const seen = new Set<number>();
	for (const pick of picks) {
		if (pick.choice !== "a" && pick.choice !== "b" && pick.choice !== "tie" && pick.choice !== "neither")
			return false;
		if (!Number.isInteger(pick.index) || pick.index < 0 || pick.index >= total || seen.has(pick.index)) return false;
		seen.add(pick.index);
	}
	return seen.size === total;
}

/** Checks a preference answer: every pair picked once and comments bounded. */
export function validatePreferAnswer(input: PreferInput, answer: PreferAnswer): void {
	if (!preferComplete(answer.picks, input.pairs.length)) {
		throw new Error("prefer: every pair must be picked exactly once");
	}
	for (const pick of answer.picks) {
		if (pick.comment.length > 1000) throw new Error("prefer: a comment is too long");
	}
}

/** The preference profile text: each pair's pick and comment, the tally and the leading choices. */
export function preferSummary(input: PreferInput, answer: PreferAnswer): string {
	const ordered = [...answer.picks].sort((a, b) => a.index - b.index);
	const counts: Record<PreferChoice, number> = { a: 0, b: 0, tie: 0, neither: 0 };
	const lines: string[] = [`Preference profile: ${input.title}`];
	for (const pick of ordered) {
		const pair = input.pairs[pick.index]!;
		const counted = counts[pick.choice] ?? 0;
		counts[pick.choice] = counted + 1;
		const chosen =
			pick.choice === "a"
				? `A (${pair.a.label})`
				: pick.choice === "b"
					? `B (${pair.b.label})`
					: pick.choice === "tie"
						? "Tie"
						: "Neither";
		const comment = pick.comment.trim() === "" ? "" : ` — ${pick.comment.trim()}`;
		lines.push(`${pick.index + 1}. ${pair.a.label} vs ${pair.b.label}: ${chosen}${comment}`);
	}
	lines.push(`Tally: A ${counts.a}, B ${counts.b}, Tie ${counts.tie}, Neither ${counts.neither}`);
	return lines.join("\n");
}
