import assert from "node:assert/strict";
import { it } from "node:test";
import {
	currencySign,
	isSymbol,
	marketHistory,
	parseChart,
	periodFor,
	pricesFor,
	seriesText,
	symbolsIn,
	thin,
} from "../market.ts";

const CHART = {
	chart: {
		result: [
			{
				meta: { symbol: "AAPL", shortName: "Apple Inc.", currency: "USD", regularMarketPrice: 189.5 },
				timestamp: [1704153600, 1704240000, 1704326400],
				indicators: { quote: [{ close: [185.14, null, 188.2] }] },
			},
		],
		error: null,
	},
};

it("periods, symbols and currency signs", () => {
	assert.equal(periodFor("1y"), "1y");
	assert.equal(periodFor("year"), "1y");
	assert.equal(periodFor("Quarter"), "3mo");
	assert.equal(periodFor("max"), "10y");
	assert.equal(periodFor("weird"), "1y");
	assert.equal(isSymbol("AAPL"), true);
	assert.equal(isSymbol("^GSPC"), true);
	assert.equal(isSymbol("BRK.B"), true);
	assert.equal(isSymbol("..."), false);
	assert.equal(isSymbol("a"), true);
	assert.equal(isSymbol("aaplaplaplapla"), false);
	assert.deepEqual(symbolsIn("aapl, msft and ^gspc"), ["AAPL", "MSFT", "^GSPC"]);
	assert.deepEqual(symbolsIn("a, b, c, d, e"), ["A", "B", "C", "D"]);
	assert.equal(currencySign("USD"), "$");
	assert.equal(currencySign("EUR"), "\u20ac");
	assert.equal(currencySign("SEK"), "SEK");
});

it("parseChart reads the series, drops missing closes and labels dates", () => {
	const series = parseChart(CHART, "AAPL");
	assert.ok(typeof series !== "string");
	if (typeof series === "string") return;
	assert.equal(series.symbol, "AAPL");
	assert.equal(series.name, "Apple Inc.");
	assert.equal(series.currency, "USD");
	assert.deepEqual(series.closes, [185.14, 188.2]);
	assert.equal(series.labels.length, 2);
	assert.match(series.labels[0] ?? "", /^\d{4}-\d{2}-\d{2}$/);
	assert.equal(series.current, 189.5);
	assert.match(
		parseChart({ chart: { result: null, error: { description: "Not Found" } } }, "XYZ") as string,
		/Couldn't find prices for XYZ \(Not Found\)/,
	);
	assert.match(
		parseChart(
			{ chart: { result: [{ meta: {}, timestamp: [], indicators: { quote: [{ close: [] }] } }] } },
			"XYZ",
		) as string,
		/Not enough price data for XYZ/,
	);
});

it("thin keeps the ends; seriesText and marketHistory describe the answer", async () => {
	const many = Array.from({ length: 100 }, (_, i) => i + 1);
	const cut = thin(
		many.map((v) => `d${v}`),
		many,
		10,
	);
	assert.equal(cut.closes.length, 10);
	assert.equal(cut.closes[0], 1);
	assert.equal(cut.closes[9], 100);
	const series = parseChart(CHART, "AAPL");
	assert.ok(typeof series !== "string");
	if (typeof series === "string") return;
	const text = seriesText(series, "1y");
	assert.match(text, /^AAPL — Apple Inc\. \(USD \$, 1y\)/);
	assert.match(text, /Now 189\.5\$; 2 closes from 185\.14 to 188\.2 \(\+1\.7%\)/);
	const requested: string[] = [];
	const fakeFetch = (async (url: string) => {
		requested.push(String(url));
		return new Response(JSON.stringify(CHART), { status: 200, headers: { "content-type": "application/json" } });
	}) as unknown as typeof fetch;
	const answer = await marketHistory("aapl", "year", { fetchImpl: fakeFetch });
	assert.equal(requested.length, 1);
	assert.match(
		requested[0] ?? "",
		/^https:\/\/query1\.finance\.yahoo\.com\/v8\/finance\/chart\/AAPL\?range=1y&interval=1d$/,
	);
	assert.match(answer, /AAPL — Apple Inc\./);
	const failing = (async () => new Response("no", { status: 429 })) as unknown as typeof fetch;
	assert.match(String(await pricesFor("AAPL", "1y", { fetchImpl: failing })), /HTTP 429/);
	const throwing = (async () => {
		throw new Error("down");
	}) as unknown as typeof fetch;
	assert.match(String(await pricesFor("AAPL", "1y", { fetchImpl: throwing })), /did not answer/);
	assert.match(await marketHistory("!!", undefined, { fetchImpl: fakeFetch }), /Name at least one ticker/);
});
