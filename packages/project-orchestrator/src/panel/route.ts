// The panel's piece of the address: none, `context`, `skills`, `files`, `pulse`, `machines`, `settings` or
// `thread/<conversation>`, checked. A removed custom-view piece (`view/<id>`) is refused as malformed, so the host
// lands the panel on its start, the threads.

import { checkValue } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import type { ThreadsSpot } from "../../contract.web.ts";

export const threadsRoute: RouteShape<ThreadsSpot> = {
	parse: ([first, key, ...inner]) => {
		if (first === undefined) return { value: undefined, inner: [] };
		if (
			(first === "context" ||
				first === "skills" ||
				first === "files" ||
				first === "pulse" ||
				first === "machines" ||
				first === "settings") &&
			key === undefined
		)
			return { value: { kind: first }, inner: [] };
		if (first !== "thread" || key === undefined || checkValue(ConversationKey, key) !== undefined) return undefined;
		return { value: { kind: "thread", conversation: key as ConversationKey }, inner };
	},
	format: (spot) => {
		if (spot === undefined) return [];
		if (spot.kind === "thread") return ["thread", spot.conversation];
		return [spot.kind];
	},
};
