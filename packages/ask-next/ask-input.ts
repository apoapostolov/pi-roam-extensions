// Pure helpers for the ask tool's arguments: the model's prompts (optional body, choices, multiple) as the request's
// input, the handoff default, and the usage text `ask({})` answers.

import { type AskInput, type AskPrompt, CHOICES_MAX, PROMPTS_MAX } from "./contract.ts";

/** One prompt as the tool takes it: only its title is required. */
export type ToolPrompt = {
	readonly title: string;
	readonly body?: string | undefined;
	readonly multiple?: boolean | undefined;
	readonly choices?: readonly { readonly label: string; readonly description?: string | undefined }[] | undefined;
};

/** What the tool's arguments take. */
export type AskArgs = {
	readonly handoff?: boolean | undefined;
	readonly prompts?: readonly ToolPrompt[] | undefined;
};

/** What the tool's arguments became: the request's input, the usage text, or why they are refused. */
export type AskArgsInput =
	| { readonly kind: "ok"; readonly input: AskInput }
	| { readonly kind: "usage" }
	| { readonly kind: "refused"; readonly problem: string };

/** What `ask({})` answers: how to call the tool. */
export const ASK_USAGE =
	"ask({ prompts, handoff? })\n" +
	"prompts: [{ title, body?, multiple?, choices?: [{ label, description? }] }] — 1 to 10 questions. A question with " +
	"no choices is answered in the person's own words; `multiple` lets several choices be picked.\n" +
	"handoff: true opens a handoff for a step only the person can do (its prompts are the steps); they mark it done " +
	"or unable to complete.\n" +
	"Returns a receipt at once; the answers arrive in this conversation as a message.";

/** One prompt the arguments describe, trimmed and checked. */
function promptOf(
	raw: ToolPrompt,
	index: number,
): { readonly kind: "ok"; readonly prompt: AskPrompt } | { readonly kind: "refused"; readonly problem: string } {
	const title = raw.title.trim();
	if (title === "") return { kind: "refused", problem: `prompt ${index + 1}: title is empty` };
	const choices = raw.choices ?? [];
	if (choices.length > CHOICES_MAX) {
		return { kind: "refused", problem: `prompt ${index + 1}: at most ${CHOICES_MAX} choices` };
	}
	const seen = new Set<string>();
	const normalized = [];
	for (const [at, choice] of choices.entries()) {
		const label = choice.label.trim();
		if (label === "") return { kind: "refused", problem: `prompt ${index + 1}, choice ${at + 1}: label is empty` };
		if (seen.has(label))
			return { kind: "refused", problem: `prompt ${index + 1}: choice "${label}" is listed twice` };
		seen.add(label);
		normalized.push({ label: label.slice(0, 200), description: (choice.description ?? "").trim().slice(0, 600) });
	}
	return {
		kind: "ok",
		prompt: {
			title: title.slice(0, 300),
			body: (raw.body ?? "").trim().slice(0, 4000),
			multiple: normalized.length > 0 && raw.multiple === true,
			choices: normalized,
		},
	};
}

/** The tool's arguments as the request's input (or its usage text, or why they are refused). */
export function toAskInput(args: AskArgs): AskArgsInput {
	const handoff = args.handoff === true;
	const raw = args.prompts ?? [];
	if (raw.length > PROMPTS_MAX) {
		return { kind: "refused", problem: `at most ${PROMPTS_MAX} prompts (got ${raw.length})` };
	}
	if (raw.length === 0) {
		if (!handoff) return { kind: "usage" };
		return {
			kind: "ok",
			input: { handoff: true, prompts: [{ title: "Human action needed", body: "", multiple: false, choices: [] }] },
		};
	}
	const prompts: AskPrompt[] = [];
	for (const [index, one] of raw.entries()) {
		const made = promptOf(one, index);
		if (made.kind === "refused") return made;
		prompts.push(made.prompt);
	}
	return { kind: "ok", input: { handoff, prompts } };
}
