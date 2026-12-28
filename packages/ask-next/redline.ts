// The redline review's pure model: the request input, per-block decisions (accept, reject or edit with an optional
// comment), the inferred or overridden verdict, the reconstructed content and the text returned to the agent.

import type { RedlineAnswer, RedlineBlockDecision, RedlineInput, RedlineResult } from "./contract.ts";

/** The usage text `redline({})` answers with. */
export const REDLINE_USAGE =
	"redline({ title, intro?, mode?, blocks }) asks a person to review a document or diff block by block: blocks are " +
	'1–30 `{ title?, body }` sections (mode "sections", default) or unified diff hunks (mode "diff"). Each block ' +
	"can be accepted, rejected or edited with an optional comment, and every block must be decided before sending. " +
	"The verdict is approve or request changes (request changes when any block is rejected, edited or commented on, " +
	'unless the person overrides it). Returns `{ status: "resolved", text }` with the verdict, decisions, comments ' +
	"and reconstructed content, or how the request ended.";

export const REDLINE_BLOCKS_MAX = 30;
export const REDLINE_BODY_MAX = 20_000;

export type RedlineParse =
	| { readonly kind: "ok"; readonly input: RedlineInput }
	| { readonly kind: "usage" }
	| { readonly kind: "refused"; readonly problem: string };

export function toRedlineInput(args: unknown): RedlineParse {
	if (typeof args !== "object" || args === null || Array.isArray(args)) {
		return { kind: "refused", problem: "expected an object" };
	}
	const record = args as Record<string, unknown>;
	if (record.blocks === undefined && record.title === undefined) return { kind: "usage" };
	const title = typeof record.title === "string" ? record.title.trim() : "";
	if (title === "" || title.length > 200) return { kind: "refused", problem: "title is required (1–200 characters)" };
	const intro = typeof record.intro === "string" ? record.intro.trim() : "";
	if (intro.length > 2000) return { kind: "refused", problem: "intro is at most 2000 characters" };
	const mode = record.mode === undefined ? "sections" : record.mode;
	if (mode !== "sections" && mode !== "diff") return { kind: "refused", problem: "mode must be sections or diff" };
	if (!Array.isArray(record.blocks) || record.blocks.length === 0 || record.blocks.length > REDLINE_BLOCKS_MAX) {
		return { kind: "refused", problem: `blocks must hold 1–${REDLINE_BLOCKS_MAX} entries` };
	}
	const blocks: { title: string; body: string }[] = [];
	for (const raw of record.blocks) {
		if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
			return { kind: "refused", problem: "a block must be an object" };
		}
		const block = raw as Record<string, unknown>;
		const blockTitle = typeof block.title === "string" ? block.title.trim() : "";
		const body = typeof block.body === "string" ? block.body : "";
		if (blockTitle.length > 300) return { kind: "refused", problem: "block title is at most 300 characters" };
		if (body.trim() === "") return { kind: "refused", problem: "a block body cannot be empty" };
		if (body.length > REDLINE_BODY_MAX) return { kind: "refused", problem: "a block body is too long" };
		blocks.push({ title: blockTitle, body });
	}
	return { kind: "ok", input: { title, intro, mode, blocks } };
}

/** The inferred verdict: require changes when any block is rejected, edited or carries a comment; otherwise approve. */
export function inferRedlineVerdict(blocks: readonly RedlineBlockDecision[]): "approve" | "changes" {
	for (const block of blocks) {
		if (block.decision === "reject" || block.decision === "edit" || block.comment.trim() !== "") return "changes";
	}
	return "approve";
}

/** Whether every block has a decision. */
export function redlineComplete(blocks: readonly RedlineBlockDecision[], total: number): boolean {
	if (blocks.length !== total) return false;
	const seen = new Set<number>();
	for (const block of blocks) {
		if (block.decision !== "accept" && block.decision !== "reject" && block.decision !== "edit") return false;
		if (!Number.isInteger(block.index) || block.index < 0 || block.index >= total || seen.has(block.index))
			return false;
		seen.add(block.index);
	}
	return seen.size === total;
}

/** Checks a redline answer: every block decided once, valid edits and comments, and a verdict. */
export function validateRedlineAnswer(input: RedlineInput, answer: RedlineAnswer): void {
	if (!redlineComplete(answer.blocks, input.blocks.length)) {
		throw new Error("redline: every block must be decided exactly once");
	}
	if (answer.verdict !== "approve" && answer.verdict !== "changes") {
		throw new Error("redline: verdict must be approve or changes");
	}
	for (const block of answer.blocks) {
		if (block.comment.length > 2000) throw new Error("redline: a comment is too long");
		if (block.decision === "edit" && block.edited.length > REDLINE_BODY_MAX) {
			throw new Error("redline: edited text is too long");
		}
	}
}

/** Reconstructed content: accepted bodies kept, edited text substituted, rejected blocks left out. */
export function redlineContent(input: RedlineInput, blocks: readonly RedlineBlockDecision[]): string {
	const byIndex = new Map(blocks.map((block) => [block.index, block]));
	const parts: string[] = [];
	for (let index = 0; index < input.blocks.length; index += 1) {
		const original = input.blocks[index]!;
		const decision = byIndex.get(index);
		if (decision === undefined || decision.decision === "reject") continue;
		parts.push(decision.decision === "edit" ? decision.edited : original.body);
	}
	return parts.join(input.mode === "diff" ? "\n" : "\n\n");
}

/** Builds the result and its text: verdict, per-block decisions and comments, and reconstructed content. */
export function buildRedlineResult(input: RedlineInput, answer: RedlineAnswer): RedlineResult {
	const ordered = [...answer.blocks].sort((a, b) => a.index - b.index);
	const lines: string[] = [];
	lines.push(`Redline review: ${input.title}`);
	lines.push(`Verdict: ${answer.verdict === "approve" ? "Approve" : "Request changes"}`);
	for (const block of ordered) {
		const original = input.blocks[block.index]!;
		const label = original.title !== "" ? original.title : `Block ${block.index + 1}`;
		const comment = block.comment.trim() === "" ? "" : ` — comment: ${block.comment.trim()}`;
		const detail = block.decision === "edit" ? " (edited)" : "";
		lines.push(`${block.index + 1}. ${label}: ${block.decision}${detail}${comment}`);
	}
	const content = redlineContent(input, ordered);
	lines.push("");
	lines.push("Reconstructed content:");
	lines.push(content === "" ? "(no blocks kept)" : content);
	return {
		title: input.title,
		verdict: answer.verdict,
		content,
		decisions: ordered.map((block) => ({
			index: block.index,
			title: input.blocks[block.index]!.title,
			decision: block.decision,
			edited: block.decision === "edit" ? block.edited : "",
			comment: block.comment.trim(),
		})),
		text: lines.join("\n"),
	};
}
