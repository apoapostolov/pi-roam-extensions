import {
	allow,
	constant,
	deny,
	type FacetHost,
	invalid,
	ManagedThingsList,
	type PiRoamPrincipal,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import { weatherLoad } from "./feeds.ts";
import {
	checkWeatherConnection,
	fetchWeatherConnection,
	WeatherForecastKind,
	WeatherGeocodingKind,
} from "./weather-connection.ts";
import { WeatherSearch } from "./weather-contract.ts";

/** Resolve both endpoints from the worker's session as the server, including blocked rows. */
export function serveWeatherSearch(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		WeatherSearch,
		(_params, principal, _admitted, self) => {
			if (principal.kind !== "worker") throw invalid("args", "genui: worker required");
			const geocoding = self.get(ManagedThingsList, {
				workspace: principal.session,
				kind: WeatherGeocodingKind.name,
				from: "",
			});
			const forecast = self.get(ManagedThingsList, {
				workspace: principal.session,
				kind: WeatherForecastKind.name,
				from: "",
			});
			return {
				find: async ({ place }, ctx) => {
					const nearest = async (list: typeof geocoding, name: string): Promise<ThingId> => {
						const watch = await list.list.watch(ctx);
						let rows: typeof watch.value.rows;
						try {
							rows = watch.value.rows.filter((row) => !row.hidden);
						} finally {
							await watch.stop();
						}
						const last = rows.at(-1);
						if (last === undefined) throw invalid("args", `genui: no weather ${name} connection`);
						if (rows.filter((row) => row.level === last.level).length !== 1)
							throw invalid("args", `genui: ambiguous weather ${name} connections`);
						return last.thing;
					};
					const geo = await nearest(geocoding, "geocoding");
					const weather = await nearest(forecast, "forecast");
					await checkWeatherConnection(geo, "geocoding", ctx);
					await checkWeatherConnection(weather, "forecast", ctx);
					const fetchImpl: typeof fetch = async (input, init) => {
						await checkWeatherConnection(geo, "geocoding", ctx);
						await checkWeatherConnection(weather, "forecast", ctx);
						const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
						const endpoint =
							new URL(url).origin === "https://geocoding-api.open-meteo.com" ? "geocoding" : "forecast";
						return fetchWeatherConnection(
							endpoint === "geocoding" ? geo : weather,
							endpoint,
							url,
							ctx,
							init?.signal ?? undefined,
						);
					};
					const result = await weatherLoad(place, { fetchImpl, signal: ctx.abortSignal });
					await checkWeatherConnection(geo, "geocoding", ctx);
					await checkWeatherConnection(weather, "forecast", ctx);
					return result;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "worker" ? allow({}) : deny("genui: weather is for a session's agents")),
		},
	);
}
