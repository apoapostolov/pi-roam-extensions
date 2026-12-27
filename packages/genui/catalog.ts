// What the model reads about the blocks: the catalog in `show`'s namespace instructions, and one block's spec
// beside a refusal. Data only.

export const ABOUT =
	"A board is a list of blocks drawn in order as a card under the reply (at most 40 blocks, containers nested at most 6 deep). Blocks that collect a response (checklist, form) are answered with the card's Send; buttons, actions, suggestions, list rows with a run and follow_ups send their message at once. That message arrives in this conversation as the person's next message. Use only numbers, links and facts you have; keep each board small and readable.";

export type CatalogEntry = {
	readonly kind: string;
	readonly about: string;
	readonly fields: string;
	readonly example: Record<string, unknown>;
};

export const CATALOG: readonly CatalogEntry[] = [
	{
		kind: "chart",
		about: "A trend, a comparison or parts of a whole, drawn as a chart.",
		fields:
			"kind: line | bar | hbar | area | pie | donut | stacked. x: the labels. series: [{ name, data: numbers, null = gap }] (pie/donut/hbar: one series). title, unit, height (140-480), highlight (index of x). center: { label, value } for pie/donut.",
		example: {
			type: "chart",
			kind: "bar",
			title: "Revenue vs profit",
			x: ["Q1", "Q2", "Q3"],
			unit: "$M",
			series: [
				{ name: "Revenue", data: [12, 15, 18] },
				{ name: "Profit", data: [2, 3.5, 4] },
			],
		},
	},
	{
		kind: "kpis",
		about: "2-4 headline numbers in a row, each with an optional change chip and sparkline.",
		fields:
			'items (1-4): [{ label, value: number or short text or null, unit, previous (last period\'s number: the change is computed), change, change_unit: "%" | "pt", invert_tone: true when a rise is bad, trend: 2-60 numbers with null gaps }].',
		example: {
			type: "kpis",
			items: [
				{ label: "Active users", value: 12400, unit: "", previous: 11000 },
				{ label: "Churn", value: 2.1, unit: "%", previous: 2.9, invert_tone: true },
			],
		},
	},
	{
		kind: "stat",
		about: "One big number with an optional change chip and sparkline.",
		fields: "Same fields as a kpis item, on the block itself.",
		example: { type: "stat", label: "MRR", value: 48200, unit: "$", previous: 44100 },
	},
	{
		kind: "table",
		about: "Options or rows compared on the same attributes.",
		fields:
			"columns (1-8): labels or { label, align: left | right }. rows (1-30): one list of cells per row, one cell per column. A cell is text, a number, or { text, tone: good | warn | bad }. title optional.",
		example: {
			type: "table",
			columns: ["Plan", "Price", "Seats"],
			rows: [
				["Free", "$0", "1"],
				["Team", "$12", "10"],
				["Business", { text: "$49", tone: "good" }, "50"],
			],
		},
	},
	{
		kind: "list",
		about: "Rows with a title, a subtitle and a value on the right; ranked rows are numbered. A row with a run is a button.",
		fields:
			"title, ranked: true, items (1-12): a string or { title, subtitle, value, bar (0-100+ number), run (a message sent when tapped) }.",
		example: {
			type: "list",
			title: "Top cities",
			ranked: true,
			items: [
				{ title: "Tokyo", subtitle: "Japan", value: "37M" },
				{ title: "Delhi", subtitle: "India", value: "31M" },
			],
		},
	},
	{
		kind: "timeline",
		about: "A plan or itinerary: groups of timed stops.",
		fields:
			"title, groups (up to 14): [{ label, items (up to 12): [{ time, title (required), place, note }] }]. A flat items list works as one group.",
		example: {
			type: "timeline",
			title: "Day 1 in Kyoto",
			groups: [
				{
					label: "Morning",
					items: [
						{ time: "08:00", title: "Fushimi Inari", place: "Fushimi", note: "Arrive early" },
						{ time: "12:30", title: "Lunch at Nishiki", place: "Downtown" },
					],
				},
			],
		},
	},
	{
		kind: "progress",
		about: "A track toward a goal: a bar or a ring with the percentage.",
		fields:
			"title, value: number | null, goal: number above 0 | null, unit, shape: line | circle | dashboard, tone: good | warn | bad, show_percent (default true).",
		example: { type: "progress", title: "Raised", value: 62000, goal: 100000, unit: "$" },
	},
	{
		kind: "callout",
		about: "A tinted box: a tip, a warning or the one-line takeaway.",
		fields: "tone: info | tip | warn, title, text (required).",
		example: { type: "callout", tone: "tip", title: "Heads up", text: "Prices rise on weekends." },
	},
	{
		kind: "steps",
		about: "A walkthrough shown one step at a time with Back and Next.",
		fields: "title, items (2-12): [{ title (at most 80), text (at most 600) }].",
		example: {
			type: "steps",
			title: "How it works",
			items: [
				{ title: "Pick a plan", text: "Start with the free tier." },
				{ title: "Invite the team", text: "Up to ten people." },
			],
		},
	},
	{
		kind: "flip",
		about: "Flash cards: a question on the front, the answer on the back; tap to turn over.",
		fields: "title, cards (1-12): [{ front (at most 120), back (at most 240) }].",
		example: { type: "flip", title: "Vocabulary", cards: [{ front: "Hola", back: "Hello" }] },
	},
	{
		kind: "quote",
		about: "A short line someone else wrote, with where it came from.",
		fields: "text (at most 300), source (required, at most 60), author, rating (0-5), url (https).",
		example: { type: "quote", text: "Lovely view of the valley.", author: "Asha", source: "Google Maps", rating: 4 },
	},
	{
		kind: "source",
		about: "A small line naming where the numbers came from.",
		fields: "text (required), url (https).",
		example: { type: "source", text: "Source: company report, Q3", url: "https://example.org/report" },
	},
	{
		kind: "checklist",
		about: "Items to tick; the person ticks and presses Send to send the ticked items.",
		fields: "title, items (1-40): text or { text, group, id, done }. Give ids when items are referred to again.",
		example: {
			type: "checklist",
			title: "Pack for the trip",
			items: [
				{ id: "passport", text: "Passport" },
				{ id: "adapter", text: "Plug adapter" },
			],
		},
	},
	{
		kind: "form",
		about: "Fields to fill in; the card's Send sends the filled values as one message.",
		fields:
			"title, fields (1-12): { id (a word, required), kind: select | radio | checkbox | slider | text, label, options (select/radio/checkbox: text or { value, label, note }), value, required, min/max/step/unit (slider), placeholder, multiline (text), group (a heading shared with a neighbour) }. submit: the card's Send label.",
		example: {
			type: "form",
			title: "Trip preferences",
			fields: [
				{ id: "where", kind: "radio", label: "Where", options: ["Hills", "Beach"] },
				{ id: "days", kind: "slider", label: "Days", min: 1, max: 14, value: 5 },
				{ id: "notes", kind: "text", label: "Anything else" },
			],
		},
	},
	{
		kind: "calculator",
		about: "Sliders for what-if numbers; the outputs are worked out live by formula as a slider moves. Nothing is sent.",
		fields:
			"title, inputs (1-6): { id (a name formulas use), label, min (default 0), max (default twice the value, or 100), step, value, unit }, outputs (up to 6): { label, formula, unit }. Formulas use the input ids, numbers, + - * / ^, parentheses, comparisons and helpers: min, max, round, abs, if, emi(p, annual_rate, years), sip(monthly, annual_rate, years), pct(part, whole), sip_value(monthly, annual_rate, years), balance, principal_paid, interest_paid.",
		example: {
			type: "calculator",
			title: "Loan",
			inputs: [
				{ id: "p", label: "Loan", max: 100000, value: 40000, unit: "$" },
				{ id: "r", label: "Rate", max: 15, value: 6.5, step: 0.1, unit: "%" },
				{ id: "n", label: "Years", max: 30, value: 10 },
			],
			outputs: [{ label: "Monthly", formula: "emi(p, r, n)", unit: "$" }],
		},
	},
	{
		kind: "actions",
		about: "Up to 3 buttons that send their message at once when pressed.",
		fields:
			"items (1-3): [{ label, run }]. run is what the person sends; it can't start with / @ or ! or carry an @-reference.",
		example: {
			type: "actions",
			items: [
				{ label: "Go ahead", run: "Go ahead with the plan" },
				{ label: "Wait", run: "Wait, I have questions" },
			],
		},
	},
	{
		kind: "suggestions",
		about: "Proposed changes to accept or skip, each with a reason; pressed accept or skip sends its message.",
		fields:
			'items (1-20): [{ text, reason, accept, skip }] (accept and skip default to "Accept: <text>" and "Skip: <text>").',
		example: { type: "suggestions", items: [{ text: "Move the deadline to Friday", reason: "Two plans slipped" }] },
	},
	{
		kind: "row",
		about: "2-3 small blocks side by side (they stack when narrow).",
		fields:
			"children (2-3): small blocks such as stat, kpis, callout, heading, text, badge, button, bar, link, image.",
		example: {
			type: "row",
			children: [
				{ type: "stat", label: "Open", value: 12 },
				{ type: "stat", label: "Closed", value: 48 },
			],
		},
	},
	{
		kind: "grid",
		about: "2-6 small blocks in a two-column grid.",
		fields: "children (2-6): small blocks.",
		example: {
			type: "grid",
			children: [
				{ type: "stat", label: "A", value: 1 },
				{ type: "stat", label: "B", value: 2 },
				{ type: "stat", label: "C", value: 3 },
				{ type: "stat", label: "D", value: 4 },
			],
		},
	},
	{
		kind: "columns",
		about: "2-3 big blocks side by side (they stack when narrow).",
		fields: "children (2-3): any blocks except columns or section.",
		example: {
			type: "columns",
			children: [
				{ type: "chart", kind: "line", x: ["Jan", "Feb"], series: [{ name: "A", data: [1, 2] }] },
				{ type: "table", columns: ["K", "V"], rows: [["a", 1]] },
			],
		},
	},
	{
		kind: "section",
		about: "A titled card of blocks; collapsed: true folds it.",
		fields: "title, collapsed, children (at least 1; not another section).",
		example: { type: "section", title: "Details", children: [{ type: "text", text: "All prices include tax." }] },
	},
	{
		kind: "tabs",
		about: "2-6 labelled tabs, top level only.",
		fields: "tabs (2-6): [{ label (at most 30), badge (count 1-999), children (at least 1; no tabs inside) }].",
		example: {
			type: "tabs",
			tabs: [
				{ label: "Plan", children: [{ type: "text", text: "Day one." }] },
				{ label: "Costs", children: [{ type: "text", text: "About $80 a day." }] },
			],
		},
	},
	{
		kind: "heading",
		about: "A title line between blocks.",
		fields: "text (required).",
		example: { type: "heading", text: "Where to stay" },
	},
	{
		kind: "text",
		about: "A short paragraph; **bold** works.",
		fields: "text (required).",
		example: { type: "text", text: "Book **early** in October." },
	},
	{
		kind: "badge",
		about: "A small pill.",
		fields: "text (required), tone: good | warn.",
		example: { type: "badge", text: "Open now", tone: "good" },
	},
	{
		kind: "divider",
		about: "A thin line.",
		fields: "none.",
		example: { type: "divider" },
	},
	{
		kind: "link",
		about: "A line of linked text.",
		fields: "text, url (https, required).",
		example: { type: "link", text: "Read the report", url: "https://example.org/report" },
	},
	{
		kind: "button",
		about: "One button: sends its run message at once, or opens an https page.",
		fields: "label, run (a message) or url (https).",
		example: { type: "button", label: "Open the docs", url: "https://example.org/docs" },
	},
	{
		kind: "bar",
		about: "One labelled progress bar.",
		fields: "label, value (number or null for no data), max (default 100), unit.",
		example: { type: "bar", label: "Packed", value: 6, max: 9 },
	},
	{
		kind: "image",
		about: "One photo with a caption.",
		fields: "url (https, required), caption.",
		example: { type: "image", url: "https://example.org/photo.jpg", caption: "Kyoto in autumn" },
	},
	{
		kind: "images",
		about: "A strip or grid of real photos, each with a caption and a credit.",
		fields:
			"title, images (1 to 12): [{ url (https, required), caption, source }]. Four or more photos show as a grid; fewer as a strip.",
		example: {
			type: "images",
			title: "Kyoto",
			images: [
				{ url: "https://example.org/inari.jpg", caption: "Fushimi Inari", source: "Wikimedia Commons" },
				{ url: "https://example.org/kinkakuji.jpg", caption: "Kinkaku-ji", source: "Wikimedia Commons" },
			],
		},
	},
];

/** One block's spec as the refusal beside a wrong block gives it: its fields and example. */
export function specOf(kind: string): string | undefined {
	const entry = CATALOG.find((one) => one.kind === kind);
	if (entry === undefined) return undefined;
	return `${entry.kind}: write {"type": "${entry.kind}", ...}. ${entry.about} Fields: ${entry.fields}\nExample: ${JSON.stringify(entry.example)}`;
}

/** Every catalog kind, in catalog order. */
export const CATALOG_KINDS: readonly string[] = CATALOG.map((entry) => entry.kind);

/**
 * The catalog the model reads in the namespace instructions (`api("apo__genui__tools")`): every block, or only the
 * kinds switched on where the session works (the economic guide: a project sees the blocks it may draw).
 */
export function catalogText(kinds: readonly string[] = CATALOG_KINDS): string {
	const lines: string[] = [ABOUT, ""];
	for (const entry of CATALOG) {
		if (!kinds.includes(entry.kind)) continue;
		lines.push(`${entry.kind} (${entry.about}) — ${entry.fields}`);
		lines.push(`  e.g. ${JSON.stringify(entry.example)}`);
	}
	return lines.join("\n");
}
