// The board's block types, read from the model's JSON (checked and normalised: a block that can't draw is refused
// with the reason, so the model can fix it in the same turn) and read by the page as canonical blocks. Pure: no React,
// no server imports; every facet imports it.

import { isHelper, namesIn, parseFormula } from "./formula.ts";
import { ICON_NAMES, type IconName } from "./icon-names.ts";
import { checkWidgetExpr, type WidgetExpr } from "./widget-expr.ts";

/** The most blocks one board holds. */
export const MAX_BLOCKS = 40;
/** The deepest containers nest (a block inside a container is 1). */
export const MAX_NESTING = 6;
/** The most follow-up buttons one board holds. */
export const FOLLOW_UPS_MAX = 4;

export type Tone = "good" | "warn" | "bad";
export type Align = "left" | "right";
/** Where a block sits across its column, or how its words read: the three placement words. */
export type BlockAlign = "left" | "center" | "right";
/** The details behind an item's (or a block's) info mark: up to six blocks that may sit in details, and a title. */
export type ItemInfo = { info?: Block[]; info_title?: string };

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
export type Photo = { url: string; caption: string; source: string } & ItemInfo;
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
	icon?: IconName;
} & ItemInfo;
export type StatBlock = StatItem & { type: "stat" };
export type KpisBlock = { type: "kpis"; items: StatItem[] };

export type CalloutBlock = { type: "callout"; tone: "info" | "tip" | "warn"; title: string; text: string };

export type ChartKind =
	| "line"
	| "bar"
	| "hbar"
	| "area"
	| "pie"
	| "donut"
	| "stacked"
	| "combo"
	| "scatter"
	| "waterfall"
	| "histogram"
	| "range"
	| "gauge"
	| "bullet"
	| "funnel"
	| "pareto"
	| "radar"
	| "control"
	| "bubble"
	| "box"
	| "treemap";
/** One point of a scatter series: where it sits and what it is called. */
export type ChartPoint = { x: number | null; y: number | null; size: number | null; label: string };
/** One x of a range chart: the low-to-high band and the dot for now (each a number or null). */
export type ChartSpan = { low: number | null; high: number | null; now: number | null };
export type ChartSeries = {
	name: string;
	data: (number | null)[];
	/** scatter: the points of this series (data is empty). */
	points?: ChartPoint[];
	/** range: one span per x. */
	spans?: ChartSpan[];
	/** combo: this series reads on the right-hand scale. */
	right?: boolean;
};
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
	/** waterfall: which x's are totals (a step up to the running total) rather than changes. */
	totals?: boolean[];
	/** line/area/combo: hold each segment level (a step) instead of joining the points. */
	stepped?: boolean;
	/** bar/hbar/combo/bullet/bubble: rank by the first series. */
	sort_desc?: boolean;
	/** line/area: colour the line by whether it rose or fell from its first value. */
	tone?: "change";
	/** gauge/bullet: the scale's low and high ends, and the goal mark. */
	min?: number | null;
	max?: number | null;
	target?: number | null;
	/** gauge/bullet: range ends, worst to best. */
	bands?: number[];
	/** combo: the right axis's unit. */
	right_unit?: string;
	/** treemap: a signed move per x (a heatmap); change_unit defaults to "%". */
	change?: (number | null)[];
	change_unit?: string;
	x_label?: string;
	y_label?: string;
	caveat?: string;
	/** details behind chart points, by x label (at most 12 labels). */
	point_info?: Record<string, Block[]>;
};

export type DrawingBlock = { type: "drawing"; title: string; caption: string; svg: string; ratio: number };

export type MotionKind = "race" | "lines" | "donut" | "stack" | "bubbles";
export type MotionAxis = { label: string; unit: string; log: boolean };
export type MotionPoint = { x: number; y: number; size: number };
export type MotionFrame = { label: string; values: (number | MotionPoint | null)[] };
export type MotionBlock = {
	type: "motion";
	kind: MotionKind;
	title: string;
	unit: string;
	x: MotionAxis;
	y: MotionAxis;
	size: MotionAxis;
	items: string[];
	frames: MotionFrame[];
};

export type NotesLook = "book" | "newspaper" | "magazine";
export type NotesSection = { title: string; paragraphs: string[]; rule: string; figures: Block[] };
export type NotesBlock = {
	type: "notes";
	title: string;
	intro: string;
	by: string;
	cover: Block | null;
	look: NotesLook;
	sections: NotesSection[];
};

export type StoryTheme = "plain" | "ink" | "paper" | "signal";
export type StoryPoint = { head: string; detail: string };
export type StoryButton = { label: string; run: string };
export type StorySlide = {
	title: string;
	text: string;
	by: string;
	cover: boolean;
	points: StoryPoint[];
	children: Block[];
	button: StoryButton | null;
};
export type StoryBlock = { type: "story"; title: string; theme: StoryTheme; slides: StorySlide[] };

export type WidgetStateDecl = {
	name: string;
	type: "number" | "string" | "boolean";
	label: string;
	initial: number | string | boolean;
	min: number;
	max: number;
	step: number;
	maxLength: number;
	options: string[];
};
export type WidgetBinding = { path: string; expr: WidgetExpr };
export type WidgetActionSpec =
	| { op: "set"; state: string; value: WidgetExpr }
	| { op: "reset" }
	| { op: "fill"; message: string; fields: string[] };
export type WidgetNode = {
	kind: string;
	id: string;
	gap?: string;
	columns?: number;
	children?: WidgetNode[];
	text?: string;
	expr?: WidgetExpr;
	tone?: string;
	label?: string;
	unit?: string;
	url?: string;
	alt?: string;
	control?: string;
	state?: string;
	action?: WidgetActionSpec;
	test?: WidgetExpr;
	then?: WidgetNode[];
	otherwise?: WidgetNode[];
	items?: WidgetExpr;
	key?: string;
	template?: WidgetNode[];
	empty?: WidgetNode[];
	spec?: Record<string, unknown>;
	bindings?: WidgetBinding[];
};
export type WidgetBlock = {
	type: "widget";
	version: 1;
	id: string;
	title: string;
	data: Record<string, unknown>;
	state: WidgetStateDecl[];
	computed: { name: string; expr: WidgetExpr }[];
	view: WidgetNode[];
};

export type SimTime = { name: string; to: number; step: number; speed: number; unit: string; seconds: number };
export type SimPile = { name: string; formula: string; adds: string };
export type SimulateBlock = {
	type: "simulate";
	title: string;
	t: SimTime;
	inputs: CalcInput[];
	values: [string, number][];
	view: "dots" | "chart";
	per: number | null;
	start: string;
	piles: SimPile[];
	unit: string;
	source: string;
};

export type UpNextState = "overdue" | "today" | "soon";
export type UpNextItem = {
	date: string;
	title: string;
	kind: string;
	time: string;
	amount: string;
	source: "mail" | "calendar" | "";
	ask: string;
	state: UpNextState | "";
	state_text: string;
} & ItemInfo;
export type UpNextBlock = { type: "upnext"; title: string; items: UpNextItem[]; compact: boolean };
export type WeatherBlock = {
	type: "weather";
	temp: number;
	place: string;
	condition: string;
	high: number | null;
	low: number | null;
};

export type TaskStatus = "todo" | "doing" | "blocked" | "done";
export type TaskPriority = "low" | "med" | "high";
export type TaskItem = {
	title: string;
	owner: string;
	due: string;
	status: TaskStatus | "";
	priority: TaskPriority | "";
	note: string;
	run: string;
} & ItemInfo;
export type TasksBlock = { type: "tasks"; title: string; items: TaskItem[] };
export type ResultSource = { label: string; url: string };
export type ResultBlock = { type: "result"; title: string; body: string; sources?: ResultSource[]; model: string };

export type TileFact = { label: string; value: string };
export type TileItem = {
	title: string;
	subtitle: string;
	image: string;
	icon?: IconName;
	ask: string;
	run: string;
	value: string;
	value_label: string;
	badge: string;
	pick: boolean;
	facts?: TileFact[];
} & ItemInfo;
export type TilesBlock = { type: "tiles"; items: TileItem[] };
export type CardTone = "good" | "warn" | "bad" | "neutral" | "";
export type CardRing = { stages: string[]; at: number; label: string; tone: CardTone; size: "sm" | "md" };
export type CardMetric = { label: string; value: string; tone: CardTone; trend: (number | null)[] | null };
export type CardNeeds = { text: string; tone: CardTone };
export type CardAction = { label: string; run: string; url: string };
export type CardItem = {
	title: string;
	id: string;
	status: string;
	span: 1 | 2;
	ring: CardRing | null;
	metrics: CardMetric[];
	needs: CardNeeds | null;
	tags: string[];
	action: CardAction | null;
	secondary: CardAction | null;
	owner: string;
	milestone: string;
	trend: string;
	budget: string;
	arr: string;
	freshness: string;
	stale: boolean;
} & ItemInfo;
export type CardShelf = { label: string; items: CardItem[] };
export type CardsBlock = { type: "cards"; columns: 1 | 2 | 3; shelves: CardShelf[] };

export type FlowChip = { text: string; accent: boolean };
export type FlowNode = { id: string; label: string; icon?: IconName; note: string; holds: FlowChip[] };
export type FlowGroup = { label: string; from: number; to: number; count: number | null };
export type FlowBlock = {
	type: "flow";
	id: string;
	title: string;
	direction: "right" | "down";
	nodes: FlowNode[];
	groups: FlowGroup[];
};
export type LayerTone = "blue" | "amber" | "green" | "violet" | "accent" | "grey";
export type Layer = { label: string; tone: LayerTone; note: string };
export type LayersBlock = { type: "layers"; title: string; caption: string; layers: Layer[] };

export type StreakDay = { label: string; date: string; done: boolean; today: boolean };
export type StreakBlock = { type: "streak"; count: number; label: string; unit: string; days: StreakDay[] };
export type HeatScale = "diverging" | "sequential";
export type HeatmapBlock = {
	type: "heatmap";
	title: string;
	rows: string[];
	cols: string[];
	values: (number | null)[][];
	unit: string;
	scale: HeatScale;
};

export type PersonBlock = { type: "person"; name: string; role: string; image: string; url: string };

export type CalendarEvent = { title: string; start: string; end: string; place: string } & ItemInfo;
export type CalendarDay = { date: string; count: number };
export type CalendarBlock = {
	type: "calendar";
	date: string;
	title: string;
	events: CalendarEvent[];
	week: CalendarDay[];
	ask: string;
};
export type CalendarAddBlock = {
	type: "calendar_add";
	title: string;
	start: string;
	end: string;
	place: string;
	note: string;
};

export type TableCell = { text: string; tone: Tone | "" };
export type TableColumn = { label: string; align: Align };
export type TableBlock = { type: "table"; title: string; columns: TableColumn[]; rows: TableCell[][] };

export type ListItem = {
	title: string;
	subtitle: string;
	value: string;
	bar: number | null;
	run: string;
	icon?: IconName;
} & ItemInfo;
export type ListBlock = { type: "list"; title: string; ranked: boolean; max: number | null; items: ListItem[] };

export type TimelineStop = { time: string; title: string; place: string; note: string; icon?: IconName } & ItemInfo;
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

export type ChecklistItem = { id: string; text: string; group: string; done: boolean } & ItemInfo;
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

type BlockCore =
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
	| TabsBlock
	| CalendarBlock
	| CalendarAddBlock
	| PersonBlock
	| StreakBlock
	| HeatmapBlock
	| FlowBlock
	| LayersBlock
	| TilesBlock
	| CardsBlock
	| TasksBlock
	| ResultBlock
	| UpNextBlock
	| WeatherBlock
	| SimulateBlock
	| WidgetBlock
	| StoryBlock
	| NotesBlock
	| MotionBlock
	| DrawingBlock
	| VideoBlock
	| IncludeBlock
	| BriefingBlock;

/** Optional on every block: where it sits, how its words read, and the details behind its info mark. */
type Extras = { align?: BlockAlign; text_align?: BlockAlign } & ItemInfo;
type WithExtras<T> = T extends unknown ? T & Extras : never;

export type Block = WithExtras<BlockCore>;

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
	"calendar",
	"calendar_add",
	"person",
	"streak",
	"heatmap",
	"flow",
	"layers",
	"tiles",
	"cards",
	"tasks",
	"result",
	"upnext",
	"weather",
	"simulate",
	"widget",
	"story",
	"notes",
	"motion",
	"drawing",
	"video",
	"include",
	"briefing",
] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

/** The blocks that may sit inside details (an item's or a block's info): the list hermes-genui allows, for the kinds
 *  this plugin draws. */
export const INFO_TYPES: ReadonlySet<string> = new Set([
	"images",
	"image",
	"text",
	"heading",
	"table",
	"chart",
	"kpis",
	"stat",
	"list",
	"link",
	"button",
	"actions",
	"badge",
	"callout",
	"source",
	"divider",
	"row",
	"section",
	"quote",
	"calendar_add",
	"person",
	"weather",
]);
/** The blocks that never carry details of their own (their items still can). */
export const NO_OWN_INFO: ReadonlySet<string> = new Set([
	"row",
	"section",
	"grid",
	"columns",
	"tabs",
	"heading",
	"text",
	"divider",
	"badge",
]);
/** How many blocks one item's details hold. */
export const INFO_MAX = 6;

// ---------------------------------------------------------------------------------------------------------------------
// Reading helpers

type Ctx = { problems: string[]; depth: number; top?: boolean; inInfo?: boolean; allowAdvancedCharts?: boolean };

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

/** One of the placement words, trimmed and caseless; undefined for anything else. */
function alignWord(v: unknown): BlockAlign | undefined {
	if (typeof v !== "string") return undefined;
	const word = v.trim().toLowerCase();
	return word === "left" || word === "center" || word === "right" ? word : undefined;
}

/** The icon an item asks for; an unknown name leaves it out (as hermes-genui does). */
function iconOf(raw: Record<string, unknown>): IconName | undefined {
	const v = raw.icon;
	return typeof v === "string" && (ICON_NAMES as readonly string[]).includes(v) ? (v as IconName) : undefined;
}

/** The details an item (or a block) writes: info, a list of 1-6 blocks that may sit in details, and info_title. Adds
 *  problems to ctx (so the board is refused) when info is wrong; keys are left out when nothing usable is there. */
function readItemInfo(raw: Record<string, unknown>, path: string, ctx: Ctx): ItemInfo {
	const list = raw.info;
	if (!Array.isArray(list) || list.length === 0) {
		say(ctx, `${path}.info`, "info must be a list of blocks");
		return {};
	}
	if (list.length > INFO_MAX) {
		say(ctx, `${path}.info`, `info holds at most ${INFO_MAX} blocks`);
		return {};
	}
	const inner: Ctx = { problems: ctx.problems, depth: 0, inInfo: true };
	const blocks: Block[] = [];
	const before = ctx.problems.length;
	for (const [i, one] of list.entries()) {
		const block = readBlock(one, `${path}.info.${i}`, inner);
		if (block !== null) blocks.push(block);
	}
	if (blocks.length === 0) {
		if (ctx.problems.length === before) say(ctx, `${path}.info`, "info has no block it can show");
		return {};
	}
	const title = firstStr(raw, ["info_title"], 60);
	return { info: blocks, ...(title === "" ? {} : { info_title: title }) };
}

/** The details of an item when it wrote any; {} otherwise. */
function itemInfo(raw: Record<string, unknown>, path: string, ctx: Ctx): ItemInfo {
	return raw.info !== undefined && raw.info !== null ? readItemInfo(raw, path, ctx) : {};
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
	for (const [i, item] of list.entries()) {
		if (!isObj(item)) continue;
		const url = firstHttps(item, ["url", "src"]);
		if (url === "") continue;
		photos.push({
			url,
			caption: firstStr(item, ["caption", "alt", "title"], 120),
			source: firstStr(item, ["source", "credit"], 60),
			...itemInfo(item, `${path}.images.${i}`, ctx),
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
	const icon = iconOf(raw);
	return {
		label: firstStr(raw, ["label"], 60),
		value: shown,
		unit: str(raw.unit, 12),
		previous: isNum(raw.previous) ? raw.previous : null,
		change: isNum(raw.change) ? raw.change : null,
		change_unit: changeUnit,
		invert_tone: raw.invert_tone === true,
		trend,
		...(icon === undefined ? {} : { icon }),
		...itemInfo(raw, path, ctx),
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

/** The chart kinds a model may name, and the canonical kind each becomes. */
/** The chart kinds the advancedCharts switch controls (the rest are the common ones). */
export const ADVANCED_CHART_KINDS: readonly ChartKind[] = [
	"combo",
	"scatter",
	"waterfall",
	"histogram",
	"range",
	"gauge",
	"bullet",
	"funnel",
	"pareto",
	"radar",
	"control",
	"bubble",
	"box",
	"treemap",
];
export const COMMON_CHART_KINDS: readonly ChartKind[] = ["line", "bar", "hbar", "area", "pie", "donut", "stacked"];

const CHART_KINDS: Readonly<Record<string, ChartKind>> = {
	line: "line",
	bar: "bar",
	column: "bar",
	hbar: "hbar",
	area: "area",
	pie: "pie",
	donut: "donut",
	stacked: "stacked",
	combo: "combo",
	scatter: "scatter",
	waterfall: "waterfall",
	histogram: "histogram",
	range: "range",
	gauge: "gauge",
	bullet: "bullet",
	funnel: "funnel",
	pareto: "pareto",
	radar: "radar",
	control: "control",
	bubble: "bubble",
	box: "box",
	treemap: "treemap",
	heatmap: "treemap",
};

/** How many series each chart kind holds at most. */
function chartSeriesMax(kind: ChartKind): number {
	switch (kind) {
		case "pie":
		case "donut":
		case "hbar":
		case "funnel":
		case "pareto":
		case "radar":
		case "control":
		case "range":
		case "histogram":
		case "waterfall":
		case "treemap":
		case "gauge":
			return 1;
		case "scatter":
		case "bubble":
		case "bullet":
			return 2;
		case "box":
			return 8;
		default:
			return 6;
	}
}

/** One label: trimmed text, a number as text, or "". */
function labelOf(raw: unknown): string {
	return typeof raw === "string" ? raw.trim().slice(0, 40) : isNum(raw) ? String(raw) : "";
}

/** A range span with its ends read lower-first. */
function loSpan(low: number | null, high: number | null, now: number | null): ChartSpan {
	if (low === null || high === null) return { low: low ?? high, high: low ?? high, now };
	return low <= high ? { low, high, now } : { low: high, high: low, now };
}

/** Points of a scatter series: each { x, y, label?, size? }; a point with no numeric y is left out. */
function readScatterPoints(raw: unknown, path: string, ctx: Ctx): ChartPoint[] | null {
	if (!Array.isArray(raw)) {
		say(ctx, path, "scatter series needs points: [{ x, y, label }]");
		return null;
	}
	if (raw.length > 200) {
		say(ctx, path, "scatter holds at most 200 points");
		return null;
	}
	const points: ChartPoint[] = [];
	for (const [i, item] of raw.entries()) {
		if (!isObj(item)) {
			say(ctx, `${path}.${i}`, "a point is { x, y, label? }");
			continue;
		}
		if (!isNum(item.y)) continue;
		points.push({
			x: isNum(item.x) ? item.x : null,
			y: item.y,
			size: isNum(item.size) && item.size > 0 ? item.size : null,
			label: labelOf(item.label ?? item.name),
		});
	}
	if (points.length === 0) {
		say(ctx, path, "scatter series needs points with a numeric y");
		return null;
	}
	return points;
}

/** point_info: details by x label, up to 12 labels, each one a list of blocks that may sit in details. */
function readPointInfo(
	raw: unknown,
	x: readonly string[],
	path: string,
	ctx: Ctx,
): Record<string, Block[]> | undefined {
	if (raw === undefined || raw === null) return undefined;
	if (!isObj(raw)) {
		say(ctx, path, "point_info maps x labels to lists of blocks");
		return undefined;
	}
	const known = new Set(x);
	const out: Record<string, Block[]> = {};
	let count = 0;
	for (const [label, list] of Object.entries(raw)) {
		if (!known.has(label)) {
			say(ctx, `${path}.${label}`, `no such x label: ${label}`);
			continue;
		}
		if (count >= 12) {
			say(ctx, path, "point_info holds at most 12 labels");
			break;
		}
		const before = ctx.problems.length;
		const details = readItemInfo({ info: list }, `${path}.${label}`, ctx);
		if (details.info !== undefined && details.info.length > 0) {
			out[label] = details.info;
			count += 1;
		} else if (ctx.problems.length === before) {
			say(ctx, `${path}.${label}`, "point_info needs a list of blocks");
		}
	}
	return count > 0 ? out : undefined;
}

function readChart(raw: Record<string, unknown>, path: string, ctx: Ctx): ChartBlock | null {
	const kindRaw = typeof raw.kind === "string" ? raw.kind.trim().toLowerCase() : "";
	const kind = CHART_KINDS[kindRaw];
	if (kind === undefined) {
		const names = Object.keys(CHART_KINDS).filter((k) => k !== "column" && k !== "heatmap");
		return say(ctx, path, `chart needs a kind: ${names.join(", ")}`);
	}
	if (ctx.allowAdvancedCharts === false && ADVANCED_CHART_KINDS.includes(kind)) {
		return say(
			ctx,
			path,
			`chart kind ${kind} is an advanced chart kind, switched off here: use one of ${COMMON_CHART_KINDS.join(", ")}`,
		);
	}
	const base = {
		type: "chart" as const,
		kind,
		title: firstStr(raw, ["title"], 80),
		unit: str(raw.unit, 12),
		height: isNum(raw.height) ? Math.min(480, Math.max(140, raw.height)) : 220,
	};
	const envelope = (chart: ChartBlock): ChartBlock => {
		const caveat = str(raw.caveat, 120);
		if (caveat !== "") chart.caveat = caveat;
		const xLabel = firstStr(raw, ["xLabel", "x_label"], 40);
		const yLabel = firstStr(raw, ["yLabel", "y_label"], 40);
		if (xLabel !== "") chart.x_label = xLabel;
		if (yLabel !== "") chart.y_label = yLabel;
		return chart;
	};

	// gauge: one number on a scale (min, max, target, bands).
	if (kind === "gauge") {
		const series = Array.isArray(raw.series) ? raw.series : [];
		const first = isObj(series[0]) ? series[0] : {};
		const value = Array.isArray(first.data) ? first.data[0] : raw.value;
		if (!isNum(value)) return say(ctx, path, "gauge needs one number: series [{ data: [value] }]");
		const min = isNum(raw.min) ? raw.min : 0;
		const max = isNum(raw.max) ? raw.max : 100;
		if (max <= min) return say(ctx, path, "gauge max must be above its min");
		const chart: ChartBlock = {
			...base,
			x: [],
			series: [{ name: firstStr(first, ["name"], 40) || "Value", data: [value] }],
			highlight: null,
			center: null,
			min,
			max,
			target: isNum(raw.target) ? raw.target : null,
		};
		if (Array.isArray(raw.bands) && raw.bands.length >= 2 && raw.bands.every(isNum)) {
			chart.bands = (raw.bands as number[]).map((n) => Math.round(n * 1000) / 1000);
		}
		return envelope(chart);
	}

	// box: one raw-number series per group (1-8); x names them when given.
	if (kind === "box") {
		const rawSeries = Array.isArray(raw.series) ? raw.series : [];
		if (rawSeries.length === 0 || rawSeries.length > 8) return say(ctx, path, "box chart needs 1-8 series");
		const series: ChartSeries[] = [];
		for (const [i, one] of rawSeries.entries()) {
			if (!isObj(one) || !Array.isArray(one.data)) {
				say(ctx, `${path}.series.${i}`, "series needs data: numbers");
				continue;
			}
			const data = (one.data as unknown[]).filter(isNum);
			if (data.length === 0) {
				say(ctx, `${path}.series.${i}`, "series has no numbers");
				continue;
			}
			series.push({ name: firstStr(one, ["name"], 40) || `Series ${i + 1}`, data });
		}
		if (series.length === 0) return say(ctx, path, "box chart needs at least one series with numbers");
		const names = Array.isArray(raw.x) ? raw.x.slice(0, series.length).map(labelOf) : [];
		const x = series.map((one, i) => names[i] || one.name);
		return envelope({ ...base, x, series, highlight: null, center: null });
	}

	// scatter: points per series, no shared x labels.
	if (kind === "scatter") {
		const rawSeries = Array.isArray(raw.series) ? raw.series : [];
		if (rawSeries.length === 0 || rawSeries.length > 2) return say(ctx, path, "scatter chart needs 1-2 series");
		const series: ChartSeries[] = [];
		for (const [i, one] of rawSeries.entries()) {
			if (!isObj(one)) {
				say(ctx, `${path}.series.${i}`, "series needs points: [{ x, y, label }]");
				continue;
			}
			const points = readScatterPoints(one.points, `${path}.series.${i}`, ctx);
			if (points !== null) series.push({ name: firstStr(one, ["name"], 40) || `Series ${i + 1}`, data: [], points });
		}
		if (series.length === 0) return say(ctx, path, "scatter chart needs at least one series with points");
		return envelope({ ...base, x: [], series, highlight: null, center: null });
	}

	// waterfall: a list of labelled steps, some of them totals.
	if (kind === "waterfall") {
		const fromSeries = Array.isArray(raw.series) && isObj(raw.series[0]) ? raw.series[0].points : undefined;
		const points = Array.isArray(raw.points) ? raw.points : fromSeries;
		if (!Array.isArray(points) && Array.isArray(raw.x) && Array.isArray(raw.totals)) {
			const data =
				Array.isArray(raw.series) && isObj(raw.series[0]) && Array.isArray(raw.series[0].data)
					? raw.series[0].data
					: [];
			const labels = raw.x.map(labelOf);
			const values: (number | null)[] = [];
			for (let i = 0; i < labels.length; i += 1) values.push(isNum(data[i]) ? (data[i] as number) : null);
			const totals = raw.totals.map((t) => t === true);
			return envelope({
				...base,
				x: labels,
				series: [{ name: base.title === "" ? "Value" : base.title.slice(0, 40), data: values }],
				totals,
				highlight: null,
				center: null,
			});
		}
		if (!Array.isArray(points) || points.length === 0 || points.length > 40) {
			return say(ctx, path, "waterfall needs 1-40 points: [{ label, value, total? }]");
		}
		const labels: string[] = [];
		const values: (number | null)[] = [];
		const totals: boolean[] = [];
		for (const [i, item] of points.entries()) {
			if (!isObj(item)) {
				say(ctx, `${path}.points.${i}`, "a waterfall point is { label, value, total? }");
				continue;
			}
			labels.push(labelOf(item.label) || `Step ${i + 1}`);
			values.push(isNum(item.value) ? item.value : null);
			totals.push(item.total === true);
		}
		if (values.every((v) => v === null)) return say(ctx, path, "waterfall needs numbers");
		return envelope({
			...base,
			x: labels,
			series: [{ name: base.title === "" ? "Value" : base.title.slice(0, 40), data: values }],
			totals,
			highlight: null,
			center: null,
		});
	}

	// range: a low-to-high band per x with a dot for now.
	if (kind === "range") {
		const rawSeries = Array.isArray(raw.series) ? raw.series : [];
		const one = isObj(rawSeries[0]) ? rawSeries[0] : {};
		const labels: string[] = Array.isArray(raw.x) ? raw.x.map(labelOf) : [];
		const spans: ChartSpan[] = [];
		if (Array.isArray(one.spans)) {
			for (let i = 0; i < labels.length; i += 1) {
				const span = isObj(one.spans[i]) ? one.spans[i] : {};
				spans.push(
					loSpan(
						isNum(span.low) ? span.low : null,
						isNum(span.high) ? span.high : null,
						isNum(span.now) ? span.now : null,
					),
				);
			}
		} else if (Array.isArray(one.points)) {
			for (const item of one.points) {
				if (!isObj(item)) continue;
				if (raw.x === undefined) labels.push(labelOf(item.label));
				spans.push(
					loSpan(
						isNum(item.low) ? item.low : null,
						isNum(item.high) ? item.high : null,
						isNum(item.now) ? item.now : null,
					),
				);
			}
		} else {
			const lows = Array.isArray(one.low) ? one.low : [];
			const highs = Array.isArray(one.high) ? one.high : [];
			const nows = Array.isArray(one.now) ? one.now : [];
			for (let i = 0; i < labels.length; i += 1) {
				spans.push(
					loSpan(
						isNum(lows[i]) ? (lows[i] as number) : null,
						isNum(highs[i]) ? (highs[i] as number) : null,
						isNum(nows[i]) ? (nows[i] as number) : null,
					),
				);
			}
		}
		if (labels.length === 0 || spans.every((span) => span.low === null && span.high === null)) {
			return say(ctx, path, "range needs x labels and series low/high (and maybe now): one number per x");
		}
		const chart: ChartBlock = {
			...base,
			x: labels,
			series: [{ name: firstStr(one, ["name"], 40) || "Range", data: spans.map((span) => span.now), spans }],
			highlight: null,
			center: null,
		};
		const pointInfo = readPointInfo(raw.point_info, labels, `${path}.point_info`, ctx);
		if (pointInfo !== undefined) chart.point_info = pointInfo;
		return envelope(chart);
	}

	// The kinds that share x labels and numeric series.
	if (!Array.isArray(raw.x) || raw.x.length === 0) return say(ctx, path, "chart needs x labels");
	if (raw.x.length > 60) return say(ctx, path, "chart holds at most 60 x labels");
	const x = raw.x.map(labelOf);
	const seriesInput = Array.isArray(raw.series) ? raw.series : [];
	if (seriesInput.length === 0) return say(ctx, path, "chart needs series: [{ name, data }]");
	const maxSeries = chartSeriesMax(kind);
	if (seriesInput.length > maxSeries) {
		return say(ctx, path, `${kind} chart holds at most ${maxSeries} series`);
	}
	const series: ChartSeries[] = [];
	let rightUnit = "";
	for (const [i, item] of seriesInput.entries()) {
		if (!isObj(item) || !Array.isArray(item.data)) {
			say(ctx, `${path}.series.${i}`, "series needs data: numbers, one per x");
			continue;
		}
		const data: (number | null)[] = [];
		for (let at = 0; at < x.length; at += 1) {
			const v = (item.data as unknown[])[at];
			data.push(isNum(v) ? v : null);
		}
		const treemapChange = kind === "treemap" && Array.isArray(raw.change);
		if (data.every((v) => v === null) && !treemapChange) {
			say(ctx, `${path}.series.${i}`, "series has no numbers");
			continue;
		}
		if ((kind === "pie" || kind === "donut") && data.some((v) => v !== null && v < 0)) {
			say(ctx, `${path}.series.${i}`, "pie and donut need values of 0 or more");
			continue;
		}
		if ((kind === "histogram" || kind === "funnel" || kind === "pareto") && data.some((v) => v !== null && v < 0)) {
			say(ctx, `${path}.series.${i}`, `${kind} needs values of 0 or more`);
			continue;
		}
		const entry: ChartSeries = { name: firstStr(item, ["name"], 40) || `Series ${i + 1}`, data };
		const ownUnit = str(item.unit, 12);
		if (
			kind === "combo" &&
			(item.axis === "right" || item.right === true || (i > 0 && ownUnit !== "" && ownUnit !== base.unit))
		) {
			entry.right = true;
			if (ownUnit !== "" && rightUnit === "") rightUnit = ownUnit;
		}
		series.push(entry);
	}
	if (series.length === 0) return say(ctx, path, "chart needs at least one series with numbers");
	const chart: ChartBlock = {
		...base,
		x,
		series,
		highlight:
			isNum(raw.highlight) && raw.highlight >= 0 && raw.highlight < x.length ? Math.trunc(raw.highlight) : null,
		center: null,
	};
	if (raw.center !== undefined && raw.center !== null && (kind === "pie" || kind === "donut") && isObj(raw.center)) {
		const label = str(raw.center.label, 24);
		const value = typeof raw.center.value === "number" ? String(raw.center.value) : str(raw.center.value, 12);
		if (value !== "") chart.center = { label, value };
	}
	if (raw.stepped === true && (kind === "line" || kind === "area" || kind === "combo")) chart.stepped = true;
	if (
		(raw.sortDesc === true || raw.sort_desc === true) &&
		(kind === "bar" || kind === "hbar" || kind === "combo" || kind === "bullet" || kind === "bubble")
	) {
		chart.sort_desc = true;
	}
	if (raw.tone === "change" && (kind === "line" || kind === "area")) chart.tone = "change";
	if (kind === "bullet") {
		if (isNum(raw.min)) chart.min = raw.min;
		if (isNum(raw.max)) chart.max = raw.max;
		if (isNum(raw.target)) chart.target = raw.target;
		if (Array.isArray(raw.bands) && raw.bands.length >= 2 && raw.bands.every(isNum)) {
			chart.bands = (raw.bands as number[]).map((n) => Math.round(n * 1000) / 1000);
		}
	}
	if (kind === "combo" && rightUnit === "") rightUnit = str(raw.right_unit, 12);
	if (kind === "combo" && rightUnit !== "") chart.right_unit = rightUnit;
	if (kind === "treemap" && Array.isArray(raw.change)) {
		const change: (number | null)[] = [];
		for (let i = 0; i < x.length; i += 1) change.push(isNum(raw.change[i]) ? (raw.change[i] as number) : null);
		if (change.some((v) => v !== null)) {
			chart.change = change;
			chart.change_unit = firstStr(raw, ["changeUnit", "change_unit"], 12) || "%";
			const sizes = chart.series[0]?.data ?? [];
			if (sizes.every((v) => v === null)) {
				chart.series = [
					{ name: chart.series[0]?.name ?? "Change", data: change.map((v) => (v === null ? null : Math.abs(v))) },
				];
			}
		}
	}
	const pointInfo = readPointInfo(raw.point_info, x, `${path}.point_info`, ctx);
	if (pointInfo !== undefined) chart.point_info = pointInfo;
	return envelope(chart);
}

// ---------------------------------------------------------------------------------------------------------------------
// Drawing (SVG made by the model, cleaned)

const SVG_ELEMENTS: readonly string[] = [
	"svg",
	"g",
	"path",
	"circle",
	"ellipse",
	"rect",
	"line",
	"polyline",
	"polygon",
	"text",
	"tspan",
	"defs",
	"linearGradient",
	"radialGradient",
	"stop",
	"clipPath",
	"mask",
	"title",
	"desc",
];
const SVG_TEXT_HOLDERS: readonly string[] = ["text", "tspan", "title", "desc"];
const SVG_ATTRS: readonly string[] = [
	"viewBox",
	"xmlns",
	"width",
	"height",
	"x",
	"y",
	"x1",
	"y1",
	"x2",
	"y2",
	"cx",
	"cy",
	"r",
	"rx",
	"ry",
	"d",
	"points",
	"fill",
	"stroke",
	"stroke-width",
	"stroke-linecap",
	"stroke-linejoin",
	"stroke-dasharray",
	"stroke-dashoffset",
	"opacity",
	"fill-opacity",
	"stroke-opacity",
	"fill-rule",
	"transform",
	"font-size",
	"font-family",
	"font-weight",
	"text-anchor",
	"dominant-baseline",
	"dx",
	"dy",
	"offset",
	"stop-color",
	"stop-opacity",
	"gradientUnits",
	"gradientTransform",
	"id",
	"clip-path",
	"mask",
	"letter-spacing",
];
const SVG_TAG_CASE: Record<string, string> = {
	lineargradient: "linearGradient",
	radialgradient: "radialGradient",
	clippath: "clipPath",
};
const SVG_ATTR_CASE: Record<string, string> = {
	viewbox: "viewBox",
	gradientunits: "gradientUnits",
	gradienttransform: "gradientTransform",
	clippath: "clipPath",
};
const SVG_MAX = 20000;
const SVG_MAX_NODES = 400;

/** A drawing's SVG cleaned of anything that could run or reach outside, with its viewBox size; null when it is not one
 *  well-formed <svg> with a viewBox, is longer than 20000 characters, or carries a script, event handler, link, style
 *  or url(). */
export function cleanSvg(input: string): { svg: string; width: number; height: number } | null {
	const text = input.trim();
	if (text === "" || text.length > SVG_MAX) return null;
	const allowedElements = new Set(SVG_ELEMENTS.map((name) => name.toLowerCase()));
	const allowedAttrs = new Set(SVG_ATTRS.map((name) => name.toLowerCase()));
	const token = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
	const out: string[] = [];
	const stack: string[] = [];
	let cursor = 0;
	let nodes = 0;
	let width = 0;
	let height = 0;
	let rootSeen = false;
	let rootClosed = false;
	let match = token.exec(text);
	const gap = (from: number, to: number, inside: string): boolean => {
		const between = text.slice(from, to);
		if (between === "") return true;
		if (between.includes("<") || between.includes(">")) return false;
		if (between.trim() === "") return true;
		return SVG_TEXT_HOLDERS.includes(inside);
	};
	while (match !== null) {
		const inside = stack[stack.length - 1] ?? "";
		if (!gap(cursor, match.index, inside)) return null;
		if (inside !== "" && stack.length > 0) {
			const between = text.slice(cursor, match.index);
			if (between !== "" && SVG_TEXT_HOLDERS.includes(inside)) out.push(between.replace(/</g, ""));
		}
		cursor = token.lastIndex;
		const closing = match[1] === "/";
		const name = (match[2] ?? "").toLowerCase();
		const rawAttrs = match[3] ?? "";
		const selfClose = match[4] === "/";
		if (!allowedElements.has(name)) return null;
		nodes += 1;
		if (nodes > SVG_MAX_NODES) return null;
		const tag = SVG_TAG_CASE[name] ?? name;
		if (closing) {
			if (selfClose) return null;
			const open = stack.pop();
			if (open !== tag) return null;
			out.push(`</${tag}>`);
			if (stack.length === 0) rootClosed = true;
			if (rootClosed && token.lastIndex < text.length && text.slice(token.lastIndex).trim() !== "") return null;
			match = token.exec(text);
			continue;
		}
		if (stack.length === 0) {
			if (rootSeen || name !== "svg") return null;
			rootSeen = true;
		}
		const attrs: string[] = [];
		const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
		let used = 0;
		let a = attrRe.exec(rawAttrs);
		while (a !== null) {
			if (rawAttrs.slice(used, a.index).trim() !== "") return null;
			used = attrRe.lastIndex;
			const attrName = (a[1] ?? "").toLowerCase();
			const value = a[2] ?? a[3] ?? "";
			if (attrName.startsWith("on") || attrName === "href" || attrName === "xlink:href") return null;
			if (attrName === "style" || attrName === "class") return null;
			if (!allowedAttrs.has(attrName)) return null;
			if (value.length > 4000) return null;
			const low = value.toLowerCase();
			if (
				low.includes("javascript:") ||
				low.includes("url(") ||
				low.includes("expression(") ||
				low.includes("data:")
			) {
				return null;
			}
			attrs.push(`${SVG_ATTR_CASE[attrName] ?? attrName}="${value.replace(/"/g, "'")}"`);
			a = attrRe.exec(rawAttrs);
		}
		if (rawAttrs.slice(used).trim() !== "") return null;
		if (name === "svg" && stack.length === 0) {
			const box = attrs.find((pair) => pair.startsWith("viewBox="));
			if (box === undefined) return null;
			const parts = box.slice(9, -1).trim().split(/[ ,]+/).map(Number);
			if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
			width = parts[2] ?? 0;
			height = parts[3] ?? 0;
			if (width <= 0 || height <= 0) return null;
		}
		const open = `<${tag}${attrs.length === 0 ? "" : ` ${attrs.join(" ")}`}${selfClose ? "/>" : ">"}`;
		out.push(open);
		if (!selfClose) stack.push(tag);
		match = token.exec(text);
	}
	if (!rootSeen || !rootClosed || stack.length !== 0) return null;
	if (!gap(cursor, text.length, stack[stack.length - 1] ?? "")) return null;
	const rest = text.slice(cursor);
	if (rest.includes("<") || rest.includes(">")) return null;
	if (rest.trim() !== "") return null;
	const svg = out.join("");
	if (svg.length > SVG_MAX) return null;
	return { svg, width, height };
}

function cutAtWord(text: string, max: number): string {
	if (text.length <= max) return text;
	const cut = text.slice(0, max);
	const space = cut.lastIndexOf(" ");
	return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}\u2026`;
}

/** drawing: a picture the model drew itself as SVG; cleaned, kept with its shape (width over height). */
function readDrawing(raw: Record<string, unknown>, path: string, ctx: Ctx): DrawingBlock | null {
	let written = "";
	for (const key of ["svg", "code", "source"]) {
		if (typeof raw[key] === "string" && (raw[key] as string).trim() !== "") {
			written = raw[key] as string;
			break;
		}
	}
	if (written === "") return say(ctx, path, "drawing needs svg");
	const cleaned = cleanSvg(written);
	if (cleaned === null) {
		return say(ctx, path, "drawing needs one well-formed <svg> with a viewBox, of at most 20000 characters");
	}
	const caption = typeof raw.caption === "string" ? cutAtWord(raw.caption.trim(), 240) : "";
	return {
		type: "drawing",
		title: firstStr(raw, ["title"], 80),
		caption,
		svg: cleaned.svg,
		ratio: Math.round((cleaned.width / cleaned.height) * 10000) / 10000,
	};
}

// ---------------------------------------------------------------------------------------------------------------------
// Video (one YouTube, Vimeo or file video)

export type VideoLink = {
	site: "youtube" | "vimeo" | "file";
	id: string;
	key: string;
	page: string;
	start: number;
	upright: boolean;
};

export type BriefingKind = "weather" | "stocks" | "items" | "boards" | "text";
export type BriefingSection = { kind: BriefingKind; title: string; text: string; source: string };
export type BriefingBlock = { type: "briefing"; title: string; sections: BriefingSection[] };

export type IncludeBlock = { type: "include"; id: string };

export type VideoBlock = {
	type: "video";
	video: VideoLink;
	title: string;
	caption: string;
	name: string;
	by: string;
	poster: string;
	ratio: number;
	start: number;
};

/** The site's own name for each kind of video. */
export const VIDEO_SITE_NAMES: Readonly<Record<VideoLink["site"], string>> = {
	youtube: "YouTube",
	vimeo: "Vimeo",
	file: "the video",
};

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS: readonly string[] = ["youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com"];
const YOUTUBE_PATHS: readonly string[] = ["embed", "shorts", "live", "v"];
const VIDEO_FILE = /\.(mp4|m4v|webm|mov|ogv)$/i;
const VIMEO_PICTURES = "https://i.vimeocdn.com/";

/** A time as an address writes it, in seconds: "90" -> 90, "90s" -> 90, "1m30s" -> 90; 0 when none. */
export function secondsOf(written: string | null): number {
	if (written === null || written === "") return 0;
	const found = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(written);
	if (found === null) return 0;
	const seconds = Number(found[1] ?? 0) * 3600 + Number(found[2] ?? 0) * 60 + Number(found[3] ?? 0);
	return Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
}

/** What an address plays, or null when it is no video: a YouTube link (watch, youtu.be, shorts, embed, live),
 *  a Vimeo link (id, optional key), or an https .mp4/.webm/.mov/.ogv file. Only https is accepted. */
export function videoAt(written: unknown): VideoLink | null {
	if (typeof written !== "string" || written.trim() === "") return null;
	let url: URL;
	try {
		url = new URL(written.trim());
	} catch {
		return null;
	}
	if (url.protocol !== "https:") return null;
	const host = url.hostname.toLowerCase().replace(/^www\./, "");
	const path = url.pathname.split("/").filter(Boolean);
	const start = secondsOf(url.searchParams.get("t") ?? url.searchParams.get("start"));
	if (host === "youtu.be" || YOUTUBE_HOSTS.includes(host)) {
		let id = "";
		if (host === "youtu.be") id = path[0] ?? "";
		else if (path[0] === "watch") id = url.searchParams.get("v") ?? "";
		else if (YOUTUBE_PATHS.includes(path[0] ?? "")) id = path[1] ?? "";
		if (!YOUTUBE_ID.test(id)) return null;
		return {
			site: "youtube",
			id,
			key: "",
			page: `https://www.youtube.com/watch?v=${id}`,
			start,
			upright: path[0] === "shorts",
		};
	}
	if (host === "vimeo.com" || host === "player.vimeo.com") {
		const at = path.findIndex((piece) => /^\d+$/.test(piece));
		if (at < 0) return null;
		const id = path[at] ?? "";
		const key = path[at + 1] ?? url.searchParams.get("h") ?? "";
		if (/^[0-9a-f]+$/.test(key)) {
			return { site: "vimeo", id, key, page: `https://vimeo.com/${id}/${key}`, start, upright: false };
		}
		return { site: "vimeo", id, key: "", page: `https://vimeo.com/${id}`, start, upright: false };
	}
	if (VIDEO_FILE.test(url.pathname)) return { site: "file", id: "", key: "", page: url.href, start, upright: false };
	return null;
}

function readVideo(raw: Record<string, unknown>, path: string, ctx: Ctx): VideoBlock | null {
	let written = "";
	for (const key of ["url", "src", "link"]) {
		if (typeof raw[key] === "string" && (raw[key] as string).trim() !== "") {
			written = raw[key] as string;
			break;
		}
	}
	let link = videoAt(written);
	if (link === null && isObj(raw.video)) {
		// A canonical block carries its link as video (no url): rebuild it from its page, keeping key and upright.
		const saved = videoAt(typeof raw.video.page === "string" ? raw.video.page : "");
		if (saved !== null) {
			link = {
				...saved,
				key: typeof raw.video.key === "string" ? raw.video.key : saved.key,
				upright: raw.video.upright === true || saved.upright,
			};
		}
	}
	if (link === null)
		return say(ctx, path, "video needs url: a YouTube or Vimeo video, or an https .mp4 or .webm file");
	const ratioRaw = typeof raw.ratio === "number" ? raw.ratio : Number(raw.ratio);
	let ratio =
		Number.isFinite(ratioRaw) && ratioRaw >= 0.4 && ratioRaw <= 2.6
			? ratioRaw
			: link.site === "youtube" && link.upright
				? 0.5625
				: 1.7778;
	ratio = Math.round(ratio * 10000) / 10000;
	const startRaw = raw.start !== undefined ? Number(raw.start) : link.start;
	const start = Number.isFinite(startRaw) && startRaw > 0 && startRaw < 86400 ? Math.floor(startRaw) : 0;
	const posterRaw = typeof raw.poster === "string" ? raw.poster.trim() : "";
	return {
		type: "video",
		video: { ...link, start },
		title: firstStr(raw, ["title"], 100),
		caption: typeof raw.caption === "string" ? cutAtWord(raw.caption.trim(), 240) : "",
		name: firstStr(raw, ["name"], 100),
		by: firstStr(raw, ["by"], 60),
		poster: posterRaw.startsWith(VIMEO_PICTURES) ? posterRaw.slice(0, 500) : "",
		ratio,
		start,
	};
}

/** include: a saved board placed where it stands, by its id (b1, b2, ...). The store resolves it into a section. */
function readInclude(raw: Record<string, unknown>, path: string, ctx: Ctx): IncludeBlock | null {
	const id = typeof raw.id === "string" ? raw.id.trim() : "";
	if (!/^b[1-9]\d{0,5}$/.test(id)) return say(ctx, path, "include needs a saved board id (b1, b2, ...)");
	return { type: "include", id };
}

const BRIEFING_KINDS: readonly string[] = ["weather", "stocks", "items", "boards", "text"];

/** briefing: the Today page's top: 1-6 sections (weather, stocks, items, boards, text), each a title and a line. */
function readBriefing(raw: Record<string, unknown>, path: string, ctx: Ctx): BriefingBlock | null {
	const rawSections = raw.sections;
	if (!Array.isArray(rawSections) || rawSections.length === 0 || rawSections.length > 6) {
		return say(ctx, path, "briefing needs 1-6 sections");
	}
	const sections: BriefingSection[] = [];
	for (const [i, item] of rawSections.entries()) {
		const here = `${path}.sections.${i}`;
		if (!isObj(item)) {
			say(ctx, here, "section is not an object");
			continue;
		}
		const named = typeof item.kind === "string" ? item.kind.trim().toLowerCase() : "";
		const kind = (BRIEFING_KINDS.includes(named) ? named : "text") as BriefingKind;
		const title = firstStr(item, ["title", "label"], 60) || kind;
		const text = firstStr(item, ["text", "line"], 300);
		const source = firstStr(item, ["source", "from"], 120);
		sections.push({ kind, title, text, source });
	}
	if (sections.length === 0) return say(ctx, path, "briefing needs at least 1 section");
	return { type: "briefing", title: firstStr(raw, ["title"], 80), sections };
}

// ---------------------------------------------------------------------------------------------------------------------
// Motion (frames played over time)

const MOTION_KINDS: readonly string[] = ["race", "lines", "donut", "stack", "bubbles"];

/** The kinds that keep one number per item and frame: race bars, lines, a donut, stacked bars. */
export function isNumbersKind(kind: string | undefined): kind is MotionKind {
	return kind === "race" || kind === "lines" || kind === "donut" || kind === "stack";
}

/** How many items a kind takes at least and at most: one line is a film too; lines, slices and stacked pieces wear
 *  eight colours; race and bubbles write each name beside its mark, so they take more. */
export function itemsFor(kind: string): { fewest: number; most: number } {
	if (kind === "lines") return { fewest: 1, most: 8 };
	if (kind === "donut" || kind === "stack") return { fewest: 2, most: 8 };
	return { fewest: 2, most: 12 };
}

/** Which kind a motion block is: the one it names, else the one its first value gives away (a number -> race, a pair
 *  or an object -> bubbles). */
export function kindOfMotion(raw: Record<string, unknown>): MotionKind | null {
	if (typeof raw.kind === "string") {
		const named = raw.kind.trim().toLowerCase();
		if (MOTION_KINDS.includes(named)) return named as MotionKind;
	}
	if (!Array.isArray(raw.frames)) return null;
	const first = raw.frames[0];
	if (!isObj(first) || !Array.isArray(first.values)) return null;
	const value = first.values[0];
	if (typeof value === "number") return "race";
	if (Array.isArray(value) || isObj(value)) return "bubbles";
	return null;
}

function finiteOrNull(value: unknown): number | null {
	if (typeof value === "number") return Number.isFinite(value) ? value : null;
	if (typeof value === "string" && value.trim() !== "") {
		const n = Number(value);
		return Number.isFinite(n) ? n : null;
	}
	return null;
}

function readAxis(value: unknown): MotionAxis {
	const axis = isObj(value) ? value : {};
	return { label: firstStr(axis, ["label"], 30), unit: firstStr(axis, ["unit"], 12), log: axis.log === true };
}

function bubbleOf(value: unknown): MotionPoint | null {
	if (isObj(value)) {
		const x = finiteOrNull(value.x);
		const y = finiteOrNull(value.y);
		if (x === null || y === null) return null;
		return { x, y, size: finiteOrNull(value.size) ?? 0 };
	}
	if (Array.isArray(value)) {
		const x = finiteOrNull(value[0]);
		const y = finiteOrNull(value[1]);
		if (x === null || y === null) return null;
		return { x, y, size: finiteOrNull(value[2]) ?? 0 };
	}
	return null;
}

/** motion: 2-40 frames of one number per item (race, lines, donut, stack) or of bubbles (x, y, size). */
function readMotion(raw: Record<string, unknown>, path: string, ctx: Ctx): MotionBlock | null {
	const kind = kindOfMotion(raw);
	if (kind === null) return say(ctx, path, "motion needs a kind: race, lines, donut, stack or bubbles");
	if (!Array.isArray(raw.frames) || raw.frames.length < 2 || raw.frames.length > 40) {
		return say(ctx, path, "motion needs 2-40 frames");
	}
	const range = itemsFor(kind);
	const items: string[] = [];
	if (Array.isArray(raw.items)) {
		for (const item of raw.items) {
			if (items.length === range.most) break;
			if (typeof item === "string" && item.trim() !== "") items.push(item.trim().slice(0, 40));
			else if (typeof item === "number") items.push(String(item));
		}
	}
	if (items.length < range.fewest) return say(ctx, path, `${kind} needs at least ${range.fewest} items`);
	const frames: MotionFrame[] = [];
	for (const [i, rawFrame] of raw.frames.entries()) {
		if (!isObj(rawFrame)) {
			say(ctx, `${path}.frames.${i}`, "frame is not an object");
			continue;
		}
		const rawValues = Array.isArray(rawFrame.values) ? rawFrame.values : [];
		const values: (number | MotionPoint | null)[] = [];
		for (let k = 0; k < items.length; k++) {
			values.push(kind === "bubbles" ? bubbleOf(rawValues[k]) : finiteOrNull(rawValues[k]));
		}
		const label = firstStr(rawFrame, ["label"], 24);
		frames.push({ label: label === "" ? String(i + 1) : label, values });
	}
	if (frames.length < 2) return say(ctx, path, "motion needs at least 2 frames");
	return {
		type: "motion",
		kind,
		title: firstStr(raw, ["title"], 80),
		unit: firstStr(raw, ["unit"], 12),
		x: readAxis(raw.x),
		y: readAxis(raw.y),
		size: readAxis(raw.size),
		items,
		frames,
	};
}

// ---------------------------------------------------------------------------------------------------------------------
// Notes

const NOTES_LOOKS: readonly string[] = ["book", "newspaper", "magazine"];
const MARKS: Record<string, string> = {
	ldquo: "“",
	rdquo: "”",
	lsquo: "‘",
	rsquo: "’",
	quot: '"',
	apos: "'",
	mdash: "—",
	ndash: "–",
	hellip: "…",
	nbsp: " ",
	amp: "&",
	deg: "°",
	times: "×",
};

/** Punctuation a model wrote as a web page's code, as the mark itself: "&ldquo;Hi&rdquo;" -> curly quotes. */
export function withMarks(text: string): string {
	return text.replace(/&([a-z]+);/g, (written, name: string) => MARKS[name] ?? written);
}

/** Section titles written with their own place in the book ("1. Two pumps", "2. One trip") lose the number when every
 *  title is numbered in order, since the page adds it. ["1. First", "Second"] stays as written. */
export function withoutNumbers(titles: string[]): string[] {
	const bare: string[] = [];
	for (const [i, title] of titles.entries()) {
		const found = /^(\d+)[.):]\s+(\S.*)$/.exec(title);
		if (!found || Number(found[1]) !== i + 1) return titles;
		bare.push(found[2] ?? title);
	}
	return bare;
}

/** A section's prose as paragraphs: split at blank lines, inner breaks made spaces, six at most (the rest joins the
 *  sixth, so no words are lost). */
export function paragraphsOf(text: string): string[] {
	const paragraphs: string[] = [];
	for (const piece of text.split(/\n\s*\n/)) {
		const line = piece.replace(/\s+/g, " ").trim();
		if (line !== "") paragraphs.push(line);
	}
	if (paragraphs.length <= 6) return paragraphs;
	const kept = paragraphs.slice(0, 5);
	kept.push(paragraphs.slice(5).join(" "));
	return kept;
}

/** notes: a note or short book: 2-8 sections of prose, each with one rule to remember and up to 3 figures; three looks. */
function readNotes(raw: Record<string, unknown>, path: string, ctx: Ctx): NotesBlock | null {
	const rawSections = raw.sections;
	if (!Array.isArray(rawSections) || rawSections.length < 2 || rawSections.length > 8) {
		return say(ctx, path, "notes needs 2-8 sections");
	}
	const title = withMarks(firstStr(raw, ["title", "heading"], 90));
	if (title === "") return say(ctx, path, "notes needs a title");
	const sections: NotesSection[] = [];
	for (const [i, item] of rawSections.entries()) {
		const here = `${path}.sections.${i}`;
		const seen: Record<string, unknown> = isObj(item) ? item : { title: item };
		const sectionTitle = withMarks(firstStr(seen, ["title", "heading"], 80));
		if (sectionTitle === "") {
			say(ctx, here, "section needs a title");
			continue;
		}
		const body = firstStr(seen, ["text", "body"], 1400);
		let paragraphs = paragraphsOf(body);
		if (paragraphs.length === 0 && !Array.isArray(seen.paragraphs)) {
			say(ctx, here, "section needs prose");
			continue;
		}
		if (Array.isArray(seen.paragraphs)) {
			const extra: string[] = [];
			for (const para of seen.paragraphs) {
				if (typeof para === "string" && para.trim() !== "") extra.push(...paragraphsOf(para));
			}
			if (extra.length > 0) paragraphs = extra.concat(paragraphs).slice(0, 6);
		}
		const figures: Block[] = [];
		const rawFigures = Array.isArray(seen.figures) ? seen.figures : seen.children;
		if (Array.isArray(rawFigures)) {
			for (const [f, figure] of rawFigures.entries()) {
				if (figures.length === 3) break;
				const block = readBlock(figure, `${here}.figures.${f}`, { problems: ctx.problems, depth: 0 });
				if (block !== null) figures.push(block);
			}
		}
		sections.push({
			title: sectionTitle,
			paragraphs,
			rule: withMarks(firstStr(seen, ["rule", "remember"], 260)),
			figures,
		});
	}
	if (sections.length < 2) return say(ctx, path, "notes needs at least 2 sections");
	let cover: Block | null = null;
	if (raw.cover !== undefined && raw.cover !== null) {
		cover = readBlock(raw.cover, `${path}.cover`, { problems: ctx.problems, depth: 0 });
	}
	const lookRaw = typeof raw.look === "string" ? raw.look.trim().toLowerCase() : "";
	return {
		type: "notes",
		title,
		intro: withMarks(firstStr(raw, ["intro", "subtitle"], 700)),
		by: firstStr(raw, ["by", "author"], 50),
		cover,
		look: NOTES_LOOKS.includes(lookRaw) ? (lookRaw as NotesLook) : "book",
		sections,
	};
}

// ---------------------------------------------------------------------------------------------------------------------
// Story (slides)

const STORY_THEMES: readonly string[] = ["plain", "ink", "paper", "signal"];

/** story: a presentation of 2-12 slides in one of four themes; a slide's points show one at a time. */
function readStory(raw: Record<string, unknown>, path: string, ctx: Ctx): StoryBlock | null {
	const rawSlides = raw.slides;
	if (!Array.isArray(rawSlides) || rawSlides.length < 2 || rawSlides.length > 12) {
		return say(ctx, path, "story needs 2-12 slides");
	}
	const slides: StorySlide[] = [];
	for (const [i, item] of rawSlides.entries()) {
		const here = `${path}.slides.${i}`;
		if (!isObj(item)) {
			say(ctx, here, "slide is not an object");
			continue;
		}
		const title = firstStr(item, ["title", "heading"], 70);
		if (title === "") {
			say(ctx, here, "slide needs a title");
			continue;
		}
		const points: StoryPoint[] = [];
		if (Array.isArray(item.points)) {
			for (const point of item.points) {
				if (typeof point === "string") {
					const head = point.trim().slice(0, 110);
					if (head !== "") points.push({ head, detail: "" });
				} else if (isObj(point)) {
					const head = firstStr(point, ["head", "text", "title"], 110);
					if (head !== "") points.push({ head, detail: firstStr(point, ["detail", "note"], 110) });
				}
				if (points.length === 6) break;
			}
		}
		const children: Block[] = [];
		if (Array.isArray(item.children)) {
			for (const [c, child] of item.children.entries()) {
				if (children.length === 2) break;
				const block = readBlock(child, `${here}.children.${c}`, { problems: ctx.problems, depth: 0 });
				if (block !== null) children.push(block);
			}
		}
		let button: StoryButton | null = null;
		if (isObj(item.button)) {
			const label2 = firstStr(item.button, ["label"], 40);
			const run = firstStr(item.button, ["run"], 600);
			if (label2 !== "" && run !== "") {
				if (actsBeforeModel(run)) say(ctx, `${here}.button`, NO_SEND);
				else button = { label: label2, run };
			}
		}
		slides.push({
			title,
			text: firstStr(item, ["text"], 180),
			by: firstStr(item, ["by"], 60),
			cover: item.cover === true,
			points,
			children,
			button,
		});
	}
	if (slides.length < 2) return say(ctx, path, "story needs at least 2 slides");
	const themeRaw = typeof raw.theme === "string" ? raw.theme.trim().toLowerCase() : "";
	return {
		type: "story",
		title: firstStr(raw, ["title"], 80),
		theme: STORY_THEMES.includes(themeRaw) ? (themeRaw as StoryTheme) : "plain",
		slides,
	};
}

// ---------------------------------------------------------------------------------------------------------------------
// Widget

const WIDGET_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const WIDGET_GAPS: readonly string[] = ["xs", "sm", "md", "lg"];
const WIDGET_TONES: readonly string[] = ["muted", "good", "warn", "bad", "info"];
const WIDGET_CONTROLS: readonly string[] = ["number", "slider", "select", "checkbox", "text"];
const WIDGET_EMBEDS: readonly string[] = ["stat", "bar", "chart", "table", "source"];
const WIDGET_NODES_MAX = 200;

/** One widget expression: its shape checked, the problem noted on ctx. */
function widgetExpr(raw: unknown, path: string, ctx: Ctx): WidgetExpr | undefined {
	const why = checkWidgetExpr(raw);
	if (why !== null) {
		say(ctx, path, why);
		return undefined;
	}
	return raw as WidgetExpr;
}

/** widget: a small interactive card: declared state, computed expressions and an authored tree of elements. */
function readWidget(raw: Record<string, unknown>, path: string, ctx: Ctx): WidgetBlock | null {
	if (raw.version !== 1) return say(ctx, path, "widget needs version: 1");
	const id = typeof raw.id === "string" && WIDGET_NAME.test(raw.id) ? raw.id : "";
	if (id === "") return say(ctx, path, "widget needs an id (a word)");
	const state: WidgetStateDecl[] = [];
	const types = new Map<string, string>();
	if (Array.isArray(raw.state)) {
		for (const [i, item] of raw.state.entries()) {
			if (!isObj(item)) continue;
			const name = typeof item.name === "string" && WIDGET_NAME.test(item.name) ? item.name : "";
			if (name === "" || types.has(name)) {
				say(ctx, `${path}.state.${i}`, "state needs a new name");
				continue;
			}
			const label = firstStr(item, ["label"], 40);
			const type = item.type;
			if (type === "number") {
				const min = isNum(item.min) ? item.min : 0;
				const max = isNum(item.max) && item.max > min ? item.max : Math.max(min + 1, 100);
				const initial = Math.min(max, Math.max(min, isNum(item.initial) ? item.initial : min));
				state.push({
					name,
					type,
					label,
					initial,
					min,
					max,
					step: isNum(item.step) && item.step > 0 ? item.step : 1,
					maxLength: 0,
					options: [],
				});
			} else if (type === "string") {
				const options = Array.isArray(item.options)
					? item.options
							.filter((o): o is string => typeof o === "string")
							.map((o) => o.trim().slice(0, 40))
							.filter((o) => o !== "")
							.slice(0, 20)
					: [];
				const initial0 = str(item.initial, 120);
				const initial = options.length > 0 && !options.includes(initial0) ? (options[0] ?? "") : initial0;
				state.push({
					name,
					type,
					label,
					initial,
					min: 0,
					max: 0,
					step: 0,
					maxLength: isNum(item.maxLength) ? Math.max(1, Math.min(500, Math.trunc(item.maxLength))) : 120,
					options,
				});
			} else if (type === "boolean") {
				state.push({
					name,
					type,
					label,
					initial: item.initial === true,
					min: 0,
					max: 0,
					step: 0,
					maxLength: 0,
					options: [],
				});
			} else {
				say(ctx, `${path}.state.${i}`, "state type is number, string or boolean");
				continue;
			}
			types.set(name, type);
			if (state.length === 16) break;
		}
	}
	const computed: { name: string; expr: WidgetExpr }[] = [];
	if (Array.isArray(raw.computed)) {
		for (const [i, item] of raw.computed.entries()) {
			if (!isObj(item)) continue;
			const name = typeof item.name === "string" && WIDGET_NAME.test(item.name) ? item.name : "";
			if (name === "" || types.has(name)) {
				say(ctx, `${path}.computed.${i}`, "computed needs a new name");
				continue;
			}
			const expr = widgetExpr(item.expr, `${path}.computed.${i}.expr`, ctx);
			if (expr === undefined) continue;
			computed.push({ name, expr });
			types.set(name, "computed");
			if (computed.length === 32) break;
		}
	}
	let count = 0;
	const nodes = (list: unknown, here: string, depth: number): WidgetNode[] => {
		if (!Array.isArray(list)) return [];
		const out: WidgetNode[] = [];
		for (const [i, item] of list.entries()) {
			if (count >= WIDGET_NODES_MAX) {
				say(ctx, here, "widget view holds at most 200 elements");
				break;
			}
			const node = readWidgetNode(
				item,
				`${here}.${i}`,
				ctx,
				depth,
				types,
				() => count++,
				() => count,
			);
			if (node !== null) out.push(node);
		}
		return out;
	};
	const rawView = Array.isArray(raw.view) ? raw.view : [];
	const view = nodes(rawView, `${path}.view`, 0);
	const data = isObj(raw.data) ? raw.data : {};
	return { type: "widget", version: 1, id, title: firstStr(raw, ["title"], 80), data, state, computed, view };
}

/** One widget element of the authored tree (depth at most 8). */
function readWidgetNode(
	raw: unknown,
	path: string,
	ctx: Ctx,
	depth: number,
	types: ReadonlyMap<string, string>,
	count: () => number,
	seen: () => number,
): WidgetNode | null {
	if (!isObj(raw)) return null;
	if (depth > 8) return say(ctx, path, "widget elements nest at most 8 deep");
	const kind = typeof raw.kind === "string" ? raw.kind : "";
	const id = typeof raw.id === "string" && WIDGET_NAME.test(raw.id) ? raw.id : "";
	if (id === "") return say(ctx, path, "element needs an id (a word)");
	seen();
	const gap = typeof raw.gap === "string" && WIDGET_GAPS.includes(raw.gap) ? raw.gap : "sm";
	const tone = typeof raw.tone === "string" && WIDGET_TONES.includes(raw.tone) ? raw.tone : "";
	const children = (list: unknown, at: string) => {
		if (!Array.isArray(list)) return [];
		const out: WidgetNode[] = [];
		for (const [i, item] of list.entries()) {
			if (count() >= WIDGET_NODES_MAX) break;
			const child = readWidgetNode(item, `${at}.${i}`, ctx, depth + 1, types, count, seen);
			if (child !== null) out.push(child);
		}
		return out;
	};
	switch (kind) {
		case "stack":
		case "row":
		case "surface":
			return { kind, id, gap, children: children(raw.children, `${path}.children`) };
		case "grid": {
			const columns = isNum(raw.columns) ? Math.max(1, Math.min(6, Math.trunc(raw.columns))) : 2;
			return { kind, id, gap, columns, children: children(raw.children, `${path}.children`) };
		}
		case "text":
		case "badge": {
			const text = firstStr(raw, ["text"], 300);
			const expr =
				raw.expr === undefined || raw.expr === null ? undefined : widgetExpr(raw.expr, `${path}.expr`, ctx);
			if (text === "" && expr === undefined) return say(ctx, path, `${kind} needs text or expr`);
			return { kind, id, text, ...(expr === undefined ? {} : { expr }), tone };
		}
		case "number": {
			const expr = widgetExpr(raw.expr, `${path}.expr`, ctx);
			if (expr === undefined) return null;
			return { kind, id, expr, label: firstStr(raw, ["label"], 40), unit: str(raw.unit, 12), tone };
		}
		case "divider":
			return { kind, id };
		case "image": {
			if (!isHttps(raw.url)) return say(ctx, `${path}.url`, "image url must be https");
			return { kind, id, url: (raw.url as string).trim(), alt: str(raw.alt, 120) };
		}
		case "link": {
			if (!isHttps(raw.url)) return say(ctx, `${path}.url`, "link url must be https");
			return { kind, id, text: firstStr(raw, ["text"], 80) || "Open", url: (raw.url as string).trim() };
		}
		case "input": {
			const control = typeof raw.control === "string" && WIDGET_CONTROLS.includes(raw.control) ? raw.control : "";
			const state = typeof raw.state === "string" ? raw.state : "";
			const type = types.get(state);
			if (control === "") return say(ctx, `${path}.control`, "control is number, slider, select, checkbox or text");
			if (type === undefined) return say(ctx, `${path}.state`, "input names an unknown state");
			const fits =
				((control === "number" || control === "slider") && type === "number") ||
				(control === "checkbox" && type === "boolean") ||
				((control === "select" || control === "text") && type === "string");
			if (!fits) return say(ctx, path, `control ${control} does not fit a ${type} state`);
			return { kind, id, control, state, label: firstStr(raw, ["label"], 40) };
		}
		case "button": {
			const label = firstStr(raw, ["label"], 40);
			if (label === "") return say(ctx, path, "button needs a label");
			const rawAction = isObj(raw.action) ? raw.action : {};
			const op = rawAction.op;
			let action: WidgetActionSpec | null = null;
			if (op === "reset") action = { op: "reset" };
			else if (op === "set") {
				const state = typeof rawAction.state === "string" ? rawAction.state : "";
				if (!types.has(state)) return say(ctx, `${path}.action.state`, "set names an unknown state");
				const value = widgetExpr(rawAction.value, `${path}.action.value`, ctx);
				if (value !== undefined) action = { op: "set", state, value };
			} else if (op === "fill") {
				const message = firstStr(rawAction, ["message"], 600);
				if (message === "") return say(ctx, `${path}.action`, "fill needs a message");
				if (actsBeforeModel(message)) return say(ctx, `${path}.action`, NO_SEND);
				const fields = Array.isArray(rawAction.fields)
					? rawAction.fields.filter((f): f is string => typeof f === "string" && types.has(f)).slice(0, 8)
					: [];
				action = { op: "fill", message, fields };
			}
			if (action === null) return say(ctx, `${path}.action`, "action is set, reset or fill");
			return { kind, id, label, action };
		}
		case "when": {
			const test = widgetExpr(raw.test, `${path}.test`, ctx);
			if (test === undefined) return null;
			return {
				kind,
				id,
				test,
				// biome-ignore lint/suspicious/noThenProperty: the element names its true branch then, as hermes-genui does
				then: children(raw.then, `${path}.then`),
				otherwise: children(raw.otherwise ?? raw.else, `${path}.else`),
			};
		}
		case "repeat": {
			const items = widgetExpr(raw.items, `${path}.items`, ctx);
			if (items === undefined) return null;
			if (typeof raw.key !== "string" || !WIDGET_NAME.test(raw.key))
				return say(ctx, `${path}.key`, "repeat needs a key (a word)");
			return {
				kind,
				id,
				items,
				key: raw.key,
				template: children(raw.template, `${path}.template`),
				empty: children(raw.empty, `${path}.empty`),
			};
		}
		case "block": {
			const spec = isObj(raw.spec) ? raw.spec : null;
			if (spec === null || typeof spec.type !== "string" || !WIDGET_EMBEDS.includes(spec.type)) {
				return say(ctx, `${path}.spec`, "block embeds a stat, bar, chart, table or source");
			}
			const bindings: WidgetBinding[] = [];
			if (Array.isArray(raw.bindings)) {
				for (const [i, item] of raw.bindings.entries()) {
					if (!isObj(item)) continue;
					const at = typeof item.path === "string" && item.path.startsWith("/") ? item.path : "";
					if (at === "") {
						say(ctx, `${path}.bindings.${i}`, "binding needs a path like /value");
						continue;
					}
					const expr = widgetExpr(item.expr, `${path}.bindings.${i}.expr`, ctx);
					if (expr !== undefined) bindings.push({ path: at, expr });
				}
			}
			return { kind, id, spec, bindings };
		}
		default:
			return say(ctx, path, `unknown element kind ${kind.slice(0, 30)}`);
	}
}

// ---------------------------------------------------------------------------------------------------------------------
// Simulate

const SIM_ID = /^[A-Za-z_][A-Za-z0-9_]{0,23}$/;
const SIM_STEPS_MAX = 1000;
const SIM_SECONDS_MAX = 60;

/** One slider of a simulate block (the calculator's input fields, read the same way). */
function readSimInput(raw: Record<string, unknown>, path: string, ctx: Ctx, taken: Set<string>): CalcInput | null {
	const id = firstStr(raw, ["id", "name", "key"], 24);
	if (id === "" || !SIM_ID.test(id) || isHelper(id)) {
		return say(ctx, path, "input needs an id like p or rate");
	}
	if (taken.has(id)) return say(ctx, path, `name ${id} is used twice`);
	const given = isNum(raw.value) ? raw.value : isNum(raw.default) ? raw.default : null;
	const min = isNum(raw.min) ? raw.min : 0;
	const max = isNum(raw.max) ? raw.max : given !== null && given > 0 ? given * 2 : 100;
	if (max <= min) return say(ctx, path, "input's max must be above its min");
	const step = isNum(raw.step) && raw.step > 0 ? raw.step : (max - min) / 100;
	const value = Math.min(max, Math.max(min, given ?? min));
	taken.add(id);
	return { id, label: firstStr(raw, ["label", "title"], 40) || id, min, max, step, value, unit: str(raw.unit, 12) };
}

/** simulate: a formula played over time: a time variable, up to 4 sliders, fixed values and up to 3 piles. */
function readSimulate(raw: Record<string, unknown>, path: string, ctx: Ctx): SimulateBlock | null {
	const rawT = isObj(raw.t) ? raw.t : {};
	const tName = str(rawT.name, 24);
	const to = isNum(rawT.to) ? rawT.to : 0;
	if (tName === "" || !SIM_ID.test(tName) || isHelper(tName) || to <= 0) {
		return say(ctx, path, "t needs a name (not a helper's) and to above 0");
	}
	const givenStep = isNum(rawT.step) && rawT.step > 0 ? rawT.step : 1;
	const step = Math.max(givenStep, to / SIM_STEPS_MAX);
	const givenSpeed = isNum(rawT.speed) && rawT.speed > 0 ? rawT.speed : 0;
	const seconds = givenSpeed > 0 ? Math.min(SIM_SECONDS_MAX, to / givenSpeed) : 10;
	const t: SimTime = { name: tName, to, step, speed: givenSpeed, unit: str(rawT.unit, 12), seconds };
	const taken = new Set<string>([tName]);

	const values: [string, number][] = [];
	const rawValues: [string, unknown][] = Array.isArray(raw.values)
		? raw.values.flatMap((pair) =>
				Array.isArray(pair) && typeof pair[0] === "string" ? [[pair[0], pair[1]] as [string, unknown]] : [],
			)
		: isObj(raw.values)
			? Object.entries(raw.values)
			: [];
	for (const [name, item] of rawValues) {
		if (!SIM_ID.test(name) || isHelper(name) || taken.has(name) || !isNum(item)) {
			say(ctx, `${path}.values.${name}`, "value needs a new name and a number");
			continue;
		}
		taken.add(name);
		values.push([name, item]);
		if (values.length === 8) break;
	}

	const rawInputs = Array.isArray(raw.inputs) ? raw.inputs : Array.isArray(raw.sliders) ? raw.sliders : [];
	const inputs: CalcInput[] = [];
	for (const [i, item] of rawInputs.entries()) {
		if (!isObj(item)) continue;
		const input = readSimInput(item, `${path}.inputs.${i}`, ctx, taken);
		if (input !== null) inputs.push(input);
		if (inputs.length === 4) break;
	}

	const view = isObj(raw.view) ? raw.view : {};
	const viewKind = raw.view === "chart" || view.kind === "chart" ? "chart" : "dots";
	const rawPiles = Array.isArray(view.piles)
		? view.piles
		: Array.isArray(view.series)
			? view.series
			: Array.isArray(raw.piles)
				? raw.piles
				: Array.isArray(raw.series)
					? raw.series
					: [];
	const piles: SimPile[] = [];
	for (const [i, item] of rawPiles.entries()) {
		const here = `${path}.piles.${i}`;
		if (!isObj(item)) continue;
		const name = firstStr(item, ["name", "label"], 40);
		const formula = firstStr(item, ["formula", "expr"], 300);
		if (name === "" || formula === "") {
			say(ctx, here, "pile needs a name and a formula");
			continue;
		}
		try {
			const unknown = namesIn(parseFormula(formula)).filter((n) => !taken.has(n));
			if (unknown.length > 0) {
				say(ctx, here, `formula uses ${unknown.join(", ")}, which nothing gives`);
				continue;
			}
		} catch (error) {
			say(ctx, here, `formula can't be read (${(error as Error).message})`);
			continue;
		}
		piles.push({ name, formula, adds: firstStr(item, ["adds"], 40) });
		if (piles.length === 3) break;
	}
	if (piles.length === 0) return say(ctx, path, "simulate has no pile it can work out");
	const per0 = isNum(view.per) ? view.per : isNum(raw.per) ? raw.per : null;
	const per = per0 !== null && per0 > 0 ? per0 : null;
	const start0 = firstStr(view, ["start"], 40) || firstStr(raw, ["start"], 40);
	return {
		type: "simulate",
		title: firstStr(raw, ["title"], 80),
		t,
		inputs,
		values,
		view: viewKind,
		per,
		start: start0,
		piles,
		unit: str(raw.unit, 12),
		source: str(raw.source, 120),
	};
}

// ---------------------------------------------------------------------------------------------------------------------
// Up next and weather

const UPC_ALIASES: Readonly<Record<string, string>> = {
	flight: "travel",
	trip: "travel",
	train: "travel",
	appointment: "medical",
	appointment_: "medical",
	dentist: "medical",
	doctor: "medical",
	order: "delivery",
	package: "delivery",
	parcel: "delivery",
	shopping: "delivery",
	payment: "bill",
	invoice: "bill",
	dinner: "meal",
	lunch: "meal",
	brunch: "meal",
	gym: "fitness",
	workout: "fitness",
	run: "fitness",
	wedding: "celebration",
	party: "celebration",
	concert: "show",
	event: "show",
	class: "school",
};
const UPC_KINDS: readonly string[] = [
	"travel",
	"medical",
	"delivery",
	"bill",
	"meal",
	"fitness",
	"celebration",
	"show",
	"school",
	"general",
];
const UPC_STATES: readonly string[] = ["overdue", "today", "soon"];

/** upnext: what is coming, up to 12 dated cards with a kind, a time, an amount and a state. */
function readUpNext(raw: Record<string, unknown>, path: string, ctx: Ctx): UpNextBlock | null {
	const list = Array.isArray(raw.items) ? raw.items : Array.isArray(raw.events) ? raw.events : [];
	const items: UpNextItem[] = [];
	for (const [i, item] of list.entries()) {
		if (!isObj(item)) continue;
		const here = `${path}.items.${i}`;
		const date = dayOf(item.date);
		const title = firstStr(item, ["title", "name"], 80);
		if (date === "" || title === "") {
			say(ctx, here, "item needs a date and a title");
			continue;
		}
		const word = typeof item.kind === "string" ? item.kind.trim().toLowerCase() : "";
		const kind = UPC_KINDS.includes(word) ? word : (UPC_ALIASES[word] ?? "general");
		let state: UpNextState | "" = "";
		if (item.state !== undefined && item.state !== null && item.state !== "") {
			const word2 = typeof item.state === "string" ? item.state.trim().toLowerCase() : "";
			if (UPC_STATES.includes(word2)) state = word2 as UpNextState;
			else say(ctx, `${here}.state`, "state is overdue, today or soon");
		}
		const source = item.source === "mail" || item.source === "calendar" ? item.source : "";
		items.push({
			date,
			title,
			kind,
			time: firstStr(item, ["time"], 20),
			amount: isNum(item.amount) ? formatNumber(item.amount) : firstStr(item, ["amount"], 20),
			source,
			ask: firstStr(item, ["ask"], 160),
			state,
			state_text: state === "" ? "" : firstStr(item, ["stateText", "state_text"], 40),
			...itemInfo(item, here, ctx),
		});
		if (items.length === 12) break;
	}
	if (items.length === 0) return say(ctx, path, "upnext has no item with a date and a title");
	return { type: "upnext", title: firstStr(raw, ["title"], 60), items, compact: raw.compact === true };
}

/** weather: the weather now at a place: a numeric temperature, the place, a sky word and the day's high and low. */
function readWeather(raw: Record<string, unknown>, path: string, ctx: Ctx): WeatherBlock | null {
	const temp = raw.temp;
	const place = firstStr(raw, ["place", "city"], 80);
	if (!isNum(temp) || place === "") return say(ctx, path, "weather needs a temp and a place");
	return {
		type: "weather",
		temp,
		place,
		condition: firstStr(raw, ["condition", "sky"], 40),
		high: isNum(raw.high) ? raw.high : null,
		low: isNum(raw.low) ? raw.low : null,
	};
}

// ---------------------------------------------------------------------------------------------------------------------
// Tasks and result

const TASK_STATUSES: readonly string[] = ["todo", "doing", "blocked", "done"];
const TASK_PRIORITIES: readonly string[] = ["low", "med", "high"];

/** tasks: work items, 1-40, each with a title, a status, an owner, a due date, a priority and an optional run. */
function readTasks(raw: Record<string, unknown>, path: string, ctx: Ctx): TasksBlock | null {
	const list = raw.items;
	if (!Array.isArray(list)) return say(ctx, path, "tasks needs items");
	const items: TaskItem[] = [];
	for (const [i, item] of list.entries()) {
		if (!isObj(item)) continue;
		const here = `${path}.items.${i}`;
		const title = str(item.title, 140);
		if (title === "") {
			say(ctx, here, "task needs a title");
			continue;
		}
		const run = str(item.run, 300);
		if (actsBeforeModel(run)) {
			say(ctx, here, NO_SEND);
			continue;
		}
		let status: TaskStatus | "" = "";
		if (item.status !== undefined && item.status !== null && item.status !== "") {
			const word = typeof item.status === "string" ? item.status.trim().toLowerCase() : "";
			if (TASK_STATUSES.includes(word)) status = word as TaskStatus;
			else say(ctx, `${here}.status`, "status is todo, doing, blocked or done");
		}
		let priority: TaskPriority | "" = "";
		if (item.priority !== undefined && item.priority !== null && item.priority !== "") {
			const word = typeof item.priority === "string" ? item.priority.trim().toLowerCase() : "";
			if (TASK_PRIORITIES.includes(word)) priority = word as TaskPriority;
			else say(ctx, `${here}.priority`, "priority is low, med or high");
		}
		items.push({
			title,
			owner: str(item.owner, 40),
			due: str(item.due, 40),
			status,
			priority,
			note: str(item.note, 200),
			run,
			...itemInfo(item, here, ctx),
		});
		if (items.length === 40) break;
	}
	if (items.length === 0) return say(ctx, path, "tasks has no titled task");
	return { type: "tasks", title: str(raw.title, 80), items };
}

/** result: a delivered result (body up to 2000) with up to 6 sources and the model that made it. */
function readResult(raw: Record<string, unknown>, path: string, ctx: Ctx): ResultBlock | null {
	const body = str(raw.body, 2000);
	if (body === "") return say(ctx, path, "result needs body text");
	const sources: ResultSource[] = [];
	if (Array.isArray(raw.sources)) {
		for (const [i, item] of raw.sources.entries()) {
			if (!isObj(item)) continue;
			const label = str(item.label, 80);
			if (label === "") continue;
			let url = "";
			if (item.url !== undefined && item.url !== null && item.url !== "") {
				if (isHttps(item.url)) url = item.url.trim();
				else say(ctx, `${path}.sources.${i}.url`, "url must be an https url");
			}
			sources.push({ label, url });
			if (sources.length === 6) break;
		}
	}
	return {
		type: "result",
		title: str(raw.title, 80),
		body,
		...(sources.length > 0 ? { sources } : {}),
		model: str(raw.model, 60),
	};
}

// ---------------------------------------------------------------------------------------------------------------------
// Tiles and cards

const CARD_STATUSES: readonly string[] = ["active", "parked", "done", "archived"];
const CARD_TONES: readonly string[] = ["good", "warn", "bad", "neutral"];

/** One card tone word, or "". */
function cardTone(value: unknown): CardTone {
	return typeof value === "string" && CARD_TONES.includes(value.trim().toLowerCase())
		? (value.trim().toLowerCase() as CardTone)
		: "";
}

/** The facts of an option tile: up to 3 { label, value } rows. */
function readTileFacts(raw: unknown, path: string, ctx: Ctx): TileFact[] {
	if (!Array.isArray(raw)) return [];
	const facts: TileFact[] = [];
	for (const item of raw) {
		if (!isObj(item)) continue;
		const label = firstStr(item, ["label"], 24);
		const value = firstStr(item, ["value"], 40);
		if (label === "" && value === "") continue;
		if (label === "") {
			say(ctx, path, "fact needs a label");
			continue;
		}
		facts.push({ label, value });
		if (facts.length === 3) break;
	}
	if (raw.length > 3) say(ctx, path, "a tile holds at most 3 facts");
	return facts;
}

/** tiles: cover cards (up to 8) that tap to ask or run; with value/badge/pick/facts they draw as option cards. */
function readTiles(raw: Record<string, unknown>, path: string, ctx: Ctx): TilesBlock | null {
	const list = Array.isArray(raw.items) ? raw.items : Array.isArray(raw.tiles) ? raw.tiles : [];
	const items: TileItem[] = [];
	let picked = false;
	for (const [i, item] of list.entries()) {
		if (!isObj(item)) continue;
		const here = `${path}.items.${i}`;
		const title = firstStr(item, ["title", "label", "name", "caption", "text"], 48);
		if (title === "") {
			say(ctx, here, "tile has no title");
			continue;
		}
		const ask = firstStr(item, ["ask"], 400);
		const run = firstStr(item, ["run"], 600);
		if (actsBeforeModel(ask) || actsBeforeModel(run)) {
			say(ctx, here, NO_SEND);
			continue;
		}
		let image = "";
		const imageRaw = item.image;
		if (imageRaw !== undefined && imageRaw !== null && imageRaw !== "") {
			if (isHttps(imageRaw)) image = imageRaw.trim();
			else say(ctx, `${here}.image`, "image must be an https url");
		}
		let value = "";
		if (item.value !== undefined && item.value !== null && item.value !== "") {
			value = isNum(item.value) ? formatNumber(item.value) : str(item.value, 14);
			if (
				value.length >= 14 &&
				((typeof item.value === "string" && item.value.trim().length > 14) || isNum(item.value))
			) {
				say(ctx, `${here}.value`, "value is a short figure (14 characters or fewer)");
			}
		}
		const icon = iconOf(item);
		const facts = readTileFacts(item.facts, `${here}.facts`, ctx);
		const pick = item.pick === true && !picked;
		if (pick) picked = true;
		items.push({
			title,
			subtitle: firstStr(item, ["subtitle"], 120),
			image,
			...(icon === undefined ? {} : { icon }),
			ask,
			run,
			value,
			value_label: firstStr(item, ["value_label", "valueLabel"], 32),
			badge: firstStr(item, ["badge"], 18),
			pick,
			...(facts.length > 0 ? { facts } : {}),
			...itemInfo(item, here, ctx),
		});
		if (items.length === 8) break;
	}
	if (items.length === 0) return say(ctx, path, "tiles has no item with a title");
	return { type: "tiles", items };
}

/** One action (run and/or an https url), or null when neither is given. */
function readCardAction(raw: unknown, path: string, ctx: Ctx): CardAction | null {
	if (!isObj(raw)) return null;
	const label = firstStr(raw, ["label", "text"], 40);
	const run = firstStr(raw, ["run"], 600);
	let url = "";
	if (raw.url !== undefined && raw.url !== null && raw.url !== "") {
		if (isHttps(raw.url)) url = raw.url.trim();
		else say(ctx, `${path}.url`, "url must be an https url");
	}
	if (label === "") return null;
	if (run !== "" && actsBeforeModel(run)) {
		say(ctx, path, NO_SEND);
		return null;
	}
	return { label, run, url };
}

/** One card: its words, status, ring, metrics, needs, tags and actions. */
function readCardItem(raw: Record<string, unknown>, path: string, ctx: Ctx): CardItem | null {
	const title = firstStr(raw, ["title", "name"], 48);
	if (title === "") return say(ctx, path, "card has no title");
	let status = "";
	if (raw.status !== undefined && raw.status !== null && raw.status !== "") {
		const word = typeof raw.status === "string" ? raw.status.trim().toLowerCase() : "";
		if (CARD_STATUSES.includes(word)) status = word;
		else say(ctx, `${path}.status`, "status is active, parked, done or archived");
	}
	let ring: CardRing | null = null;
	if (isObj(raw.ring)) {
		const stages = Array.isArray(raw.ring.stages)
			? raw.ring.stages
					.filter((st): st is string => typeof st === "string")
					.map((st) => st.trim().slice(0, 24))
					.filter((st) => st !== "")
					.slice(0, 8)
			: [];
		const atRaw = raw.ring.at;
		const at = isNum(atRaw) ? Math.max(0, Math.min(stages.length, Math.trunc(atRaw))) : 0;
		ring = {
			stages,
			at,
			label: firstStr(raw.ring, ["label"], 40),
			tone: cardTone(raw.ring.tone),
			size: raw.ring.size === "sm" ? "sm" : "md",
		};
	}
	const metrics: CardMetric[] = [];
	if (Array.isArray(raw.metrics)) {
		for (const metric of raw.metrics) {
			if (!isObj(metric)) continue;
			const label = firstStr(metric, ["label"], 24);
			const value = isNum(metric.value) ? formatNumber(metric.value) : firstStr(metric, ["value"], 20);
			if (label === "" || value === "") continue;
			let trend: (number | null)[] | null = null;
			if (Array.isArray(metric.trend) && metric.trend.length >= 2 && metric.trend.length <= 60) {
				trend = metric.trend.map((v) => (isNum(v) ? v : null));
			}
			metrics.push({ label, value, tone: cardTone(metric.tone), trend });
			if (metrics.length === 3) break;
		}
	}
	let needs: CardNeeds | null = null;
	if (typeof raw.needs === "string" && raw.needs.trim() !== "")
		needs = { text: raw.needs.trim().slice(0, 120), tone: "" };
	else if (isObj(raw.needs)) {
		const text = firstStr(raw.needs, ["text"], 120);
		if (text !== "") needs = { text, tone: cardTone(raw.needs.tone) };
	}
	const tags: string[] = [];
	if (Array.isArray(raw.tags)) {
		for (const tag of raw.tags) {
			if (typeof tag !== "string") continue;
			const clean = tag.trim().slice(0, 24);
			if (clean !== "") tags.push(clean);
			if (tags.length === 3) break;
		}
	}
	return {
		title,
		id: str(raw.id, 40),
		status,
		span: raw.span === 2 ? 2 : 1,
		ring,
		metrics,
		needs,
		tags,
		action: readCardAction(raw.action, `${path}.action`, ctx),
		secondary: readCardAction(raw.secondary, `${path}.secondary`, ctx),
		owner: firstStr(raw, ["owner"], 40),
		milestone: firstStr(raw, ["milestone"], 40),
		trend: firstStr(raw, ["trend"], 20),
		budget: firstStr(raw, ["budget"], 20),
		arr: firstStr(raw, ["arr"], 20),
		freshness: firstStr(raw, ["freshness"], 40),
		stale: raw.stale === true,
		...itemInfo(raw, path, ctx),
	};
}

/** cards: a wall of project cards (up to 14), flat or grouped into labelled shelves. */
function readCards(raw: Record<string, unknown>, path: string, ctx: Ctx): CardsBlock | null {
	const columns = raw.columns === 1 ? 1 : raw.columns === 3 ? 3 : 2;
	const shelves: CardShelf[] = [];
	let count = 0;
	const readList = (list: unknown, shelfPath: string, label: string): void => {
		if (!Array.isArray(list)) return;
		const items: CardItem[] = [];
		for (const [i, item] of list.entries()) {
			if (!isObj(item)) continue;
			const card = readCardItem(item, `${shelfPath}.${i}`, ctx);
			if (card !== null) items.push(card);
			count += 1;
			if (count === 14) break;
		}
		if (items.length > 0) shelves.push({ label, items });
	};
	readList(raw.items, `${path}.items`, "");
	if (Array.isArray(raw.shelves)) {
		for (const [i, shelf] of raw.shelves.entries()) {
			if (!isObj(shelf)) continue;
			readList(shelf.items, `${path}.shelves.${i}.items`, firstStr(shelf, ["label"], 40));
			if (count === 14) break;
		}
	}
	if (shelves.length === 0) return say(ctx, path, "cards needs items or shelves of cards");
	return { type: "cards", columns, shelves };
}

// ---------------------------------------------------------------------------------------------------------------------
// Flow and layers

const FLOW_SLUG = /^[a-z][a-z0-9_-]{0,23}$/;
const LAYER_TONES: readonly string[] = ["blue", "amber", "green", "violet", "accent", "grey"];

/** The chips a flow node holds: up to 10, text or a number cut to 16 characters; tone accent picks one out. */
function readFlowChips(raw: unknown, _path: string, _ctx: Ctx): FlowChip[] {
	if (!Array.isArray(raw)) return [];
	const chips: FlowChip[] = [];
	for (const item of raw) {
		if (isNum(item)) chips.push({ text: formatNumber(item), accent: false });
		else if (typeof item === "string") {
			const text = item.trim().slice(0, 16);
			if (text !== "") chips.push({ text, accent: false });
		} else if (isObj(item)) {
			const text = firstStr(item, ["text", "label"], 16);
			if (text !== "") chips.push({ text, accent: item.tone === "accent" || item.accent === true });
		}
		if (chips.length === 10) break;
	}
	return chips;
}

/** flow: boxes joined by arrows in node order, with chips they hold, optional notes and grouped runs. */
function readFlow(raw: Record<string, unknown>, path: string, ctx: Ctx): FlowBlock | null {
	const list = Array.isArray(raw.nodes) ? raw.nodes : Array.isArray(raw.stages) ? raw.stages : [];
	const nodes: FlowNode[] = [];
	const seen = new Set<string>();
	for (const [i, item] of list.entries()) {
		if (!isObj(item)) continue;
		const label = firstStr(item, ["label", "title", "name"], 40);
		if (label === "") {
			say(ctx, `${path}.nodes.${i}`, "node needs a label");
			continue;
		}
		let id = typeof item.id === "string" && FLOW_SLUG.test(item.id) ? item.id : "";
		if (id !== "" && seen.has(id)) id = "";
		if (id !== "") seen.add(id);
		const icon = iconOf(item);
		nodes.push({
			id,
			label,
			...(icon === undefined ? {} : { icon }),
			note: firstStr(item, ["note", "text", "description"], 280),
			holds: readFlowChips(item.holds, `${path}.nodes.${i}.holds`, ctx),
		});
	}
	if (nodes.length < 2) return say(ctx, path, "flow needs at least 2 nodes");
	const kept = nodes.slice(0, 10);
	const groups: FlowGroup[] = [];
	if (Array.isArray(raw.groups)) {
		const taken = new Set<number>();
		for (const [j, group] of raw.groups.entries()) {
			if (!isObj(group)) continue;
			const here = `${path}.groups.${j}`;
			const label = str(group.label, 40);
			const ids: string[] = Array.isArray(group.nodes)
				? group.nodes.filter((v): v is string => typeof v === "string")
				: [];
			const canonical = !Array.isArray(group.nodes) && isNum(group.from) && isNum(group.to);
			const startAt = canonical ? Math.trunc(group.from as number) : 0;
			const endAt = canonical ? Math.trunc(group.to as number) : 0;
			const spots = canonical
				? Array.from({ length: Math.max(0, endAt - startAt + 1) }, (_, k) => startAt + k)
				: ids.map((id) => kept.findIndex((node) => node.id !== "" && node.id === id));
			const from = spots[0] ?? -1;
			const isRun = spots.length > 0 && spots.every((p, k) => p >= 0 && p < kept.length && p === from + k);
			if (label === "" || !isRun) {
				say(ctx, here, "group needs a label and a run of node ids next to each other");
				continue;
			}
			if (spots.some((p) => taken.has(p))) {
				say(ctx, here, "groups cannot share nodes");
				continue;
			}
			for (const p of spots) taken.add(p);
			let count: number | null = null;
			if (group.count !== undefined && group.count !== null) {
				if (isNum(group.count) && Number.isInteger(group.count) && group.count >= 2 && group.count <= 100)
					count = group.count;
				else {
					say(ctx, `${here}.count`, "count is a whole number from 2 to 100");
					continue;
				}
			}
			groups.push({ label, from, to: spots[spots.length - 1] ?? from, count });
			if (groups.length === 3) break;
		}
	}
	return {
		type: "flow",
		id: typeof raw.id === "string" && FLOW_SLUG.test(raw.id) ? raw.id : "",
		title: firstStr(raw, ["title"], 80),
		direction: raw.direction === "down" ? "down" : "right",
		nodes: kept,
		groups,
	};
}

/** layers: a stack of slabs, bottom first: a label (up to 24), a tone and the note the drawing pulls out. */
function readLayers(raw: Record<string, unknown>, path: string, ctx: Ctx): LayersBlock | null {
	const list = Array.isArray(raw.layers) ? raw.layers : Array.isArray(raw.levels) ? raw.levels : [];
	const layers: Layer[] = [];
	for (const [i, item] of list.entries()) {
		if (!isObj(item)) continue;
		const label = firstStr(item, ["label", "title", "name"], 24);
		if (label === "") {
			say(ctx, `${path}.layers.${i}`, "layer needs a label");
			continue;
		}
		const tone = typeof item.tone === "string" && LAYER_TONES.includes(item.tone) ? (item.tone as LayerTone) : "blue";
		layers.push({ label, tone, note: firstStr(item, ["note", "text", "description"], 280) });
		if (layers.length === 12) break;
	}
	if (layers.length < 2) return say(ctx, path, "layers needs at least 2 slabs");
	return { type: "layers", title: firstStr(raw, ["title"], 80), caption: str(raw.caption, 200), layers };
}

// ---------------------------------------------------------------------------------------------------------------------
// Streak and heatmap

/** streak: a big count and up to seven days, each ticked or not (today marked). */
function readStreak(raw: Record<string, unknown>, path: string, ctx: Ctx): StreakBlock | null {
	if (!isNum(raw.count)) return say(ctx, path, "streak needs a numeric count");
	const days: StreakDay[] = [];
	if (Array.isArray(raw.days)) {
		for (const [i, item] of raw.days.entries()) {
			if (!isObj(item)) continue;
			const label = str(item.label, 4);
			if (label === "") {
				say(ctx, `${path}.days.${i}`, "day has no label");
				continue;
			}
			days.push({
				label,
				date: str(item.date, 3),
				done: item.done === true,
				today: item.today === true,
			});
			if (days.length === 7) break;
		}
	}
	return {
		type: "streak",
		count: raw.count,
		label: firstStr(raw, ["label"], 30),
		unit: str(raw.unit, 12),
		days,
	};
}

/** The labels of one side of a heatmap as short text: ["Q1", 2026, "", null] -> ["Q1", "2026"]. */
function heatLabels(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	const out: string[] = [];
	for (const item of value) {
		const text = isNum(item) ? String(item) : typeof item === "string" ? item.trim().slice(0, 24) : "";
		if (text !== "") out.push(text);
	}
	return out;
}

/** heatmap: row labels, column labels and a number per cell (up to 12 a side); diverging with negatives unless asked. */
function readHeatmap(raw: Record<string, unknown>, path: string, ctx: Ctx): HeatmapBlock | null {
	const cols = heatLabels(raw.cols).slice(0, 12);
	const rowLabels = heatLabels(raw.rows);
	const rawValues = Array.isArray(raw.values) ? raw.values : [];
	if (cols.length === 0 || rowLabels.length === 0 || rawValues.length === 0) {
		return say(ctx, path, "heatmap needs rows, cols and values");
	}
	const rows: string[] = [];
	const values: (number | null)[][] = [];
	for (const [i, label] of rowLabels.entries()) {
		const cells = rawValues[i];
		if (!Array.isArray(cells)) {
			say(ctx, `${path}.values.${i}`, `no values for row ${label}`);
			continue;
		}
		if (cells.length < cols.length) {
			say(ctx, `${path}.values.${i}`, `row has ${cells.length} values, the heatmap has ${cols.length} columns`);
			continue;
		}
		rows.push(label);
		values.push(cols.map((_, j) => (isNum(cells[j]) ? (cells[j] as number) : null)));
		if (rows.length === 12) break;
	}
	if (rows.length === 0) return say(ctx, path, "heatmap has no usable row");
	const asked = typeof raw.scale === "string" ? raw.scale.trim().toLowerCase() : "";
	if (asked !== "" && asked !== "diverging" && asked !== "sequential") {
		return say(ctx, `${path}.scale`, "scale is diverging or sequential");
	}
	const anyNegative = values.some((row) => row.some((v) => v !== null && v < 0));
	return {
		type: "heatmap",
		title: firstStr(raw, ["title"], 80),
		rows,
		cols,
		values,
		unit: str(raw.unit, 12),
		scale: asked === "diverging" || asked === "sequential" ? asked : anyNegative ? "diverging" : "sequential",
	};
}

// ---------------------------------------------------------------------------------------------------------------------
// Person

/** person: one named person (a speaker, a host, a contact) with a role, a photo and a page; both https. */
function readPerson(raw: Record<string, unknown>, path: string, ctx: Ctx): PersonBlock | null {
	const name = firstStr(raw, ["name"], 120);
	if (name === "") return say(ctx, path, "person needs a name");
	const imageRaw = raw.image ?? raw.photo;
	let image = "";
	if (imageRaw !== undefined && imageRaw !== null && imageRaw !== "") {
		if (isHttps(imageRaw)) image = imageRaw.trim();
		else say(ctx, `${path}.image`, "image must be an https url");
	}
	let url = "";
	if (raw.url !== undefined && raw.url !== null && raw.url !== "") {
		if (isHttps(raw.url)) url = (raw.url as string).trim();
		else say(ctx, `${path}.url`, "url must be an https url");
	}
	return {
		type: "person",
		name,
		role: firstStr(raw, ["role", "subtitle"], 160),
		image,
		url,
	};
}

// ---------------------------------------------------------------------------------------------------------------------
// Calendar

const DAY_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** A real calendar date (YYYY-MM-DD) or date and time (YYYY-MM-DDTHH:MM), or "" when it isn't one. */
function isWhenText(value: string): boolean {
	const m = DAY_ONLY.exec(value) ?? DAY_TIME.exec(value);
	if (m === null) return false;
	const year = Number(m[1]);
	const month = Number(m[2]);
	const day = Number(m[3]);
	const hour = m[4] === undefined ? 0 : Number(m[4]);
	const minute = m[5] === undefined ? 0 : Number(m[5]);
	const at = new Date(Date.UTC(year, month - 1, day, hour, minute));
	return (
		at.getUTCFullYear() === year &&
		at.getUTCMonth() === month - 1 &&
		at.getUTCDate() === day &&
		hour < 24 &&
		minute < 60
	);
}

/** A YYYY-MM-DD day, or "" when the text isn't one. */
function dayOf(value: unknown): string {
	if (typeof value !== "string") return "";
	const text = value.trim().slice(0, 10);
	return DAY_ONLY.test(text) && isWhenText(text) ? text : "";
}

/** A start or end as HH:MM from "9:30", "09:30" or an ISO time "2026-11-14T07:30:00", or "" when there is none. */
function hhmm(value: unknown): string {
	if (typeof value !== "string") return "";
	const m = /(?:T|^)(\d{1,2}):(\d{2})/.exec(value.trim().slice(0, 40));
	if (m === null) return "";
	const hour = Number(m[1]);
	const minute = Number(m[2]);
	if (hour > 23 || minute > 59) return "";
	return `${(m[1] ?? "").padStart(2, "0")}:${m[2] ?? ""}`;
}

/** Whether an end comes before its start (dates compared when one has a time and the other doesn't). */
function endsBefore(start: string, end: string): boolean {
	if (start.length !== end.length) return end.slice(0, 10) < start.slice(0, 10);
	return end < start;
}

/** calendar: a day at a glance: the date, its events (timed, each with its details) and the week's busy days. */
function readCalendar(raw: Record<string, unknown>, path: string, ctx: Ctx): CalendarBlock | null {
	const date = dayOf(raw.date ?? raw.day);
	if (date === "") return say(ctx, path, "calendar needs date as YYYY-MM-DD");
	const list = Array.isArray(raw.events) ? raw.events : Array.isArray(raw.items) ? raw.items : [];
	const events: CalendarEvent[] = [];
	for (const [i, item] of list.entries()) {
		if (!isObj(item)) continue;
		const title = firstStr(item, ["title", "name"], 80);
		const start = hhmm(item.start ?? item.time);
		if (title === "" || start === "") {
			say(ctx, `${path}.events.${i}`, "event needs a title and a start");
			continue;
		}
		events.push({
			title,
			start,
			end: hhmm(item.end),
			place: firstStr(item, ["place", "location"], 60),
			...itemInfo(item, `${path}.events.${i}`, ctx),
		});
	}
	events.sort((a, b) => a.start.localeCompare(b.start));
	const week: CalendarDay[] = [];
	if (Array.isArray(raw.week)) {
		for (const item of raw.week.slice(0, 7)) {
			if (!isObj(item)) continue;
			const day = dayOf(item.date);
			if (day === "") continue;
			week.push({ date: day, count: isNum(item.count) && item.count > 0 ? Math.floor(item.count) : 0 });
		}
	}
	return {
		type: "calendar",
		date,
		title: firstStr(raw, ["title"], 60),
		events: events.slice(0, 12),
		week,
		ask: firstStr(raw, ["ask"], 120),
	};
}

/** calendar_add: a button that puts one event in the reader's calendar (an .ics download); real date or date-time. */
function readCalendarAdd(raw: Record<string, unknown>, path: string, ctx: Ctx): CalendarAddBlock | null {
	const title = firstStr(raw, ["title", "name", "summary"], 160);
	if (title === "") return say(ctx, path, "calendar_add needs a title");
	const start = firstStr(raw, ["start", "starts", "date"], 40);
	if (!isWhenText(start)) {
		return say(ctx, path, "calendar_add start must be YYYY-MM-DD or YYYY-MM-DDTHH:MM, a real date");
	}
	let end = firstStr(raw, ["end", "ends"], 40);
	if (end !== "" && (!isWhenText(end) || endsBefore(start, end))) {
		say(ctx, `${path}.end`, "end must be YYYY-MM-DD or YYYY-MM-DDTHH:MM after the start");
		end = "";
	}
	return {
		type: "calendar_add",
		title,
		start,
		end,
		place: firstStr(raw, ["place", "location"], 160),
		note: firstStr(raw, ["note", "description"], 600),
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
		const icon = iconOf(item);
		items.push({
			title,
			subtitle: firstStr(item, ["subtitle", "sub"], 160),
			value: readListValue(item),
			bar: isNum(item.bar) && item.bar >= 0 ? item.bar : null,
			run,
			...(icon === undefined ? {} : { icon }),
			...itemInfo(item, here, ctx),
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
			const icon = iconOf(item);
			items.push({
				time: firstStr(item, ["time"], 24),
				title,
				place: firstStr(item, ["place"], 80),
				note: firstStr(item, ["note"], 300),
				...(icon === undefined ? {} : { icon }),
				...itemInfo(item, `${path}.stops.${stops}`, ctx),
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
			...itemInfo(item, here, ctx),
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
	if (ctx.inInfo === true && !INFO_TYPES.has(type)) {
		return say(ctx, path, `${type} cannot sit in info. Info holds: ${[...INFO_TYPES].join(", ")}`);
	}
	const block = readBlockBody(raw, type, path, ctx);
	return block === null ? null : withExtras(block, raw, path, ctx);
}

/** The block's own reading by its type (readBlock adds the placement words and the details after). */
function readBlockBody(raw: Record<string, unknown>, type: string, path: string, ctx: Ctx): Block | null {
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
		case "calendar":
			return readCalendar(raw, path, ctx);
		case "calendar_add":
			return readCalendarAdd(raw, path, ctx);
		case "person":
			return readPerson(raw, path, ctx);
		case "streak":
			return readStreak(raw, path, ctx);
		case "heatmap":
			return readHeatmap(raw, path, ctx);
		case "flow":
			return readFlow(raw, path, ctx);
		case "layers":
			return readLayers(raw, path, ctx);
		case "tiles":
			return readTiles(raw, path, ctx);
		case "cards":
			return readCards(raw, path, ctx);
		case "tasks":
			return readTasks(raw, path, ctx);
		case "result":
			return readResult(raw, path, ctx);
		case "upnext":
			return readUpNext(raw, path, ctx);
		case "weather":
			return readWeather(raw, path, ctx);
		case "simulate":
			return readSimulate(raw, path, ctx);
		case "widget":
			return readWidget(raw, path, ctx);
		case "story":
			return readStory(raw, path, ctx);
		case "notes":
			return readNotes(raw, path, ctx);
		case "motion":
			return readMotion(raw, path, ctx);
		case "drawing":
			return readDrawing(raw, path, ctx);
		case "video":
			return readVideo(raw, path, ctx);
		case "include":
			return readInclude(raw, path, ctx);
		case "briefing":
			return readBriefing(raw, path, ctx);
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

/** A block with the envelope fields added: align, text_align (any block) and its own details (info, info_title). */
function withExtras(block: Block, raw: Record<string, unknown>, path: string, ctx: Ctx): Block {
	let out: Block = block;
	for (const key of ["align", "text_align"] as const) {
		const value = raw[key];
		if (value === undefined || value === null || value === "") continue;
		const word = alignWord(value);
		if (word === undefined) {
			say(ctx, `${path}.${key}`, `${key} is left, center or right`);
			continue;
		}
		out = { ...out, [key]: word } as Block;
	}
	if (raw.info !== undefined && raw.info !== null) {
		if (ctx.inInfo === true) say(ctx, `${path}.info`, "info inside info is not allowed");
		else if (NO_OWN_INFO.has(block.type)) say(ctx, `${path}.info`, `${block.type} takes no info of its own`);
		else out = { ...out, ...readItemInfo(raw, path, ctx) } as Block;
	} else if (raw.info_title !== undefined && raw.info_title !== null && raw.info_title !== "") {
		say(ctx, `${path}.info_title`, "info_title needs info");
	}
	return out;
}

/** A board's blocks as read from the model's JSON: the canonical blocks, or the problems to send back. */
export function readBoard(
	raw: unknown,
	options: { readonly allowAdvancedCharts?: boolean } = {},
): { blocks: Block[]; problems: string[] } {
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
	const ctx: Ctx = { problems: [], depth: 0, top: true, allowAdvancedCharts: options.allowAdvancedCharts !== false };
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
			"person",
			"video",
			"include",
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
		kinds: [
			"chart",
			"kpis",
			"stat",
			"table",
			"list",
			"bar",
			"progress",
			"calculator",
			"calendar",
			"streak",
			"heatmap",
			"tiles",
			"cards",
			"tasks",
			"upnext",
			"weather",
			"simulate",
			"widget",
			"notes",
			"motion",
			"briefing",
		],
	},
	{
		id: "explain",
		kinds: [
			"callout",
			"timeline",
			"steps",
			"flip",
			"quote",
			"source",
			"flow",
			"layers",
			"result",
			"story",
			"drawing",
		],
	},
	{
		id: "interactive",
		kinds: ["checklist", "form", "actions", "suggestions", "button", "calendar_add"],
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

/** The switches beside block kinds and tools: drawing boards at all, the ideas chip, and the advanced chart kinds. */
export const SURFACE_SWITCHES = ["show", "ideas", "advancedCharts"] as const;
export type SurfaceSwitch = (typeof SURFACE_SWITCHES)[number];

/** The agent tools besides `show`, each a switch of its own under the block kinds. */
export const TOOL_SWITCHES = [
	"find_photos",
	"check_render_capability",
	"block_guide",
	"market_history",
	"videos",
	"recipes",
	"save_recipe",
	"boards",
	"board_page",
	"prompt_ideas",
	"assistant",
	"standin_photos",
	"dashboard",
] as const;
/** One of the agent tools a switch covers. */
export type GenuiTool = (typeof TOOL_SWITCHES)[number];

/** The agent tools' groups: lookups and guides on one hand, boards and records on the other. */
export const TOOL_GROUPS: readonly { readonly id: "lookup" | "work"; readonly tools: readonly GenuiTool[] }[] = [
	{
		id: "lookup",
		tools: [
			"find_photos",
			"check_render_capability",
			"block_guide",
			"market_history",
			"videos",
			"recipes",
			"prompt_ideas",
		],
	},
	{ id: "work", tools: ["boards", "board_page", "save_recipe", "assistant", "standin_photos", "dashboard"] },
];
export type ToolGroupId = (typeof TOOL_GROUPS)[number]["id"];
export const TOOL_GROUP_IDS: readonly ToolGroupId[] = TOOL_GROUPS.map((group) => group.id);

/** The switches of one group: a block group's kinds, or a tool group's tools (none for an unknown id). */
export function groupSwitches(group: string): readonly string[] {
	const blocks = BLOCK_GROUPS.find((one) => one.id === group);
	if (blocks !== undefined) return blocks.kinds;
	return TOOL_GROUPS.find((one) => one.id === group)?.tools ?? [];
}
