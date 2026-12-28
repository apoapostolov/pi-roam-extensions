// Market history: daily (or intraday) prices for ticker symbols from Yahoo Finance's public chart endpoint.
// Pure helpers (periods, symbol lists, parsing, formatting) are kept apart from the fetch so they can be tested.

import { USER_AGENT } from "./photos-net.ts";

export const MARKET_CHART = "https://query1.finance.yahoo.com/v8/finance/chart/";
export const MARKET_TIMEOUT_MS = 8000;
export const MARKET_SYMBOLS_MAX = 4;

export type MarketPeriod = "1d" | "5d" | "1mo" | "3mo" | "6mo" | "1y" | "2y" | "5y" | "10y";

export const PERIODS: Readonly<Record<MarketPeriod, { readonly range: string; readonly interval: string }>> = {
	"1d": { range: "1d", interval: "5m" },
	"5d": { range: "5d", interval: "15m" },
	"1mo": { range: "1mo", interval: "1d" },
	"3mo": { range: "3mo", interval: "1d" },
	"6mo": { range: "6mo", interval: "1d" },
	"1y": { range: "1y", interval: "1d" },
	"2y": { range: "2y", interval: "1wk" },
	"5y": { range: "5y", interval: "1wk" },
	"10y": { range: "10y", interval: "1wk" },
};

const PERIOD_WORDS: Readonly<Record<string, MarketPeriod>> = {
	day: "1d",
	today: "1d",
	week: "5d",
	month: "1mo",
	quarter: "3mo",
	half: "6mo",
	"half-year": "6mo",
	year: "1y",
	yearly: "1y",
	decade: "10y",
	max: "10y",
	all: "10y",
};

/** A range word or phrase as one of the nine periods; anything else reads as a year. */
export function periodFor(asked: string | undefined): MarketPeriod {
	const word = (asked ?? "").trim().toLowerCase();
	if (word in PERIODS) return word as MarketPeriod;
	if (word in PERIOD_WORDS) return PERIOD_WORDS[word] ?? "1y";
	return "1y";
}

const SYMBOL = /^[A-Za-z0-9^=][A-Za-z0-9.^=-]{0,11}$/;

/** Whether a word can be a ticker: letters, digits and . ^ = - , up to 12, with at least one letter or ^. */
export function isSymbol(word: string): boolean {
	return SYMBOL.test(word) && /[A-Za-z^]/.test(word) && word.replace(/[.^=-]/g, "") !== "";
}

/** The tickers in what the person wrote ("aapl, msft and ^GSPC" -> ["AAPL", "MSFT", "^GSPC"]), at most four. */
export function symbolsIn(asked: string): string[] {
	const out: string[] = [];
	for (const piece of asked.split(/[\s,;]+/)) {
		const word = piece.trim().replace(/,$/, "");
		if (word === "" || word.toLowerCase() === "and") continue;
		const upper = word.toUpperCase();
		if (isSymbol(upper) && !out.includes(upper)) out.push(upper);
		if (out.length === MARKET_SYMBOLS_MAX) break;
	}
	return out;
}

const SIGNS: Readonly<Record<string, string>> = { USD: "$", EUR: "\u20ac", GBP: "\u00a3", JPY: "\u00a5" };

export function currencySign(code: string): string {
	return SIGNS[code.toUpperCase()] ?? code;
}

export type PriceSeries = {
	readonly symbol: string;
	readonly name: string;
	readonly currency: string;
	readonly current: number | null;
	readonly labels: string[];
	readonly closes: number[];
};

type Row = Record<string, unknown>;
const rowOf = (value: unknown): Row => (value !== null && typeof value === "object" ? (value as Row) : {});
const numOf = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** Yahoo's chart answer as a price series, or a sentence saying why there is none. Points with a missing close are
 *  dropped; labels are dates (with the time when the range is intraday). */
export function parseChart(json: unknown, fallbackSymbol: string): PriceSeries | string {
	const result = (rowOf(rowOf(json).chart).result as unknown[] | undefined)?.[0];
	if (result === undefined) {
		const err = rowOf(rowOf(rowOf(json).chart).error);
		const what = typeof err.description === "string" ? err.description : "no data";
		return `Couldn't find prices for ${fallbackSymbol} (${what}).`;
	}
	const row = rowOf(result);
	const meta = rowOf(row.meta);
	const symbol = typeof meta.symbol === "string" && meta.symbol !== "" ? meta.symbol : fallbackSymbol;
	const name =
		typeof meta.shortName === "string" ? meta.shortName : typeof meta.longName === "string" ? meta.longName : "";
	const currency = typeof meta.currency === "string" ? meta.currency : "";
	const stamps = Array.isArray(row.timestamp) ? (row.timestamp as unknown[]) : [];
	const quote = rowOf((rowOf(row.indicators).quote as unknown[] | undefined)?.[0]);
	const closesRaw = Array.isArray(quote.close) ? (quote.close as unknown[]) : [];
	const stampsKept: number[] = [];
	const closes: number[] = [];
	for (let i = 0; i < closesRaw.length && i < stamps.length; i++) {
		const close = numOf(closesRaw[i]);
		const stamp = numOf(stamps[i]);
		if (close === null || stamp === null) continue;
		stampsKept.push(stamp);
		closes.push(Math.round(close * 10000) / 10000);
	}
	if (closes.length === 0) return `Not enough price data for ${symbol}.`;
	const dates = stampsKept.map((stamp) => new Date(stamp * 1000).toISOString());
	const uniqueDates = new Set(dates.map((date) => date.slice(0, 10))).size === dates.length;
	const labels = dates.map((date) => (uniqueDates ? date.slice(0, 10) : date.slice(0, 16).replace("T", " ")));
	const current = numOf(meta.regularMarketPrice) ?? closes[closes.length - 1] ?? null;
	return { symbol, name, currency, current, labels, closes };
}

/** Downsample long series to at most `most` points, always keeping the first and last. */
export function thin(
	labels: readonly string[],
	closes: readonly number[],
	most = 60,
): { labels: string[]; closes: number[] } {
	const n = closes.length;
	if (n <= most) return { labels: [...labels], closes: [...closes] };
	const step = (n - 1) / (most - 1);
	const outLabels: string[] = [];
	const outCloses: number[] = [];
	for (let i = 0; i < most; i++) {
		const at = Math.round(i * step);
		outLabels.push(labels[at] ?? "");
		outCloses.push(closes[at] ?? 0);
	}
	return { labels: outLabels, closes: outCloses };
}

/** One series as lines of text: a header with the move over the range, then `date close` pairs. */
export function seriesText(series: PriceSeries, range: MarketPeriod): string {
	const first = series.closes[0] ?? 0;
	const last = series.closes[series.closes.length - 1] ?? 0;
	const pct = first === 0 ? 0 : Math.round(((last - first) / first) * 1000) / 10;
	const sign = pct > 0 ? "+" : "";
	const lines = [
		`${series.symbol + (series.name === "" ? "" : ` — ${series.name}`)} (${series.currency} ${currencySign(series.currency)}, ${range})`,
		`Now ${series.current ?? last}${currencySign(series.currency)}; ${series.closes.length} closes from ${first} to ${last} (${sign}${pct}%)`,
	];
	const points = thin(series.labels, series.closes);
	lines.push(points.labels.map((label, i) => `${label}: ${points.closes[i]}`).join(", "));
	return lines.join("\n");
}

export type MarketOptions = { readonly fetchImpl?: typeof fetch; readonly signal?: AbortSignal };

/** Prices for one ticker over one period from Yahoo Finance, or a sentence saying why there are none. */
export async function pricesFor(
	symbol: string,
	range: MarketPeriod,
	options: MarketOptions = {},
): Promise<PriceSeries | string> {
	const doFetch = options.fetchImpl ?? fetch;
	const period = PERIODS[range];
	const url = `${MARKET_CHART + encodeURIComponent(symbol)}?range=${period.range}&interval=${period.interval}`;
	const own = AbortSignal.timeout(MARKET_TIMEOUT_MS);
	const signal = options.signal === undefined ? own : AbortSignal.any([options.signal, own]);
	let json: unknown;
	try {
		const response = await doFetch(url, {
			headers: { Accept: "application/json", "User-Agent": USER_AGENT },
			signal,
		});
		if (!response.ok)
			return `Couldn't get prices for ${symbol} just now (HTTP ${response.status}). Try again in a minute.`;
		json = await response.json();
	} catch {
		return `Couldn't get prices for ${symbol} just now (the market service did not answer). Try again in a minute.`;
	}
	return parseChart(json, symbol);
}

/** The whole answer for a request: each ticker's series as text, or the reason one has none. */
export async function marketHistory(
	asked: string,
	askedRange: string | undefined,
	options: MarketOptions = {},
): Promise<string> {
	const symbols = symbolsIn(asked);
	if (symbols.length === 0) return "Name at least one ticker, like AAPL or ^GSPC.";
	const range = periodFor(askedRange);
	const parts: string[] = [];
	for (const symbol of symbols) {
		const result = await pricesFor(symbol, range, options);
		parts.push(typeof result === "string" ? result : seriesText(result, range));
	}
	return parts.join("\n\n");
}
