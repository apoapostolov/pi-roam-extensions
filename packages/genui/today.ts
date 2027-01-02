// The Today page's briefing: live feeds (weather, stocks, machine), the person's waiting items and the live boards,
// gathered into one briefing block by the same words the block reads.

import { type AssistantItem, briefingLines } from "./assistant.ts";
import type { Block, BriefingBlock, BriefingSection } from "./blocks.ts";
import type { BoardSummary } from "./boards.ts";
import { FEED_TTL_MS, FeedCache, type FeedOptions, quoteLoad, systemLoad, weatherLoad } from "./feeds.ts";

export type TodayAsk = {
	readonly place?: string;
	readonly symbols?: readonly string[];
	readonly range?: string;
	readonly items: readonly AssistantItem[];
	readonly boards: readonly BoardSummary[];
	readonly nowMs?: number;
};

/** Builds the briefing block for a Today page: one section per source that answered, in a steady order — weather,
 *  stocks, waiting items, live boards, the machine. */
export async function todayBriefing(
	ask: TodayAsk,
	cache: FeedCache = new FeedCache(),
	options: FeedOptions = {},
): Promise<BriefingBlock> {
	const now = ask.nowMs ?? Date.now();
	const sections: BriefingSection[] = [];
	if (ask.place !== undefined && ask.place.trim() !== "") {
		const key = `weather:${ask.place.trim().toLowerCase()}`;
		const got = await cache.value(
			key,
			FEED_TTL_MS.weather,
			async () =>
				options.weather === undefined
					? weatherLoad(ask.place as string, options)
					: options.weather(ask.place as string),
			now,
		);
		const weather = got.value as Awaited<ReturnType<typeof weatherLoad>> | undefined;
		if (typeof weather === "string")
			sections.push({ kind: "weather", title: "Weather", text: weather, source: ask.place });
		else if (weather !== undefined) {
			sections.push({
				kind: "weather",
				title: "Weather",
				text: `${weather.place} ${weather.temp}° ${weather.condition}${weather.high === null || weather.low === null ? "" : `, high ${weather.high} low ${weather.low}`}`,
				source: weather.place,
			});
		}
	}
	for (const raw of ask.symbols ?? []) {
		const symbol = raw.trim().toUpperCase();
		if (symbol === "") continue;
		const key = `quote:${symbol}:${ask.range ?? "1mo"}`;
		const got = await cache.value(
			key,
			FEED_TTL_MS.stocks,
			async () => quoteLoad(symbol, ask.range ?? "1mo", options),
			now,
		);
		const quote = got.value as Awaited<ReturnType<typeof quoteLoad>> | undefined;
		if (typeof quote === "string") sections.push({ kind: "stocks", title: symbol, text: quote, source: "stocks" });
		else if (quote !== undefined) {
			const move = quote.pct === null ? "" : ` (${quote.pct > 0 ? "+" : ""}${quote.pct}%)`;
			sections.push({
				kind: "stocks",
				title: symbol,
				text: `${quote.name === "" ? symbol : quote.name} ${quote.current ?? "—"}${move}`,
				source: "stocks",
			});
		}
	}
	const items = briefingLines(ask.items);
	if (items.length > 0) {
		sections.push({
			kind: "items",
			title: "Waiting",
			text: items.slice(0, 3).join(" · ") + (items.length > 3 ? ` · +${items.length - 3} more` : ""),
			source: `${items.length} open`,
		});
	}
	const live = ask.boards.filter((board) => board.live);
	if (live.length > 0) {
		sections.push({
			kind: "boards",
			title: "Live boards",
			text: live.map((board) => (board.title === "" ? board.id : board.title)).join(" · "),
			source: `${live.length} live`,
		});
	}
	const system = systemLoad(undefined, now);
	const parts = [
		system.uptimeSec === null ? "" : `up ${Math.round(system.uptimeSec / 60)} min`,
		system.memoryMb === null ? "" : `${system.memoryMb} MB`,
	].filter((part) => part !== "");
	sections.push({
		kind: "text",
		title: "Machine",
		text: parts.length === 0 ? "Running" : parts.join(", "),
		source: "system",
	});
	return { type: "briefing", title: "Today", sections };
}

/** The blocks of the kept Today board: the briefing on top, then a link (an include) for each live saved board, so the
 *  page is one live dashboard that refreshes with dashboard({ today: true }). */
export function todayBoardBlocks(
	briefing: BriefingBlock,
	liveBoards: readonly { readonly id: string }[],
): BriefingBlock | Block[] {
	if (liveBoards.length === 0) return briefing;
	return [briefing, ...liveBoards.map((board): Block => ({ type: "include", id: board.id }))];
}
