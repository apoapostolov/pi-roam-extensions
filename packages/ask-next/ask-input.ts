// Pure helpers for the ask tool's arguments: the model's prompts (optional body, choices, multiple) as the request's
// input, the handoff default, and the usage text `ask({})` answers.

import { type AskInput, type AskPrompt, CHOICES_MAX, PROMPTS_MAX } from "./contract.ts";

/** One prompt as the tool takes it: only its title is required. */
export type ToolPrompt = {
	readonly title: string;
	readonly body?: string | undefined;
	readonly multiple?: boolean | undefined;
	readonly choices?: readonly { readonly label: string; readonly description?: string | undefined }[] | undefined;
	readonly kind?: "plain" | "number" | "range" | "date" | "datetime" | "time" | "window" | "availability" | undefined;
	readonly evidence?: boolean | undefined;
	readonly min?: number | undefined;
	readonly max?: number | undefined;
	readonly step?: number | undefined;
	readonly unit?: string | undefined;
	readonly from?: string | undefined;
	readonly to?: string | undefined;
	readonly days?: readonly string[] | undefined;
	readonly slots?: readonly string[] | undefined;
};

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** A finite number argument, or undefined when absent. */
function numberArg(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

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
	"prompts: [{ title, body?, multiple?, choices?: [{ label, description? }], kind?, min?, max?, step?, unit?, from?, to?, days?, slots? }] — 1 to 10 questions. A question with no choices is answered in the person's own words; `multiple` lets several choices be picked. `kind` can be plain (default), number, range (min/max/step/unit), date, datetime, time, window (from/to HH:MM) or availability (days and slots grid); `evidence: true` lets the person attach files.\n" +
	"handoff: true opens a handoff for a step only the person can do (its prompts are the steps); they mark it done " +
	"or unable to complete.\n" +
	'Waits for the person and returns `{ status: "resolved", text }` with the answers as the message they sent, or `{ status: "declined" | "closed" | "expired" }` when nobody answered.';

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
	const kind = raw.kind ?? "plain";
	if (!["plain", "number", "range", "date", "datetime", "time", "window", "availability"].includes(kind)) {
		return { kind: "refused", problem: `prompt ${index + 1}: unknown kind` };
	}
	if (kind === "plain") {
		return {
			kind: "ok",
			prompt: {
				title: title.slice(0, 300),
				body: (raw.body ?? "").trim().slice(0, 4000),
				multiple: normalized.length > 0 && raw.multiple === true,
				choices: normalized,
				...(raw.evidence === true ? { evidence: true } : {}),
			},
		};
	}
	if (normalized.length > 0)
		return { kind: "refused", problem: `prompt ${index + 1}: ${kind} questions take no choices` };
	const base = {
		title: title.slice(0, 300),
		body: (raw.body ?? "").trim().slice(0, 4000),
		multiple: false,
		choices: [],
		kind,
		...(raw.evidence === true ? { evidence: true } : {}),
	};
	const unit = typeof raw.unit === "string" ? raw.unit.trim().slice(0, 40) : "";
	if (kind === "number" || kind === "range") {
		const min = numberArg(raw.min) ?? (kind === "range" ? 0 : undefined);
		const max = numberArg(raw.max) ?? (kind === "range" ? 100 : undefined);
		const step = numberArg(raw.step) ?? 1;
		if (min !== undefined && max !== undefined && min >= max) {
			return { kind: "refused", problem: `prompt ${index + 1}: min must be less than max` };
		}
		if (step <= 0) return { kind: "refused", problem: `prompt ${index + 1}: step must be positive` };
		return {
			kind: "ok",
			prompt: {
				...base,
				...(min === undefined ? {} : { min }),
				...(max === undefined ? {} : { max }),
				step,
				...(unit === "" ? {} : { unit }),
			},
		};
	}
	if (kind === "window") {
		const from = typeof raw.from === "string" ? raw.from.trim() : "";
		const to = typeof raw.to === "string" ? raw.to.trim() : "";
		if (!TIME_RE.test(from) || !TIME_RE.test(to) || from >= to) {
			return { kind: "refused", problem: `prompt ${index + 1}: window needs from and to (HH:MM, from before to)` };
		}
		return { kind: "ok", prompt: { ...base, from, to } };
	}
	if (kind === "availability") {
		const daysRaw = raw.days ?? ["Mon", "Tue", "Wed", "Thu", "Fri"];
		const slotsRaw = raw.slots ?? ["Morning", "Afternoon", "Evening"];
		const days = [...new Set(daysRaw.map((day) => day.trim()).filter((day) => day !== ""))].slice(0, 7);
		const slots = [...new Set(slotsRaw.map((slot) => slot.trim()).filter((slot) => slot !== ""))].slice(0, 12);
		if (days.length === 0 || slots.length === 0) {
			return { kind: "refused", problem: `prompt ${index + 1}: availability needs days and slots` };
		}
		return { kind: "ok", prompt: { ...base, days, slots } };
	}
	return { kind: "ok", prompt: base };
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
