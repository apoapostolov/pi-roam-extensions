// Two unseeded connections: each policy judgement names exactly one Open-Meteo endpoint.
import {
	type Ctx,
	constant,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	type ThingId,
	until,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { policyRefusal, runBlock, ThingBlocks, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	WEATHER_FORECAST_URL,
	WEATHER_GEOCODING_URL,
	WeatherForecastInput,
	WeatherForecastKind,
	WeatherGeocodingInput,
	WeatherGeocodingKind,
} from "./connection-contract.ts";

export { WeatherForecastKind, WeatherGeocodingKind } from "./connection-contract.ts";

const GEO_URL = WEATHER_GEOCODING_URL;
const FORECAST_URL = WEATHER_FORECAST_URL;
const geoRuns = () => ({ kind: "url" as const, url: GEO_URL });
const forecastRuns = () => ({ kind: "url" as const, url: FORECAST_URL });
export function serveWeatherConnections(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, WeatherGeocodingKind, {
		policy: {
			restrict: {
				runs: {
					prepared: WeatherGeocodingInput,
					prepare: async (input) => input,
					runsOf: geoRuns,
					recover: async (thing, ctx) => {
						const things = await ctx.get(Things, {});
						if ((await things.judgedRow({ thing }, ctx)) === null) return;
						const { token } = await things.markRuns({ thing }, ctx);
						await things.settleRuns({ thing, token, current: { kind: "known", runs: geoRuns() } }, ctx);
					},
				},
			},
		},
		implement: () => ({ endpoint: () => constant(GEO_URL) }),
	});
	thingServer(host, WeatherForecastKind, {
		policy: {
			restrict: {
				runs: {
					prepared: WeatherForecastInput,
					prepare: async (input) => input,
					runsOf: forecastRuns,
					recover: async (thing, ctx) => {
						const things = await ctx.get(Things, {});
						if ((await things.judgedRow({ thing }, ctx)) === null) return;
						const { token } = await things.markRuns({ thing }, ctx);
						await things.settleRuns({ thing, token, current: { kind: "known", runs: forecastRuns() } }, ctx);
					},
				},
			},
		},
		implement: () => ({ endpoint: () => constant(FORECAST_URL) }),
	});
}

type WeatherEndpoint = "geocoding" | "forecast";
const facts = (endpoint: WeatherEndpoint) =>
	endpoint === "geocoding"
		? { kind: WeatherGeocodingKind.name, runs: geoRuns() }
		: { kind: WeatherForecastKind.name, runs: forecastRuns() };

export async function checkWeatherConnection(
	thing: ThingId,
	endpoint: WeatherEndpoint,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const { kind, runs } = facts(endpoint);
	const blocks = await ctx.get(ThingBlocks, { thing, kind });
	const block = runBlock(blocks.judged.value, runs);
	if (block !== undefined) throw policyRefusal(kind, block);
}

/** A GET to the selected fixed endpoint, under its live policy and the caller's cancellation. */
export async function fetchWeatherConnection(
	thing: ThingId,
	endpoint: WeatherEndpoint,
	url: string,
	ctx: Ctx<PiRoamPrincipal>,
	signal?: AbortSignal,
): Promise<Response> {
	const { kind, runs } = facts(endpoint);
	const target = new URL(url);
	if (`${target.origin}${target.pathname}` !== runs.url || target.username !== "" || target.password !== "")
		throw invalid("args", "genui: invalid weather endpoint");
	const blocks = await ctx.get(ThingBlocks, { thing, kind });
	const check = () => {
		const block = runBlock(blocks.judged.value, runs);
		if (block !== undefined) throw policyRefusal(kind, block);
	};
	check();
	const watch = withCancel(ctx);
	const abort = new AbortController();
	const timeout = setTimeout(() => abort.abort(), 6000);
	const cancel = () => abort.abort();
	ctx.abortSignal?.addEventListener("abort", cancel, { once: true });
	signal?.addEventListener("abort", cancel, { once: true });
	if (ctx.abortSignal?.aborted || signal?.aborted) abort.abort();
	const changed = until(blocks.judged, (judged) => runBlock(judged, runs) !== undefined, watch.context)
		.then(() => abort.abort())
		.catch(() => abort.abort());
	try {
		const response = await fetch(target.href, { redirect: "error", signal: abort.signal });
		const body = await response.text();
		check();
		return new Response(body, {
			status: response.status,
			statusText: response.statusText,
			headers: response.headers,
		});
	} finally {
		watch.cancel();
		clearTimeout(timeout);
		ctx.abortSignal?.removeEventListener("abort", cancel);
		signal?.removeEventListener("abort", cancel);
		await changed;
	}
}
