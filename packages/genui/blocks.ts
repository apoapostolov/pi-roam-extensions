// The board's block types, read from the model's JSON (checked and normalised: a block that can't draw is refused
// with the reason, so the model can fix it in the same turn) and read by the page as canonical blocks. Pure: no React,
// no server imports; every facet imports it.

/** The most blocks one board holds. */
export const MAX_BLOCKS = 40;
/** The deepest containers nest (a block inside a container is 1). */
export const MAX_NESTING = 6;
/** The most follow-up buttons one board holds. */
export const FOLLOW_UPS_MAX = 4;

export type Tone = "good" | "warn" | "bad";
export type Align = "left" | "right";

export const NO_SEND = "a button's message can't start with / @ or ! or carry @-references";

/** Whether a message a button would send acts before the model: a command, a shell line or an @-reference. */
export function actsBeforeModel(message: unknown): boolean {
	if (typeof message !== "string") return false;
	// Judge the message as it will be read: invisible format and control characters can't hide a command.
	let text = "";
	for (const ch of message) {
		const code = ch.codePointAt(0) ?? 0;
		const control =
			code < 32 ||
			(code >= 127 && code < 160) ||
			code === 0x200b ||
			code === 0x200c ||
			code === 0x200d ||
			code === 0x2060 ||
			code === 0xfeff;
		if (!control || ch === "\n" || ch === "\t") text += ch;
	}
	text = text.trim();
	if (text.startsWith("/") || text.startsWith("@") || text.startsWith("!")) return true;
	// An @-reference: "@name:value" (a file, a URL, a thing) anywhere the model would expand it.
	return /(^|\s)@[A-Za-z_][\w.-]*:/.test(text);
}

// ---------------------------------------------------------------------------------------------------------------------
// Canonical blocks

export type HeadingBlock = { type: "heading"; text: string };
export type TextBlock = { type: "text"; text: string };
export type BadgeBlock = { type: "badge"; text: string; tone: "good" | "warn" | "" };
export type DividerBlock = { type: "divider" };
export type LinkBlock = { type: "link"; text: string; url: string };
export type ButtonBlock = { type: "button"; label: string; run: string; url: string };
export type BarBlock = { type: "bar"; label: string; value: number | null; max: number; unit: string };
export type ImageBlock = { type: "image"; url: string; caption: string };
export type Photo = { url: string; caption: string; source: string };
export type ImagesBlock = { type: "images"; title: string; images: Photo[] };

export type StatItem = {
	label: string;
	value: number | string | null;
	unit: string;
	previous: number | null;
	change: number | null;
	change_unit: "%" | "pt" | "";
	invert_tone: boolean;
	trend: (number | null)[] | null;
};
export type StatBlock = StatItem & { type: "stat" };
export type KpisBlock = { type: "kpis"; items: StatItem[] };

export type CalloutBlock = { type: "callout"; tone: "info" | "tip" | "warn"; title: string; text: string };

export type ChartKind = "line" | "bar" | "hbar" | "area" | "pie" | "donut" | "stacked";
export type ChartSeries = { name: string; data: (number | null)[] };
export type ChartBlock = {
	type: "chart";
	kind: ChartKind;
	title: string;
	x: string[];
	series: ChartSeries[];
	unit: string;
	height: number;
	highlight: number | null;
	center: { label: string; value: string } | null;
};

export type TableCell = { text: string; tone: Tone | "" };
export type TableColumn = { label: string; align: Align };
export type TableBlock = { type: "table"; title: string; columns: TableColumn[]; rows: TableCell[][] };

export type ListItem = { title: string; subtitle: string; value: string; bar: number | null; run: string };
export type ListBlock = { type: "list"; title: string; ranked: boolean; max: number | null; items: ListItem[] };

export type TimelineStop = { time: string; title: string; place: string; note: string };
export type TimelineGroup = { label: string; items: TimelineStop[] };
export type TimelineBlock = { type: "timeline"; title: string; groups: TimelineGroup[] };

export type ProgressBlock = {
	type: "progress";
	title: string;
	value: number | null;
	goal: number | null;
	unit: string;
	shape: "line" | "circle" | "dashboard";
	tone: Tone | "";
	show_percent: boolean;
};

export type QuoteBlock = {
	type: "quote";
	text: string;
	source: string;
	author: string;
	rating: number | null;
	url: string;
};

export type StepItem = { title: string; text: string };
export type StepsBlock = { type: "steps"; title: string; items: StepItem[] };

export type FlipCard = { front: string; back: string };
export type FlipBlock = { type: "flip"; title: string; cards: FlipCard[] };

export type ChecklistItem = { id: string; text: string; group: string; done: boolean };
export type ChecklistBlock = { type: "checklist"; title: string; items: ChecklistItem[] };

export type FormFieldKind = "select" | "radio" | "checkbox" | "slider" | "text";
export type FormOption = { value: string; label: string; note: string };
export type FormField = {
	id: string;
	kind: FormFieldKind;
	label: string;
	options: FormOption[];
	required: boolean;
	value: string | number | boolean | string[] | null;
	min: number;
	max: number;
	step: number;
	unit: string;
	group: string;
	placeholder: string;
	multiline: boolean;
};
export type FormBlock = { type: "form"; id: string; title: string; submit: string; fields: FormField[] };

export type CalcInput = {
	id: string;
	label: string;
	min: number;
	max: number;
	step: number;
	value: number;
	unit: string;
};
export type CalcOutput = { label: string; formula: string; unit: string };
export type CalculatorBlock = { type: "calculator"; title: string; inputs: CalcInput[]; outputs: CalcOutput[] };

export type ActionItem = { label: string; run: string };
export type ActionsBlock = { type: "actions"; items: ActionItem[] };

export type SuggestionItem = { text: string; reason: string; accept: string; skip: string };
export type SuggestionsBlock = { type: "suggestions"; items: SuggestionItem[] };

export type SourceBlock = { type: "source"; text: string; url: string };

export type ContainerBlock = { type: "row" | "grid" | "columns"; children: Block[] };
export type SectionBlock = { type: "section"; title: string; collapsed: boolean; children: Block[] };
export type Tab = { label: string; badge: number | null; children: Block[] };
export type TabsBlock = { type: "tabs"; tabs: Tab[] };

export type Block =
	| HeadingBlock
	| TextBlock
	| BadgeBlock
	| DividerBlock
	| LinkBlock
	| ButtonBlock
	| BarBlock
	| ImageBlock
	| ImagesBlock
	| StatBlock
	| KpisBlock
	| CalloutBlock
	| ChartBlock
	| TableBlock
	| ListBlock
	| TimelineBlock
	| ProgressBlock
	| QuoteBlock
	| StepsBlock
	| FlipBlock
	| ChecklistBlock
	| FormBlock
	| CalculatorBlock
	| ActionsBlock
	| SuggestionsBlock
	| SourceBlock
	| ContainerBlock
	| SectionBlock
	| TabsBlock;

/** The block kinds this plugin draws, in the catalog's order. */
export const BLOCK_KINDS = [
	"chart",
	"kpis",
	"stat",
	"table",
	"list",
	"timeline",
	"progress",
	"callout",
	"steps",
	"flip",
	"quote",
	"checklist",
	"form",
	"calculator",
	"actions",
	"suggestions",
	"source",
	"row",
	"grid",
	"columns",
	"section",
	"tabs",
	"heading",
	"text",
	"badge",
	"divider",
	"link",
	"button",
	"bar",
	"image",
	"images",
] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

// ---------------------------------------------------------------------------------------------------------------------
// Reading helpers

type Ctx = { problems: string[]; depth: number; top?: boolean };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isText = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

function str(v: unknown, max: number): string {
	return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function firstStr(raw: Record<string, unknown>, keys: readonly string[], max: number): string {
	for (const key of keys) {
		const value = raw[key];
		if (typeof value === "string" && value.trim() !== "") return value.trim().slice(0, max);
	}
	return "";
}

function isHttps(v: unknown): v is string {
	return typeof v === "string" && /^https:\/\/\S+$/i.test(v.trim());
}

function firstHttps(raw: Record<string, unknown>, keys: readonly string[]): string {
	for (const key of keys) {
		const value = raw[key];
		if (isHttps(value)) return value.trim();
	}
	return "";
}

function say(ctx: Ctx, path: string, why: string): null {
	ctx.problems.push(`${path}: ${why}`);
	return null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Atoms

function readHeading(raw: Record<string, unknown>, path: string, ctx: Ctx): HeadingBlock | null {
	const text = str(raw.text, 200);
	if (text === "") return say(ctx, path, "heading needs text");
	return { type: "heading", text };
}

function readText(raw: Record<string, unknown>, path: string, ctx: Ctx): TextBlock | null {
	const text = str(raw.text, 2000);
	if (text === "") return say(ctx, path, "text needs text");
	return { type: "text", text };
}

function readBadge(raw: Record<string, unknown>, path: string, ctx: Ctx): BadgeBlock | null {
	const text = firstStr(raw, ["text", "label"], 40);
	if (text === "") return say(ctx, path, "badge needs text");
	const t = typeof raw.tone === "string" ? raw.tone.trim().toLowerCase() : "";
	const tone = t === "good" || t === "positive" || t === "ok" ? "good" : t === "warn" || t === "warning" ? "warn" : "";
	return { type: "badge", text, tone };
}

function readLink(raw: Record<string, unknown>, path: string, ctx: Ctx): LinkBlock | null {
	const url = firstHttps(raw, ["url", "href"]);
	if (url === "") return say(ctx, path, "link needs an https url");
	const text = firstStr(raw, ["text", "label"], 200);
	return { type: "link", text: text === "" ? url : text, url };
}

function readButton(raw: Record<string, unknown>, path: string, ctx: Ctx): ButtonBlock | null {
	const label = firstStr(raw, ["label", "text"], 60);
	if (label === "") return say(ctx, path, "button needs a label");
	const run = str(raw.run, 2000);
	if (actsBeforeModel(run)) return say(ctx, path, NO_SEND);
	const url = firstHttps(raw, ["url"]);
	if (run === "" && url === "") return say(ctx, path, "button needs run or an https url");
	return { type: "button", label, run, url };
}

function readBar(raw: Record<string, unknown>, path: string, ctx: Ctx): BarBlock | null {
	const label = firstStr(raw, ["label", "title"], 80);
	const value = raw.value;
	const okValue = isNum(value) || value === null;
	if (label === "" || !okValue || !("value" in raw)) {
		return say(ctx, path, "bar needs a label and a numeric value");
	}
	const max = isNum(raw.max) && raw.max > 0 ? raw.max : 100;
	return { type: "bar", label, value: isNum(value) ? value : null, max, unit: str(raw.unit, 12) };
}

function readImage(raw: Record<string, unknown>, path: string, ctx: Ctx): ImageBlock | null {
	const url = firstHttps(raw, ["url", "src", "image"]);
	if (url === "") return say(ctx, path, "image needs an https url");
	const caption = firstStr(raw, ["caption", "alt", "title"], 200);
	return { type: "image", url, caption };
}

/** images: a strip or grid of real photos (up to 12), each an https url with a caption and a credit. A photo without
 *  an https url is let go; with none left the block is refused. */
function readImages(raw: Record<string, unknown>, path: string, ctx: Ctx): ImagesBlock | null {
	const list = Array.isArray(raw.images) ? raw.images : Array.isArray(raw.photos) ? raw.photos : [];
	const photos: Photo[] = [];
	for (const item of list) {
		if (!isObj(item)) continue;
		const url = firstHttps(item, ["url", "src"]);
		if (url === "") continue;
		photos.push({
			url,
			caption: firstStr(item, ["caption", "alt", "title"], 120),
			source: firstStr(item, ["source", "credit"], 60),
		});
		if (photos.length === 12) break;
	}
	if (photos.length === 0) return say(ctx, path, "images needs at least one photo with an https url");
	return { type: "images", title: firstStr(raw, ["title"], 80), images: photos };
}

// ---------------------------------------------------------------------------------------------------------------------
// Figures: stat and kpis

function readTrend(raw: unknown, path: string, ctx: Ctx): (number | null)[] | null {
	if (raw === undefined || raw === null) return null;
	if (!Array.isArray(raw) || raw.length < 2 || raw.length > 60) {
		say(ctx, path, "trend must be a list of 2-60 numbers");
		return null;
	}
	let numbers = 0;
	const out: (number | null)[] = [];
	for (const v of raw) {
		if (v === null) out.push(null);
		else if (isNum(v)) {
			out.push(v);
			numbers += 1;
		} else {
			say(ctx, path, "trend must be a list of 2-60 numbers");
			return null;
		}
	}
	if (numbers < 2) {
		say(ctx, path, "trend must be a list of 2-60 numbers");
		return null;
	}
	return out;
}

function readFigure(raw: unknown, path: string, what: string, ctx: Ctx): StatItem | null {
	if (!isObj(raw) || firstStr(raw, ["label"], 60) === "") {
		return say(ctx, path, `${what} needs label and value`);
	}
	if (!("value" in raw) || raw.value === "") return say(ctx, path, `${what} needs label and value`);
	const value = raw.value;
	let shown: number | string | null = null;
	if (isNum(value)) shown = value;
	else if (typeof value === "string") shown = value.trim().slice(0, 40);
	const trend = readTrend(raw.trend, path, ctx);
	const changeUnit = raw.change_unit === "pt" || raw.change_unit === "%" ? raw.change_unit : "";
	return {
		label: firstStr(raw, ["label"], 60),
		value: shown,
		unit: str(raw.unit, 12),
		previous: isNum(raw.previous) ? raw.previous : null,
		change: isNum(raw.change) ? raw.change : null,
		change_unit: changeUnit,
		invert_tone: raw.invert_tone === true,
		trend,
	};
}

function readKpis(raw: Record<string, unknown>, path: string, ctx: Ctx): KpisBlock | null {
	const items = raw.items;
	if (!Array.isArray(items) || items.length < 1 || items.length > 4) {
		return say(ctx, path, "kpis needs 1-4 items");
	}
	const out: StatItem[] = [];
	for (const [i, item] of items.entries()) {
		const figure = readFigure(item, `${path}.items.${i}`, "item", ctx);
		if (figure !== null) out.push(figure);
	}
	if (out.length === 0) return null;
	return { type: "kpis", items: out };
}

function readStat(raw: Record<string, unknown>, path: string, ctx: Ctx): StatBlock | null {
	const figure = readFigure(raw, path, "stat", ctx);
	return figure === null ? null : { ...figure, type: "stat" };
}

// ---------------------------------------------------------------------------------------------------------------------
// Callout, quote, source

function readCallout(raw: Record<string, unknown>, path: string, ctx: Ctx): CalloutBlock | null {
	const text = firstStr(raw, ["text"], 1200);
	const title = firstStr(raw, ["title"], 80);
	if (text === "") return say(ctx, path, "callout needs text");
	const t = typeof raw.tone === "string" ? raw.tone.trim().toLowerCase() : "";
	const tone = t === "tip" || t === "good" ? "tip" : t === "warn" || t === "warning" ? "warn" : "info";
	return { type: "callout", tone, title, text };
}

function readQuote(raw: Record<string, unknown>, path: string, ctx: Ctx): QuoteBlock | null {
	const text = firstStr(raw, ["text", "quote"], 300);
	if (text === "") return say(ctx, path, "quote needs text");
	const source = firstStr(raw, ["source"], 60);
	if (source === "") return say(ctx, path, "quote needs a source: the site or person it came from");
	if (raw.rating !== undefined && raw.rating !== null && !(isNum(raw.rating) && raw.rating >= 0 && raw.rating <= 5)) {
		say(ctx, `${path}.rating`, "rating is 0 to 5");
	}
	if (raw.url !== undefined && raw.url !== null && raw.url !== "" && !isHttps(raw.url)) {
		say(ctx, `${path}.url`, "links must be https");
	}
	return {
		type: "quote",
		text,
		source,
		author: firstStr(raw, ["author"], 60),
		rating: isNum(raw.rating) && raw.rating >= 0 && raw.rating <= 5 ? raw.rating : null,
		url: firstHttps(raw, ["url"]),
	};
}

function readSource(raw: Record<string, unknown>, path: string, ctx: Ctx): SourceBlock | null {
	const text = firstStr(raw, ["text"], 200);
	if (text === "") return say(ctx, path, "source needs text");
	if (raw.url !== undefined && raw.url !== null && raw.url !== "" && !isHttps(raw.url)) {
		say(ctx, `${path}.url`, "links must be https");
	}
	return { type: "source", text, url: firstHttps(raw, ["url"]) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Chart

function readChart(raw: Record<string, unknown>, path: string, ctx: Ctx): ChartBlock | null {
	const kindRaw = typeof raw.kind === "string" ? raw.kind.trim().toLowerCase() : "";
	const aliases: Record<string, ChartKind> = {
		line: "line",
		bar: "bar",
		column: "bar",
		hbar: "hbar",
		area: "area",
		pie: "pie",
		donut: "donut",
		stacked: "stacked",
	};
	const kind = aliases[kindRaw];
	if (kind === undefined) {
		return say(ctx, path, "chart needs a kind: line, bar, hbar, area, pie, donut or stacked");
	}
	const rawX = raw.x;
	if (!Array.isArray(rawX) || rawX.length === 0) return say(ctx, path, "chart needs x labels");
	if (rawX.length > 60) return say(ctx, path, "chart holds at most 60 x labels");
	const x = rawX.map((label) =>
		typeof label === "string" ? label.trim().slice(0, 40) : String(label ?? "").slice(0, 40),
	);
	const rawSeries = raw.series;
	if (!Array.isArray(rawSeries) || rawSeries.length === 0) {
		return say(ctx, path, "chart needs series: [{ name, data }]");
	}
	const maxSeries = kind === "pie" || kind === "donut" || kind === "hbar" ? 1 : 6;
	if (rawSeries.length > maxSeries) {
		return say(
			ctx,
			path,
			kind === "pie" || kind === "donut" || kind === "hbar"
				? `a ${kind} chart holds one series`
				: "chart holds at most 6 series",
		);
	}
	const series: ChartSeries[] = [];
	for (const [i, one] of rawSeries.entries()) {
		if (!isObj(one) || !Array.isArray(one.data)) {
			say(ctx, `${path}.series.${i}`, "series needs data: numbers, one per x");
			continue;
		}
		const data: (number | null)[] = [];
		for (let at = 0; at < x.length; at += 1) {
			const v = (one.data as unknown[])[at];
			data.push(isNum(v) ? v : null);
		}
		if (data.every((v) => v === null)) {
			say(ctx, `${path}.series.${i}`, "series has no numbers");
			continue;
		}
		if ((kind === "pie" || kind === "donut") && data.some((v) => v !== null && v < 0)) {
			say(ctx, `${path}.series.${i}`, "pie and donut need values of 0 or more");
			continue;
		}
		series.push({ name: firstStr(one, ["name"], 40) || `Series ${i + 1}`, data });
	}
	if (series.length === 0) return say(ctx, path, "chart needs at least one series with numbers");
	const height = isNum(raw.height) ? Math.min(480, Math.max(140, raw.height)) : 220;
	const highlight = isNum(raw.highlight) && raw.highlight >= 0 && raw.highlight < x.length ? raw.highlight : null;
	let center: ChartBlock["center"] = null;
	if (isObj(raw.center)) {
		const label = str(raw.center.label, 24);
		const value = typeof raw.center.value === "number" ? String(raw.center.value) : str(raw.center.value, 12);
		if (value !== "") center = { label, value };
	}
	return {
		type: "chart",
		kind,
		title: firstStr(raw, ["title"], 80),
		x,
		series,
		unit: str(raw.unit, 12),
		height,
		highlight,
		center,
	};
}

// ---------------------------------------------------------------------------------------------------------------------
// Table

const CELL_TONES: readonly string[] = ["good", "warn", "bad"];

function readCell(raw: unknown): TableCell {
	if (raw === null || raw === undefined) return { text: "", tone: "" };
	if (isNum(raw)) return { text: formatNumber(raw), tone: "" };
	if (typeof raw === "string") return { text: raw.trim().slice(0, 200), tone: "" };
	if (isObj(raw)) {
		const text =
			typeof raw.text === "string"
				? raw.text.trim().slice(0, 200)
				: typeof raw.value === "string" || isNum(raw.value)
					? String(raw.value).slice(0, 200)
					: "";
		const tone = typeof raw.tone === "string" && CELL_TONES.includes(raw.tone) ? (raw.tone as Tone) : "";
		return { text, tone };
	}
	return { text: "", tone: "" };
}

function formatNumber(value: number): string {
	const rounded = Math.round(value * 100) / 100;
	return rounded.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function readTable(raw: Record<string, unknown>, path: string, ctx: Ctx): TableBlock | null {
	const rawColumns = raw.columns;
	if (!Array.isArray(rawColumns) || rawColumns.length === 0) return say(ctx, path, "table needs columns");
	if (rawColumns.length > 8) return say(ctx, path, "a table holds at most 8 columns");
	const columns: TableColumn[] = [];
	for (const [i, c] of rawColumns.entries()) {
		if (typeof c === "string" && c.trim() !== "") columns.push({ label: c.trim().slice(0, 40), align: "left" });
		else if (isObj(c) && typeof c.label === "string" && c.label.trim() !== "") {
			columns.push({
				label: c.label.trim().slice(0, 40),
				align: c.align === "right" || c.kind === "number" ? "right" : "left",
			});
		} else say(ctx, `${path}.columns.${i}`, "column needs a label");
	}
	if (columns.length !== rawColumns.length) return null;
	const rawRows = raw.rows;
	if (!Array.isArray(rawRows) || rawRows.length === 0) return say(ctx, path, "table needs rows");
	if (rawRows.length > 30) return say(ctx, path, "a table holds at most 30 rows");
	const rows: TableCell[][] = [];
	for (const [i, row] of rawRows.entries()) {
		const cells = Array.isArray(row)
			? row
			: isObj(row)
				? columns.map((c) =>
						row[c.label] !== undefined ? row[c.label] : ((row[c.label.toLowerCase()] ?? "") as unknown),
					)
				: null;
		if (cells === null) {
			say(ctx, `${path}.rows.${i}`, "row is not a list of cells");
			continue;
		}
		if (cells.length !== columns.length) {
			say(ctx, `${path}.rows.${i}`, `row has ${cells.length} cells, table has ${columns.length} columns`);
			continue;
		}
		rows.push(cells.map(readCell));
	}
	if (rows.length === 0 && ctx.problems.length === 0) return say(ctx, path, "table needs rows");
	return { type: "table", title: firstStr(raw, ["title"], 80), columns, rows };
}

// ---------------------------------------------------------------------------------------------------------------------
// List, timeline, steps, flip

function readList(raw: Record<string, unknown>, path: string, ctx: Ctx): ListBlock | null {
	const key = Array.isArray(raw.items) ? "items" : Array.isArray(raw.rows) ? "rows" : "items";
	const rawItems = raw[key];
	if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 12) {
		return say(ctx, path, "list needs 1-12 items");
	}
	const items: ListItem[] = [];
	let titled = 0;
	for (const [i, item] of rawItems.entries()) {
		const here = `${path}.${key}.${i}`;
		if (typeof item === "string") {
			if (item.trim() === "") continue;
			items.push({ title: item.trim().slice(0, 120), subtitle: "", value: "", bar: null, run: "" });
			titled += 1;
			continue;
		}
		if (!isObj(item)) continue;
		const title = firstStr(item, ["title", "name", "label", "text"], 120);
		if (title === "") continue;
		const run = str(item.run, 2000);
		if (actsBeforeModel(run)) {
			say(ctx, here, NO_SEND);
			continue;
		}
		items.push({
			title,
			subtitle: firstStr(item, ["subtitle", "sub"], 160),
			value: readListValue(item),
			bar: isNum(item.bar) && item.bar >= 0 ? item.bar : null,
			run,
		});
		titled += 1;
	}
	if (titled === 0) return say(ctx, path, "list needs at least one item with a title");
	return {
		type: "list",
		title: firstStr(raw, ["title"], 80),
		ranked: raw.ranked === true,
		max: isNum(raw.max) && raw.max > 0 ? raw.max : null,
		items,
	};
}

function readListValue(row: Record<string, unknown>): string {
	for (const field of ["value", "price", "rating", "score", "meta", "badge"]) {
		if (!(field in row)) continue;
		const value = row[field];
		if (value === null) return "–";
		if (isNum(value)) return formatNumber(value);
		if (typeof value === "string" && value.trim() !== "") return value.trim().slice(0, 40);
	}
	return "";
}

function readTimeline(raw: Record<string, unknown>, path: string, ctx: Ctx): TimelineBlock | null {
	let rawGroups: unknown = raw.groups;
	if (!Array.isArray(rawGroups)) {
		const flat = ["items", "events", "stops", "steps"].map((k) => raw[k]).find((v) => Array.isArray(v));
		rawGroups = [{ items: flat ?? [] }];
	}
	const groups: TimelineGroup[] = [];
	let stops = 0;
	for (const group of rawGroups as unknown[]) {
		if (!isObj(group) || !Array.isArray(group.items)) continue;
		const items: TimelineStop[] = [];
		for (const item of group.items) {
			if (!isObj(item) || !isText(item.title)) continue;
			const title = str(item.title, 120);
			if (title === "") continue;
			items.push({
				time: firstStr(item, ["time"], 24),
				title,
				place: firstStr(item, ["place"], 80),
				note: firstStr(item, ["note"], 300),
			});
			stops += 1;
			if (items.length >= 12) break;
		}
		if (items.length > 0) groups.push({ label: firstStr(group, ["label", "title"], 60), items });
		if (groups.length >= 14) break;
	}
	if (stops === 0) return say(ctx, path, "timeline needs at least one stop with a title");
	return { type: "timeline", title: firstStr(raw, ["title"], 80), groups };
}

function readSteps(raw: Record<string, unknown>, path: string, ctx: Ctx): StepsBlock | null {
	const rawItems = raw.items;
	if (!Array.isArray(rawItems) || rawItems.length < 2 || rawItems.length > 12) {
		return say(ctx, path, "steps needs 2-12 items");
	}
	const items: StepItem[] = [];
	for (const [i, item] of rawItems.entries()) {
		if (!isObj(item) || !isText(item.title)) {
			say(ctx, `${path}.items.${i}`, "step needs a title of at most 80 characters");
			continue;
		}
		items.push({ title: str(item.title, 80), text: firstStr(item, ["text"], 600) });
	}
	if (items.length < 2) return null;
	return { type: "steps", title: firstStr(raw, ["title"], 80), items };
}

function readFlip(raw: Record<string, unknown>, path: string, ctx: Ctx): FlipBlock | null {
	const rawCards = raw.cards;
	if (!Array.isArray(rawCards)) return say(ctx, path, "flip needs cards: [{ front, back }]");
	const cards: FlipCard[] = [];
	for (const [i, card] of rawCards.entries()) {
		if (!isObj(card)) continue;
		const front = firstStr(card, ["front", "question"], 400);
		const back = firstStr(card, ["back", "answer"], 600);
		if (front === "" || back === "") continue;
		if (front.length > 120) say(ctx, `${path}.cards.${i}`, "front is at most 120 characters: a short question");
		if (back.length > 240) say(ctx, `${path}.cards.${i}`, "back is at most 240 characters: a short answer");
		cards.push({ front, back });
		if (cards.length >= 12) break;
	}
	if (cards.length === 0) return say(ctx, path, "flip needs at least one card with a front and a back");
	return { type: "flip", title: firstStr(raw, ["title"], 80), cards };
}

// ---------------------------------------------------------------------------------------------------------------------
// Progress

const SHAPES: Record<string, "line" | "circle" | "dashboard"> = {
	line: "line",
	bar: "line",
	circle: "circle",
	ring: "circle",
	dashboard: "dashboard",
	gauge: "dashboard",
};
const TONES: Record<string, Tone> = {
	good: "good",
	success: "good",
	positive: "good",
	ok: "good",
	warn: "warn",
	warning: "warn",
	caution: "warn",
	bad: "bad",
	danger: "bad",
	negative: "bad",
	error: "bad",
};

function readProgress(raw: Record<string, unknown>, path: string, ctx: Ctx): ProgressBlock | null {
	const title = firstStr(raw, ["title"], 80);
	if (title === "") return say(ctx, path, "progress needs a title");
	if (!("value" in raw) || (raw.value !== null && !isNum(raw.value))) {
		return say(ctx, path, "progress needs a numeric value");
	}
	if (!("goal" in raw) || (raw.goal !== null && (!isNum(raw.goal) || raw.goal <= 0))) {
		return say(ctx, path, "progress needs a goal above 0");
	}
	const shapeRaw = typeof raw.shape === "string" ? raw.shape.trim().toLowerCase() : "line";
	const shape = SHAPES[shapeRaw];
	if (shape === undefined) return say(ctx, path, "shape is line, circle or dashboard");
	const toneRaw = typeof raw.tone === "string" ? raw.tone.trim().toLowerCase() : "";
	const tone = toneRaw === "" ? "" : (TONES[toneRaw] ?? "");
	if (toneRaw !== "" && tone === "") return say(ctx, path, "tone is good, warn or bad");
	if (raw.show_percent !== undefined && typeof raw.show_percent !== "boolean") {
		return say(ctx, path, "show_percent is true or false");
	}
	return {
		type: "progress",
		title,
		value: isNum(raw.value) ? raw.value : null,
		goal: isNum(raw.goal) ? raw.goal : null,
		unit: str(raw.unit, 12),
		shape,
		tone,
		show_percent: raw.show_percent !== false,
	};
}

// ---------------------------------------------------------------------------------------------------------------------
// Checklist

function readChecklist(raw: Record<string, unknown>, path: string, ctx: Ctx): ChecklistBlock | null {
	const rawItems = raw.items;
	if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 40) {
		return say(ctx, path, "checklist needs 1-40 items");
	}
	const items: ChecklistItem[] = [];
	const seen = new Set<string>();
	for (const [i, item] of rawItems.entries()) {
		const here = `${path}.items.${i}`;
		if (typeof item === "string") {
			if (item.trim() === "") say(ctx, here, "item needs text");
			else items.push({ id: "", text: item.trim().slice(0, 200), group: "", done: false });
			continue;
		}
		if (!isObj(item) || !isText(item.text)) {
			say(ctx, here, "item needs text");
			continue;
		}
		const id = str(item.id, 40);
		if (id !== "" && seen.has(id)) say(ctx, here, "item id is used twice");
		if (id !== "") seen.add(id);
		items.push({
			id,
			text: str(item.text, 200),
			group: firstStr(item, ["group"], 40),
			done: item.done === true || item.checked === true,
		});
	}
	if (items.length === 0) return null;
	return { type: "checklist", title: firstStr(raw, ["title"], 80), items };
}

// ---------------------------------------------------------------------------------------------------------------------
// Form

const FIELD_KINDS: readonly FormFieldKind[] = ["select", "radio", "checkbox", "slider", "text"];
const FIELD_ID = /^[A-Za-z_][A-Za-z0-9_-]{0,39}$/;
const RESERVED_IDS = new Set(["__proto__", "constructor", "prototype"]);

function readForm(raw: Record<string, unknown>, path: string, ctx: Ctx): FormBlock | null {
	const rawFields = raw.fields;
	if (!Array.isArray(rawFields) || rawFields.length === 0 || rawFields.length > 12) {
		return say(ctx, path, "form needs 1-12 fields");
	}
	const fields: FormField[] = [];
	const seen = new Set<string>();
	for (const [i, field] of rawFields.entries()) {
		const here = `${path}.fields.${i}`;
		if (!isObj(field)) {
			say(ctx, here, "field is not an object");
			continue;
		}
		const kind = field.kind;
		if (typeof kind !== "string" || !FIELD_KINDS.includes(kind as FormFieldKind)) {
			say(ctx, here, `field kind "${String(kind)}" isn't one of ${FIELD_KINDS.join(", ")}`);
			continue;
		}
		const fk = kind as FormFieldKind;
		const id = typeof field.id === "string" ? field.id.trim() : "";
		if (id === "") {
			say(ctx, here, "field needs an id");
			continue;
		}
		if (!FIELD_ID.test(id)) {
			say(ctx, here, 'field id must be a word like "where" (letters, digits, _ or -)');
			continue;
		}
		if (RESERVED_IDS.has(id)) {
			say(ctx, here, `field id "${id}" is reserved`);
			continue;
		}
		if (seen.has(id)) {
			say(ctx, here, `field id "${id}" is used twice`);
			continue;
		}
		const needsOptions = fk === "select" || fk === "radio" || fk === "checkbox";
		const rawOptions = Array.isArray(field.options) ? field.options : [];
		if (needsOptions && rawOptions.length === 0) {
			say(ctx, here, `${fk} needs options`);
			continue;
		}
		const options: FormOption[] = [];
		for (const option of rawOptions.slice(0, 20)) {
			if (typeof option === "string" && option.trim() !== "") {
				options.push({ value: option.trim().slice(0, 80), label: option.trim().slice(0, 80), note: "" });
			} else if (isObj(option)) {
				const label = firstStr(option, ["label", "value", "text"], 80);
				if (label === "") continue;
				options.push({
					value: firstStr(option, ["value"], 80) || label,
					label,
					note: firstStr(option, ["note"], 80),
				});
			}
		}
		if (needsOptions && options.length === 0) {
			say(ctx, here, `${fk} needs options`);
			continue;
		}
		const min = isNum(field.min) ? field.min : 0;
		const max = isNum(field.max) ? field.max : 100;
		if (fk === "slider" && max <= min) {
			say(ctx, here, "slider needs min below max");
			continue;
		}
		seen.add(id);
		const step = isNum(field.step) && field.step > 0 ? field.step : fk === "slider" ? niceStep((max - min) / 100) : 1;
		let value: FormField["value"] = null;
		if (fk === "slider" && isNum(field.value)) value = Math.min(max, Math.max(min, field.value));
		else if (fk === "text" && typeof field.value === "string") value = field.value.slice(0, 2000);
		else if (fk === "checkbox" && Array.isArray(field.value)) {
			value = field.value
				.filter((v): v is string => typeof v === "string")
				.map((v) => matchOption(options, v))
				.filter((v) => v !== "");
		} else if ((fk === "select" || fk === "radio") && typeof field.value === "string") {
			value = matchOption(options, field.value) || null;
		} else if (fk === "checkbox" && typeof field.value === "string") {
			value = [matchOption(options, field.value)].filter((v) => v !== "");
		}
		fields.push({
			id,
			kind: fk,
			label: firstStr(field, ["label"], 80) || id,
			options,
			required: field.required === true,
			value,
			min,
			max,
			step,
			unit: str(field.unit, 12),
			group: firstStr(field, ["group"], 40),
			placeholder: firstStr(field, ["placeholder"], 60),
			multiline: field.multiline === true,
		});
	}
	if (fields.length === 0) return null;
	return {
		type: "form",
		id: str(raw.id, 40),
		title: firstStr(raw, ["title"], 80),
		submit: firstStr(raw, ["submit"], 30),
		fields,
	};
}

function matchOption(options: readonly FormOption[], raw: string): string {
	const wanted = raw.trim();
	if (wanted === "") return "";
	const lower = wanted.toLowerCase();
	const found = options.find(
		(o) =>
			o.value === wanted || o.label === wanted || o.value.toLowerCase() === lower || o.label.toLowerCase() === lower,
	);
	return found === undefined ? "" : found.value;
}

/** A round step near `rough`: 1, 2 or 5 times a power of ten. */
export function niceStep(rough: number): number {
	if (!isNum(rough) || rough <= 0) return 1;
	const power = 10 ** Math.floor(Math.log10(rough));
	const scaled = rough / power;
	if (scaled < 1.5) return power;
	if (scaled < 3.5) return 2 * power;
	if (scaled < 7.5) return 5 * power;
	return 10 * power;
}

// ---------------------------------------------------------------------------------------------------------------------
// Calculator

const CALC_ID = /^[A-Za-z_][A-Za-z0-9_]{0,23}$/;
const HELPERS = new Set([
	"min",
	"max",
	"round",
	"abs",
	"if",
	"emi",
	"sip",
	"pct",
	"prepay_years",
	"prepay_interest",
	"balance",
	"principal_paid",
	"interest_paid",
	"sip_value",
]);

function readCalculator(raw: Record<string, unknown>, path: string, ctx: Ctx): CalculatorBlock | null {
	const rawInputs = Array.isArray(raw.inputs) ? raw.inputs : Array.isArray(raw.sliders) ? raw.sliders : [];
	const inputs: CalcInput[] = [];
	for (const [i, item] of rawInputs.entries()) {
		const here = `${path}.inputs.${i}`;
		if (!isObj(item)) {
			say(ctx, here, "input is not an object");
			continue;
		}
		const id = firstStr(item, ["id", "name", "key"], 24);
		if (id === "" || !CALC_ID.test(id) || HELPERS.has(id)) {
			say(ctx, here, `input needs an id like "p" or "rate" (got ${JSON.stringify(id || null)})`);
			continue;
		}
		if (inputs.some((one) => one.id === id)) {
			say(ctx, here, `input id "${id}" is used twice`);
			continue;
		}
		const givenRaw = isNum(item.value) ? item.value : isNum(item.default) ? item.default : null;
		const min = isNum(item.min) ? item.min : 0;
		const max = isNum(item.max) ? item.max : givenRaw !== null && givenRaw > 0 ? givenRaw * 2 : 100;
		if (max <= min) {
			say(ctx, here, "input's max must be above its min");
			continue;
		}
		const step = isNum(item.step) && item.step > 0 ? item.step : niceStep((max - min) / 100);
		const value = Math.min(max, Math.max(min, givenRaw ?? min));
		inputs.push({
			id,
			label: firstStr(item, ["label", "title"], 40) || id,
			min,
			max,
			step,
			value,
			unit: str(item.unit, 12),
		});
		if (inputs.length >= 6) break;
	}
	if (inputs.length === 0) return say(ctx, path, "calculator has no usable input");
	const rawOutputs = Array.isArray(raw.outputs) ? raw.outputs : Array.isArray(raw.results) ? raw.results : [];
	const outputs: CalcOutput[] = [];
	const ids = new Set(inputs.map((i) => i.id));
	for (const [i, item] of rawOutputs.entries()) {
		const here = `${path}.outputs.${i}`;
		if (!isObj(item)) {
			say(ctx, here, "output is not an object");
			continue;
		}
		const label = firstStr(item, ["label", "title", "name"], 40);
		const formula = firstStr(item, ["formula", "expr", "value"], 300);
		if (label === "" || formula === "") {
			say(ctx, here, "output needs a label and a formula");
			continue;
		}
		const unknown =
			formula.match(/[A-Za-z_][A-Za-z0-9_]*/g)?.filter((name) => !HELPERS.has(name) && !ids.has(name)) ?? [];
		if (unknown.length > 0) {
			say(ctx, here, `formula uses ${[...new Set(unknown)].join(", ")}, which no input has; shows –`);
		}
		outputs.push({ label, formula, unit: str(item.unit, 12) });
		if (outputs.length >= 6) break;
	}
	return { type: "calculator", title: firstStr(raw, ["title"], 80), inputs, outputs };
}

// ---------------------------------------------------------------------------------------------------------------------
// Actions, suggestions

function readActions(raw: Record<string, unknown>, path: string, ctx: Ctx): ActionsBlock | null {
	const rawItems = raw.items;
	if (!Array.isArray(rawItems) || rawItems.length < 1 || rawItems.length > 3) {
		return say(ctx, path, "actions needs 1-3 items");
	}
	const items: ActionItem[] = [];
	for (const [i, item] of rawItems.entries()) {
		const here = `${path}.items.${i}`;
		if (!isObj(item) || !isText(item.label) || !isText(item.run)) {
			say(ctx, here, "button needs label and run");
			continue;
		}
		if (actsBeforeModel(item.run)) {
			say(ctx, here, NO_SEND);
			continue;
		}
		items.push({ label: str(item.label, 60), run: str(item.run, 2000) });
	}
	if (items.length === 0) return null;
	return { type: "actions", items };
}

function readSuggestions(raw: Record<string, unknown>, path: string, ctx: Ctx): SuggestionsBlock | null {
	const rawItems = raw.items;
	if (!Array.isArray(rawItems) || rawItems.length < 1 || rawItems.length > 20) {
		return say(ctx, path, "suggestions needs 1-20 items");
	}
	const items: SuggestionItem[] = [];
	for (const [i, item] of rawItems.entries()) {
		const here = `${path}.items.${i}`;
		if (!isObj(item) || !isText(item.text)) {
			say(ctx, here, "suggestion needs text");
			continue;
		}
		const text = str(item.text, 300);
		const accept = str(item.accept, 1000) || `Accept: ${text}`;
		const skip = str(item.skip, 1000) || `Skip: ${text}`;
		if (actsBeforeModel(accept) || actsBeforeModel(skip)) {
			say(ctx, here, NO_SEND);
			continue;
		}
		items.push({ text, reason: firstStr(item, ["reason"], 300), accept, skip });
	}
	if (items.length === 0) return null;
	return { type: "suggestions", items };
}

// ---------------------------------------------------------------------------------------------------------------------
// Containers

const MAX_IN: Record<string, number> = { row: 3, grid: 6 };

function readChildren(raw: unknown, path: string, ctx: Ctx, depth: number): Block[] {
	if (!Array.isArray(raw)) return [];
	const out: Block[] = [];
	for (const [i, child] of raw.entries()) {
		const block = readBlock(child, `${path}.${i}`, { problems: ctx.problems, depth });
		if (block !== null) out.push(block);
	}
	return out;
}

function readContainer(
	raw: Record<string, unknown>,
	kind: "row" | "grid" | "columns",
	path: string,
	ctx: Ctx,
): ContainerBlock | null {
	const children = raw.children;
	if (!Array.isArray(children) || children.length === 0) return say(ctx, path, `${kind} needs children`);
	if (kind === "columns" && children.length > 3) return say(ctx, path, "columns hold at most 3 children");
	if ((kind === "row" || kind === "grid") && children.length > (MAX_IN[kind] ?? 6)) {
		return say(ctx, path, `a ${kind} holds at most ${MAX_IN[kind]} children`);
	}
	const out: Block[] = [];
	for (const [i, child] of children.entries()) {
		const childPath = `${path}.children.${i}`;
		const childKind = isObj(child) && typeof child.type === "string" ? child.type : "";
		if (kind === "columns" && (childKind === "columns" || childKind === "section")) {
			say(ctx, childPath, "columns can't hold columns or a section");
			continue;
		}
		const block = readBlock(child, childPath, { problems: ctx.problems, depth: ctx.depth + 1 });
		if (block !== null) out.push(block);
	}
	if (out.length === 0) return null;
	return { type: kind, children: out };
}

function readSection(raw: Record<string, unknown>, path: string, ctx: Ctx): SectionBlock | null {
	const children = raw.children;
	if (!Array.isArray(children) || children.length === 0) return say(ctx, path, "section needs children");
	const out: Block[] = [];
	for (const [i, child] of children.entries()) {
		const childPath = `${path}.children.${i}`;
		if (isObj(child) && child.type === "section") {
			say(ctx, childPath, "a section can't sit inside a section");
			continue;
		}
		const block = readBlock(child, childPath, { problems: ctx.problems, depth: ctx.depth + 1 });
		if (block !== null) out.push(block);
	}
	if (out.length === 0) return null;
	return { type: "section", title: firstStr(raw, ["title"], 80), collapsed: raw.collapsed === true, children: out };
}

function readTabs(raw: Record<string, unknown>, path: string, ctx: Ctx): TabsBlock | null {
	if (!ctx.top) return say(ctx, path, "tabs sit at the top level only");
	const rawTabs = raw.tabs;
	if (!Array.isArray(rawTabs) || rawTabs.length < 2 || rawTabs.length > 6) {
		return say(ctx, path, "tabs needs 2-6 tabs");
	}
	const tabs: Tab[] = [];
	for (const [i, tab] of rawTabs.entries()) {
		const here = `${path}.tabs.${i}`;
		if (!isObj(tab)) {
			say(ctx, here, "tab is not an object");
			continue;
		}
		const label = firstStr(tab, ["label"], 30);
		if (label === "") {
			say(ctx, here, "tab needs a label");
			continue;
		}
		if (!Array.isArray(tab.children) || tab.children.length === 0) {
			say(ctx, here, "tab needs children");
			continue;
		}
		let badge: number | null = null;
		if ("badge" in tab && tab.badge !== undefined && tab.badge !== null) {
			if (Number.isInteger(tab.badge) && (tab.badge as number) >= 1 && (tab.badge as number) <= 999)
				badge = tab.badge as number;
			else {
				say(ctx, here, "a tab's badge is a whole number from 1 to 999");
				continue;
			}
		}
		const children = readChildren(tab.children, `${here}.children`, ctx, ctx.depth + 1);
		if (children.length === 0) continue;
		tabs.push({ label, badge, children });
	}
	if (tabs.length < 2) return null;
	return { type: "tabs", tabs };
}

// ---------------------------------------------------------------------------------------------------------------------
// The walk

function readBlock(raw: unknown, path: string, ctx: Ctx): Block | null {
	if (!isObj(raw)) return say(ctx, path, "block is not an object");
	const type = raw.type;
	if (typeof type !== "string" || type === "") {
		return say(ctx, path, 'block has no "type"');
	}
	if (ctx.depth > MAX_NESTING) return say(ctx, path, `nested too deep (max ${MAX_NESTING})`);
	switch (type) {
		case "heading":
			return readHeading(raw, path, ctx);
		case "text":
			return readText(raw, path, ctx);
		case "badge":
			return readBadge(raw, path, ctx);
		case "divider":
			return { type: "divider" };
		case "link":
			return readLink(raw, path, ctx);
		case "button":
			return readButton(raw, path, ctx);
		case "bar":
			return readBar(raw, path, ctx);
		case "image":
			return readImage(raw, path, ctx);
		case "images":
			return readImages(raw, path, ctx);
		case "stat":
			return readStat(raw, path, ctx);
		case "kpis":
			return readKpis(raw, path, ctx);
		case "callout":
			return readCallout(raw, path, ctx);
		case "chart":
			return readChart(raw, path, ctx);
		case "table":
			return readTable(raw, path, ctx);
		case "list":
			return readList(raw, path, ctx);
		case "timeline":
			return readTimeline(raw, path, ctx);
		case "progress":
			return readProgress(raw, path, ctx);
		case "quote":
			return readQuote(raw, path, ctx);
		case "source":
			return readSource(raw, path, ctx);
		case "steps":
			return readSteps(raw, path, ctx);
		case "flip":
			return readFlip(raw, path, ctx);
		case "checklist":
			return readChecklist(raw, path, ctx);
		case "form":
			return readForm(raw, path, ctx);
		case "calculator":
			return readCalculator(raw, path, ctx);
		case "actions":
			return readActions(raw, path, ctx);
		case "suggestions":
			return readSuggestions(raw, path, ctx);
		case "row":
			return readContainer(raw, "row", path, ctx);
		case "grid":
			return readContainer(raw, "grid", path, ctx);
		case "columns":
			return readContainer(raw, "columns", path, ctx);
		case "section":
			return readSection(raw, path, ctx);
		case "tabs":
			return readTabs(raw, path, ctx);
		default:
			return say(ctx, path, `unknown block type "${type.slice(0, 40)}". Types: ${BLOCK_KINDS.join(", ")}`);
	}
}

/** A board's blocks as read from the model's JSON: the canonical blocks, or the problems to send back. */
export function readBoard(raw: unknown): { blocks: Block[]; problems: string[] } {
	let list: unknown;
	if (typeof raw === "string") {
		try {
			list = JSON.parse(raw);
		} catch {
			return { blocks: [], problems: ["blocks: not valid JSON"] };
		}
	} else list = raw;
	if (isObj(list)) list = [list];
	if (!Array.isArray(list)) return { blocks: [], problems: ["blocks: give a list of blocks"] };
	if (list.length === 0) return { blocks: [], problems: ["blocks: give at least one block"] };
	if (list.length > MAX_BLOCKS) return { blocks: [], problems: [`blocks: too many blocks (max ${MAX_BLOCKS})`] };
	const ctx: Ctx = { problems: [], depth: 0, top: true };
	const blocks: Block[] = [];
	for (const [i, one] of list.entries()) {
		const block = readBlock(one, String(i), ctx);
		if (block !== null) blocks.push(block);
	}
	if (ctx.problems.length > 0) return { blocks: [], problems: ctx.problems };
	return { blocks, problems: [] };
}

/**
 * A board's one-line summary for the card above it: its stated title, else its count and the kinds it leads with
 * (never the board's own heading, which the card already draws as content).
 */
export function describeBoard(raw: unknown[], title = ""): string {
	if (title.trim() !== "") return title.trim().slice(0, 120);
	const read = readBoard(raw);
	if (read.blocks.length === 0) return "Visual response";
	const kinds: string[] = [];
	for (const block of read.blocks) {
		if (block.type === "heading" || block.type === "text" || block.type === "divider") continue;
		if (!kinds.includes(block.type)) kinds.push(block.type);
	}
	if (kinds.length === 0) return `${read.blocks.length} ${read.blocks.length === 1 ? "block" : "blocks"}`;
	return `${read.blocks.length} blocks · ${kinds.slice(0, 3).join(", ")}${kinds.length > 3 ? "…" : ""}`;
}

/** Whether a board has a block that collects a response (a form or a checklist): the card then offers Send. */
export function hasCollector(blocks: readonly Block[]): boolean {
	for (const block of blocks) {
		if (block.type === "form" || block.type === "checklist") return true;
		if (block.type === "row" || block.type === "grid" || block.type === "columns" || block.type === "section") {
			if (hasCollector(block.children)) return true;
		}
		if (block.type === "tabs" && block.tabs.some((tab) => hasCollector(tab.children))) return true;
	}
	return false;
}

/** Whether a board has a block that sends at once when pressed (actions, a run button, a suggestion, a list row's run). */
export function isInteractive(blocks: readonly Block[]): boolean {
	for (const block of blocks) {
		if (block.type === "actions" || block.type === "suggestions") return true;
		if (block.type === "button" && block.run !== "") return true;
		if (block.type === "list" && block.items.some((item) => item.run !== "")) return true;
		if (block.type === "row" || block.type === "grid" || block.type === "columns" || block.type === "section") {
			if (isInteractive(block.children)) return true;
		}
		if (block.type === "tabs" && block.tabs.some((tab) => isInteractive(tab.children))) return true;
	}
	return false;
}

// ---------------------------------------------------------------------------------------------------------------------
// Groups and switches

/** The sections the block switches are shown in (Settings), in order. */
export type BlockGroupId = "basics" | "data" | "explain" | "interactive";

/** One group of block kinds: its id and the kinds in it, in Settings order. */
export type BlockGroup = { readonly id: BlockGroupId; readonly kinds: readonly BlockKind[] };

/** Every block kind sits in one of four groups (each kind in one only). */
export const BLOCK_GROUPS: readonly BlockGroup[] = [
	{
		id: "basics",
		kinds: [
			"heading",
			"text",
			"row",
			"grid",
			"columns",
			"section",
			"tabs",
			"badge",
			"divider",
			"link",
			"image",
			"images",
		],
	},
	{
		id: "data",
		kinds: ["chart", "kpis", "stat", "table", "list", "bar", "progress", "calculator"],
	},
	{
		id: "explain",
		kinds: ["callout", "timeline", "steps", "flip", "quote", "source"],
	},
	{
		id: "interactive",
		kinds: ["checklist", "form", "actions", "suggestions", "button"],
	},
];

/** The group ids in Settings order. */
export const BLOCK_GROUP_IDS: readonly BlockGroupId[] = BLOCK_GROUPS.map((group) => group.id);

/** Whether a name is one of the block kinds a board may use. */
export function isBlockKind(name: string): name is BlockKind {
	return (BLOCK_KINDS as readonly string[]).includes(name);
}

/** The kinds of one group (none for an unknown id). */
export function groupKinds(group: string): readonly BlockKind[] {
	return BLOCK_GROUPS.find((one) => one.id === group)?.kinds ?? [];
}
