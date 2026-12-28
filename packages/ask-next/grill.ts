// The grill interview's pure model: 2–25 questions with choices or free text, showIf conditions that reference only
// earlier questions, one-question wizard visibility, answer validation and the summary text returned to the agent.

import type { GrillAnswer, GrillAnswerItem, GrillInput, GrillQuestion } from "./contract.ts";

/** The usage text `grill({})` answers with. */
export const GRILL_USAGE =
	"grill({ title, intro?, questions }) asks a person an adaptive interview of 2–25 questions, one at a time. Each " +
	"question has `id`, `title`, optional `body`, `choices` (empty for free text) and optional `showIf: { id, equals }` " +
	"referencing an earlier question. Choice questions may mark a choice `recommended: true` (shown as a pill, never " +
	"auto-selected). The wizard offers Back, Skip/Ask later, Not sure and a Review before sending. Returns " +
	'`{ status: "resolved", text }` with the question/answer summary, or how the request ended.';

export const GRILL_QUESTIONS_MIN = 2;
export const GRILL_QUESTIONS_MAX = 25;

export type GrillParse =
	| { readonly kind: "ok"; readonly input: GrillInput }
	| { readonly kind: "usage" }
	| { readonly kind: "refused"; readonly problem: string };

export function toGrillInput(args: unknown): GrillParse {
	if (typeof args !== "object" || args === null || Array.isArray(args)) {
		return { kind: "refused", problem: "expected an object" };
	}
	const record = args as Record<string, unknown>;
	if (record.questions === undefined && record.title === undefined) return { kind: "usage" };
	const title = typeof record.title === "string" ? record.title.trim() : "";
	if (title === "" || title.length > 200) return { kind: "refused", problem: "title is required (1–200 characters)" };
	const intro = typeof record.intro === "string" ? record.intro.trim() : "";
	if (intro.length > 2000) return { kind: "refused", problem: "intro is at most 2000 characters" };
	if (!Array.isArray(record.questions)) return { kind: "refused", problem: "questions must be a list" };
	if (record.questions.length < GRILL_QUESTIONS_MIN || record.questions.length > GRILL_QUESTIONS_MAX) {
		return { kind: "refused", problem: `questions must hold ${GRILL_QUESTIONS_MIN}–${GRILL_QUESTIONS_MAX} entries` };
	}
	const questions: GrillQuestion[] = [];
	const seen = new Set<string>();
	for (const raw of record.questions) {
		if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
			return { kind: "refused", problem: "a question must be an object" };
		}
		const q = raw as Record<string, unknown>;
		const id = typeof q.id === "string" ? q.id.trim() : "";
		if (id === "" || id.length > 40) return { kind: "refused", problem: "question id is required (1–40 characters)" };
		if (seen.has(id)) return { kind: "refused", problem: `duplicate question id "${id}"` };
		const qTitle = typeof q.title === "string" ? q.title.trim() : "";
		if (qTitle === "" || qTitle.length > 300) return { kind: "refused", problem: `question "${id}" needs a title` };
		const body = typeof q.body === "string" ? q.body.trim() : "";
		if (body.length > 2000) return { kind: "refused", problem: `question "${id}" body is too long` };
		const rawChoices = Array.isArray(q.choices) ? q.choices : [];
		if (rawChoices.length > 12) return { kind: "refused", problem: `question "${id}" has too many choices` };
		const choices: GrillQuestion["choices"] = [];
		for (const rawChoice of rawChoices) {
			if (typeof rawChoice !== "object" || rawChoice === null || Array.isArray(rawChoice)) {
				return { kind: "refused", problem: "a choice must be an object" };
			}
			const c = rawChoice as Record<string, unknown>;
			const label = typeof c.label === "string" ? c.label.trim() : "";
			if (label === "" || label.length > 200)
				return { kind: "refused", problem: `question "${id}" has an invalid choice` };
			if (choices.some((one) => one.label === label))
				return { kind: "refused", problem: `duplicate choice "${label}"` };
			const description = typeof c.description === "string" ? c.description.trim() : "";
			if (description.length > 600) return { kind: "refused", problem: "a choice description is too long" };
			choices.push({ label, description, recommended: c.recommended === true });
		}
		let showIf: GrillQuestion["showIf"];
		if (q.showIf !== undefined) {
			if (typeof q.showIf !== "object" || q.showIf === null || Array.isArray(q.showIf)) {
				return { kind: "refused", problem: "showIf must be an object" };
			}
			const cond = q.showIf as Record<string, unknown>;
			const ref = typeof cond.id === "string" ? cond.id.trim() : "";
			if (ref === "" || !seen.has(ref)) {
				return { kind: "refused", problem: `showIf of "${id}" must reference an earlier question` };
			}
			const equals = typeof cond.equals === "string" ? cond.equals.trim() : "";
			if (equals === "") return { kind: "refused", problem: `showIf of "${id}" needs equals` };
			const refQuestion = questions.find((one) => one.id === ref);
			if (
				refQuestion !== undefined &&
				refQuestion.choices.length > 0 &&
				!refQuestion.choices.some((one) => one.label === equals)
			) {
				return { kind: "refused", problem: `showIf of "${id}" names an unchosenable value "${equals}"` };
			}
			showIf = { id: ref, equals };
		}
		questions.push({ id, title: qTitle, body, choices, showIf });
		seen.add(id);
	}
	return { kind: "ok", input: { title, intro, questions } };
}

/** Whether `question` is visible given answers chosen so far. */
export function isQuestionVisible(question: GrillQuestion, answerById: ReadonlyMap<string, GrillAnswerItem>): boolean {
	if (question.showIf === undefined) return true;
	const answer = answerById.get(question.showIf.id);
	if (answer === undefined) return false;
	if (answer.kind === "choice") return answer.values.includes(question.showIf.equals);
	if (answer.kind === "text") return answer.text.trim() === question.showIf.equals;
	return false;
}

/** Questions visible in order for the answers so far. */
export function visibleQuestions(input: GrillInput, answers: readonly GrillAnswerItem[]): GrillQuestion[] {
	const byId = new Map(answers.map((answer) => [answer.id, answer]));
	return input.questions.filter((question) => isQuestionVisible(question, byId));
}

/** Checks a grill answer: every visible question answered once, choice values valid, hidden questions omitted. */
export function validateGrillAnswer(input: GrillInput, answer: GrillAnswer): void {
	const byId = new Map<string, GrillAnswerItem>();
	for (const item of answer.answers) {
		if (byId.has(item.id)) throw new Error(`grill: duplicate answer for "${item.id}"`);
		byId.set(item.id, item);
	}
	const visible = input.questions.filter((question) => isQuestionVisible(question, byId));
	const visibleIds = new Set(visible.map((question) => question.id));
	for (const id of byId.keys()) {
		if (!visibleIds.has(id)) throw new Error(`grill: question "${id}" is not visible`);
	}
	for (const question of visible) {
		const item = byId.get(question.id);
		if (item === undefined) throw new Error(`grill: question "${question.id}" is unanswered`);
		if (item.kind === "choice") {
			if (question.choices.length === 0) throw new Error(`grill: question "${question.id}" has no choices`);
			if (item.values.length !== 1) throw new Error(`grill: question "${question.id}" needs one choice`);
			if (!question.choices.some((one) => one.label === item.values[0])) {
				throw new Error(`grill: question "${question.id}" has an unknown choice`);
			}
		} else if (item.kind === "text") {
			if (question.choices.length > 0) throw new Error(`grill: question "${question.id}" takes a choice`);
			if (item.text.trim() === "") throw new Error(`grill: question "${question.id}" needs an answer`);
		} else if (item.kind === "unsure") {
			if (question.choices.length === 0)
				throw new Error(`grill: question "${question.id}" is not a choice question`);
		}
	}
}

/** The summary text for the agent: every visible question with its answer. */
export function grillSummaryText(input: GrillInput, answer: GrillAnswer): string {
	const byId = new Map(answer.answers.map((item) => [item.id, item]));
	const lines: string[] = [`Interview: ${input.title}`];
	let number = 0;
	for (const question of input.questions) {
		if (!isQuestionVisible(question, byId)) continue;
		const item = byId.get(question.id);
		if (item === undefined) continue;
		number += 1;
		const shown =
			item.kind === "choice"
				? item.values.join(", ")
				: item.kind === "text"
					? item.text.trim()
					: item.kind === "unsure"
						? "Not sure"
						: "Skipped (ask later)";
		lines.push(`${number}. ${question.title}: ${shown}`);
	}
	return lines.join("\n");
}
