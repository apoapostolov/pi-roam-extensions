import { arr, method, nul, num, obj, Server, str, union } from "@earendil-works/pi-roam/v1";
import { genuiPlugin } from "./plugin.ts";

/** A ticker search performed by the server under the session's scoped connection. */
export const MarketSearch = genuiPlugin.remote("market-search", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		find: method(
			obj({ symbol: str({ min: 1, max: 12 }), range: str({ max: 20 }) }),
			union([
				str(),
				obj({
					symbol: str(),
					name: str(),
					currency: str(),
					current: union([num(), nul()]),
					labels: arr(str()),
					closes: arr(num()),
				}),
			]),
		),
	},
});
