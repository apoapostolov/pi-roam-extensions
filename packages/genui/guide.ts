// What the model reads about the tool: the namespace description and instructions (on demand, `api("apo__genui__tools")`)
// and the short prompt section shown while the tool is callable.

import { BLOCK_KINDS, type BlockKind } from "./blocks.ts";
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
	GENUI_STANDIN_PHOTOS,
	GENUI_VIDEOS,
} from "./names.ts";
import { SHOW_USAGE } from "./parse.ts";

/** Whether the photo search is offered with these block kinds on: some photo block (image or images) is switched on. */
export function photosOffered(enabled: readonly BlockKind[]): boolean {
	return enabled.includes("images") || enabled.includes("image");
}

/** The namespace's one line in every request's code-mode section. */
export const GENUI_DESCRIPTION =
	"GenUI: draws a board of visual, interactive blocks in the reply (charts, tables, checklists, forms, a calculator) and takes the person's response as a message.";

/**
 * What the model reads on demand (api("apo__genui__tools")): how to call show, the tools callable here, and the block
 * kinds switched on (names only) — not the full catalog, which cost ~26k characters on every session. The model reads
 * the menu with block_guide({}) and one kind's fields and example with block_guide({ kind }). A kind switched off is
 * left out, and with the advanced charts switch off it says which chart kinds may be used.
 */
export function genuiInstructions(enabled: readonly BlockKind[] = BLOCK_KINDS, advancedCharts = true): string {
	const head =
		`show draws one board under the reply. ${SHOW_USAGE.replace(/\n/g, " ")}` +
		` ${GENUI_CHECK_RENDER}({}) says whether this surface draws boards and which kinds are on.`;
	if (enabled.length === 0) return `${head}\n\nNo block kinds are switched on here: write the answer as text.`;
	const find = photosOffered(enabled)
		? `\n\nPHOTOS\n${GENUI_FIND_PHOTOS}({ query, limit? }) searches real photos (Wikimedia Commons, configured Openverse; Unsplash when an access key is set in Settings) and answers { photos: [{ url, caption, source, licence }], text }. Results use trusted provider image hosts and are not checked to load. Put the urls in an images or image block, with the caption and the credit. Never guess a photo url.`
		: "";
	const tools = [
		`- ${GENUI_BLOCK_GUIDE}({ kind? }) — no arguments: the menu of block kinds, one line each; { kind }: that kind's fields and a JSON example`,
		`- ${GENUI_MARKET_HISTORY}({ symbols, range? }) — Yahoo Finance prices through a scoped connection for each ticker`,
		`- ${GENUI_VIDEOS}({ urls }) — YouTube and Vimeo metadata through scoped provider and public-video connections`,
		`- ${GENUI_RECIPES}({}) — the recipe layouts that ship (trip planner, compare, what-if, report, explainer, monthly review)`,
		`- ${GENUI_SAVE_RECIPE}({ name, markdown }) — checks a new recipe and keeps it when every check passes`,
		`- ${GENUI_BOARDS}({ action, id?, blocks?, title?, live?, state? }) — saved boards by id: list, get, save (updates in place), live, remove; show({ id }) updates one in place`,
		`- ${GENUI_BOARD_PAGE}({ blocks, title }) — the same board as one self-contained HTML page`,
		`- ${GENUI_PROMPT_IDEAS}({}) — the ✦ prompt ideas: 15 templates with their [blanks] and blocks`,
		`- ${GENUI_ASSISTANT}({ action, ... }) — waiting items (orders, bills, renewals, events, replies, alerts, personal): list, add, set, reopen, ideas`,
		`- ${GENUI_STANDIN_PHOTOS}({ case }) — testing only: a stand-in image answer (https, local, broken, failed)`,
		`- ${GENUI_DASHBOARD}({ blocks, title?, id?, live? }) — saves a board as a kept dashboard (live; an id updates in place) and answers its id and page`,
	].join("\n");
	const chartNote = advancedCharts
		? ""
		: " Advanced chart kinds (combo, scatter, waterfall, histogram, range, gauge, bullet, funnel, pareto, radar, control, bubble, box, treemap) are switched off here: chart takes line, bar, hbar, area, pie, donut or stacked.";
	const blocks =
		`Block kinds on here (${enabled.length}): ${enabled.join(", ")}.${chartNote}\n` +
		`Before writing a block, call ${GENUI_BLOCK_GUIDE}({ kind }) for its fields and a JSON example (or ${GENUI_BLOCK_GUIDE}({}) for the whole menu).`;
	return `${head}${find}\n\nTOOLS\n${tools}\n\nBLOCKS\n${blocks}`;
}

/** The prompt section, shown while the show tool is callable. */
export const GENUI_GUIDANCE =
	"When a reply reads better drawn than written — a plan, a comparison, a trend, headline numbers, a checklist to " +
	"tick, a small form to fill in, a what-if calculator, or choices to offer — call `apo__genui__tools__show` (in a " +
	"`codemode` script) with the blocks instead of prose. Call block_guide for the menu, then block_guide({ kind }) for the fields and example of that kind. " +
	"The board is drawn as a card under the reply; what the person sends from it arrives as their next message, so do " +
	"not also ask the same questions in prose. Keep the words around the board short.";

/** The prompt section with the photo search named when it is offered (a photo block is switched on). */
export function genuiGuidance(photos: boolean): string {
	return photos
		? `${GENUI_GUIDANCE} For real photos call \`${GENUI_FIND_PHOTOS}\` first; never guess a photo url.`
		: GENUI_GUIDANCE;
}
