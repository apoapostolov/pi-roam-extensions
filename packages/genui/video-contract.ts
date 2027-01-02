import { method, num, obj, Server, str, union } from "@earendil-works/pi-roam/v1";
import { genuiPlugin } from "./plugin.ts";

export const VideoSearch = genuiPlugin.remote("video-search", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		find: method(
			obj({ target: str({ min: 1, max: 500 }) }),
			union([str(), obj({ name: str(), by: str(), ratio: num(), poster: str() })]),
		),
	},
});
