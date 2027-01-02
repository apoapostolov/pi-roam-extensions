// Live feeds for the Today page: weather (Open-Meteo, no key), stocks (Yahoo Finance through market.ts) and the
// machine's own state. Every feed goes through one small cache with per-source intervals and stale-while-revalidate:
// an old value answers at once while a fresh one is fetched behind it.

import { type MarketPeriod, type PriceSeries, periodFor, pricesFor } from "./market.ts";

export type CacheEntry = { readonly value: unknown; readonly at: number };
export type FeedOptions = {
	readonly fetchImpl?: typeof fetch;
	readonly signal?: AbortSignal;
	readonly weather?: (place: string) => Promise<FeedWeather | string>;
	readonly market?: (symbol: string, range: MarketPeriod) => Promise<PriceSeries | string>;
};

/** One small cache: a value and when it was stored, by key. */
export class FeedCache {
	private readonly entries = new Map<string, CacheEntry>();
	private readonly inflight = new Map<string, Promise<unknown>>();

	/** The stored value and whether it is older than ttlMs; null when nothing is stored. */
	read(key: string, ttlMs: number, nowMs: number): { value: unknown; stale: boolean } | null {
		const entry = this.entries.get(key);
		if (entry === undefined) return null;
		return { value: entry.value, stale: nowMs - entry.at > ttlMs };
	}

	write(key: string, value: unknown, nowMs: number): void {
		this.entries.set(key, { value, at: nowMs });
	}

	clear(): void {
		this.entries.clear();
		this.inflight.clear();
	}

	/**
	 * The value for a key, fresh or stale: a fresh entry answers at once; a stale one answers at once and refreshes
	 * behind (one refresh per key at a time); nothing stored awaits the load. A failed refresh keeps the old value and
	 * is not thrown, so the page never blanks on a bad minute.
	 */
	async value<T>(
		key: string,
		ttlMs: number,
		load: () => Promise<T>,
		nowMs: number,
	): Promise<{ value: T; stale: boolean }> {
		const stored = this.read(key, ttlMs, nowMs);
		const refresh = (): Promise<unknown> => {
			const running = this.inflight.get(key);
			if (running !== undefined) return running;
			const next = load()
				.then((loaded) => {
					this.write(key, loaded, nowMs);
					return loaded;
				})
				.catch(() => undefined)
				.finally(() => {
					this.inflight.delete(key);
				});
			this.inflight.set(key, next);
			return next;
		};
		if (stored !== null) {
			if (stored.stale) void refresh();
			return { value: stored.value as T, stale: stored.stale };
		}
		const loaded = await refresh();
		if (loaded === undefined) return { value: undefined as T, stale: false };
		return { value: loaded as T, stale: false };
	}
}

const WEATHER_CODES: Readonly<Record<string, string>> = {
	"0": "Clear",
	"1": "Mostly clear",
	"2": "Partly cloudy",
	"3": "Overcast",
	"45": "Fog",
	"48": "Freezing fog",
	"51": "Light drizzle",
	"53": "Drizzle",
	"55": "Heavy drizzle",
	"61": "Light rain",
	"63": "Rain",
	"65": "Heavy rain",
	"71": "Light snow",
	"73": "Snow",
	"75": "Heavy snow",
	"77": "Snow grains",
	"80": "Light showers",
	"81": "Showers",
	"82": "Heavy showers",
	"95": "Thunderstorm",
	"96": "Thunderstorm with hail",
	"99": "Heavy hail",
};

/** A WMO weather code as words; an unknown code reads as "Weather". */
export function weatherText(code: unknown): string {
	return WEATHER_CODES[String(code)] ?? "Weather";
}

export type FeedWeather = { place: string; temp: number; condition: string; high: number | null; low: number | null };

type Row = Record<string, unknown>;
const rowOf = (v: unknown): Row => (v !== null && typeof v === "object" ? (v as Row) : {});
const numOf = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Today's weather for a place: geocoded, then its current temperature and the day's high and low (Open-Meteo). */
export async function weatherLoad(place: string, options: FeedOptions = {}): Promise<FeedWeather | string> {
	const doFetch = options.fetchImpl ?? fetch;
	const name = place.trim();
	if (name === "") return "A weather feed needs a place.";
	try {
		const geo = await doFetch(
			`https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(name)}`,
			{
				redirect: "error",
				signal: options.signal ?? AbortSignal.timeout(6000),
			},
		);
		if (!geo.ok) return `Couldn't find ${name} just now (HTTP ${geo.status}).`;
		const found = (rowOf(await geo.json()).results as unknown[] | undefined)?.[0];
		if (found === undefined) return `Couldn't find a place called ${name}.`;
		const spot = rowOf(found);
		const lat = numOf(spot.latitude);
		const lon = numOf(spot.longitude);
		if (lat === null || lon === null) return `Couldn't find a place called ${name}.`;
		const shown = typeof spot.name === "string" && spot.name !== "" ? spot.name : name;
		const forecast = await doFetch(
			`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1`,
			{ redirect: "error", signal: options.signal ?? AbortSignal.timeout(6000) },
		);
		if (!forecast.ok) return `Couldn't get weather for ${shown} just now (HTTP ${forecast.status}).`;
		const json = rowOf(await forecast.json());
		const now = rowOf(json.current);
		const daily = rowOf(json.daily);
		const temp = numOf(now.temperature_2m);
		if (temp === null) return `Couldn't read the weather for ${shown}.`;
		const highs = daily.temperature_2m_max as unknown[] | undefined;
		const lows = daily.temperature_2m_min as unknown[] | undefined;
		return {
			place: shown,
			temp: Math.round(temp),
			condition: weatherText(now.weather_code),
			high: numOf(highs?.[0]),
			low: numOf(lows?.[0]),
		};
	} catch {
		return `Couldn't get weather for ${name} just now (the service did not answer).`;
	}
}

export type FeedQuote = { symbol: string; name: string; current: number | null; pct: number | null };

/** A stock's latest price and its move over the range (Yahoo Finance through market.ts), or the reason there is none. */
export async function quoteLoad(symbol: string, range = "1mo", options: FeedOptions = {}): Promise<FeedQuote | string> {
	const period = periodFor(range);
	const result = await pricesFor(symbol, period, options);
	if (typeof result === "string") return result;
	const series: PriceSeries = result;
	const first = series.closes[0] ?? 0;
	const last = series.closes[series.closes.length - 1] ?? 0;
	const pct = first === 0 ? null : Math.round(((last - first) / first) * 1000) / 10;
	return { symbol: series.symbol, name: series.name, current: series.current, pct };
}

export type FeedSystem = { at: string; uptimeSec: number | null; memoryMb: number | null };

/** The machine's own state at a moment: when, how long the process has run, and its memory in MB (when the runtime
 *  tells us; injectable for tests and other runtimes). */
export function systemLoad(
	readers: { uptime?: () => number; memory?: () => number } = {
		uptime: () =>
			typeof process !== "undefined" && typeof process.uptime === "function" ? process.uptime() : Number.NaN,
		memory: () =>
			typeof process !== "undefined" && typeof process.memoryUsage === "function"
				? process.memoryUsage().rss
				: Number.NaN,
	},
	nowMs = Date.now(),
): FeedSystem {
	let uptimeSec: number | null = null;
	let memoryMb: number | null = null;
	try {
		const up = readers.uptime?.();
		if (typeof up === "number" && Number.isFinite(up)) uptimeSec = Math.round(up);
	} catch {
		uptimeSec = null;
	}
	try {
		const mem = readers.memory?.();
		if (typeof mem === "number" && Number.isFinite(mem)) memoryMb = Math.round(mem / 1048576);
	} catch {
		memoryMb = null;
	}
	return { at: new Date(nowMs).toISOString(), uptimeSec, memoryMb };
}

/** The intervals each source is kept before a refresh behind the page: weather 15 min, stocks 10 min, system 30 s. */
export const FEED_TTL_MS = { weather: 15 * 60 * 1000, stocks: 10 * 60 * 1000, system: 30 * 1000 } as const;
