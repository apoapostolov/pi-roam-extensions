// The priority and allocation tool's pure rules: parsing items/modes, validating ranking, pairwise tournament,
// points, budget and weight answers, and building the order, scores, normalized shares and summary text.

import type {
	PrioritizeAnswer,
	PrioritizeInput,
	PrioritizeItem,
	PrioritizePair,
	PrioritizePick,
	PrioritizeResult,
	PrioritizeScore,
} from "./contract.ts";

export const PRIORITIZE_USAGE =
	"prioritize({ title?, body?, mode, items, total?, pairs?, allowTies? }) asks a person to rank or allocate across " +
	'2–12 items. Modes: "rank" (reorder all items), "pairwise" (A/B or tie comparisons, returns wins and order), ' +
	'"points" (split a total, default 100), "budget" (split a total with per-item min/max), "weights" (0–10 per item). ' +
	"Items are `{ id, label, description?, min?, max?, unit? }`. `pairs` is an optional list of `{ a, b }` item ids " +
	'for pairwise (default all pairs); `allowTies` defaults to true. Returns `{ status: "resolved", text }` with the ' +
	"order, scores and normalized shares, or how the request ended.";

export const PRIORITIZE_MODES = ["rank", "pairwise", "points", "budget", "weights"] as const;
export const PRIORITIZE_ITEMS_MIN = 2;
export const PRIORITIZE_ITEMS_MAX = 12;
export const PRIORITIZE_PAIRS_MAX = 66;

export type PrioritizeParse =
	| { readonly kind: "ok"; readonly input: PrioritizeInput }
	| { readonly kind: "usage" }
	| { readonly kind: "refused"; readonly problem: string };

function finite(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value);
}

function trimText(value: unknown, max: number): string | undefined {
	if (value === undefined) return "";
	if (typeof value !== "string") return undefined;
	const text = value.trim();
	return text.length > max ? undefined : text;
}

function parseItem(raw: unknown): PrioritizeItem | string {
	if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return "each item must be an object";
	const record = raw as Record<string, unknown>;
	const id = typeof record.id === "string" ? record.id.trim() : "";
	if (id === "" || id.length > 80) return "each item needs an id of 1–80 characters";
	const label = typeof record.label === "string" ? record.label.trim() : "";
	if (label === "" || label.length > 200) return `item ${id}: label is required (1–200 characters)`;
	const description = trimText(record.description, 600);
	if (description === undefined) return `item ${id}: description is at most 600 characters`;
	const unit = trimText(record.unit, 40);
	if (unit === undefined) return `item ${id}: unit is at most 40 characters`;
	let min: number | undefined;
	let max: number | undefined;
	if (record.min !== undefined) {
		if (!finite(record.min) || record.min < 0) return `item ${id}: min must be a non-negative number`;
		min = record.min;
	}
	if (record.max !== undefined) {
		if (!finite(record.max) || record.max < 0) return `item ${id}: max must be a non-negative number`;
		max = record.max;
	}
	if (min !== undefined && max !== undefined && min > max) return `item ${id}: min is greater than max`;
	return {
		id,
		label,
		description,
		unit,
		...(min === undefined ? {} : { min }),
		...(max === undefined ? {} : { max }),
	};
}

export function toPrioritizeInput(args: unknown): PrioritizeParse {
	if (typeof args !== "object" || args === null || Array.isArray(args)) {
		return { kind: "refused", problem: "expected an object" };
	}
	const record = args as Record<string, unknown>;
	if (record.mode === undefined && record.items === undefined && record.title === undefined) return { kind: "usage" };
	const title = typeof record.title === "string" ? record.title.trim() : "";
	if (title.length > 200) return { kind: "refused", problem: "title is at most 200 characters" };
	const body = trimText(record.body, 2000);
	if (body === undefined) return { kind: "refused", problem: "body is at most 2000 characters" };
	const rawMode = record.mode === undefined ? "rank" : record.mode;
	if (typeof rawMode !== "string" || !PRIORITIZE_MODES.includes(rawMode as (typeof PRIORITIZE_MODES)[number])) {
		return { kind: "refused", problem: `mode must be one of ${PRIORITIZE_MODES.join(", ")}` };
	}
	const mode = rawMode as PrioritizeInput["mode"];
	if (
		!Array.isArray(record.items) ||
		record.items.length < PRIORITIZE_ITEMS_MIN ||
		record.items.length > PRIORITIZE_ITEMS_MAX
	) {
		return { kind: "refused", problem: `items must hold ${PRIORITIZE_ITEMS_MIN}–${PRIORITIZE_ITEMS_MAX} entries` };
	}
	const items: PrioritizeItem[] = [];
	const ids = new Set<string>();
	for (const raw of record.items) {
		const item = parseItem(raw);
		if (typeof item === "string") return { kind: "refused", problem: item };
		if (ids.has(item.id)) return { kind: "refused", problem: `duplicate item id ${item.id}` };
		ids.add(item.id);
		items.push(item);
	}
	const itemLabel = (id: string) => items.find((item) => item.id === id)?.label ?? id;
	if (record.total !== undefined && !finite(record.total)) {
		return { kind: "refused", problem: "total must be a number" };
	}
	const rawTotal = typeof record.total === "number" ? record.total : undefined;
	const normalized: PrioritizeItem[] = items.map((item) => ({ ...item }));
	let total = 0;
	const pairs: PrioritizePair[] = [];
	let allowTies = true;

	if (mode === "points" || mode === "budget") {
		let sumMin = 0;
		let sumMax = 0;
		const raw = mode === "points" ? (rawTotal ?? 100) : rawTotal;
		if (raw === undefined) return { kind: "refused", problem: "budget allocation needs total" };
		if (raw <= 0 || raw > 1_000_000)
			return { kind: "refused", problem: "total must be greater than 0 and at most 1000000" };
		total = raw;
		for (const item of normalized) {
			item.min = item.min ?? 0;
			item.max = item.max ?? total;
			if (item.min > item.max) return { kind: "refused", problem: `item ${item.id}: min is greater than max` };
			sumMin += item.min;
			sumMax += item.max;
		}
		if (sumMin > total + 1e-9) return { kind: "refused", problem: "item minimums add up to more than total" };
		if (sumMax < total - 1e-9) return { kind: "refused", problem: "item maximums add up to less than total" };
	} else if (mode === "weights") {
		total = 0;
		for (const item of normalized) {
			item.min = item.min ?? 0;
			item.max = item.max ?? 10;
			if (item.min < 0 || item.max > 10 || item.min > item.max) {
				return { kind: "refused", problem: `item ${item.id}: weights use min/max within 0–10` };
			}
		}
	} else if (mode === "pairwise") {
		total = 0;
		if (record.allowTies !== undefined && typeof record.allowTies !== "boolean") {
			return { kind: "refused", problem: "allowTies must be true or false" };
		}
		allowTies = record.allowTies !== false;
		if (record.pairs !== undefined) {
			if (!Array.isArray(record.pairs) || record.pairs.length === 0 || record.pairs.length > PRIORITIZE_PAIRS_MAX) {
				return { kind: "refused", problem: `pairs must hold 1–${PRIORITIZE_PAIRS_MAX} entries` };
			}
			const seen = new Set<string>();
			for (const raw of record.pairs) {
				if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
					return { kind: "refused", problem: "each pair must be an object" };
				}
				const pair = raw as Record<string, unknown>;
				const a = typeof pair.a === "string" ? pair.a.trim() : "";
				const b = typeof pair.b === "string" ? pair.b.trim() : "";
				if (!ids.has(a) || !ids.has(b)) return { kind: "refused", problem: "a pair must name two item ids" };
				if (a === b) return { kind: "refused", problem: "a pair needs two different items" };
				const key = [a, b].sort().join("|");
				if (seen.has(key)) return { kind: "refused", problem: `duplicate pair ${itemLabel(a)} vs ${itemLabel(b)}` };
				seen.add(key);
				pairs.push({ a, b });
			}
		} else {
			for (let i = 0; i < normalized.length; i++) {
				for (let j = i + 1; j < normalized.length; j++) {
					pairs.push({ a: normalized[i]!.id, b: normalized[j]!.id });
				}
			}
		}
	} else {
		total = 0;
	}

	return {
		kind: "ok",
		input: {
			title: title === "" ? "Prioritize" : title,
			body: body ?? "",
			mode,
			items: normalized,
			total,
			pairs,
			allowTies,
		},
	};
}

function clampNumber(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

/**
 * Smart allocation for points and budget: changing one item never lets the total exceed the cap. When a value is
 * pushed too far, other items above their minimum move back proportionally so the total stays exactly at the cap;
 * per-item minimums and maximums are always respected.
 */
export function smartAllocation(
	input: PrioritizeInput,
	values: Readonly<Record<string, number>>,
	changedId: string,
	requested: number,
): Record<string, number> {
	const toCents = (value: number) => Math.round(value * 100);
	const out: Record<string, number> = {};
	if (input.mode !== "points" && input.mode !== "budget") {
		for (const item of input.items) out[item.id] = Math.round((values[item.id] ?? 0) * 100) / 100;
		if (input.items.some((item) => item.id === changedId)) {
			out[changedId] = Math.round(requested * 100) / 100;
		}
		return out;
	}
	const totalCents = toCents(input.total);
	const boundsOf = (item: PrioritizeItem) => ({
		min: toCents(item.min ?? 0),
		max: toCents(item.max ?? input.total),
	});
	const cents: Record<string, number> = {};
	for (const item of input.items) {
		const bounds = boundsOf(item);
		cents[item.id] = Math.round(
			clampNumber(values[item.id] ?? bounds.min / 100, bounds.min / 100, bounds.max / 100) * 100,
		);
	}
	const changed = input.items.find((item) => item.id === changedId);
	if (changed === undefined) {
		for (const item of input.items) out[item.id] = (cents[item.id] ?? 0) / 100;
		return out;
	}
	const changedBounds = boundsOf(changed);
	cents[changed.id] = Math.round(clampNumber(requested, changedBounds.min / 100, changedBounds.max / 100) * 100);
	let sum = 0;
	for (const item of input.items) sum += cents[item.id] ?? 0;
	let excess = sum - totalCents;
	if (excess > 0) {
		// First trim the other items above their minimums, in proportion to their headroom.
		const others = input.items
			.filter((item) => item.id !== changed.id)
			.map((item) => {
				const bounds = boundsOf(item);
				const value = cents[item.id] ?? bounds.min;
				return { id: item.id, min: bounds.min, cap: Math.max(0, value - bounds.min) };
			})
			.filter((entry) => entry.cap > 0);
		const capTotal = others.reduce((acc, entry) => acc + entry.cap, 0);
		if (capTotal > 0) {
			const reduce = Math.min(excess, capTotal);
			const shares = others.map((entry) => {
				const raw = (entry.cap * reduce) / capTotal;
				const floor = Math.floor(raw);
				return { ...entry, cut: Math.min(entry.cap, floor), frac: raw - floor };
			});
			let left = reduce - shares.reduce((acc, entry) => acc + entry.cut, 0);
			shares.sort((a, b) => b.frac - a.frac);
			for (const entry of shares) {
				if (left <= 0) break;
				if (entry.cut < entry.cap) {
					entry.cut += 1;
					left -= 1;
				}
			}
			for (const entry of shares) {
				cents[entry.id] = (cents[entry.id] ?? entry.min) - entry.cut;
			}
			excess -= reduce;
		}
		// If the others were already at their minimums, the changed item gives back the rest.
		if (excess > 0) {
			const canReduce = Math.max(0, (cents[changed.id] ?? changedBounds.min) - changedBounds.min);
			cents[changed.id] = (cents[changed.id] ?? changedBounds.min) - Math.min(excess, canReduce);
		}
	}
	for (const item of input.items) out[item.id] = (cents[item.id] ?? 0) / 100;
	return out;
}

/** Checks a prioritize answer against the input mode and bounds. */
export function validatePrioritizeAnswer(input: PrioritizeInput, answer: PrioritizeAnswer): void {
	if (answer.notes.length > 2000) throw new Error("prioritize: notes are too long");
	const ids = new Set(input.items.map((item) => item.id));
	if (input.mode === "rank") {
		if (answer.order.length !== input.items.length) throw new Error("prioritize: every item needs a rank");
		const seen = new Set<string>();
		for (const id of answer.order) {
			if (!ids.has(id) || seen.has(id)) throw new Error("prioritize: invalid rank order");
			seen.add(id);
		}
		return;
	}
	if (input.mode === "pairwise") {
		if (answer.picks.length !== input.pairs.length) throw new Error("prioritize: every pair needs a pick");
		const seen = new Set<number>();
		for (const pick of answer.picks) {
			if (!Number.isInteger(pick.index) || pick.index < 0 || pick.index >= input.pairs.length) {
				throw new Error("prioritize: invalid pair pick");
			}
			if (seen.has(pick.index)) throw new Error("prioritize: duplicate pair pick");
			seen.add(pick.index);
			if (pick.choice !== "a" && pick.choice !== "b" && pick.choice !== "tie") {
				throw new Error("prioritize: invalid pair choice");
			}
			if (pick.choice === "tie" && !input.allowTies) throw new Error("prioritize: ties are not allowed");
		}
		return;
	}
	if (answer.scores.length !== input.items.length) throw new Error("prioritize: every item needs a score");
	const scored = new Map<string, number>();
	for (const score of answer.scores) {
		if (!ids.has(score.id) || scored.has(score.id) || !Number.isFinite(score.value)) {
			throw new Error("prioritize: invalid score");
		}
		const item = input.items.find((one) => one.id === score.id)!;
		const min = item.min ?? 0;
		const max = item.max ?? (input.mode === "weights" ? 10 : input.total);
		if (score.value < min - 1e-9 || score.value > max + 1e-9) {
			throw new Error(`prioritize: ${item.label} is outside ${fmt(min)}–${fmt(max)}`);
		}
		scored.set(score.id, score.value);
	}
	if (input.mode === "points" || input.mode === "budget") {
		let sum = 0;
		for (const value of scored.values()) sum += value;
		if (Math.abs(sum - input.total) > 0.01) {
			throw new Error(`prioritize: values must add up to ${fmt(input.total)}`);
		}
	}
}

function fmt(value: number): string {
	const rounded = Math.round(value * 100) / 100;
	return String(rounded);
}

function percent(value: number): string {
	return `${Math.round(value * 10) / 10}%`;
}

function normalizedOf(input: PrioritizeInput, scores: readonly PrioritizeScore[]): PrioritizeScore[] {
	const sum = scores.reduce((total, score) => total + score.value, 0);
	return scores.map((score) => ({
		id: score.id,
		value: sum <= 0 ? 0 : Math.round((score.value / sum) * 1000) / 10,
	}));
}

/** Builds the structured order, scores, normalized shares, picks and text for a validated answer. */
export function buildPrioritizeResult(input: PrioritizeInput, answer: PrioritizeAnswer): PrioritizeResult {
	const labelOf = (id: string) => input.items.find((item) => item.id === id)?.label ?? id;
	const unitOf = (id: string) => {
		const unit = input.items.find((item) => item.id === id)?.unit ?? "";
		return unit === "" ? "" : ` ${unit}`;
	};
	const notes = answer.notes.trim();
	const lines: string[] = [`Priority: ${input.title}`];
	let order: string[] = [];
	let scores: PrioritizeScore[] = [];
	let normalized: PrioritizeScore[] = [];
	let picks: PrioritizePick[] = [];

	if (input.mode === "rank") {
		order = [...answer.order];
		scores = order.map((id, index) => ({ id, value: input.items.length - index }));
		lines.push(`Order: ${order.map((id, index) => `${index + 1}. ${labelOf(id)}`).join(", ")}`);
	} else if (input.mode === "pairwise") {
		picks = [...answer.picks].sort((a, b) => a.index - b.index);
		const wins = new Map<string, number>(input.items.map((item) => [item.id, 0]));
		for (const pick of picks) {
			const pair = input.pairs[pick.index]!;
			const chosen = pick.choice === "a" ? pair.a : pick.choice === "b" ? pair.b : "";
			if (chosen === "") {
				wins.set(pair.a, (wins.get(pair.a) ?? 0) + 0.5);
				wins.set(pair.b, (wins.get(pair.b) ?? 0) + 0.5);
				lines.push(`${pick.index + 1}. ${labelOf(pair.a)} vs ${labelOf(pair.b)}: Tie`);
			} else {
				wins.set(chosen, (wins.get(chosen) ?? 0) + 1);
				lines.push(`${pick.index + 1}. ${labelOf(pair.a)} vs ${labelOf(pair.b)}: ${labelOf(chosen)}`);
			}
		}
		const itemIndex = new Map(input.items.map((item, index) => [item.id, index]));
		order = [...input.items]
			.map((item) => item.id)
			.sort((a, b) => (wins.get(b) ?? 0) - (wins.get(a) ?? 0) || (itemIndex.get(a) ?? 0) - (itemIndex.get(b) ?? 0));
		scores = order.map((id) => ({ id, value: wins.get(id) ?? 0 }));
		normalized = normalizedOf(input, scores);
		lines.push(`Wins: ${scores.map((score) => `${labelOf(score.id)} ${fmt(score.value)}`).join(", ")}`);
		lines.push(`Order: ${order.map((id, index) => `${index + 1}. ${labelOf(id)}`).join(", ")}`);
	} else {
		const values = new Map(answer.scores.map((score) => [score.id, score.value]));
		scores = input.items.map((item) => ({ id: item.id, value: values.get(item.id) ?? 0 }));
		const itemIndex = new Map(input.items.map((item, index) => [item.id, index]));
		order = [...input.items]
			.map((item) => item.id)
			.sort(
				(a, b) => (values.get(b) ?? 0) - (values.get(a) ?? 0) || (itemIndex.get(a) ?? 0) - (itemIndex.get(b) ?? 0),
			);
		normalized = normalizedOf(input, scores);
		const head =
			input.mode === "points"
				? `Points (${fmt(input.total)}): `
				: input.mode === "budget"
					? `Budget (${fmt(input.total)}): `
					: "Weights (0–10): ";
		lines.push(
			`${head}${scores.map((score) => `${labelOf(score.id)} ${fmt(score.value)}${unitOf(score.id)}`).join(", ")}`,
		);
		lines.push(`Order: ${order.map((id, index) => `${index + 1}. ${labelOf(id)}`).join(", ")}`);
	}
	if (normalized.length > 0) {
		lines.push(`Normalized: ${normalized.map((score) => `${labelOf(score.id)} ${percent(score.value)}`).join(", ")}`);
	}
	if (notes !== "") lines.push(`Notes: ${notes}`);
	return { text: lines.join("\n"), order, scores, normalized, picks, notes };
}

/** The result text for a settled answer, or "" when unreadable. */
export function prioritizeSummaryText(input: PrioritizeInput, answer: PrioritizeAnswer): string {
	try {
		validatePrioritizeAnswer(input, answer);
		return buildPrioritizeResult(input, answer).text;
	} catch {
		return "";
	}
}
