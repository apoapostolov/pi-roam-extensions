// The agents' show tool (`apo__genui__tools__show`): draws a board in the reply by raising the board request from the
// asking conversation. The receipt comes back at once; what the person sends from the board arrives as their message.
// The tool is built with the block kinds switched on where the session works: a board using a kind switched off is
// refused before anything is raised.

import {
	arr,
	bool,
	type Context,
	described,
	int,
	invalid,
	isChordError,
	type JsonValue,
	obj,
	opt,
	SessionRequestReceipt,
	str,
	union,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { chord, raiseAsAgents } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { type AssistantStore, assistantAnswer, emptyStore } from "./assistant.ts";
import { BLOCK_KINDS, type Block, type BlockKind, FOLLOW_UPS_MAX, MAX_BLOCKS } from "./blocks.ts";
import { boardHtml, type PageBoard } from "./board-html.ts";
import {
	type BoardStore,
	boardLine,
	boardsAnswer,
	emptyBoardStore,
	getBoard,
	listBoards,
	resolveIncludes,
	saveBoard,
	summarize,
} from "./boards.ts";
import { blockGuideText, specOf } from "./catalog.ts";
import { FoundPhotos, GenuiAlign, type GenuiInput, GenuiRequest, PhotosSearch } from "./contract.ts";
import type { FeedWeather } from "./feeds.ts";
import { type MarketPeriod, marketHistory, type PriceSeries, symbolsIn } from "./market.ts";
import { MarketSearch } from "./market-contract.ts";
import {
	GENUI_ASSISTANT,
	GENUI_BLOCK_GUIDE,
	GENUI_BOARD_PAGE,
	GENUI_BOARDS,
	GENUI_CHECK_RENDER,
	GENUI_DASHBOARD,
	GENUI_FIND_PHOTOS,
	GENUI_MARKET_HISTORY,
	GENUI_PROMPT_IDEAS,
	GENUI_RECIPES,
	GENUI_SAVE_RECIPE,
	GENUI_SHOW,
	GENUI_STANDIN_PHOTOS,
	GENUI_VIDEOS,
} from "./names.ts";
import { SHOW_USAGE, type ShowArgs, toShowInput } from "./parse.ts";
import { photoAnswer } from "./photos.ts";
import { promptIdeasText } from "./prompts.ts";
import { recipeMenu, saveRecipeAnswer } from "./recipes.ts";
import { standinAnswer } from "./standin.ts";
import { todayBoardBlocks, todayBriefing } from "./today.ts";
import { VideoSearch } from "./video-contract.ts";
import { VIDEO_UNAVAILABLE, type VideoFacts, videosAnswer } from "./videos.ts";
import { WeatherSearch } from "./weather-contract.ts";

/** The tool's answer: the request's receipt, or the usage text when called without blocks. */
const ShowReceipt = union([SessionRequestReceipt, obj({ usage: str() })]);

/** The show tool, for the block kinds switched on here (every kind when none is left out). */
export function showTool(enabled: readonly BlockKind[] = BLOCK_KINDS, advancedCharts = true) {
	return defineTool({
		name: GENUI_SHOW,
		description:
			"Draws a board of visual, interactive blocks as a card under the reply: charts, kpis, tables, lists, timelines, " +
			"progress, callouts, steps, flash cards, quotes, and blocks the person answers with — checklist, form, " +
			"calculator, action buttons, suggestions. The person's response arrives in this conversation as their next " +
			'message. Read the block catalog with api("apo__genui__tools") before the first board (only the blocks switched ' +
			"on here are in it); call show({}) for usage. Returns a receipt at once.",
		parameters: obj({
			blocks: opt(arr(unknown(), { max: MAX_BLOCKS })),
			title: opt(str({ max: 120 })),
			follow_ups: opt(
				arr(obj({ label: str({ min: 1, max: 60 }), run: str({ min: 1, max: 1000 }) }), { max: FOLLOW_UPS_MAX }),
			),
			align: opt(GenuiAlign),
			text_align: opt(GenuiAlign),
			id: opt(
				described(
					str({ max: 8 }),
					"A saved board to update in place (b1, b2, ...): its blocks replace the stored ones and its version climbs.",
				),
			),
			replace: opt(
				described(bool(), "With id: replace the stored board (the default) instead of adding a new one."),
			),
		}),
		structuredOutputSchema: ShowReceipt,
		execute: async (args, _api, context) => {
			const called = args as ShowArgs & { id?: string; replace?: boolean };
			const saved = called.id === undefined || called.id === "" ? null : getBoard(sharedBoards, called.id);
			if (called.id !== undefined && called.id !== "" && saved === null)
				throw invalid("args", "genui: no saved board with that id");
			const asked =
				saved !== null && (called.blocks === undefined || (called.blocks as unknown[]).length === 0)
					? { ...called, blocks: saved.blocks, title: called.title ?? saved.title }
					: called;
			const parsed = toShowInput(asked as ShowArgs, { enabled, allowAdvancedCharts: advancedCharts });
			if (parsed.kind === "refused") throw invalid("args", `genui: ${parsed.problem}`);
			if (parsed.kind === "usage") return answered({ usage: SHOW_USAGE });
			const included = resolveIncludes(sharedBoards, parsed.input.blocks as unknown as Block[]);
			if ("problem" in included) throw invalid("args", `genui: ${included.problem}`);
			const input = { ...parsed.input, blocks: included.blocks } as unknown as GenuiInput & JsonValue;
			if (saved !== null) {
				const board = saveBoard(sharedBoards, {
					id: saved.id,
					title: parsed.input.title,
					blocks: parsed.input.blocks as never,
					state: (called as { state?: unknown }).state,
				});
				return answered({
					...(await raiseAsAgents(GenuiRequest, { input, why: boardLine(summarize(board)) }, context)),
				});
			}
			return answered(await raiseAsAgents(GenuiRequest, { input, why: "" }, context));
		},
	});
}

/** What find_photos answers: the photos it found, and the same list as lines of text to read. */
const PhotosAnswer = obj({ photos: FoundPhotos, text: str() });

/** The find_photos tool: real photos for an images or image block, from the server's photo search. */
export function photosTool() {
	return defineTool({
		name: GENUI_FIND_PHOTOS,
		description:
			"Searches real photos of a place, landmark or thing to put in an images or image block. Returns { photos: " +
			"[{ url, caption, source, licence }], text }: https urls from Wikimedia Commons, configured Openverse, and Unsplash " +
			"when an access key is set in Settings, restricted to trusted provider image hosts without probing URLs. Never guess a photo url: call this, or use a " +
			"url the person gave.",
		parameters: obj({
			query: described(str({ min: 1, max: 120 }), "What to show, e.g. 'Lisbon Alfama', 'Pena Palace'."),
			limit: opt(described(int({ min: 1, max: 12 }), "How many photos at most (default 8).")),
		}),
		structuredOutputSchema: PhotosAnswer,
		replay: "safe",
		execute: async ({ query, limit }, _api, context) => {
			const found = await chord(
				async (ctx) => (await ctx.get(PhotosSearch, {})).find({ query, limit: limit ?? 8 }, ctx),
				context,
			);
			return answered(photoAnswer(query, found));
		},
	});
}

/** What check_render_capability answers here: the Pi Roam chat draws boards, with the kinds switched on. */
export function capabilityAnswer(enabled: readonly BlockKind[] = BLOCK_KINDS) {
	const text =
		"The Pi Roam conversation draws boards: call " +
		GENUI_SHOW +
		" and the card appears under the reply. Block kinds on here (" +
		enabled.length +
		"): " +
		enabled.join(", ") +
		". Where a reply also travels as plain text (a log, another agent, a screen reader), boardMarkdown() in blocks-text.ts writes the same board as Markdown.";
	return { surface: "pi-roam", draws: true, blocks: [...enabled], text };
}

/** The check_render_capability tool: tells the model whether blocks are drawn here and which kinds are on. */
export function capabilityTool(enabled: readonly BlockKind[] = BLOCK_KINDS) {
	return defineTool({
		name: GENUI_CHECK_RENDER,
		description:
			"Answers whether the surface the person is reading draws GenUI boards (here: yes, in the Pi Roam conversation), " +
			"the block kinds switched on, and the plain-Markdown fallback for a surface that does not draw. Call it before " +
			"falling back to words when unsure whether a board will be seen.",
		parameters: obj({}),
		structuredOutputSchema: obj({ surface: str(), draws: bool(), blocks: arr(str()), text: str() }),
		replay: "safe",
		execute: async () => answered(capabilityAnswer(enabled)),
	});
}

/** The block_guide tool: the compact menu of block kinds on here, one line each (no fields or examples). */
export function blockGuideTool(enabled: readonly BlockKind[] = BLOCK_KINDS, advancedCharts = true) {
	return defineTool({
		name: GENUI_BLOCK_GUIDE,
		description:
			"With no arguments: the menu of block kinds available here, one line each, grouped (basics, data, explainers, " +
			"interactive). With { kind }: that kind's fields and a JSON example, to write it right.",
		parameters: obj({
			kind: opt(described(str({ max: 30 }), "One block kind, e.g. chart, for its fields and example.")),
		}),
		structuredOutputSchema: obj({ text: str() }),
		replay: "safe",
		execute: async ({ kind }) => {
			if (kind === undefined || kind === "") return answered({ text: blockGuideText(enabled) });
			const spec = specOf(kind.trim().toLowerCase(), { advancedCharts });
			return answered({ text: spec ?? `Unknown block kind: ${kind}. Call block_guide({}) for the kinds on here.` });
		},
	});
}

async function marketLookup(symbol: string, range: MarketPeriod, context: Context): Promise<PriceSeries | string> {
	try {
		return await chord(async (ctx) => (await ctx.get(MarketSearch, {})).find({ symbol, range }, ctx), context);
	} catch (error) {
		if (context.abortSignal?.aborted || (!isChordError(error, "invalid") && !isChordError(error, "forbidden")))
			throw error;
		return `Market prices for ${symbol} are unavailable: check its connection and device policy.`;
	}
}

/** The market_history tool reads prices through one scoped connection per ticker. */
export function marketTool() {
	return defineTool({
		name: GENUI_MARKET_HISTORY,
		description:
			"Yahoo Finance prices through a scoped, policy-restricted connection for each ticker. Never invent prices.",
		parameters: obj({
			symbols: described(str({ min: 1, max: 120 }), "Tickers, e.g. 'AAPL' or 'AAPL, MSFT'."),
			range: opt(described(str({ max: 20 }), "1d | 5d | 1mo | 3mo | 6mo | 1y | 2y | 5y | 10y (default 1y).")),
		}),
		structuredOutputSchema: obj({ text: str() }),
		replay: "safe",
		execute: async ({ symbols, range }, _api, context) => {
			const text = await marketHistory(symbols, range, {
				market: (symbol, period) => marketLookup(symbol, period, context),
			});
			return answered({ text });
		},
	});
}

/** The standin_photos tool: testing only — stands in for an image tool with an https photo, a local path, a broken
 *  link or a failed answer, chosen by case. */
export function standinTool() {
	return defineTool({
		name: GENUI_STANDIN_PHOTOS,
		description:
			"Testing only: stands in for an image tool. By case it returns { success, image, modality, error, text }: " +
			"case 'https' is a real Wikimedia photo url, 'local' a path on this machine, 'broken' a link that will not " +
			"load, 'failed' no image. Use it to try how a board handles a photo that is missing or fails.",
		parameters: obj({
			case: opt(described(str({ max: 20 }), "https | local | broken | failed (default https).")),
		}),
		structuredOutputSchema: obj({
			success: bool(),
			image: opt(str()),
			modality: opt(str()),
			error: opt(str()),
			text: str(),
		}),
		replay: "safe",
		execute: async ({ case: which }) =>
			answered(standinAnswer(which) as unknown as { success: boolean; text: string }),
	});
}

/** The recipes tool: the menu of recipes that ship with the plugin (trip planner, compare, what-if, report, explainer,
 *  monthly review), each with its description and layout. */
export function recipesTool() {
	return defineTool({
		name: GENUI_RECIPES,
		description:
			"The recipes that ship with the plugin: guided board layouts (trip planner, compare, what-if, report, " +
			"explainer, monthly review), each with what it is for and which blocks it lays out in order.",
		parameters: obj({}),
		structuredOutputSchema: obj({ text: str() }),
		replay: "safe",
		execute: async () => answered({ text: recipeMenu() }),
	});
}

/** The save_recipe tool: checks a recipe (a skill laying out blocks: frontmatter, json examples of real block kinds,
 *  no HTML, within 12000 characters) and keeps it only when every check passes. */
export function saveRecipeTool() {
	return defineTool({
		name: GENUI_SAVE_RECIPE,
		description:
			"Saves a new recipe: a skill markdown file that lays out blocks. Needs --- frontmatter with name and " +
			"description, at least one json block of examples using real block kinds, no HTML tags, at most 12000 " +
			"characters, and a name (3-40 lowercase letters, digits, dashes) that is not a shipped recipe. Answers { saved, " +
			"problems, text }: when saved is false, problems lists every fault to fix.",
		parameters: obj({
			name: described(str({ min: 3, max: 40 }), "Recipe name, e.g. 'weekly-check'."),
			markdown: described(str({ min: 1, max: 20000 }), "The recipe as markdown with frontmatter and json examples."),
		}),
		structuredOutputSchema: obj({ saved: bool(), problems: arr(str()), text: str() }),
		replay: "safe",
		execute: async ({ name, markdown }) => answered(saveRecipeAnswer(name, markdown)),
	});
}

async function videoLookup(target: string, context: Context): Promise<VideoFacts | string> {
	try {
		return await chord(async (ctx) => (await ctx.get(VideoSearch, {})).find({ target }, ctx), context);
	} catch (error) {
		if (context.abortSignal?.aborted || (!isChordError(error, "invalid") && !isChordError(error, "forbidden")))
			throw error;
		return VIDEO_UNAVAILABLE;
	}
}

/** The videos tool uses policy-restricted provider and video-target connections. */
export function videosTool() {
	return defineTool({
		name: GENUI_VIDEOS,
		description:
			"Read YouTube and Vimeo metadata through scoped provider and video-target connections. Never invent video facts.",
		parameters: obj({
			urls: arr(described(str({ min: 1, max: 500 }), "A YouTube or Vimeo link."), { max: 8 }),
		}),
		structuredOutputSchema: obj({ text: str() }),
		replay: "safe",
		execute: async ({ urls }, _api, context) =>
			answered({ text: await videosAnswer(urls, { video: (target) => videoLookup(target, context) }) }),
	});
}

/** The board_page tool: a board written out as one self-contained HTML page (title, blocks, follow-ups). */
export function boardPageTool(enabled: readonly BlockKind[] = BLOCK_KINDS, advancedCharts = true) {
	return defineTool({
		name: GENUI_BOARD_PAGE,
		description:
			"Renders a board as one self-contained HTML page (inline styles, no scripts): its title, every block as " +
			"readable HTML, and its follow-ups. Takes the same blocks and title as show; answers { html, text }. Use it " +
			"when the person wants the board as a file or a page to share, not as a card.",
		parameters: obj({
			blocks: arr(unknown(), { max: MAX_BLOCKS }),
			title: opt(str({ max: 120 })),
		}),
		structuredOutputSchema: obj({ html: str(), text: str() }),
		replay: "safe",
		execute: async (args) => {
			const parsed = toShowInput(args as ShowArgs, { enabled, allowAdvancedCharts: advancedCharts });
			if (parsed.kind === "refused") throw invalid("args", `genui: ${parsed.problem}`);
			if (parsed.kind === "usage") return answered({ html: "", text: SHOW_USAGE });
			const page: PageBoard = {
				title: parsed.input.title,
				blocks: parsed.input.blocks as unknown as readonly Block[],
				follow_ups: parsed.input.follow_ups,
			};
			const html = boardHtml(page);
			return answered({
				html,
				text: `Board page with ${parsed.input.blocks.length} block(s)${parsed.input.title === "" ? "" : ` under “${parsed.input.title}”`}.`,
			});
		},
	});
}

/** The prompt_ideas tool: the ✦ list of prompt ideas (shipped templates with their blanks and the blocks they draw). */
export function promptIdeasTool() {
	return defineTool({
		name: GENUI_PROMPT_IDEAS,
		description:
			"The ✦ prompt ideas: prompt templates that lead to a board (trip planner, stock chart, comparison, week, " +
			"learning, loan, habit, report, slides, drawing, notes, race, video, options, health), each with its title, " +
			"the blocks it draws and the [blanks] the person can change. Use one as the spark for a board the person " +
			"hasn't spelled out.",
		parameters: obj({}),
		structuredOutputSchema: obj({ text: str() }),
		replay: "safe",
		execute: async () => answered({ text: promptIdeasText() }),
	});
}

const assistantStore: AssistantStore = emptyStore();

/** The assistant tool: the personal-assistant loop over waiting items (orders, bills, renewals, events, replies,
 *  alerts, personal): list them with the Today lines, add, set a state, reopen, record ideas. */
export function assistantTool() {
	return defineTool({
		name: GENUI_ASSISTANT,
		description:
			"Keeps the person's waiting things: orders, bills, renewals, events, replies, alerts, personal. Actions: " +
			"'list' (open items as Today lines, pending first, plus closed), 'add' (title and pile, optional who, due, " +
			"amount, note), 'set' (id and status: suggested, pending, done, dismissed; why for a closing), 'reopen' (id), " +
			"'ideas' (id and up to four ideas). Answers { ok, text }.",
		parameters: obj({
			action: described(str({ max: 20 }), "list | add | set | reopen | ideas."),
			id: opt(str({ max: 20 })),
			pile: opt(described(str({ max: 20 }), PILES_TEXT)),
			title: opt(str({ max: 120 })),
			who: opt(str({ max: 60 })),
			due: opt(str({ max: 40 })),
			amount: opt(str({ max: 40 })),
			note: opt(str({ max: 300 })),
			status: opt(described(str({ max: 20 }), "suggested | pending | done | dismissed.")),
			why: opt(str({ max: 120 })),
			ideas: opt(arr(str({ max: 200 }), { max: 4 })),
		}),
		structuredOutputSchema: obj({ ok: bool(), text: str() }),
		replay: "safe",
		execute: async (args) => answered(assistantAnswer(assistantStore, args)),
	});
}

const PILES_TEXT = "orders | bills | renewals | events | replies | alerts | personal.";

/** The worker's saved boards (per process until a Pi thing store takes them over). */
const sharedBoards: BoardStore = emptyBoardStore();

/** The boards tool: saved boards kept by id — list, get, save (a new board, or the same id updates in place),
 *  live (mark for the Today page), remove. */
export function boardsTool(enabled: readonly BlockKind[] = BLOCK_KINDS, advancedCharts = true) {
	return defineTool({
		name: GENUI_BOARDS,
		description:
			"Keeps boards under an id (b1, b2, ...). Actions: 'list' (id, title, version, live, blocks, updated), 'get' " +
			"(id: its blocks and state), 'save' (blocks, optional id to update in place — version climbs, optional title, " +
			"live, state), 'live' (id, live: whether Today shows it), 'remove' (id). Answers { ok, text }.",
		parameters: obj({
			action: opt(described(str({ max: 12 }), "list | get | save | live | remove (default list).")),
			id: opt(str({ max: 8 })),
			title: opt(str({ max: 120 })),
			blocks: opt(arr(unknown(), { max: MAX_BLOCKS })),
			live: opt(bool()),
			state: opt(unknown()),
		}),
		structuredOutputSchema: obj({ ok: bool(), text: str() }),
		replay: "safe",
		execute: async (args) => {
			let blocks: readonly Block[] | undefined;
			if (args.action === "save" && Array.isArray(args.blocks)) {
				const parsed = toShowInput({ blocks: args.blocks as never, title: args.title } as ShowArgs, {
					enabled,
					allowAdvancedCharts: advancedCharts,
				});
				if (parsed.kind === "refused") throw invalid("args", `genui: ${parsed.problem}`);
				if (parsed.kind !== "usage") blocks = parsed.input.blocks as unknown as Block[];
			}
			return answered(boardsAnswer(sharedBoards, { ...args, blocks }));
		},
	});
}

/** The dashboard tool: saves a board as a kept (live) dashboard and answers its id and a standalone page. */
export function dashboardTool(enabled: readonly BlockKind[] = BLOCK_KINDS, advancedCharts = true) {
	return defineTool({
		name: GENUI_DASHBOARD,
		description:
			"Saves a board as a kept dashboard: the blocks are stored as a live saved board (a live flag, a version, " +
			"its state), an existing id updates it in place, and the answer carries its id, the saved board line and a " +
			"self-contained HTML page. Use it for something the person keeps coming back to; use show for a board in the " +
			"reply, and boards({ action: 'live' }) to flip a saved board's live flag alone.",
		parameters: obj({
			blocks: opt(arr(unknown(), { max: MAX_BLOCKS })),
			title: opt(str({ max: 120 })),
			id: opt(str({ max: 8 })),
			live: opt(bool()),
			today: opt(
				described(
					bool(),
					"Build the Today page: the briefing (weather, stocks, waiting items, live boards, machine) plus the live boards, saved as one live dashboard.",
				),
			),
			place: opt(described(str({ max: 80 }), "With today: the place for the weather section.")),
			symbols: opt(
				described(
					str({ max: 120 }),
					"With today: tickers for the stocks sections, each needing a scoped market connection.",
				),
			),
			range: opt(described(str({ max: 20 }), "With today: the price range, e.g. 1mo or 1y (default 1y).")),
		}),
		structuredOutputSchema: obj({ ok: bool(), id: str(), text: str(), html: str() }),
		replay: "safe",
		execute: async (args, _api, context) => {
			const called: {
				blocks?: unknown[];
				title?: string;
				id?: string;
				live?: boolean;
				today?: boolean;
				place?: string;
				symbols?: string;
				range?: string;
			} = { ...(args as Record<string, unknown>) };
			if (called.today === true) {
				const boards = listBoards(sharedBoards).filter((board) => board.live);
				const place = called.place?.trim();
				let weather: FeedWeather | string | undefined;
				if (place !== undefined && place !== "") {
					try {
						weather = await chord(
							async (ctx) => (await ctx.get(WeatherSearch, {})).find({ place }, ctx),
							context,
						);
					} catch (error) {
						if (
							context.abortSignal?.aborted ||
							(!isChordError(error, "invalid") && !isChordError(error, "forbidden"))
						)
							throw error;
						weather = "Weather unavailable: check the weather connections and device policy.";
					}
				}
				const briefing = await todayBriefing(
					{
						place: called.place,
						symbols: called.symbols === undefined ? [] : symbolsIn(called.symbols),
						range: called.range,
						items: assistantStore.items,
						boards: listBoards(sharedBoards),
					},
					undefined,
					{
						...(weather === undefined ? {} : { weather: async () => weather }),
						market: (symbol, period) => marketLookup(symbol, period, context),
					},
				);
				const built = todayBoardBlocks(briefing, boards);
				called.blocks = Array.isArray(built) ? built : [built];
				if (called.title === undefined || called.title === "") called.title = "Today";
				called.live = true;
			}
			const saved = called.id === undefined || called.id === "" ? null : getBoard(sharedBoards, called.id);
			if (called.id !== undefined && called.id !== "" && saved === null)
				throw invalid("args", "genui: no saved board with that id");
			const asked =
				saved !== null && (called.blocks === undefined || (called.blocks as unknown[]).length === 0)
					? { ...called, blocks: saved.blocks, title: called.title ?? saved.title }
					: called;
			const parsed = toShowInput(asked as ShowArgs, { enabled, allowAdvancedCharts: advancedCharts });
			if (parsed.kind === "refused") throw invalid("args", `genui: ${parsed.problem}`);
			if (parsed.kind === "usage") return answered({ ok: false, id: "", text: SHOW_USAGE, html: "" });
			const page: PageBoard = {
				title: parsed.input.title,
				blocks: parsed.input.blocks as unknown as readonly Block[],
				follow_ups: parsed.input.follow_ups,
			};
			const board = saveBoard(sharedBoards, {
				id: saved?.id,
				title: parsed.input.title,
				blocks: parsed.input.blocks as unknown as Block[],
				live: called.live ?? true,
				state: (called as { state?: unknown }).state,
			});
			return answered({
				ok: true,
				id: board.id,
				text: `Dashboard saved: ${boardLine(summarize(board))}`,
				html: boardHtml(page),
			});
		},
	});
}
