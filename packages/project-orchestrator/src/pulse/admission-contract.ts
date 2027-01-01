import {
	bool,
	int,
	method,
	obj,
	oneOf,
	Server,
	Session,
	SessionId,
	str,
	ThingId,
	union,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { PullUrl } from "../../contract.ts";
import { projectsPlugin } from "../../plugin.ts";
import { CardId, RequestId, Revision } from "./cards-contract.ts";

export const DeliveryKey = obj({
	project: ThingId,
	card: CardId,
	revision: Revision,
	runId: str({ min: 1, max: 100 }),
});
const DeliveryRequest = obj({
	key: DeliveryKey,
	token: str({ min: 1, max: 64 }),
	destination: ConversationKey,
	resultId: RequestId,
	pull: PullUrl,
});

/** A destination worker rechecks the exact leased intent after it is ready, without acquiring read access. */
export const PulseDeliveryPermit = projectsPlugin.remote("pulse-delivery-permit", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { verify: method(DeliveryRequest, bool()) },
});

/** Internal transport. A person or a peer worker may not bypass the server's Pulse ledger. */
export const PulseAdmission = projectsPlugin.remote("pulse-admission", {
	version: 2,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		admit: method(
			DeliveryRequest,
			union([obj({ kind: oneOf("admitted"), id: int({ min: 1 }) }), obj({ kind: oneOf("busy", "unavailable") })]),
		),
	},
});
