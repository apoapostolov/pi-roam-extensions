import {
	arr,
	bool,
	int,
	method,
	nul,
	obj,
	oneOf,
	opt,
	PersonId,
	Server,
	type Static,
	str,
	ThingId,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { projectsPlugin } from "../../plugin.ts";
import { PulseCalendarRule, PulseScheduleInput } from "./calendar.ts";
import { PulseEvidence, PulseGoal } from "./evaluate.ts";

export const PULSE_CARDS_MAX = 32;
export const PULSE_RUNS_KEPT = 40;
const Name = str({ min: 1, max: 100 });
export const CardId = str({ min: 1, max: 80 });
export const Revision = int({ min: 1 });
export const ClockTime = int({ min: 0 });
export const SlotTime = int({ min: 1 });
export const RequestId = str({ min: 1, max: 64 });
export const ScheduledOrigin = { slotAt: SlotTime };
export const ManualOrigin = { requestId: RequestId };
export const Outcome = oneOf("silent", "active", "needs-input", "failed", "missed");
export const DeliveryState = oneOf("pending", "blocked", "admitted", "expired");
export const CatchUp = obj({ from: SlotTime, through: SlotTime });
const result = {
	project: ThingId,
	card: CardId,
	revision: Revision,
	finishedAt: ClockTime,
	outcome: Outcome,
	evidence: opt(PulseEvidence),
	preview: opt(bool()),
	catchUp: opt(CatchUp),
	delivery: opt(DeliveryState),
};
export const PulseHistory = arr(union([obj({ ...result, ...ScheduledOrigin }), obj({ ...result, ...ManualOrigin })]), {
	max: PULSE_RUNS_KEPT,
});
export type PulseHistory = Static<typeof PulseHistory>;
const EditFields = { name: Name, goal: PulseGoal, schedule: PulseScheduleInput, handoff: opt(bool()) };
const CardRevision = obj({ card: CardId, revision: Revision });
const SaveCard = union([
	obj({ kind: oneOf("create"), ...EditFields }),
	obj({ kind: oneOf("edit"), card: CardId, expectedRevision: Revision, ...EditFields }),
]);

// Stored in the same revision as the calendar and dispatch cursor, not in ProjectKind.
export const PulseHandoffGrant = obj({ person: PersonId, destination: ConversationKey });
export const PulseCardConfig = obj({ workspace: WorkspaceId, name: Name, goal: PulseGoal });
const Card = obj({
	card: CardId,
	revision: Revision,
	name: Name,
	goal: PulseGoal,
	handoff: bool(),
	paused: opt(oneOf("manual", "completed")),
	rule: PulseCalendarRule,
	slotAt: int({ min: 0 }),
});
export const PulseCardList = obj({ enabled: bool(), cards: arr(Card, { max: PULSE_CARDS_MAX }) });
export type PulseCardList = Static<typeof PulseCardList>;

/** A separate server surface: using Pulse does not change the ProjectKind or ThreadRoles fingerprints. */
export const PulseCards = projectsPlugin.remote("pulse-cards", {
	version: 3,
	params: { workspace: WorkspaceId, project: ThingId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		list: method(obj({}), obj({ enabled: bool(), canEdit: bool(), cards: arr(Card, { max: PULSE_CARDS_MAX }) })),
		save: method(SaveCard, union([CardRevision, nul()])),
		arm: method(CardRevision, union([Revision, nul()])),
		pause: method(CardRevision, union([Revision, nul()])),
		remove: method(CardRevision, bool()),
		history: method(obj({ card: CardId }), PulseHistory),
		setEnabled: method(obj({ enabled: bool() }), bool()),
		checkNow: method(CardRevision, union([RequestId, nul()])),
	},
});
