// Pure helpers for the next-steps offer: the tool's arguments to the request input, the answer text from the picks,
// and the mutual exclusions an option's alternates name.

import type { NextStepOption, NextStepsAnswer, NextStepsInput } from "./contract.ts";

/** What the \`offer\` tool takes: the labels and their optional marks. */
export type OfferArgs = {
	readonly title?: string | undefined;
	readonly options: readonly string[];
	readonly multi?: boolean | undefined;
	readonly rec?: string | undefined;
	readonly risky?: string | undefined;
	readonly subtitles?: readonly string[] | undefined;
	readonly tags?: readonly string[] | undefined;
	readonly alternates?: string | undefined;
	readonly other?: boolean | undefined;
};

/** What the tool's arguments became: the request's input, or why they are refused. */
export type OfferInput =
	| { readonly kind: "ok"; readonly input: NextStepsInput }
	| { readonly kind: "refused"; readonly problem: string };

/** The most options one offer holds. */
export const OPTIONS_MAX = 8;
/** The fewest options one offer holds. */
export const OPTIONS_MIN = 2;

/** The 1-based options named in a comma- or space-separated list, in range, each once, in order. */
export function parseIndexes(text: string | undefined, count: number): number[] {
	if (text === undefined) return [];
	const seen = new Set<number>();
	for (const part of text.split(/[,\s]+/)) {
		if (part === "") continue;
		const value = Number(part);
		if (!Number.isInteger(value) || value < 1 || value > count) continue;
		seen.add(value);
	}
	return [...seen].sort((a, b) => a - b);
}

/** The alternates string (`"1,3|2"`) as groups of 0-based option indexes, each group two or more. */
export function parseAlternates(text: string | undefined, count: number): number[][] {
	if (text === undefined) return [];
	return text
		.split("|")
		.map((group) => parseIndexes(group, count).map((index) => index - 1))
		.filter((group) => group.length >= 2);
}

/** Every option's mutually exclusive partners, 0-based, in order: an option that excludes another. */
export function exclusionsOf(groups: readonly (readonly number[])[], count: number): number[][] {
	const sets = Array.from({ length: count }, () => new Set<number>());
	for (const group of groups) {
		for (const index of group) {
			if (index < 0 || index >= count) continue;
			for (const other of group) {
				if (other !== index && other >= 0 && other < count) sets[index].add(other);
			}
		}
	}
	return sets.map((set) => [...set].sort((a, b) => a - b));
}

/**
 * The tool's arguments as the request's input. Labels are trimmed; subtitles and tags are taken by position, trimmed
 * and bounded; rec, risky and alternates name 1-based options of the offer.
 */
export function toNextStepsInput(args: OfferArgs): OfferInput {
	const labels = args.options.map((label) => label.trim());
	if (labels.length < OPTIONS_MIN) {
		return { kind: "refused", problem: `offer at least ${OPTIONS_MIN} options (got ${labels.length})` };
	}
	if (labels.length > OPTIONS_MAX) {
		return { kind: "refused", problem: `offer at most ${OPTIONS_MAX} options (got ${labels.length})` };
	}
	const empty = labels.indexOf("");
	if (empty >= 0) return { kind: "refused", problem: `option ${empty + 1} is empty` };
	const count = labels.length;
	const recommended = new Set(parseIndexes(args.rec, count).map((index) => index - 1));
	const risky = new Set(parseIndexes(args.risky, count).map((index) => index - 1));
	const exclusions = exclusionsOf(parseAlternates(args.alternates, count), count);
	const options: NextStepOption[] = labels.map((label, index) => ({
		label,
		subtitle: (args.subtitles?.[index] ?? "").trim().slice(0, 600),
		recommended: recommended.has(index),
		risky: risky.has(index),
		tag: (args.tags?.[index] ?? "").trim().slice(0, 80),
		excludes: exclusions[index] ?? [],
	}));
	return {
		kind: "ok",
		input: {
			title: (args.title ?? "").trim().slice(0, 120),
			options,
			multi: args.multi ?? true,
			other: args.other ?? false,
		},
	};
}

/** Whether the option at `index` names `other` among its exclusions, either way round. */
export function excludesOne(input: NextStepsInput, index: number, other: number): boolean {
	const a = input.options[index];
	const b = input.options[other];
	return a?.excludes.includes(other) === true || b?.excludes.includes(index) === true;
}

/** The ones picked so far after picking `index`: the pick alone when single, else the pick without those it excludes. */
export function pickIndex(input: NextStepsInput, picked: readonly number[], index: number): number[] {
	if (isBlocked(input, picked, index)) return [...picked];
	if (!input.multi) return [index];
	if (picked.includes(index)) return picked.filter((at) => at !== index);
	return [...picked, index].sort((a, b) => a - b);
}

/** One selected option blocks another while it is picked. */
export function isBlocked(input: NextStepsInput, picked: readonly number[], index: number): boolean {
	if (picked.includes(index)) return false;
	return picked.some((at) => excludesOne(input, index, at));
}

/** The labels of the picked indexes, in the offer's order. */
export function pickedLabels(input: NextStepsInput, picked: readonly number[]): string[] {
	return [...picked]
		.sort((a, b) => a - b)
		.map((index) => input.options[index]?.label)
		.filter((label): label is string => label !== undefined);
}

/**
 * The message the person's picks send, a proper prompt for the agent: the offer's title on its own line when it has
 * one, then one picked label alone as it is, or several as a markdown list, with something written in the other row as
 * its own line (alone, or after the picks).
 */
export function composeAnswerText(input: NextStepsInput, picked: readonly number[], other: string): string {
	const labels = pickedLabels(input, picked);
	const written = other.trim();
	const items = [...labels, ...(written === "" ? [] : [written])];
	if (items.length === 0) return "";
	const body = items.length === 1 ? items[0]! : items.map((line) => `- ${line}`).join("\n");
	const title = input.title.trim();
	return title === "" ? body : `${title}\n${body}`;
}

/** The answer the form sends for the current picks and other text. */
export function answerOf(input: NextStepsInput, picked: readonly number[], other: string): NextStepsAnswer {
	return { text: composeAnswerText(input, picked, other) };
}

/** The picks and other text a draft's answer text names, for a form reopened on it (best effort on edited text). */
export function selectionFromText(input: NextStepsInput, text: string): { picked: number[]; other: string } {
	const lines = text.split("\n");
	const title = input.title.trim();
	if (title !== "" && lines[0]?.trim() === title) lines.shift();
	const picked: number[] = [];
	const rest: string[] = [];
	for (const raw of lines) {
		const line = (raw.startsWith("- ") ? raw.slice(2) : raw).trim();
		if (line === "") continue;
		const at = input.options.findIndex((option) => option.label === line);
		if (at >= 0 && !picked.includes(at)) picked.push(at);
		else rest.push(line);
	}
	picked.sort((a, b) => a - b);
	return { picked, other: rest.join("\n") };
}

/** The longest explanation request sent as an answer (under the answer's 4000-character limit). */
export const EXPLAIN_MAX = 3900;

/**
 * What the Explain options button sends back to the agent: explain every option in plain, less technical language —
 * pros, cons and risks — and then offer the same next steps again at the end of the reply.
 */
export function explainPrompt(input: NextStepsInput): string {
	const lines: string[] = [
		"Explain the options below in detail before I choose. Use simple, low-technical language: for each option say " +
			"what it means, its pros, its cons and any risks or side effects. Then offer the same next steps again at " +
			"the end of your reply (call next_steps with the same options) so I can pick.",
		"",
	];
	const title = input.title.trim();
	if (title !== "") lines.push(`Title: ${clip(title, 120)}`);
	for (const [index, option] of input.options.entries()) {
		const marks = `${option.recommended ? " [recommended]" : ""}${option.risky ? " [risky]" : ""}${
			option.tag === "" ? "" : ` [${clip(option.tag, 40)}]`
		}`;
		const subtitle = option.subtitle === "" ? "" : ` — ${clip(option.subtitle, 140)}`;
		lines.push(`${index + 1}. ${clip(option.label, 180)}${subtitle}${marks}`);
	}
	if (input.other) lines.push("And an optional free-text row for something else.");
	return clip(lines.join("\n"), EXPLAIN_MAX);
}

/** `text` cut to at most `max` characters, ending in an ellipsis when cut. */
function clip(text: string, max: number): string {
	return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1))}…`;
}
