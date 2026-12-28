// Prompt ideas: the templates the ✦ button offers (port of the shipped templates.json) and the prompts a person
// saved, kept in the page under localStorage, replaced whole on every save (last write wins).

export type PromptTemplate = {
	readonly id: string;
	readonly title: string;
	readonly glyph: string;
	readonly blocks: readonly string[];
	readonly fields: Readonly<Record<string, string>>;
	readonly text: string;
};

export const MAX_PROMPTS = 50;
export const MAX_CHARS = 2000;
export const PROMPTS_KEY = "apo.genui.prompts";

export const SHIPPED_PROMPTS: readonly PromptTemplate[] = [
	{
		id: "trip",
		title: "Trip planner",
		glyph: "✈",
		blocks: ["upnext", "calendar", "tabs", "table", "bar", "calculator", "buttons"],
		fields: {
			"3": "Days",
			Mahabaleshwar: "Place",
			Pune: "From",
			"5": "Hotels",
			"2": "Travellers",
			INR: "Currency",
		},
		text: "Draw a genui board for a [3]-day trip to [Mahabaleshwar] this weekend, from [Pune].\n- An Up next strip with one card per day; ⓘ on each with that day's weather card and a line on what to wear.\n- A calendar for the first full day, its events scrollable; ⓘ on each event with the place.\n- Tabs for each day, each with a timeline of the day's stops; ⓘ on each stop with photos of the place and a directions link.\n- A table of [5] hotels, one row each: name, area, price per night, rating and an amenities column; ⓘ on each row with photos, the guest rating, two short real reviews and a booking.com link.\n- A bar chart of the hotels' price per night.\n- A cost calculator with sliders for nights, travellers ([2]), hotel per night, food per person per day and travel, showing the total and the cost per person live, with a bar chart of the total for 1 to 5 nights.\n- Below that, 3 suggestion buttons such as \"Plan a rainy day\".\nUse real weather, prices and reviews, with money in [INR]. Keep text short.",
	},
	{
		id: "stock",
		title: "Stock deep-dive",
		glyph: "↗",
		blocks: ["kpis", "line", "table", "bar", "callout", "buttons"],
		fields: {
			"Tata Motors": "Stock",
			"1-year": "Period",
			Mahindra: "Compare with",
		},
		text: 'Draw a genui board for [Tata Motors] stock.\n- KPI tiles for price, day change, P/E and market cap; ⓘ on each saying what it means here.\n- A [1-year] line chart of the price; ⓘ on the 3 biggest moves with the news behind them.\n- A table of the last 4 quarters: revenue, profit, margin and EPS, with the source.\n- A bar chart of revenue by segment.\n- A callout with the verdict in one line.\n- Below that, 3 suggestion buttons such as "Compare with [Mahindra]".\nKeep text short.',
	},
	{
		id: "cmp",
		title: "Compare & pick",
		glyph: "⇄",
		blocks: ["tiles", "table", "bar", "callout", "buttons"],
		fields: {
			"3": "How many",
			"phones under ₹50,000": "What",
			"most people": "Best for",
		},
		text: 'Draw a genui board comparing the top [3] [phones under ₹50,000].\n- Tiles with a photo of each; ⓘ on each with key specs and a buy link.\n- A table of 8 specs side by side: price, camera, battery, display, chip, weight, updates, rating; ⓘ on each row with a one-line review.\n- A bar chart of scores for camera, battery and performance.\n- A callout with the best pick for [most people].\n- Below that, 3 suggestion buttons such as "Only compact ones".\nKeep text short.',
	},
	{
		id: "week",
		title: "My week",
		glyph: "◷",
		blocks: ["weather", "upnext", "calendar", "tasks", "checklist", "buttons"],
		fields: {
			"5": "Up next",
			Bengaluru: "City",
			today: "Calendar day",
			"the weekend errands": "Checklist",
		},
		text: 'Make my week a genui board for [Bengaluru].\n- Weather now at the top.\n- Up next with my next [5] events, bills or deliveries; ⓘ on each with details and a directions or pay link.\n- A calendar for [today].\n- Tasks for the week with due dates and priority.\n- A checklist for [the weekend errands].\n- Below that, 3 suggestion buttons such as "Free up Friday evening".\nKeep text short.',
	},
	{
		id: "learn",
		title: "Learn a topic",
		glyph: "✎",
		blocks: ["flow", "flip", "checklist", "progress", "buttons"],
		fields: {
			"6": "Stages",
			"8": "Flash cards",
			"how UPI payments work": "Topic",
		},
		text: 'Teach me [how UPI payments work] as a genui board.\n- A flow of the [6] stages, with Back/Next steps that walk through it.\n- [8] flash cards for the key terms.\n- A checklist of subtopics to cover.\n- A progress bar of cards mastered.\n- Below that, 3 suggestion buttons such as "Quiz me".\nKeep text short.',
	},
	{
		id: "loan",
		title: "Loan what-if",
		glyph: "₹",
		blocks: ["calculator", "line", "table", "callout", "buttons"],
		fields: {
			"20": "Years",
			"₹50 lakh": "Loan",
			"8.5": "Rate %",
			"₹2 lakh": "Prepay / year",
		},
		text: 'Draw a genui board for my [₹50 lakh] home loan.\n- A calculator with sliders for amount, rate ([8.5]%) and years ([20]), showing the EMI and total interest live.\n- A line chart of the balance over the years, with and without a [₹2 lakh] yearly prepayment.\n- A table of principal and interest for each of the first 5 years.\n- A callout: prepay or invest, in one line.\n- Below that, 3 suggestion buttons such as "Try 15 years".\nKeep text short.',
	},
	{
		id: "habit",
		title: "Habit tracker",
		glyph: "●",
		blocks: ["streak", "heatmap", "progress", "buttons"],
		fields: {
			"12": "Weeks",
			"20": "Goal",
			"morning run": "Habit",
		},
		text: "Draw a genui board to track my [morning run].\n- A streak with this week ticked.\n- A heatmap of the last [12] weeks by day.\n- Progress to my goal of [20] runs this month.\n- 3 buttons: log today, skip today, show last month.\nKeep text short.",
	},
	{
		id: "report",
		title: "Research report",
		glyph: "❏",
		blocks: ["kpis", "sections", "table", "callout", "buttons"],
		fields: {
			"4": "Headline numbers",
			"5": "Top makers",
			"India's EV market in 2026": "Topic",
			"sales, charging, prices": "Themes",
			INR: "Currency",
		},
		text: 'Write a genui report on [India\'s EV market in 2026].\n- KPI tiles for the [4] headline numbers, each with its change.\n- A folding section per theme ([sales, charging, prices]), each with one chart; ⓘ on the chart points with the source.\n- A table of the top [5] makers with share and change.\n- A callout with the bottom line, then the sources.\n- Below that, 3 suggestion buttons such as "Only two-wheelers".\nMoney in [INR]. Keep text short.',
	},
	{
		id: "slides",
		title: "Presentation",
		glyph: "▷",
		blocks: ["story", "kpis", "line", "motion", "drawing", "buttons"],
		fields: {
			"how India's EV market changed since 2020": "Topic",
			"6": "Slides",
			fade: "Fade, zoom or slide",
			"5": "In the race",
		},
		text: "Present [how India's EV market changed since 2020] as a genui story of [6] slides I can swipe, with a [fade] between them.\n- A title with a line under it, then one idea per slide.\n- The reasons as points that come one at a time.\n- The numbers on charts and KPI tiles on the slides, not in sentences.\n- One slide with a race of the top [5], year by year, that plays.\n- One slide with a drawing of your own that explains the main idea.\n- The last slide with a button for the next question.\nReal numbers only. Keep text short.",
	},
	{
		id: "draw",
		title: "Draw it for me",
		glyph: "✐",
		blocks: ["drawing", "callout", "buttons"],
		fields: {
			"how the water cycle works": "What",
			"5": "Labels",
		},
		text: 'Draw me a simple animated picture of [how the water cycle works].\n- Your own drawing, moving slowly, with about [5] short labels.\n- Under it, a callout with the one thing to remember.\n- Below that, 3 suggestion buttons such as "Simpler".\nKeep text short.',
	},
	{
		id: "notes",
		title: "Notes like a book",
		glyph: "¶",
		blocks: ["notes", "drawing", "buttons"],
		fields: {
			"first principles thinking": "Topic",
			"6": "Sections",
			"2": "Diagrams",
		},
		text: 'Write me study notes on [first principles thinking], set like a page of a book.\n- An opening paragraph, then [6] short sections, each making one point with one everyday example.\n- A rule to remember at the end of most sections.\n- A small diagram of your own in [2] of the sections, where a picture explains it better than words.\n- Below the notes, 3 suggestion buttons such as "Quiz me".\nPlain words, for a beginner.',
	},
	{
		id: "race",
		title: "Watch it change",
		glyph: "◔",
		blocks: ["motion", "callout", "buttons"],
		fields: {
			"the world's largest economies": "What",
			"1980": "From",
			"8": "In the race",
		},
		text: 'Show how [the world\'s largest economies] changed from [1980] to today, as a genui board that plays.\n- Moving numbers: a race of the top [8], year by year, that I can play and pause.\n- Under it, a callout with the biggest change and the year it happened.\n- Below that, 3 suggestion buttons such as "Show it as lines".\nReal numbers only, with the source. Keep text short.',
	},
	{
		id: "video",
		title: "Learn from a video",
		glyph: "▶",
		blocks: ["video", "table", "flip", "buttons"],
		fields: {
			"how a jet engine works": "Topic",
			"10": "Minutes at most",
			"5": "Key points",
			"6": "Flash cards",
		},
		text: 'Teach me [how a jet engine works] from one good video, as a genui board.\n- Find a YouTube or Vimeo video about it, [10] minutes at most, and put it at the top to play there.\n- A table of its [5] key points in plain words.\n- [6] flash cards to check what I remember.\n- Below that, 3 suggestion buttons such as "Quiz me".\nUse a link you looked up, never one from memory. Keep text short.',
	},
	{
		id: "options",
		title: "Help me decide",
		glyph: "◇",
		blocks: ["options", "callout", "buttons"],
		fields: {
			"buy a new laptop, repair the old one, or wait a year": "Choices",
			"cost, effort, risk": "What matters",
			INR: "Currency",
		},
		text: 'Help me decide: [buy a new laptop, repair the old one, or wait a year].\nDraw a genui board that lays the choices side by side.\n- Tiles, one option card per choice: a headline value, then [cost, effort, risk] as short facts, with your pick marked.\n- The reasons behind each card one tap away, under ⓘ.\n- A callout with your pick, and what would change it.\n- Below that, 3 suggestion buttons such as "What if I can\'t wait?".\nMoney in [INR]. Keep text short.',
	},
	{
		id: "health",
		title: "Numbers check-up",
		glyph: "◎",
		blocks: ["gauge", "funnel", "pareto", "callout", "buttons"],
		fields: {
			"my online shop": "What",
			month: "Period",
			visitors: "Funnel from",
			"paid orders": "Funnel to",
			returns: "Problem to break down",
		},
		text: 'Draw a genui board on how [my online shop] did this [month].\nIf you don\'t have my numbers, ask me for them first.\n- A gauge for the main number against its target.\n- A funnel from [visitors] to [paid orders].\n- A Pareto chart of the few causes behind most of the [returns].\n- ⓘ on each chart with what it means and how it was worked out.\n- A callout with the one thing to fix first.\n- Below that, 3 suggestion buttons such as "Compare with last month".\nKeep text short.',
	},
];
/** The [words] in a template's text, in order, without repeats: every one is a blank the person changes. */
export function blanksOf(text: string): string[] {
	const found: string[] = [];
	for (const match of text.matchAll(/\[([^\]\n]{1,40})\]/g)) {
		const word = (match[1] ?? "").trim();
		if (word !== "" && !found.includes(word)) found.push(word);
	}
	return found;
}

/** A template's text with the blanks that have a value filled in; the rest stay [as written]. */
export function fillPrompt(text: string, values: Readonly<Record<string, string>> = {}): string {
	return text.replace(/\[([^\]\n]{1,40})\]/g, (whole, word: string) => {
		const value = values[word.trim()];
		return value === undefined || value === "" ? whole : value;
	});
}

/** A template as the ✦ list shows it: its blanks with their labels (the word itself when it has none), its text and
 *  the blocks it draws. */
export function templateIdea(template: PromptTemplate) {
	return {
		id: template.id,
		title: template.title,
		glyph: template.glyph,
		blocks: [...template.blocks],
		blanks: blanksOf(template.text).map((word) => ({ word, label: template.fields[word] ?? word })),
		text: template.text,
	};
}

export type MineCheck = { readonly prompts: string[]; readonly error?: string };

/** The saved list as it will be stored (each prompt trimmed), or the one thing wrong with it. */
export function checkMine(value: unknown): MineCheck {
	if (!Array.isArray(value)) return { prompts: [], error: '{"mine": ["prompt", ...]} expected' };
	if (value.length > MAX_PROMPTS) return { prompts: [], error: `at most ${MAX_PROMPTS} saved prompts` };
	const prompts: string[] = [];
	for (const [i, prompt] of value.entries()) {
		if (typeof prompt !== "string") return { prompts: [], error: `prompt ${i + 1} is not text` };
		const trimmed = prompt.trim();
		if (trimmed === "") return { prompts: [], error: `prompt ${i + 1} is empty` };
		if (trimmed.length > MAX_CHARS) return { prompts: [], error: `prompt ${i + 1} is over ${MAX_CHARS} characters` };
		prompts.push(trimmed);
	}
	return { prompts };
}

type Store = Pick<Storage, "getItem" | "setItem">;

function storeOf(given?: Store): Store | null {
	if (given !== undefined) return given;
	try {
		return typeof localStorage === "undefined" ? null : localStorage;
	} catch {
		return null;
	}
}

/** The prompts the person saved, newest first; [] when none or when no store is there. */
export function loadMine(store?: Store): string[] {
	const found = storeOf(store)?.getItem(PROMPTS_KEY);
	if (found === null || found === undefined) return [];
	try {
		const parsed: unknown = JSON.parse(found);
		const mine = parsed !== null && typeof parsed === "object" ? (parsed as Record<string, unknown>).mine : undefined;
		return checkMine(mine).prompts;
	} catch {
		return [];
	}
}

/** Replaces the saved list whole; returns the error when the list is not valid (and writes nothing). */
export function saveMine(prompts: readonly string[], store?: Store): string | null {
	const checked = checkMine(prompts);
	if (checked.error !== undefined) return checked.error;
	storeOf(store)?.setItem(PROMPTS_KEY, JSON.stringify({ mine: checked.prompts }));
	return null;
}

/** Puts one prompt at the top of the saved list (newest first), dropping an older copy of the same words; returns the
 *  new list, or the current list and the error when the prompt cannot be saved. */
export function addMine(prompt: string, store?: Store): { prompts: string[]; error?: string } {
	const trimmed = prompt.trim();
	const rest = loadMine(store).filter((one) => one !== trimmed);
	const checked = checkMine([trimmed, ...rest]);
	const fail = checked.error;
	if (fail !== undefined) return { prompts: loadMine(store), error: fail };
	const error = saveMine(checked.prompts, store);
	return error === null ? { prompts: checked.prompts } : { prompts: loadMine(store), error };
}

/** The whole ✦ list: the shipped templates first, then the prompts the person saved. */
export function promptIdeas(store?: Store) {
	return { templates: SHIPPED_PROMPTS.map(templateIdea), mine: loadMine(store) };
}

/** The ✦ prompt ideas as text: each shipped template with its blanks (labelled) and the blocks it draws. */
export function promptIdeasText(): string {
	const lines: string[] = [];
	for (const template of SHIPPED_PROMPTS) {
		const idea = templateIdea(template);
		const blanks = idea.blanks.map((b) => `[${b.word}]${b.label === b.word ? "" : ` (${b.label})`}`).join(", ");
		lines.push(
			`${idea.title} (${idea.id})${blanks === "" ? "" : ` — blanks: ${blanks}`} — blocks: ${idea.blocks.join(", ")}`,
		);
		lines.push(
			`  ${idea.text
				.split("\n")
				.map((line) => line.trim())
				.filter((line) => line !== "")
				.join(" ")}`,
		);
	}
	return lines.join("\n");
}
