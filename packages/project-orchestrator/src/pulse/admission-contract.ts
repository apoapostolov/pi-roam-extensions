import { int, method, obj, oneOf, Session, SessionId, str, union } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { PullUrl } from "../../contract.ts";
import { projectsPlugin } from "../../plugin.ts";

/** Internal transport. A person or a peer worker may not bypass the server's Pulse ledger. */
export const PulseAdmission = projectsPlugin.remote("pulse-admission", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		admit: method(
			obj({ destination: ConversationKey, resultId: str({ min: 1, max: 64 }), pull: PullUrl }),
			union([obj({ kind: oneOf("admitted"), id: int({ min: 1 }) }), obj({ kind: oneOf("busy", "unavailable") })]),
		),
	},
});
