// What the model reads about the blocks: the catalog in `show`'s namespace instructions, and one block's spec
// beside a refusal. Data only.

import { BLOCK_GROUPS } from "./blocks.ts";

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
			'kind: line | bar | hbar | area | pie | donut | stacked | combo | scatter | waterfall | histogram | range | gauge | bullet | funnel | pareto | radar | control | bubble | box | treemap (heatmap). x: labels (scatter: points instead). series: [{ name, data: numbers, null = gap }] (pie/donut/hbar/funnel/pareto/radar/control/histogram/range/waterfall/treemap/gauge: one; scatter/bubble/bullet: up to two; box: one list of raw numbers per group, up to 8; combo: first series bars, rest lines, a series with its own unit or axis: "right" gets the right scale). scatter series: [{ name, points: [{ x, y, label?, size? }] }], up to 200 points. waterfall: points [{ label, value, total: true }]. range: series [{ low: [], high: [], now: [] }] or points [{ label, low, high, now }]. gauge: series [{ data: [value] }] with min (0), max (100), target, bands. bullet: two series (actual, target) with min, max, bands. treemap: sizes in data with change: [signed move per x] and changeUnit (default %) for a heatmap. title, unit, height (140-480), highlight (index of x), stepped (line/area/combo), sortDesc (bar/hbar/combo/bullet/bubble), tone: "change" (line/area), xLabel/yLabel (40), caveat (120), point_info: { x label: [blocks] } (up to 12 labels) for details on a point. center: { label, value } for pie/donut.',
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
	{
		kind: "calendar",
		about: "A day at a glance: the date, its events (timed, each with details) and a week strip of busy days.",
		fields:
			"date (YYYY-MM-DD, also day). title. events (also items, up to 12): [{ title (also name), start (HH:MM or an ISO time), end?, place? (also location), info?, info_title? }]. week (up to 7): [{ date: YYYY-MM-DD, count }]. ask (a short line under the date).",
		example: {
			type: "calendar",
			date: "2026-11-14",
			title: "Saturday",
			events: [
				{ title: "Run", start: "07:30", end: "08:15", place: "River path" },
				{ title: "Dentist", start: "15:00", place: "Centre" },
			],
			week: [
				{ date: "2026-11-12", count: 2 },
				{ date: "2026-11-14", count: 3 },
			],
			ask: "Ask me about the day",
		},
	},
	{
		kind: "calendar_add",
		about: "One event with an Add to calendar button that downloads it as an .ics file.",
		fields:
			"title (also name, summary; required), start (also starts, date; YYYY-MM-DD or YYYY-MM-DDTHH:MM, required), end? (same forms, after the start), place? (also location), note? (also description).",
		example: {
			type: "calendar_add",
			title: "Keynote",
			start: "2027-03-12T10:00",
			end: "2027-03-12T11:00",
			place: "Hall A",
		},
	},
	{
		kind: "person",
		about: "One named person (a speaker, a host, a contact): a round photo or their initials, the name and a role.",
		fields:
			"name (required, up to 120). role (also subtitle, up to 160). image (also photo; https). url (https, the name links to it).",
		example: {
			type: "person",
			name: "Ada Lovelace",
			role: "Speaker",
			image: "https://example.org/ada.jpg",
			url: "https://example.org/ada",
		},
	},
	{
		kind: "streak",
		about: "A big count and up to seven days, each ticked or not, today marked.",
		fields:
			"count (required, a number). label (up to 30; default Current streak). unit (up to 12; default days). days (up to 7): [{ label (up to 4, required), date (up to 3), done: true, today: true }].",
		example: {
			type: "streak",
			count: 12,
			label: "Days walked",
			unit: "days",
			days: [
				{ label: "Mon", date: "9", done: true },
				{ label: "Tue", date: "10", done: true },
				{ label: "Wed", date: "11", today: true },
			],
		},
	},
	{
		kind: "heatmap",
		about: "A grid of cells shaded by value: a table of numbers as colour.",
		fields:
			"rows (up to 12 labels), cols (up to 12 labels), values (one list per row, one number per col; null = blank). title, unit, scale: diverging (green up, red down; the default when any value is negative) or sequential.",
		example: {
			type: "heatmap",
			title: "Return by quarter",
			rows: ["JPM", "GS"],
			cols: ["Q1", "Q2"],
			values: [
				[4.1, -1.2],
				[7.5, 2.2],
			],
			unit: "%",
		},
	},
	{
		kind: "flow",
		about: "Boxes joined by arrows in node order: a pipeline, a process, a diagram.",
		fields:
			"nodes (also stages; 2-10): [{ id? (lowercase slug), label (required, also title/name, 40), icon?, note? (opens under the box; also text/description, 280), holds? (up to 10 chips: text or { text, tone: 'accent' }, 16 each) }]. direction: right (default) | down. groups (up to 3): [{ label, nodes: [ids next to each other in order], count? (2-100) }]. id?, title?.",
		example: {
			type: "flow",
			title: "How a transformer answers",
			nodes: [
				{ id: "tok", label: "Tokens", holds: ["The", { text: "it", tone: "accent" }] },
				{ id: "attn", label: "Attention", holds: ["12 heads"] },
				{ id: "out", label: "Next word", holds: ["cat"] },
			],
			groups: [{ label: "× 12 layers", nodes: ["attn", "out"] }],
		},
	},
	{
		kind: "layers",
		about: "A stack of slabs, bottom first, stepped through: Next pulls one out and shows its note.",
		fields:
			"layers (also levels; 2-12): [{ label (required, also title/name, 24), tone: blue | amber | green | violet | accent | grey, note? (shown when pulled out; also text/description, 280) }]. title, caption.",
		example: {
			type: "layers",
			title: "The web stack",
			caption: "Next steps up",
			layers: [
				{ label: "Network", tone: "blue", note: "Packets move" },
				{ label: "HTTP", tone: "amber", note: "Requests and responses" },
				{ label: "App", tone: "green", note: "Your code" },
			],
		},
	},
	{
		kind: "tiles",
		about: "Cover cards to explore (a tap asks or sends) or option cards to weigh: a figure, facts, a badge and a pick.",
		fields:
			"items (also tiles; 1-8): [{ title (required, also label/name; 48), subtitle (120), image (https), icon?, ask? (a question a tap asks; not starting with / @ !), run? (a message a tap sends), value? (a short figure, 14), value_label? (32), badge? (18), pick: true on the one recommended, facts? (up to 3: { label, value }), info?, info_title? }].",
		example: {
			type: "tiles",
			items: [
				{
					title: "Kyoto in autumn",
					subtitle: "Temples and maple colour",
					image: "https://example.org/kyoto.jpg",
					ask: "Plan four days in Kyoto in November",
				},
				{ title: "Lisbon", subtitle: "Trams and tiled alleys", run: "Plan a weekend in Lisbon" },
			],
		},
	},
	{
		kind: "cards",
		about: "A wall of project cards: status, ring, metrics with sparklines, needs, tags and actions, flat or in shelves.",
		fields:
			"columns: 1 | 2 | 3 (default 2). items (up to 14 cards) or shelves (up to 14 cards all told): [{ label, items }]. A card: title (required, 48), id, status: active | parked | done | archived, span: 2 (wide), ring: { stages: [names, up to 8], at, label, tone, size: sm | md }, metrics (up to 3): [{ label, value, tone: good | warn | bad | neutral, trend: [2-60 numbers] }], needs: { text, tone } or a string, tags (up to 3, 24 each), action / secondary: { label, run? (not starting with / @ !), url? (https) }, owner, milestone, trend, budget, arr, freshness, stale: true, info?, info_title?.",
		example: {
			type: "cards",
			columns: 2,
			items: [
				{
					title: "Website relaunch",
					status: "active",
					ring: { stages: ["Plan", "Build", "Ship"], at: 1 },
					metrics: [{ label: "Done", value: "62%", tone: "good", trend: [30, 44, 52, 62] }],
					needs: "Brand review",
					action: { label: "Open", url: "https://example.org/relaunch" },
				},
			],
		},
	},
	{
		kind: "tasks",
		about: "Work-order or action-item cards: a status box, a title and a meta line of owner, due date and priority.",
		fields:
			"title. items (1-40): [{ title (required, 140), owner (40), due (40), status: todo | doing | blocked | done, priority: low | med | high, note (200), run? (a message a tap sends; not starting with / @ !), info?, info_title? }].",
		example: {
			type: "tasks",
			title: "Launch checklist",
			items: [
				{
					title: "Brand review",
					owner: "Mia",
					due: "Fri",
					status: "doing",
					priority: "high",
					note: "Waiting on colours",
				},
				{
					title: "Press kit",
					owner: "Sam",
					due: "Mon",
					status: "todo",
					priority: "med",
					run: "Draft the press kit",
				},
			],
		},
	},
	{
		kind: "result",
		about: "A delivered result: a draft, a comparison or an answer, with its sources and the model that made it.",
		fields:
			"title (80). body (required, 2000). sources (up to 6): [{ label (required, 80), url? (https) }]. model (60): the model that made it.",
		example: {
			type: "result",
			title: "Which plan fits",
			body: "Team pays off past six seats: $12 a seat against $49 flat.",
			sources: [{ label: "Pricing page", url: "https://example.org/pricing" }],
			model: "GPT",
		},
	},
	{
		kind: "upnext",
		about: "What is coming: a row of dated cards with a kind (flight, bill, meal…), a time, an amount and a state.",
		fields:
			"title (60). items (also events; 1-12): [{ date (YYYY-MM-DD, required), title (also name; required, 80), kind (travel, medical, delivery, bill, meal, fitness, celebration, show, school, general; everyday words like flight or invoice map to them), time (20), amount, source: mail | calendar, state: overdue | today | soon, stateText (40), ask? (a question a tap asks; 160), info?, info_title? }]. compact: true for smaller wrapping cards.",
		example: {
			type: "upnext",
			title: "This week",
			items: [
				{ date: "2026-11-24", title: "Flight to Austin", kind: "flight", time: "09:40", state: "soon" },
				{
					date: "2026-11-21",
					title: "Electricity bill",
					kind: "bill",
					amount: 84,
					state: "overdue",
					stateText: "2 days late",
				},
			],
		},
	},
	{
		kind: "weather",
		about: "The weather now at a place: the temperature large, the sky, and the day's high and low.",
		fields:
			"temp (required, a number), place (also city; required, 80), condition (also sky; 40), high, low (numbers).",
		example: { type: "weather", temp: 17.4, city: "Pune", sky: "Cloudy", high: 24, low: 14 },
	},
	{
		kind: "simulate",
		about: "A formula played over time: a time variable that runs, sliders and fixed values that feed up to three piles, drawn as dots or a chart.",
		fields:
			"t: { name (required, not a helper's name), to (required, above 0), step? (default 1), speed? (t per second; the run takes to / speed seconds, at most 60), unit? }. inputs (up to 4 sliders like the calculator's: { id, label, min, max, step, value, unit }). values: [{ name: number }] up to 8 fixed values. view: { kind: dots | chart, per? (the amount one dot is), start? (words for the starting amount), piles (up to 3, also series): [{ name, formula (uses the inputs, values and t.name; adds? a label for a cumulative pile) }] }. title, unit, source.",
		example: {
			type: "simulate",
			title: "Savings over years",
			t: { name: "y", to: 30, speed: 3, unit: "years" },
			inputs: [{ id: "p", label: "Start", min: 0, max: 5000, value: 1000, unit: "$" }],
			view: { kind: "dots", piles: [{ name: "Grows", formula: "p * 1.1 ^ y" }] },
			unit: "$",
		},
	},
	{
		kind: "widget",
		about: "A small interactive card: declared state, computed expressions and an authored tree of elements; its controls change the numbers and embedded blocks beside them, and nothing else.",
		fields:
			"version: 1 (required), id (a word, required), title. data: an object of fixed values expressions read as data.x. state (up to 16): [{ name, type: number | string | boolean, label, initial, min?, max?, step? (number), options? (up to 20 strings), maxLength? (string) }]. computed (up to 32): [{ name, expr }]. view (up to 200 elements, nested at most 8 deep): elements { kind, id, ... }: stack | row | surface { gap: xs | sm | md | lg, children }; grid { columns: 1-6, gap, children }; text | badge { text or expr, tone: muted | good | warn | bad | info }; number { expr, label, unit, tone }; divider; image { url (https), alt }; link { text, url (https) }; input { control: number | slider | select | checkbox | text, state, label }; button { label, action: { op: set, state, value: expr } | { op: reset } | { op: fill, message, fields } }; when { test: expr, then: [elements], else: [elements] }; repeat { items: expr (an array), key (a word for the item), template: [elements], empty: [elements] }; block { spec (a stat, bar, chart, table or source block), bindings: [{ path (like /value), expr }] }. An expr is a literal, { get: 'state.x' | 'computed.y' | 'data.a.b' | 'item.f' } or { op: add | sub | mul | div | eq | lt | lte | and | or | not | if, args: [exprs] }.",
		example: {
			type: "widget",
			version: 1,
			id: "tipcalc",
			title: "Tip calculator",
			state: [
				{ name: "bill", type: "number", label: "Bill", initial: 40, min: 0, max: 200, step: 5 },
				{ name: "tip", type: "string", label: "Tip", initial: "18", options: ["10", "18", "25"] },
			],
			computed: [
				{
					name: "total",
					expr: {
						op: "mul",
						args: [
							{
								op: "add",
								args: [
									{ get: "state.bill" },
									{
										op: "mul",
										args: [{ get: "state.bill" }, { op: "div", args: [{ get: "state.tip" }, 100] }],
									},
								],
							},
							{ op: "add", args: [1, 0] },
						],
					},
				},
			],
			view: [
				{
					kind: "stack",
					id: "root",
					children: [
						{ kind: "input", id: "billIn", control: "slider", state: "bill", label: "Bill" },
						{ kind: "input", id: "tipIn", control: "select", state: "tip", label: "Tip %" },
						{ kind: "number", id: "out", expr: { get: "computed.total" }, label: "Total", unit: "$" },
						{ kind: "button", id: "reset", label: "Reset", action: { op: "reset" } },
					],
				},
			],
		},
	},
	{
		kind: "story",
		about: "A presentation: 2-12 slides shown in the reply, or full screen with Present (arrow keys, clicker, Play); one theme for the deck.",
		fields:
			"title (80). theme: plain | ink | paper | signal. slides (2-12): [{ title (required, 70), text (180), by (60; the line on the cover), cover: true, points (up to 6): [text or { head, detail }] shown one at a time in Present, children (up to 2 blocks), button: { label, run } (a press sends run; not starting with / @ !) }]. A slide shows its points and/or its blocks; words only when neither.",
		example: {
			type: "story",
			title: "Quarterly review",
			theme: "ink",
			slides: [
				{ title: "Quarterly review", by: "Team", cover: true },
				{
					title: "Revenue",
					points: [{ head: "Up 18%", detail: "New plans" }, "Churn down"],
					children: [{ type: "chart", kind: "bar", x: ["Q1", "Q2"], series: [{ data: [12, 15] }] }],
				},
				{ title: "What next", points: ["Ship v2"], button: { label: "Open the plan", run: "Show me the v2 plan" } },
			],
		},
	},
	{
		kind: "notes",
		about: "A note or short book: 2-8 sections of prose, each with one rule to remember and up to 3 figures; book, newspaper or magazine look (the reader can switch).",
		fields:
			"title (required, 90). intro (700). by (50). look: book | newspaper | magazine. cover: one block (image or drawing). sections (2-8): [{ title (required, 80), text (prose; blank lines split paragraphs, up to 6) or paragraphs: [string], rule (260; the one line to remember), figures (up to 3 blocks) }].",
		example: {
			type: "notes",
			title: "How pumps work",
			by: "A field note",
			look: "book",
			cover: { type: "image", src: "https://example.com/pump.jpg", alt: "A hand pump" },
			sections: [
				{
					title: "Two pumps",
					text: "A pump moves fluid by making pressure.\n\nTwo kinds do most of the work.",
					rule: "Pressure flows from high to low.",
				},
				{
					title: "One trip",
					text: "On the first stroke the valve opens.",
					figures: [{ type: "chart", kind: "line", x: ["1", "2", "3"], series: [{ data: [0, 4, 9] }] }],
				},
			],
		},
	},
	{
		kind: "motion",
		about: "Moving numbers: 2-40 frames of one value per item (race, lines, donut, stack) or of bubbles; played with Play, Pause and a frame slider.",
		fields:
			"kind: race | lines | donut | stack | bubbles (may be left out for a first value that tells). title (80). unit (12). x, y, size: { label, unit, log } for bubbles. items: [names] (lines 1-8, donut/stack 2-8, race/bubbles 2-12). frames (2-40): [{ label, values: [number|null] or [{ x, y, size? }|[x, y, size?]] for bubbles }].",
		example: {
			type: "motion",
			kind: "race",
			title: "Reach over time",
			unit: "M",
			items: ["Alpha", "Beta", "Gamma"],
			frames: [
				{ label: "2020", values: [3, 5, 2] },
				{ label: "2022", values: [9, 7, 6] },
				{ label: "2024", values: [14, 11, 12] },
			],
		},
	},
	{
		kind: "drawing",
		about: "A diagram or picture you draw yourself as one SVG (viewBox required; at most 20000 characters). Scripts, links, styles, event handlers and url() are refused; allowed: svg, g, path, circle, ellipse, rect, line, polyline, polygon, text, tspan, defs, gradients, stop, clipPath, mask, title, desc.",
		fields: 'title (80). caption (240). svg: one well-formed <svg viewBox="0 0 w h">...</svg> (also code or source).',
		example: {
			type: "drawing",
			title: "Day and night",
			caption: "Two halves of a circle",
			svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200"><rect x="0" y="0" width="200" height="200" fill="#1c2a3a"/><rect x="200" y="0" width="200" height="200" fill="#e8d9a0"/><circle cx="80" cy="60" r="18" fill="#f4f1e6"/><circle cx="320" cy="110" r="26" fill="#d99a3a"/></svg>',
		},
	},
	{
		kind: "video",
		about: "One YouTube or Vimeo video, or an https .mp4/.webm file: a poster with Play says so, and the player loads only after a click.",
		fields:
			"url (also src or link): a YouTube link (watch?v=, youtu.be, /shorts/, /embed/, /live/), a Vimeo link (vimeo.com/<id>[/<key>]), or an https .mp4/.m4v/.webm/.mov/.ogv file. title (100). caption (240). name (100), by (60). ratio (0.4-2.6; upright default for YouTube Shorts). start (seconds < 86400; from ?t= too). poster (only https://i.vimeocdn.com/...).",
		example: {
			type: "video",
			url: "https://www.youtube.com/watch?v=aqz-KE-bpKQ",
			title: "Big Buck Bunny",
			caption: "A rabbit and three rodents",
			start: 30,
		},
	},
	{
		kind: "include",
		about: "Another saved board (from the boards tool) placed here by its id; show resolves it into a titled section of that board's blocks (boards nest at most two deep, no cycles).",
		fields: "id: a saved board id (b1, b2, ...).",
		example: { type: "include", id: "b1" },
	},
	{
		kind: "briefing",
		about: "The Today page's top: 1-6 sections — weather, stocks, items (waiting things), boards (live ones) or text — each a title, a line and its source.",
		fields:
			"title (80). sections (1-6): [{ kind: weather | stocks | items | boards | text, title (60), text (300), source (120) }].",
		example: {
			type: "briefing",
			title: "Today",
			sections: [
				{ kind: "weather", title: "Weather", text: "Lisbon 21° Partly cloudy, high 24 low 13", source: "Lisbon" },
				{ kind: "items", title: "Waiting", text: "2 things: pay the bill, parcel arrives", source: "items" },
			],
		},
	},
];

/** One block's spec as the refusal beside a wrong block gives it: its fields and example. */
export function specOf(kind: string, options: { readonly advancedCharts?: boolean } = {}): string | undefined {
	const entry = CATALOG.find((one) => one.kind === kind);
	if (entry === undefined) return undefined;
	const note =
		kind === "chart" && options.advancedCharts === false
			? " Advanced chart kinds are switched off here: use line, bar, hbar, area, pie, donut or stacked."
			: "";
	return `${entry.kind}: write {"type": "${entry.kind}", ...}. ${entry.about}${note} Fields: ${entry.fields}\nExample: ${JSON.stringify(entry.example)}`;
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

const GROUP_TITLES: Readonly<Record<string, string>> = {
	basics: "Basics and layout",
	data: "Data and figures",
	explain: "Explainers",
	interactive: "Interactive",
};

function firstSentence(text: string): string {
	const end = text.indexOf(". ");
	return end < 0 ? text : text.slice(0, end + 1);
}

/** The compact menu: one line per kind, grouped as Settings groups them, without fields or examples. */
export function blockGuideText(kinds: readonly string[] = CATALOG_KINDS): string {
	const lines: string[] = ["Which block to reach for (read the catalog or specOf(kind) for its fields and example):"];
	for (const group of BLOCK_GROUPS) {
		const on = group.kinds.filter((kind) => kinds.includes(kind));
		if (on.length === 0) continue;
		lines.push("", GROUP_TITLES[group.id] ?? group.id);
		for (const kind of on) {
			const entry = CATALOG.find((one) => one.kind === kind);
			if (entry !== undefined) lines.push(`- ${kind}: ${firstSentence(entry.about)}`);
		}
	}
	return lines.join("\n");
}
