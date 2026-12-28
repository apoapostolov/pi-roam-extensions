// Pure helpers for the ask card: one prompt's state while the person answers, whether it counts as answered, the
// summary lines the agent reads with the question and its answer, reading a draft's text back, and the handoff's
// outcome text.

import type { AskAnswer, AskInput, AskPrompt } from "./contract.ts";

/** One prompt's state while the person answers: picked labels, their own words, a comment, or a rephrase ask. */
export type PromptState = {
	readonly selections: readonly string[];
	readonly other: string;
	readonly comment: string;
	readonly rephrase: boolean;
};

/** A prompt nothing was answered for yet. */
export const EMPTY_PROMPT_STATE: PromptState = { selections: [], other: "", comment: "", rephrase: false };

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):[0-5]\d$/;

/** Whether `text` is a real calendar date (YYYY-MM-DD). */
function validDate(text: string): boolean {
	const match = DATE_PATTERN.exec(text);
	if (match === null) return false;
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	const date = new Date(Date.UTC(year, month - 1, day));
	return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Whether a typed prompt's value is a valid answer for its kind and constraints. */
export function typedAnswerValid(prompt: AskPrompt, value: string): boolean {
	const text = value.trim();
	const kind = prompt.kind ?? "plain";
	if (kind === "plain") return text !== "";
	if (kind === "number" || kind === "range") {
		if (text === "") return false;
		const number = Number(text);
		if (!Number.isFinite(number)) return false;
		if (prompt.min !== undefined && number < prompt.min) return false;
		if (prompt.max !== undefined && number > prompt.max) return false;
		return true;
	}
	if (kind === "date") return validDate(text);
	if (kind === "datetime") {
		const match = DATETIME_PATTERN.exec(text);
		return match !== null && validDate(`${match[1]}-${match[2]}-${match[3]}`);
	}
	if (kind === "time") return TIME_PATTERN.test(text);
	if (kind === "window") {
		const parts = text.split(/[–-]/);
		if (parts.length !== 2) return false;
		const from = parts[0]!.trim();
		const to = parts[1]!.trim();
		return TIME_PATTERN.test(from) && TIME_PATTERN.test(to) && from < to;
	}
	if (kind === "availability") {
		const days = text
			.split("; ")
			.map((part) => part.trim())
			.filter((part) => part !== "");
		if (days.length === 0) return false;
		return days.every((part) => {
			const at = part.indexOf(": ");
			return at > 0 && part.slice(at + 2).trim() !== "";
		});
	}
	return text !== "";
}

/** The display text of a typed answer, with its unit or human formatting. */
export function typedAnswerDisplay(prompt: AskPrompt, value: string): string {
	const text = value.trim();
	const kind = prompt.kind ?? "plain";
	if (kind === "number" || kind === "range") {
		return prompt.unit === undefined || prompt.unit === "" ? text : `${text} ${prompt.unit}`;
	}
	if (kind === "datetime") return text.replace("T", " ");
	if (kind === "window") return text.replace(/[–-]/, "–");
	return text;
}

/** The phrase a rephrase answer sends. */
export const REPHRASE_LINE = "Rephrase the question.";
/** The phrase an unanswered prompt sends. */
export const NO_SELECTION = "No selection";

/** Whether the prompt was answered: a choice, their own words, a comment, or (for a choice question) a rephrase. */
export function isAnswered(prompt: AskPrompt, state: PromptState): boolean {
	if ((prompt.kind ?? "plain") !== "plain") return typedAnswerValid(prompt, state.other);
	if (state.selections.length > 0 || state.other.trim() !== "" || state.comment.trim() !== "") return true;
	return state.rephrase && prompt.choices.length > 0;
}

/** The line one prompt's answer is sent as: its question, the answer, and a comment under it. */
export function answerLine(prompt: AskPrompt, state: PromptState): string {
	const parts: string[] = [];
	if ((prompt.kind ?? "plain") !== "plain") {
		parts.push(typedAnswerDisplay(prompt, state.other));
	} else {
		if (state.selections.length > 0) parts.push(state.selections.join(", "));
		const written = state.other.trim();
		if (written !== "") parts.push(prompt.choices.length > 0 ? `Other: ${written}` : written);
		if (state.rephrase && prompt.choices.length > 0 && parts.length === 0) parts.push(REPHRASE_LINE);
	}
	const answer = parts.length === 0 ? NO_SELECTION : parts.join("; ");
	const comment = state.comment.trim();
	return `${prompt.title}: ${answer}${comment === "" ? "" : `\n  Comment: ${comment}`}`;
}

/** The message all the answers send: one line per question, in order, with its answer and comment. */
export function composeAskText(prompts: readonly AskPrompt[], states: readonly PromptState[]): string {
	return prompts.map((prompt, index) => answerLine(prompt, states[index] ?? EMPTY_PROMPT_STATE)).join("\n");
}

/** The answer the form sends: the formatted text alone, so the settlement row draws it as the person's message. */
export function answerOf(prompts: readonly AskPrompt[], states: readonly PromptState[]): AskAnswer {
	return { text: composeAskText(prompts, states) };
}

/** Whether every prompt was answered. */
export function allAnswered(prompts: readonly AskPrompt[], states: readonly PromptState[]): boolean {
	return prompts.every((prompt, index) => isAnswered(prompt, states[index] ?? EMPTY_PROMPT_STATE));
}

/** The states a fresh form starts with: the draft's text read back when it has one, else nothing answered. */
export function statesFromDraft(prompts: readonly AskPrompt[], draft: AskAnswer | undefined): PromptState[] {
	if (draft === undefined || draft.text === "") return prompts.map(() => EMPTY_PROMPT_STATE);
	return statesFromText(prompts, draft.text);
}

/** Where the answer for `prompt` ends inside its line (`Title: answer`), or undefined for a line naming no prompt. */
function answerAfter(prompt: AskPrompt, line: string): string | undefined {
	const head = `${prompt.title}: `;
	return line.startsWith(head) ? line.slice(head.length) : undefined;
}

/** One prompt's state from the answer part of its line (`Other: written` and `A, B` choices joined by `; `). */
function stateFromAnswer(prompt: AskPrompt, rest: string): PromptState {
	if (rest === NO_SELECTION) return EMPTY_PROMPT_STATE;
	if (rest === REPHRASE_LINE) return { ...EMPTY_PROMPT_STATE, rephrase: true };
	if (prompt.choices.length === 0) return { ...EMPTY_PROMPT_STATE, other: rest };
	let selections: string[] = [];
	let other = "";
	for (const part of rest.split("; ")) {
		if (part.startsWith("Other: ")) {
			other = part.slice("Other: ".length);
			continue;
		}
		const labels = part.split(", ");
		const known = labels.every((label) => prompt.choices.some((choice) => choice.label === label));
		if (known) selections = labels;
		else if (other === "") other = part;
	}
	return { ...EMPTY_PROMPT_STATE, selections, other };
}

/** The prompt states a composed answer text names (best effort on text edited by hand). */
export function statesFromText(prompts: readonly AskPrompt[], text: string): PromptState[] {
	const states: PromptState[] = prompts.map(() => EMPTY_PROMPT_STATE);
	const lines = text.split("\n");
	let current = -1;
	for (const line of lines) {
		if (line.startsWith("  Comment: ") && current >= 0) {
			states[current] = { ...states[current]!, comment: line.slice("  Comment: ".length) };
			continue;
		}
		for (let index = current + 1; index < prompts.length; index++) {
			const rest = answerAfter(prompts[index]!, line);
			if (rest === undefined) continue;
			current = index;
			states[index] = stateFromAnswer(prompts[index]!, rest);
			break;
		}
	}
	return states;
}

/** The step's title a handoff names ("" when the handoff is the default unnamed one). */
export function handoffStep(input: AskInput): string {
	const step = input.prompts.find((prompt) => !(prompt.title === "Human action needed" && prompt.body === ""));
	return step === undefined ? "" : step.title;
}

/** The handoff's answer text: done, or unable to complete, the step's title and the person's note when left. */
export function handoffAnswer(done: boolean, note: string, step = ""): AskAnswer {
	const written = note.trim().slice(0, 2000);
	const outcome =
		step === ""
			? done
				? "Handoff: done."
				: "Handoff: unable to complete."
			: done
				? `Handoff done: ${step}`
				: `Unable to complete: ${step}`;
	return { text: written === "" ? outcome : `${outcome}\nNote: ${written}` };
}
