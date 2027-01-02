import { method, nul, num, obj, Server, str, union } from "@earendil-works/pi-roam/v1";
import { genuiPlugin } from "./plugin.ts";

/** A session worker's weather request, performed under its scoped server-side connections. */
export const WeatherSearch = genuiPlugin.remote("weather-search", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		find: method(
			obj({ place: str({ min: 1, max: 80 }) }),
			union([
				str(),
				obj({
					place: str(),
					temp: num(),
					condition: str(),
					high: union([num(), nul()]),
					low: union([num(), nul()]),
				}),
			]),
		),
	},
});
