// The grill interview's pure model: 2–100 questions with choices, free text or typed answers, earlier-only
// showIf conditions (all/any), frontier rounds, recommendations, coverage, kept hidden answers and synthesis.

import { typedAnswerDisplay, typedAnswerValid } from "./ask-rules.ts";
import type {
	AskPrompt,
	GrillAnswer,
	GrillAnswerItem,
	GrillCondition,
	GrillCoverageResult,
	GrillInput,
	GrillQuestion,
	GrillQuestionKind,
	GrillResult,
	GrillShowIf,
} from "./contract.ts";

/** The usage text `grill({})` answers with. */
export const GRILL_USAGE =
	"grill({ title, intro?, questions, rounds? }) asks a person an adaptive plan interview of 2–100 questions, one " +
	"at a time. Each question has `id`, `title`, optional `body`, `choices` (empty for free text) or `kind` " +
	"(number, range, date, datetime, time, window, availability, evidence), optional `recommendation: { value, why }`, " +
	"earlier-only `showIf` (one condition or `{ all }`/`{ any }`), `section`, `round`, `coverage`, `critical`, " +
	'`context` and `probe`. `rounds: "auto"` groups questions into frontier rounds. The card offers a question rail ' +
	"with progress, typed questions, Back/Next, Ask later, Not sure, Review and a final confirmation choice. Returns " +
	'`{ status: "resolved", text }` with the answers, decisions, open items and coverage, or how the request ended.';

export const GRILL_QUESTIONS_MIN = 2;
export const GRILL_QUESTIONS_MAX = 100;

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const KINDS = new Set<GrillQuestionKind>([
	"choice",
	"text",
	"number",
	"range",
	"date",
	"datetime",
	"time",
	"window",
	"availability",
	"evidence",
]);
const PROBES = new Set(["failure", "worst-case", "scale", "security"]);

export type GrillParse =
	| { readonly kind: "ok"; readonly input: GrillInput }
	| { readonly kind: "usage" }
	| { readonly kind: "refused"; readonly problem: string };

function numberArg(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** The conditions a showIf holds. */
export function conditionsOf(showIf: GrillShowIf | undefined): GrillCondition[] {
	if (showIf === undefined) return [];
	if ("id" in showIf) return [{ id: showIf.id, equals: showIf.equals }];
	if ("all" in showIf) return [...showIf.all];
	return [...showIf.any];
}

/** Validates and normalizes the grill tool arguments. */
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
		return {
			kind: "refused",
			problem: `questions must hold ${GRILL_QUESTIONS_MIN}–${GRILL_QUESTIONS_MAX} entries`,
		};
	}
	const rounds = record.rounds === undefined ? "auto" : record.rounds;
	if (rounds !== "auto" && rounds !== "manual") return { kind: "refused", problem: "rounds must be auto or manual" };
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

		const kind = q.kind === undefined ? (choices.length > 0 ? "choice" : "text") : q.kind;
		if (typeof kind !== "string" || !KINDS.has(kind as GrillQuestionKind)) {
			return { kind: "refused", problem: `question "${id}" has an unknown kind` };
		}
		if ((kind === "choice" && choices.length === 0) || (choices.length > 0 && kind !== "choice")) {
			return { kind: "refused", problem: `question "${id}" choices do not match its kind` };
		}

		let showIf: GrillShowIf | undefined;
		if (q.showIf !== undefined) {
			const parsed = parseShowIf(id, q.showIf, seen, questions);
			if (typeof parsed === "string") return { kind: "refused", problem: parsed };
			showIf = parsed;
		}
		let recommendation: GrillQuestion["recommendation"];
		if (q.recommendation !== undefined) {
			if (typeof q.recommendation !== "object" || q.recommendation === null || Array.isArray(q.recommendation)) {
				return { kind: "refused", problem: `question "${id}" recommendation must be an object` };
			}
			const rec = q.recommendation as Record<string, unknown>;
			const value = typeof rec.value === "string" ? rec.value.trim() : "";
			const why = typeof rec.why === "string" ? rec.why.trim() : "";
			if (value === "" || value.length > 300 || why.length > 600) {
				return { kind: "refused", problem: `question "${id}" recommendation needs a value (≤300) and why (≤600)` };
			}
			if (kind === "choice" && !choices.some((one) => one.label === value)) {
				return { kind: "refused", problem: `question "${id}" recommendation value is not a choice` };
			}
			recommendation = { value, why };
		}

		const clean: GrillQuestion = { id, title: qTitle, body, choices };
		if (q.kind !== undefined || kind !== (choices.length > 0 ? "choice" : "text"))
			clean.kind = kind as GrillQuestionKind;
		if (q.kind !== undefined) clean.kind = kind as GrillQuestionKind;
		if (recommendation !== undefined) clean.recommendation = recommendation;
		if (showIf !== undefined) clean.showIf = showIf;

		if (kind === "number" || kind === "range") {
			const min = numberArg(q.min) ?? (kind === "range" ? 0 : undefined);
			const max = numberArg(q.max) ?? (kind === "range" ? 100 : undefined);
			const step = numberArg(q.step) ?? 1;
			if (min !== undefined && max !== undefined && min >= max) {
				return { kind: "refused", problem: `question "${id}" min must be less than max` };
			}
			if (step <= 0) return { kind: "refused", problem: `question "${id}" step must be positive` };
			if (min !== undefined) clean.min = min;
			if (max !== undefined) clean.max = max;
			if (q.step !== undefined || kind === "range") clean.step = step;
		}
		if (typeof q.unit === "string" && q.unit.trim() !== "") {
			if (q.unit.trim().length > 40) return { kind: "refused", problem: `question "${id}" unit is too long` };
			clean.unit = q.unit.trim();
		}
		if (kind === "window") {
			const from = typeof q.from === "string" ? q.from.trim() : "";
			const to = typeof q.to === "string" ? q.to.trim() : "";
			if (!TIME_RE.test(from) || !TIME_RE.test(to) || from >= to) {
				return { kind: "refused", problem: `question "${id}" window needs from and to (HH:MM, from before to)` };
			}
			clean.from = from;
			clean.to = to;
		}
		if (kind === "availability") {
			const daysRaw = Array.isArray(q.days) && q.days.length > 0 ? q.days : ["Mon", "Tue", "Wed", "Thu", "Fri"];
			const slotsRaw = Array.isArray(q.slots) && q.slots.length > 0 ? q.slots : ["Morning", "Afternoon", "Evening"];
			const days = [
				...new Set(
					daysRaw
						.filter((one): one is string => typeof one === "string")
						.map((one) => one.trim())
						.filter((one) => one !== ""),
				),
			].slice(0, 7);
			const slots = [
				...new Set(
					slotsRaw
						.filter((one): one is string => typeof one === "string")
						.map((one) => one.trim())
						.filter((one) => one !== ""),
				),
			].slice(0, 12);
			if (days.length === 0 || slots.length === 0) {
				return { kind: "refused", problem: `question "${id}" availability needs days and slots` };
			}
			clean.days = days;
			clean.slots = slots;
		}
		if (typeof q.section === "string" && q.section.trim() !== "") {
			if (q.section.trim().length > 120) return { kind: "refused", problem: `question "${id}" section is too long` };
			clean.section = q.section.trim();
		}
		if (q.round !== undefined) {
			if (!Number.isInteger(q.round) || (q.round as number) < 1 || (q.round as number) > 50) {
				return { kind: "refused", problem: `question "${id}" round must be 1–50` };
			}
			clean.round = q.round as number;
		}
		if (q.coverage !== undefined) {
			if (!Array.isArray(q.coverage))
				return { kind: "refused", problem: `question "${id}" coverage must be a list` };
			const coverage = [
				...new Set(
					q.coverage
						.filter((one): one is string => typeof one === "string")
						.map((one) => one.trim())
						.filter((one) => one !== ""),
				),
			].slice(0, 12);
			if (coverage.some((one) => one.length > 40))
				return { kind: "refused", problem: `question "${id}" coverage is too long` };
			if (coverage.length > 0) clean.coverage = coverage;
		}
		if (q.critical === true) clean.critical = true;
		if (typeof q.context === "string" && q.context.trim() !== "") {
			if (q.context.trim().length > 1000)
				return { kind: "refused", problem: `question "${id}" context is too long` };
			clean.context = q.context.trim();
		}
		if (q.probe !== undefined) {
			if (typeof q.probe !== "string" || !PROBES.has(q.probe)) {
				return { kind: "refused", problem: `question "${id}" probe is unknown` };
			}
			clean.probe = q.probe as GrillQuestion["probe"];
		}
		questions.push(clean);
		seen.add(id);
	}
	return { kind: "ok", input: { title, intro, questions, rounds: rounds as "auto" | "manual" } };
}

function parseCondition(
	questionId: string,
	raw: unknown,
	seen: ReadonlySet<string>,
	questions: readonly GrillQuestion[],
): GrillCondition | string {
	if (typeof raw !== "object" || raw === null || Array.isArray(raw))
		return `showIf of "${questionId}" must be an object`;
	const cond = raw as Record<string, unknown>;
	const ref = typeof cond.id === "string" ? cond.id.trim() : "";
	if (ref === "" || !seen.has(ref)) return `showIf of "${questionId}" must reference an earlier question`;
	const equals = typeof cond.equals === "string" ? cond.equals.trim() : "";
	if (equals === "") return `showIf of "${questionId}" needs equals`;
	const refQuestion = questions.find((one) => one.id === ref);
	if (
		refQuestion !== undefined &&
		questionKind(refQuestion) === "choice" &&
		!refQuestion.choices.some((one) => one.label === equals)
	) {
		return `showIf of "${questionId}" names an unchosenable value "${equals}"`;
	}
	return { id: ref, equals };
}

function parseShowIf(
	questionId: string,
	raw: unknown,
	seen: ReadonlySet<string>,
	questions: readonly GrillQuestion[],
): GrillShowIf | string {
	if (typeof raw !== "object" || raw === null || Array.isArray(raw))
		return `showIf of "${questionId}" must be an object`;
	const record = raw as Record<string, unknown>;
	if (record.id !== undefined) {
		const cond = parseCondition(questionId, raw, seen, questions);
		return typeof cond === "string" ? cond : cond;
	}
	const key = record.all !== undefined ? "all" : record.any !== undefined ? "any" : "";
	if (key === "" || !Array.isArray(record[key])) return `showIf of "${questionId}" needs id, all or any`;
	const list = record[key] as unknown[];
	if (list.length === 0 || list.length > 10) return `showIf of "${questionId}" needs 1–10 conditions`;
	const conds: GrillCondition[] = [];
	for (const item of list) {
		const cond = parseCondition(questionId, item, seen, questions);
		if (typeof cond === "string") return cond;
		conds.push(cond);
	}
	return key === "all" ? { all: conds } : { any: conds };
}

/** The kind of a question: explicit or inferred from choices. */
export function questionKind(question: GrillQuestion): GrillQuestionKind {
	if (question.kind !== undefined) return question.kind;
	return question.choices.length > 0 ? "choice" : "text";
}

/** The recommendation shown for a question: explicit value/why, else the choice marked recommended. */
export function recommendationOf(
	question: GrillQuestion,
): { readonly value: string; readonly why: string } | undefined {
	if (question.recommendation !== undefined) return question.recommendation;
	const picked = question.choices.find((choice) => choice.recommended);
	return picked === undefined ? undefined : { value: picked.label, why: "" };
}

type ConditionState = "yes" | "no" | "blocked";

function conditionState(cond: GrillCondition, byId: ReadonlyMap<string, GrillAnswerItem>): ConditionState {
	const answer = byId.get(cond.id);
	if (answer === undefined || answer.kind === "unsure" || answer.kind === "skipped") return "blocked";
	if (answer.kind === "choice") {
		if (answer.values.length === 0) return "blocked";
		return answer.values.includes(cond.equals) ? "yes" : "no";
	}
	const value = (answer.text !== "" ? answer.text : answer.values.join(", ")).trim();
	if (value === "") return "blocked";
	return value === cond.equals || answer.values.includes(cond.equals) ? "yes" : "no";
}

function showIfState(showIf: GrillShowIf | undefined, byId: ReadonlyMap<string, GrillAnswerItem>): ConditionState {
	if (showIf === undefined) return "yes";
	if ("id" in showIf) return conditionState(showIf, byId);
	if ("all" in showIf) {
		let blocked = false;
		for (const cond of showIf.all) {
			const state = conditionState(cond, byId);
			if (state === "no") return "no";
			if (state === "blocked") blocked = true;
		}
		return blocked ? "blocked" : "yes";
	}
	let blocked = false;
	for (const cond of showIf.any) {
		const state = conditionState(cond, byId);
		if (state === "yes") return "yes";
		if (state === "blocked") blocked = true;
	}
	return blocked ? "blocked" : "no";
}

export type GrillAvailability = "visible" | "hidden" | "locked";

/** Whether a question is visible, hidden by an answered branch, or locked behind an unanswered prerequisite. */
export function availabilityOf(question: GrillQuestion, byId: ReadonlyMap<string, GrillAnswerItem>): GrillAvailability {
	const state = showIfState(question.showIf, byId);
	return state === "yes" ? "visible" : state === "no" ? "hidden" : "locked";
}

/** Whether `question` is visible given answers chosen so far. */
export function isQuestionVisible(question: GrillQuestion, answerById: ReadonlyMap<string, GrillAnswerItem>): boolean {
	return availabilityOf(question, answerById) === "visible";
}

/** Questions visible in order for the answers so far. */
export function visibleQuestions(input: GrillInput, answers: readonly GrillAnswerItem[]): GrillQuestion[] {
	const byId = new Map(answers.map((answer) => [answer.id, answer]));
	return input.questions.filter((question) => isQuestionVisible(question, byId));
}

function askPromptOf(question: GrillQuestion): AskPrompt {
	const kind = questionKind(question);
	return {
		title: question.title,
		body: question.body,
		multiple: false,
		choices: question.choices.map((choice) => ({ label: choice.label, description: choice.description })),
		...(kind === "choice" || kind === "text" || kind === "evidence" ? {} : { kind }),
		...(question.min === undefined ? {} : { min: question.min }),
		...(question.max === undefined ? {} : { max: question.max }),
		...(question.step === undefined ? {} : { step: question.step }),
		...(question.unit === undefined ? {} : { unit: question.unit }),
		...(question.from === undefined ? {} : { from: question.from }),
		...(question.to === undefined ? {} : { to: question.to }),
		...(question.days === undefined ? {} : { days: question.days }),
		...(question.slots === undefined ? {} : { slots: question.slots }),
	};
}

/** Whether an answer item is valid for its question (unsure and skipped are always allowed explicit states). */
function validItem(question: GrillQuestion, item: GrillAnswerItem): boolean {
	if (item.kind === "unsure" || item.kind === "skipped") return true;
	const kind = questionKind(question);
	if (kind === "choice") {
		return (
			item.kind === "choice" &&
			item.values.length === 1 &&
			question.choices.some((one) => one.label === item.values[0])
		);
	}
	if (kind === "text") return item.kind === "text" && item.text.trim() !== "";
	if (kind === "evidence") return item.kind === "evidence" && (item.text.trim() !== "" || item.values.length > 0);
	return item.kind === kind && typedAnswerValid(askPromptOf(question), item.text);
}

/** Checks a grill answer: every visible question answered once with valid input, hidden kept allowed. */
export function validateGrillAnswer(input: GrillInput, answer: GrillAnswer): void {
	const byId = new Map<string, GrillAnswerItem>();
	for (const item of answer.answers) {
		if (byId.has(item.id)) throw new Error(`grill: duplicate answer for "${item.id}"`);
		byId.set(item.id, item);
	}
	for (const item of answer.answers) {
		const question = input.questions.find((one) => one.id === item.id);
		if (question === undefined) throw new Error(`grill: unknown question "${item.id}"`);
		if (!validItem(question, item)) throw new Error(`grill: invalid answer for "${item.id}"`);
	}
	for (const question of input.questions) {
		if (availabilityOf(question, byId) !== "visible") continue;
		if (!byId.has(question.id)) throw new Error(`grill: question "${question.id}" is unanswered`);
	}
}

/** The depth of a question in the dependency tree: explicit round or one after its latest prerequisite. */
export function questionRound(input: GrillInput, question: GrillQuestion): number {
	if (question.round !== undefined) return question.round;
	const refs = conditionsOf(question.showIf);
	if (refs.length === 0) return 1;
	let deepest = 0;
	for (const cond of refs) {
		const ref = input.questions.find((one) => one.id === cond.id);
		if (ref !== undefined) deepest = Math.max(deepest, questionRound(input, ref));
	}
	return deepest + 1;
}

/** Rounds in the interview: highest round number (at least 1). */
export function grillRoundCount(input: GrillInput): number {
	let max = 1;
	for (const question of input.questions) max = Math.max(max, questionRound(input, question));
	return max;
}

/** The display text of one answer item. */
export function answerDisplay(question: GrillQuestion, item: GrillAnswerItem): string {
	if (item.kind === "choice") return item.values.join(", ");
	if (item.kind === "text") return item.text.trim();
	if (item.kind === "evidence") return item.text.trim() !== "" ? item.text.trim() : item.values.join(", ");
	if (item.kind === "unsure") return "Not sure";
	if (item.kind === "skipped") return "Skipped (ask later)";
	return typedAnswerDisplay(askPromptOf(question), item.text);
}

function coverageOf(input: GrillInput, byId: ReadonlyMap<string, GrillAnswerItem>): GrillCoverageResult[] {
	const areas: string[] = [];
	for (const question of input.questions) {
		for (const area of question.coverage ?? []) if (!areas.includes(area)) areas.push(area);
	}
	return areas.map((area) => {
		const tagged = input.questions.filter((question) => (question.coverage ?? []).includes(area));
		let done = true;
		for (const question of tagged) {
			if (availabilityOf(question, byId) !== "visible") continue;
			const item = byId.get(question.id);
			if (item === undefined || item.kind === "unsure" || item.kind === "skipped") {
				done = false;
				break;
			}
		}
		return {
			area,
			status: done ? "done" : "open",
			critical: !done && tagged.some((question) => question.critical === true),
		};
	});
}

/** Coverage of the interview's tagged areas for the given answers. */
export function grillCoverage(input: GrillInput, answers: readonly GrillAnswerItem[]): GrillCoverageResult[] {
	return coverageOf(input, new Map(answers.map((item) => [item.id, item])));
}

/** The summary text for the agent: visible questions/answers, then coverage, kept branches and alignment if used. */
export function grillSummaryText(input: GrillInput, answer: GrillAnswer): string {
	const byId = new Map(answer.answers.map((item) => [item.id, item]));
	const lines: string[] = [`Interview: ${input.title}`];
	let number = 0;
	for (const question of input.questions) {
		if (availabilityOf(question, byId) !== "visible") continue;
		const item = byId.get(question.id);
		if (item === undefined) continue;
		number += 1;
		lines.push(`${number}. ${question.title}: ${answerDisplay(question, item)}`);
	}
	const coverage = coverageOf(input, byId);
	if (coverage.length > 0) {
		lines.push(
			`Coverage: ${coverage.map((one) => `${one.area} ${one.status}${one.critical ? " (critical)" : ""}`).join(", ")}`,
		);
	}
	const kept = input.questions.filter(
		(question) => availabilityOf(question, byId) !== "visible" && byId.has(question.id),
	);
	if (kept.length > 0) {
		lines.push("Kept from hidden branches:");
		for (const question of kept) {
			lines.push(`- ${question.title}: ${answerDisplay(question, byId.get(question.id)!)}`);
		}
	}
	if (answer.aligned !== undefined)
		lines.push(answer.aligned ? "Review: these answers look right" : "Review: still open for changes");
	return lines.join("\n");
}

/** Builds the structured result and its text. */
export function buildGrillResult(input: GrillInput, answer: GrillAnswer): GrillResult {
	const byId = new Map(answer.answers.map((item) => [item.id, item]));
	const decisions: GrillResult["decisions"] = [];
	const openItems: GrillResult["openItems"] = [];
	const hiddenKept: GrillResult["hiddenKept"] = [];
	for (const question of input.questions) {
		const availability = availabilityOf(question, byId);
		const item = byId.get(question.id);
		if (availability === "visible" && item !== undefined) {
			const status = item.kind === "unsure" || item.kind === "skipped" ? item.kind : "answered";
			const recommended = recommendationOf(question)?.value ?? "";
			const shown = answerDisplay(question, item);
			const overridden =
				recommended !== "" &&
				item.kind !== "unsure" &&
				item.kind !== "skipped" &&
				(item.kind === "choice" ? !item.values.includes(recommended) : shown !== recommended);
			decisions.push({
				id: question.id,
				title: question.title,
				section: question.section ?? "",
				answer: shown,
				status,
				recommended,
				overridden,
			});
			if (status !== "answered") {
				openItems.push({
					id: question.id,
					title: question.title,
					status,
					recommendation: recommended,
				});
			}
		} else if (availability !== "visible" && item !== undefined) {
			hiddenKept.push({ id: question.id, title: question.title, answer: answerDisplay(question, item) });
		}
	}
	return {
		text: grillSummaryText(input, answer),
		decisions,
		openItems,
		coverage: coverageOf(input, byId),
		hiddenKept,
		roundCount: grillRoundCount(input),
		...(answer.aligned === undefined ? {} : { aligned: answer.aligned }),
	};
}
