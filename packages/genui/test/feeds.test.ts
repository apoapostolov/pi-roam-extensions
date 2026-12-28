import assert from "node:assert/strict";
import { it } from "node:test";
import { FEED_TTL_MS, FeedCache, quoteLoad, systemLoad, weatherLoad, weatherText } from "../feeds.ts";

const weatherJson = {
	current: { temperature_2m: 20.6, weather_code: 2 },
	daily: { temperature_2m_max: [24.2], temperature_2m_min: [13.1] },
};
const geoJson = { results: [{ name: "Lisbon", latitude: 38.72, longitude: -9.14 }] };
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

it("weatherText maps WMO codes and falls back to Weather", () => {
	assert.equal(weatherText(0), "Clear");
	assert.equal(weatherText(2), "Partly cloudy");
	assert.equal(weatherText(63), "Rain");
	assert.equal(weatherText(95), "Thunderstorm");
	assert.equal(weatherText(999), "Weather");
});

it("the cache serves fresh, stale-while-revalidate and awaits cold loads", async () => {
	const cache = new FeedCache();
	let calls = 0;
	const load = async () => `v${++calls}`;
	const cold = await cache.value("k", 100, load, 1000);
	assert.deepEqual(cold, { value: "v1", stale: false });
	assert.equal(calls, 1);
	const fresh = await cache.value("k", 100, load, 1050);
	assert.deepEqual(fresh, { value: "v1", stale: false });
	assert.equal(calls, 1);
	const stale = await cache.value("k", 100, load, 1200);
	assert.deepEqual(stale, { value: "v1", stale: true });
	await new Promise((done) => setTimeout(done, 0));
	assert.equal(calls, 2);
	const reread = cache.read("k", 100, 1210);
	assert.equal(reread?.value, "v2");
	assert.equal(cache.read("none", 100, 1210), null);
	cache.clear();
	assert.equal(cache.read("k", 100, 1210), null);
});

it("a failing load answers undefined when cold and keeps the old value when stale", async () => {
	const cache = new FeedCache();
	const failed = async (): Promise<string> => {
		throw new Error("down");
	};
	assert.deepEqual(await cache.value("k", 10, failed, 100), { value: undefined, stale: false });
	cache.write("k", "old", 100);
	const stale = await cache.value("k", 10, failed, 200);
	assert.deepEqual(stale, { value: "old", stale: true });
	await new Promise((done) => setTimeout(done, 0));
	assert.equal(cache.read("k", 10, 300)?.value, "old");
});

it("weatherLoad geocodes and reads the forecast; refusals name the problem", async () => {
	const calls: string[] = [];
	const fake = (async (url: unknown) => {
		const address = String(url);
		calls.push(address);
		if (address.includes("geocoding-api.open-meteo.com"))
			return new Response(JSON.stringify(geoJson), { status: 200 });
		return new Response(JSON.stringify(weatherJson), { status: 200 });
	}) as unknown as typeof fetch;
	const weather = await weatherLoad("lisbon", { fetchImpl: fake });
	assert.ok(typeof weather !== "string");
	if (typeof weather === "string") return;
	assert.deepEqual(weather, { place: "Lisbon", temp: 21, condition: "Partly cloudy", high: 24.2, low: 13.1 });
	assert.match(calls[0] ?? "", /^https:\/\/geocoding-api\.open-meteo\.com\/v1\/search\?count=1&name=lisbon$/);
	assert.match(calls[1] ?? "", /^https:\/\/api\.open-meteo\.com\/v1\/forecast\?latitude=38\.72&longitude=-9\.14/);
	assert.equal(await weatherLoad("  ", { fetchImpl: fake }), "A weather feed needs a place.");
	const noPlace = (async () =>
		new Response(JSON.stringify({ results: [] }), { status: 200 })) as unknown as typeof fetch;
	assert.equal(await weatherLoad("Atlantis", { fetchImpl: noPlace }), "Couldn't find a place called Atlantis.");
	const http500 = (async () => new Response("", { status: 500 })) as unknown as typeof fetch;
	assert.equal(await weatherLoad("Lisbon", { fetchImpl: http500 }), "Couldn't find Lisbon just now (HTTP 500).");
	const down = (async () => {
		throw new Error("down");
	}) as unknown as typeof fetch;
	assert.match(String(await weatherLoad("Lisbon", { fetchImpl: down })), /did not answer/);
});

it("quoteLoad gives the latest price and the move over the range", async () => {
	const fake = (async () => new Response(JSON.stringify(marketJson), { status: 200 })) as unknown as typeof fetch;
	const quote = await quoteLoad("AAPL", "1mo", { fetchImpl: fake });
	assert.ok(typeof quote !== "string");
	if (typeof quote === "string") return;
	assert.deepEqual(quote, { symbol: "AAPL", name: "Apple Inc.", current: 189.5, pct: 5.6 });
	const fail = (async () => new Response("", { status: 404 })) as unknown as typeof fetch;
	assert.match(String(await quoteLoad("AAPL", "1mo", { fetchImpl: fail })), /Couldn't get prices for AAPL/i);
});

it("systemLoad reads uptime and memory or leaves them unknown, and ttl values are set", () => {
	const feed = systemLoad({ uptime: () => 123.4, memory: () => 104857600 }, 0);
	assert.deepEqual(feed, { at: "1970-01-01T00:00:00.000Z", uptimeSec: 123, memoryMb: 100 });
	const blank = systemLoad({
		uptime: () => {
			throw new Error("no");
		},
		memory: () => Number.NaN,
	});
	assert.equal(blank.uptimeSec, null);
	assert.equal(blank.memoryMb, null);
	assert.ok(FEED_TTL_MS.weather > FEED_TTL_MS.stocks && FEED_TTL_MS.stocks > FEED_TTL_MS.system);
});
