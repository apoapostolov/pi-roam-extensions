// The proceed tool's pure rules: one natural next action to approve, with Proceed and Propose alternative, and the
// approval or alternative request returned to the agent.

import type { ProceedAnswer, ProceedInput, ProceedResult } from "./contract.ts";

/** The usage text `proceed({})` answers with. */
export const PROCEED_USAGE =
	"proceed({ action, detail? }) asks a person to approve one natural next action and start it. Use it only when " +
	"there is exactly one obvious continuation and no decision or branching for the person to make; use next_steps " +
	"for two or more options, ask for a decision or missing information, and artifacts for a file choice. Give a short " +
	"`action` label (1–300 characters) and optional `detail` (up to 2000 characters). The card shows Proceed and " +
	'Propose alternative; returns `{ status: "resolved", text }` with the approval or alternative request, or how the ' +
	"request ended.";

export type ProceedParse =
	| { readonly kind: "ok"; readonly input: ProceedInput }
	| { readonly kind: "usage" }
	| { readonly kind: "refused"; readonly problem: string };

export function toProceedInput(args: unknown): ProceedParse {
	if (typeof args !== "object" || args === null || Array.isArray(args)) {
		return { kind: "refused", problem: "expected an object" };
	}
	const record = args as Record<string, unknown>;
	if (record.action === undefined && record.detail === undefined) return { kind: "usage" };
	const action = typeof record.action === "string" ? record.action.trim() : "";
	if (action === "" || action.length > 300) {
		return { kind: "refused", problem: "action is required (1–300 characters)" };
	}
	if (record.detail !== undefined && typeof record.detail !== "string") {
		return { kind: "refused", problem: "detail must be text" };
	}
	const detail = typeof record.detail === "string" ? record.detail.trim() : "";
	if (detail.length > 2000) return { kind: "refused", problem: "detail is at most 2000 characters" };
	return { kind: "ok", input: { action, detail } };
}

/** Checks a proceed answer: the person either approved or asked for an alternative. */
export function validateProceedAnswer(_input: ProceedInput, answer: ProceedAnswer): void {
	if (answer.choice !== "proceed" && answer.choice !== "alternative") {
		throw new Error("proceed: choice must be proceed or alternative");
	}
}

/** Builds the result text and structured fields for a proceed answer. */
export function buildProceedResult(input: ProceedInput, answer: ProceedAnswer): ProceedResult {
	const approved = answer.choice === "proceed";
	const lines: string[] = [];
	if (approved) {
		lines.push(`Approved to proceed: ${input.action}.`);
		if (input.detail !== "") lines.push(input.detail);
		lines.push("Carry out only this approved action and bring back the result.");
	} else {
		lines.push(`Alternative requested — do not carry out: ${input.action}.`);
		if (input.detail !== "") lines.push(input.detail);
		lines.push(
			"Propose one different solution to the same problem, then offer its single next action for approval again.",
		);
	}
	return { text: lines.join("\n"), decision: answer.choice, action: input.action, detail: input.detail };
}

/** The short text shown on a settled proceed card. */
export function proceedSummaryText(input: ProceedInput, answer: ProceedAnswer): string {
	return `${answer.choice === "proceed" ? "Proceed" : "Propose alternative"}: ${input.action}`;
}
