// The target tool's pure rules: which parts a target request asks for, optional branch suggestions, and the answer
// text naming the chosen machine, folder, branch and session.

import type { TargetInput, TargetPart } from "./contract.ts";

/** The usage text `target({})` answers with. */
export const TARGET_USAGE =
	"target({ title?, body?, parts?, branches? }) asks a person to pick the working target. `parts` is a subset of " +
	"machine, folder, branch, session (default: machine and folder). The card lists reachable machines, browses folders, " +
	"offers a branch field (with optional `branches` suggestions) and lists sessions the person can see in the project " +
	'for a handoff target. Returns `{ status: "resolved", text }` with the chosen target, or how the request ended. ' +
	"No handoff message is sent automatically.";

export type TargetParse =
	| { readonly kind: "ok"; readonly input: TargetInput }
	| { readonly kind: "usage" }
	| { readonly kind: "refused"; readonly problem: string };

const PARTS = new Set(["machine", "folder", "branch", "session"]);

export function toTargetInput(args: unknown): TargetParse {
	if (typeof args !== "object" || args === null || Array.isArray(args)) {
		return { kind: "refused", problem: "expected an object" };
	}
	const record = args as Record<string, unknown>;
	if (record.parts === undefined && record.title === undefined && record.body === undefined) return { kind: "usage" };
	const title = typeof record.title === "string" ? record.title.trim() : "";
	if (title.length > 120) return { kind: "refused", problem: "title is too long" };
	const body = typeof record.body === "string" ? record.body.trim() : "";
	if (body.length > 1000) return { kind: "refused", problem: "body is too long" };
	const rawParts = record.parts === undefined ? ["machine", "folder"] : record.parts;
	if (!Array.isArray(rawParts) || rawParts.length === 0) {
		return { kind: "refused", problem: "parts must be a non-empty list" };
	}
	const parts: TargetPart[] = [];
	for (const part of rawParts) {
		if (typeof part !== "string" || !PARTS.has(part)) return { kind: "refused", problem: "unknown target part" };
		if (!parts.includes(part as TargetPart)) parts.push(part as TargetPart);
	}
	const rawBranches = Array.isArray(record.branches) ? record.branches : [];
	const branches: string[] = [];
	for (const branch of rawBranches) {
		if (typeof branch !== "string") continue;
		const clean = branch.trim();
		if (clean !== "" && clean.length <= 200 && !branches.includes(clean)) branches.push(clean);
	}
	if (branches.length > 20) return { kind: "refused", problem: "at most 20 branches" };
	return { kind: "ok", input: { title, body, parts, branches } };
}

export type TargetChoice = {
	readonly machine?: { readonly id: string; readonly name: string };
	readonly folder?: string;
	readonly branch?: string;
	readonly session?: { readonly id: string; readonly name: string };
};

/** Formats the chosen target as the message the agent receives. A picked session is a session handoff target alone. */
export function targetAnswerText(input: TargetInput, choice: TargetChoice): string {
	const lines: string[] = [];
	lines.push(`Target: ${input.title !== "" ? input.title : "working target"}`);
	if (input.parts.includes("session") && choice.session !== undefined) {
		lines.push(`session: ${choice.session.name} (${choice.session.id})`);
		return lines.join("\n");
	}
	if (input.parts.includes("machine")) {
		lines.push(
			choice.machine === undefined
				? "machine: (not chosen)"
				: `machine: ${choice.machine.name} (${choice.machine.id})`,
		);
	}
	if (input.parts.includes("folder")) lines.push(`folder: ${choice.folder ?? "(not chosen)"}`);
	if (input.parts.includes("branch")) lines.push(`branch: ${choice.branch ?? ""}`);
	return lines.join("\n");
}

/** Whether the chosen target is ready: a picked session alone completes it; else the machine/folder/branch parts. */
export function targetComplete(input: TargetInput, choice: TargetChoice): boolean {
	if (input.parts.includes("session") && choice.session !== undefined) return true;
	const wantsFolderTarget =
		input.parts.includes("machine") || input.parts.includes("folder") || input.parts.includes("branch");
	if (!wantsFolderTarget) return false;
	if (input.parts.includes("machine") && choice.machine === undefined) return false;
	if (input.parts.includes("folder") && (choice.folder ?? "").trim() === "") return false;
	if (input.parts.includes("branch") && (choice.branch ?? "").trim() === "") return false;
	return true;
}
