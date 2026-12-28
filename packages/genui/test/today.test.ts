import assert from "node:assert/strict";
import { it } from "node:test";
import { addItem, emptyStore, setStatus } from "../assistant.ts";
import { readBoard } from "../blocks.ts";
import { emptyBoardStore, listBoards, saveBoard } from "../boards.ts";
import { FeedCache } from "../feeds.ts";
import { todayBoardBlocks, todayBriefing } from "../today.ts";

const geoJson = { results: [{ name: "Lisbon", latitude: 38.72, longitude: -9.14 }] };
const weatherJson = {
	current: { temperature_2m: 20.6, weather_code: 2 },
	daily: { temperature_2m_max: [24.2], temperature_2m_min: [13.1] },
};
const marketJson = {
	chart: {
		result: [
			{
				meta: { symbol: "AAPL", shortName: "Apple Inc.", currency: "USD", regularMarketPrice: 189.5 },
				timestamp: [1704153600, 1704326400],
				indicators: { quote: [{ close: [180, 190] }] },
			},
		],
		error: null,
	},
};

it("todayBriefing gathers weather, stocks, waiting items, live boards and the machine, reusing the cache", async () => {
	let calls = 0;
	const fake = (async (url: unknown) => {
		calls += 1;
		const address = String(url);
		if (address.includes("geocoding-api")) return new Response(JSON.stringify(geoJson), { status: 200 });
		if (address.includes("open-meteo.com/v1/forecast"))
			return new Response(JSON.stringify(weatherJson), { status: 200 });
		if (address.includes("yahoo.com")) return new Response(JSON.stringify(marketJson), { status: 200 });
		return new Response("", { status: 404 });
	}) as unknown as typeof fetch;
	const items = emptyStore();
	const first = addItem(items, { title: "Pay the bill", pile: "bills" });
	const second = addItem(items, { title: "Parcel arrives", pile: "orders" });
	const third = addItem(items, { title: "Call back", pile: "replies" });
	if (typeof first === "string" || typeof second === "string" || typeof third === "string") return;
	setStatus(items, second.id, "pending", "2024-05-06");
	const fourth = addItem(items, { title: "Water plants", pile: "personal" });
	assert.ok(typeof fourth !== "string");
	const boards = emptyBoardStore();
	saveBoard(boards, { title: "Sales", blocks: [], live: true }, "2024-05-01T00:00:00Z");
	saveBoard(boards, { title: "Old", blocks: [] }, "2024-05-01T00:00:00Z");
	saveBoard(boards, { blocks: [{ type: "text", text: "x" }], live: true }, "2024-05-01T00:00:00Z");
	const cache = new FeedCache();
	const block = await todayBriefing(
		{
			place: "Lisbon",
			symbols: ["aapl"],
			range: "1mo",
			items: items.items,
			boards: listBoards(boards),
			nowMs: 1_000_000,
		},
		cache,
		{ fetchImpl: fake },
	);
	assert.deepEqual(
		block.sections.map((s) => `${s.kind}:${s.title}`),
		["weather:Weather", "stocks:AAPL", "items:Waiting", "boards:Live boards", "text:Machine"],
	);
	assert.equal(block.sections[0]?.text, "Lisbon 21° Partly cloudy, high 24.2 low 13.1");
	assert.equal(block.sections[0]?.source, "Lisbon");
	assert.equal(block.sections[1]?.text, "Apple Inc. 189.5 (+5.6%)");
	assert.match(block.sections[2]?.text ?? "", /^ORDERS: Parcel arrives .* · \+1 more$/);
	assert.match(block.sections[2]?.source ?? "", /4 open/);
	assert.match(block.sections[3]?.text ?? "", /Sales/);
	assert.match(block.sections[3]?.text ?? "", /b3/);
	assert.equal(block.sections[3]?.source, "2 live");
	assert.match(block.sections[4]?.text ?? "", /MB|Running/);
	const after = calls;
	await todayBriefing(
		{ place: "Lisbon", symbols: ["AAPL"], range: "1mo", items: [], boards: [], nowMs: 1_000_500 },
		cache,
		{ fetchImpl: fake },
	);
	assert.equal(calls, after, "second briefing within TTL makes no requests");
	const empty = await todayBriefing({ items: [], boards: [], nowMs: 1_000_000 }, new FeedCache(), { fetchImpl: fake });
	assert.deepEqual(
		empty.sections.map((s) => s.kind),
		["text"],
	);
});

it("todayBoardBlocks puts the briefing beside an include of each live board, or the briefing alone", () => {
	const briefing = {
		type: "briefing" as const,
		title: "Today",
		sections: [{ kind: "text" as const, title: "Machine", text: "Running", source: "system" }],
	};
	assert.deepEqual(todayBoardBlocks(briefing, []), briefing);
	assert.deepEqual(todayBoardBlocks(briefing, [{ id: "b1" }, { id: "b4" }]), [
		briefing,
		{ type: "include", id: "b1" },
		{ type: "include", id: "b4" },
	]);
	// The blocks read and resolve: an include of a saved board becomes a titled section.
	const read = readBoard(todayBoardBlocks(briefing, [{ id: "b1" }]) as never[]);
	assert.deepEqual(
		readBoard([
			{ type: "briefing", sections: [{ kind: "text", title: "A", text: "B" }] },
			{ type: "include", id: "b1" },
		]).problems,
		[],
	);
	assert.deepEqual(read.problems, []);
});
