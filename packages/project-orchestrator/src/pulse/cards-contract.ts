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
import { PulseGoal } from "./evaluate.ts";

export const PULSE_CARDS_MAX = 32;
const Name = str({ min: 1, max: 100 });
const CardId = str({ min: 1, max: 80 });
const Revision = int({ min: 1 });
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
	rule: PulseCalendarRule,
	slotAt: int({ min: 0 }),
});
export const PulseCardList = obj({ enabled: bool(), cards: arr(Card, { max: PULSE_CARDS_MAX }) });
export type PulseCardList = Static<typeof PulseCardList>;

/** A separate server surface: using Pulse does not change the ProjectKind or ThreadRoles fingerprints. */
export const PulseCards = projectsPlugin.remote("pulse-cards", {
	version: 2,
	params: { workspace: WorkspaceId, project: ThingId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		list: method(obj({}), obj({ enabled: bool(), canEdit: bool(), cards: arr(Card, { max: PULSE_CARDS_MAX }) })),
		save: method(SaveCard, union([CardRevision, nul()])),
		arm: method(CardRevision, union([Revision, nul()])),
		setEnabled: method(obj({ enabled: bool() }), bool()),
		checkNow: method(CardRevision, union([str({ min: 1, max: 64 }), nul()])),
	},
});
