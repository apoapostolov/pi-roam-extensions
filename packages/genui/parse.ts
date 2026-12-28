// Pure helpers for the show tool: the model's arguments to the request's input (and the refusal text when a block
// can't draw), and the response a board's state composes (the message the person sends).

import {
	actsBeforeModel,
	type Block,
	type ChecklistBlock,
	FOLLOW_UPS_MAX,
	type FormBlock,
	type FormField,
	type FormOption,
	NO_SEND,
	readBoard,
} from "./blocks.ts";
import { specOf } from "./catalog.ts";
import type { GenuiAnswer, GenuiFollowUp, GenuiInput } from "./contract.ts";

/** What `show({})` answers: how to call the tool. */
export const SHOW_USAGE =
	"show({ blocks, title?, follow_ups?, align?, text_align? })\n" +
	"blocks: the board's blocks in order (a chart, kpis, table, list, timeline, progress, callout, steps, flip, quote, " +
	"source, checklist, form, calculator, actions, suggestions, and the layout blocks row, grid, columns, section, tabs; " +
	'atoms heading, text, badge, divider, link, button, bar, image). Each has a "type".\n' +
	"title?: the card's title (read off its first heading or block title when left out).\n" +
	'follow_ups?: 1-4 buttons under the board, each { label, run } (a tap sends "run" as the person\'s next message).\n' +
	"align?: left | center | right (where the blocks sit; a block's own align wins); text_align?: the same words for how words read.\n" +
	'Read the block catalog with api("apo__genui__tools"). Returns a receipt at once; what the person sends from the ' +
	"board arrives in this conversation as their next message.";

/** What the tool's arguments take: each checked here, not by the harness, so a wrong board answers a fixable text. */
export type ShowArgs = {
	readonly title?: unknown;
	readonly blocks?: unknown;
	readonly follow_ups?: unknown;
	readonly align?: unknown;
	readonly text_align?: unknown;
};

/** One of the placement words, trimmed and caseless; undefined for anything else. */
function alignWord(value: unknown): "left" | "center" | "right" | undefined {
	if (typeof value !== "string") return undefined;
	const word = value.trim().toLowerCase();
	return word === "left" || word === "center" || word === "right" ? word : undefined;
}

/** What the tool's arguments became: the request's input, the usage text, or why they are refused. */
export type ShowParse =
	| { readonly kind: "ok"; readonly input: GenuiInput }
	| { readonly kind: "usage" }
	| { readonly kind: "refused"; readonly problem: string };

function asList(raw: unknown): unknown[] | null {
	if (typeof raw === "string") {
		try {
			const parsed: unknown = JSON.parse(raw);
			return Array.isArray(parsed) ? parsed : parsed !== null && typeof parsed === "object" ? [parsed] : null;
		} catch {
			return null;
		}
	}
	if (Array.isArray(raw)) return raw;
	if (raw !== null && typeof raw === "object") return [raw];
	return null;
}

/** The block types the problems are about, each once, in order: the innermost block with a type on each path. */
function kindsOf(problems: readonly string[], list: readonly unknown[]): string[] {
	const kinds: string[] = [];
	for (const problem of problems) {
		let node: unknown = list;
		let kind: string | undefined;
		for (const step of (problem.split(":", 1)[0] ?? "").split(".")) {
			if (Array.isArray(node) && /^\d+$/.test(step)) node = node[Number(step)];
			else if (node !== null && typeof node === "object" && step in (node as Record<string, unknown>)) {
				node = (node as Record<string, unknown>)[step];
			} else break;
			if (node !== null && typeof node === "object" && !Array.isArray(node)) {
				const type = (node as Record<string, unknown>).type;
				if (typeof type === "string") kind = type;
			}
		}
		if (kind !== undefined && !kinds.includes(kind)) kinds.push(kind);
	}
	return kinds;
}

/** The text the model reads when the board is refused: the problems, then how to write up to three of its blocks. */
export function refusalText(problems: readonly string[], raw: unknown): string {
	let text = `Not drawn. Fix these and call show again:\n${problems.map((p) => `- ${p}`).join("\n")}`;
	const list = asList(raw) ?? [];
	const specs = kindsOf(problems, list)
		.slice(0, 3)
		.flatMap((kind) => {
			const spec = specOf(kind) ?? specOf(kind === "kpi" || kind === "stat" ? "stat" : kind);
			return spec === undefined ? [] : [spec];
		});
	if (specs.length > 0) text += `\n\nHow to write ${specs.length === 1 ? "it" : "them"}:\n${specs.join("\n")}`;
	return text;
}

/** The follow-up buttons as the board stores them, or the problems. */
function readFollowUps(raw: unknown): { followUps: GenuiFollowUp[]; problems: string[] } {
	if (raw === undefined || raw === null) return { followUps: [], problems: [] };
	if (!Array.isArray(raw))
		return { followUps: [], problems: ["follow_ups: needs a list of buttons, each with a label and a run message"] };
	if (raw.length === 0) return { followUps: [], problems: [] };
	if (raw.length > FOLLOW_UPS_MAX) {
		return { followUps: [], problems: [`follow_ups: needs 1-${FOLLOW_UPS_MAX} buttons`] };
	}
	const followUps: GenuiFollowUp[] = [];
	const problems: string[] = [];
	for (const [i, item] of raw.entries()) {
		const one = item !== null && typeof item === "object" ? (item as Record<string, unknown>) : {};
		const label = typeof one.label === "string" ? one.label.trim().slice(0, 60) : "";
		const run = typeof one.run === "string" ? one.run.trim().slice(0, 1000) : "";
		if (label === "" || run === "") problems.push(`follow_ups.${i}: button needs a label and a run message`);
		else if (actsBeforeModel(run)) problems.push(`follow_ups.${i}: ${NO_SEND}`);
		else followUps.push({ label, run });
	}
	return { followUps, problems };
}

/** What the tool's arguments are checked against besides their shape: the kinds switched on where the session works. */
export type ShowParseOptions = {
	/** The block kinds switched on here (none left out: every kind). */
	readonly enabled?: readonly string[];
	/** Whether the advanced chart kinds (scatter, waterfall, gauge…) are on here; false refuses them with a clear message. */
	readonly allowAdvancedCharts?: boolean;
};

/** The refusal for a board that uses kinds switched off here: names them and lists what may be drawn instead. */
export function disabledText(off: readonly string[], enabled: readonly string[]): string {
	const can =
		enabled.length === 0
			? "No block kinds are switched on here — write the answer as text instead."
			: `Blocks you can draw here: ${enabled.join(", ")}.`;
	return `Not drawn. These blocks are switched off here: ${off.join(", ")}. Draw the board with the blocks you have, or write the answer as text.\n${can}`;
}

/** The tool's arguments as the request's input (or its usage text, or why they are refused). */
export function toShowInput(args: ShowArgs, options: ShowParseOptions = {}): ShowParse {
	const rawBlocks = args.blocks;
	if (
		rawBlocks === undefined ||
		rawBlocks === null ||
		(Array.isArray(rawBlocks) && rawBlocks.length === 0) ||
		rawBlocks === ""
	) {
		return { kind: "usage" };
	}
	const title = typeof args.title === "string" ? args.title.trim().slice(0, 120) : "";
	const read = readBoard(rawBlocks, options.allowAdvancedCharts === false ? { allowAdvancedCharts: false } : {});
	const ups = readFollowUps(args.follow_ups);
	if (read.problems.length > 0 || ups.problems.length > 0) {
		const problems = [...read.problems, ...ups.problems];
		return { kind: "refused", problem: refusalText(problems, rawBlocks) };
	}
	if (options.enabled !== undefined) {
		const enabled = options.enabled;
		const used = [...new Set(walk(read.blocks).map(({ block }) => block.type))];
		const off = used.filter((kind) => !enabled.includes(kind));
		if (off.length > 0) return { kind: "refused", problem: disabledText(off, enabled) };
	}
	const align = alignWord(args.align);
	const text_align = alignWord(args.text_align);
	return {
		kind: "ok",
		input: {
			title,
			blocks: read.blocks,
			follow_ups: ups.followUps,
			...(align === undefined ? {} : { align }),
			...(text_align === undefined ? {} : { text_align }),
		},
	};
}

// ---------------------------------------------------------------------------------------------------------------------
// The board's interaction state and the response it composes

/** What a form field holds: text (a select's value is its option's value), a slider's number, or the picked options. */
export type FieldValue = string | number | boolean | string[];

/** The person's interactions with a board so far: ticked checklist items, filled fields and slider positions. */
export type BoardState = {
	readonly ticks: Readonly<Record<string, boolean>>;
	readonly fields: Readonly<Record<string, FieldValue>>;
	readonly sliders: Readonly<Record<string, number>>;
	readonly tabs: Readonly<Record<string, number>>;
};

/** A board nothing was answered in yet. */
export const EMPTY_STATE: BoardState = { ticks: {}, fields: {}, sliders: {}, tabs: {} };

/** The key a tab strip remembers its open tab under. */
export function tabKey(path: string): string {
	return `${path}#tab`;
}

/** The key a checklist item's tick is kept under. */
export function tickKey(path: string, index: number): string {
	return `${path}#t${index}`;
}

/** The key a form field's value is kept under. */
export function fieldKey(path: string, id: string): string {
	return `${path}#f${id}`;
}

/** The key a calculator slider's value is kept under. */
export function sliderKey(path: string, id: string): string {
	return `${path}#s${id}`;
}

function record(raw: unknown): Record<string, unknown> {
	return raw !== null && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

/** A board's state from a draft's `state` (what a form saved): unknown shapes read as none. */
export function readState(raw: unknown): BoardState {
	const source = record(raw);
	const ticks: Record<string, boolean> = {};
	for (const [key, value] of Object.entries(record(source.ticks))) {
		if (typeof value === "boolean") ticks[key] = value;
	}
	const fields: Record<string, FieldValue> = {};
	for (const [key, value] of Object.entries(record(source.fields))) {
		if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") fields[key] = value;
		else if (Array.isArray(value)) fields[key] = value.filter((v): v is string => typeof v === "string");
	}
	const sliders: Record<string, number> = {};
	for (const [key, value] of Object.entries(record(source.sliders))) {
		if (typeof value === "number" && Number.isFinite(value)) sliders[key] = value;
	}
	const tabs: Record<string, number> = {};
	for (const [key, value] of Object.entries(record(source.tabs))) {
		if (typeof value === "number" && Number.isInteger(value) && value >= 0) tabs[key] = value;
	}
	return { ticks, fields, sliders, tabs };
}

/** A block with where it sits in the board, in drawing order. */
export type BlockAt = { readonly block: Block; readonly path: string };

/** Every block in drawing order, each with its path ("0", "2.children.1", ...). */
export function walk(blocks: readonly Block[], prefix = ""): BlockAt[] {
	const out: BlockAt[] = [];
	for (const [i, block] of blocks.entries()) {
		const path = prefix === "" ? String(i) : `${prefix}.${i}`;
		out.push({ block, path });
		if (block.type === "row" || block.type === "grid" || block.type === "columns" || block.type === "section") {
			out.push(...walk(block.children, `${path}.children`));
		}
		if (block.type === "tabs") {
			for (const [t, tab] of block.tabs.entries()) out.push(...walk(tab.children, `${path}.tabs.${t}.children`));
		}
	}
	return out;
}

/** Whether a board has anything the person answers with its Send: a checklist or a form. */
export function hasCollector(blocks: readonly Block[]): boolean {
	return walk(blocks).some(({ block }) => block.type === "checklist" || block.type === "form");
}

function optionOf(options: readonly FormOption[], value: string): FormOption | undefined {
	return options.find((o) => o.value === value || o.label === value);
}

/** A number as a message writes it: whole numbers as they are, others to two decimals. */
export function formatNumber(value: number): string {
	if (!Number.isFinite(value)) return "–";
	const rounded = Math.round(value * 100) / 100;
	return String(rounded);
}

function fieldValueText(field: FormField, value: FieldValue | undefined): string {
	if (value === undefined || value === null) return "";
	switch (field.kind) {
		case "slider":
			if (typeof value !== "number") return "";
			return `${formatNumber(value)}${field.unit === "" ? "" : ` ${field.unit}`}`;
		case "checkbox": {
			const picked = Array.isArray(value) ? value : typeof value === "string" && value !== "" ? [value] : [];
			const labels = picked.map((v) => optionOf(field.options, v)?.label ?? v).filter((v) => v !== "");
			return labels.join(", ");
		}
		case "select":
		case "radio": {
			if (typeof value !== "string" || value === "") return "";
			return optionOf(field.options, value)?.label ?? value;
		}
		default:
			return typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
	}
}

function checklistLines(block: ChecklistBlock, path: string, state: BoardState): string[] {
	const lines: string[] = [];
	for (const [i, item] of block.items.entries()) {
		if (state.ticks[tickKey(path, i)] ?? item.done) lines.push(`- ${item.text}`);
	}
	if (lines.length === 0) return [];
	return block.title === "" ? lines : [`${block.title}:`, ...lines];
}

function formLines(block: FormBlock, path: string, state: BoardState): string[] {
	const lines: string[] = [];
	for (const field of block.fields) {
		const text = fieldValueText(field, state.fields[fieldKey(path, field.id)]);
		if (text !== "") lines.push(`- ${field.label}: ${text}`);
	}
	if (lines.length === 0) return [];
	const title = block.title === "" ? (block.id === "" ? "Form" : block.id) : block.title;
	return [`${title}:`, ...lines];
}

/** The message a board's state composes: each collector's answers in block order ("" when nothing is answered yet). */
export function composeAnswer(blocks: readonly Block[], state: BoardState): string {
	const parts: string[] = [];
	for (const { block, path } of walk(blocks)) {
		if (block.type === "checklist") {
			const lines = checklistLines(block, path, state);
			if (lines.length > 0) parts.push(lines.join("\n"));
		}
		if (block.type === "form") {
			const lines = formLines(block, path, state);
			if (lines.length > 0) parts.push(lines.join("\n"));
		}
	}
	return parts.join("\n\n");
}

/** The labels of the required fields still empty: Send waits until they are filled. */
export function missingRequired(blocks: readonly Block[], state: BoardState): string[] {
	const missing: string[] = [];
	for (const { block, path } of walk(blocks)) {
		if (block.type !== "form") continue;
		for (const field of block.fields) {
			if (!field.required) continue;
			if (fieldValueText(field, state.fields[fieldKey(path, field.id)]) === "") missing.push(field.label);
		}
	}
	return missing;
}

/** The answer the form sends for the current state: the composed message and the state that made it. */
export function answerOf(blocks: readonly Block[], state: BoardState): GenuiAnswer {
	return { text: composeAnswer(blocks, state), state };
}

/** A message a button block sends. */
export function actionAnswer(text: string, state?: BoardState): GenuiAnswer {
	return state === undefined ? { text } : { text, state };
}

/** The initial value of a form field: what the block pre-filled, else its kind's empty value. */
export function initialFieldValue(field: FormField): FieldValue {
	if (field.kind === "slider") return typeof field.value === "number" ? field.value : field.min;
	if (field.kind === "checkbox") {
		if (Array.isArray(field.value)) return field.value;
		return typeof field.value === "string" && field.value !== "" ? [field.value] : [];
	}
	if (field.kind === "select" || field.kind === "radio") {
		if (typeof field.value === "string") return field.value;
		return "";
	}
	return typeof field.value === "string" ? field.value : "";
}
