import {
	arr,
	bool,
	type ColumnsOf,
	evolveTable,
	int,
	json,
	method,
	nul,
	obj,
	oneOf,
	opt,
	PersonId,
	type RowOf,
	type Static,
	str,
	ThingId,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { PullUrl } from "../../contract.ts";
import { projectsPlugin } from "../../plugin.ts";
import { PULSE_QUIET_STREAK_MAX } from "./cadence.ts";
import { PulseCalendarRule, PulseScheduleInput } from "./calendar.ts";
import { PULSE_CARDS_MAX, PulseCardConfig, PulseCardList, PulseHandoffGrant } from "./cards-contract.ts";
import { PulseEvidence, PulseGoal } from "./evaluate.ts";

export const PULSE_LEASE_MS = 60_000;
export const PULSE_RUNS_KEPT = 40;
export const PULSE_CONCURRENCY = 4;
export const PROJECT_PLANS_MAX = PULSE_CARDS_MAX;
export const OFF = 0;

const ClockTime = int({ min: 0 });
const SlotTime = int({ min: 1 });
const Revision = int({ min: 1 });
const cardKey = { project: ThingId, card: str({ min: 1, max: 80 }) };
const revisionKey = { ...cardKey, revision: Revision };
const RequestId = str({ min: 1, max: 64 });
const scheduled = { slotAt: SlotTime };
const manual = { requestId: RequestId };
const Origin = union([obj(scheduled), obj(manual)]);
const OccurrenceKey = union([obj({ ...revisionKey, ...scheduled }), obj({ ...revisionKey, ...manual })]);
const Token = str({ min: 1, max: 64 });
const Outcome = oneOf("silent", "active", "needs-input", "failed", "missed");
const CardKey = obj(cardKey);
const DispatchWindow = obj({ now: ClockTime, exclude: opt(arr(ThingId, { max: PULSE_CONCURRENCY })) });
const SilentStreak = int({ min: 0, max: PULSE_QUIET_STREAK_MAX });
const cursor = { rule: PulseCalendarRule, slotAt: ClockTime, silentStreak: SilentStreak };
const CalendarState = obj({ revision: Revision, ...cursor });
const CatchUp = obj({ from: SlotTime, through: SlotTime });
const CheckConfig = obj({ workspace: WorkspaceId, actor: PersonId, goal: PulseGoal });
export type PulseCheckConfig = Static<typeof CheckConfig>;
const ClaimedCalendar = union([
	obj({ kind: oneOf("raw") }),
	obj({ kind: oneOf("calendar"), ...cursor, check: opt(CheckConfig) }),
]);
const DeliveryState = oneOf("pending", "blocked", "admitted", "expired");
const deliveryKey = { ...revisionKey, runId: str({ min: 1, max: 100 }) };
const DeliveryClaim = obj({
	key: obj(deliveryKey),
	token: Token,
	resultId: RequestId,
	pull: PullUrl,
	grant: PulseHandoffGrant,
	workspace: WorkspaceId,
});
const result = {
	...revisionKey,
	finishedAt: ClockTime,
	outcome: Outcome,
	evidence: opt(PulseEvidence),
	preview: opt(bool()),
	catchUp: opt(CatchUp),
	delivery: opt(DeliveryState),
};
const Receipt = union([obj({ ...result, ...scheduled }), obj({ ...result, ...manual })]);
const CompletionState = obj({
	revision: Revision,
	finishedAt: ClockTime,
	outcome: Outcome,
	origin: Origin,
	evidence: PulseEvidence,
	paused: bool(),
});

export type PulseCardKey = Static<typeof CardKey>;
export type PulseOccurrence = Static<typeof OccurrenceKey>;
export type ScheduledOccurrence = Extract<PulseOccurrence, { slotAt: number }>;
export type PulseOutcome = Static<typeof Outcome>;

const EnabledV1 = projectsPlugin.table("pulse-enabled", {
	version: 1,
	columns: { project: ThingId, enabled: bool() },
	key: ["project"],
});
export const Enabled = evolveTable(EnabledV1, (table) => table.add("generation", int({ default: 0 })));
const PlansV1 = projectsPlugin.table("pulse-plans", {
	version: 1,
	columns: {
		project: ThingId,
		card: str(),
		revision: int(),
		slotAt: int(),
		dispatchAt: int(),
		token: str(),
		leaseUntil: int(),
	},
	key: ["project", "card"],
	indexes: { by_due: ["dispatchAt"], by_lease: ["leaseUntil"] },
});
const PlansV2 = evolveTable(PlansV1, (table) =>
	table
		.add("manualAt", int({ default: OFF }))
		.add("manualId", str({ default: "" }))
		.add("leasedManual", bool({ default: false })),
);
const PlansV3 = evolveTable(PlansV2, (table) =>
	table.add("rule", opt(json(PulseCalendarRule, { version: 1 }))).add("silentStreak", int({ default: 0 })),
);
const PlansV4 = evolveTable(PlansV3, (table) => table.add("config", opt(json(PulseCardConfig, { version: 1 }))));
const PlansV5 = evolveTable(PlansV4, (table) => table.add("grant", opt(json(PulseHandoffGrant, { version: 1 }))));
export const Plans = evolveTable(PlansV5, (table) => table.add("actor", opt(PersonId)));
export type Plan = RowOf<ColumnsOf<typeof Plans>>;

// Pulse has never served a production store. Do not import the experimental scheduled-only receipts.
const RunsV1 = projectsPlugin.table("pulse-runs", {
	version: 1,
	columns: {
		project: ThingId,
		card: str(),
		revision: int(),
		runId: str(),
		origin: json(Origin, { version: 1 }),
		finishedAt: int(),
		outcome: json(Outcome, { version: 1 }),
	},
	key: ["project", "card", "revision", "runId"],
	indexes: { by_card_end: ["project", "card", "finishedAt"] },
});

const RunsV2 = evolveTable(RunsV1, (table) =>
	table.add("evidence", opt(json(PulseEvidence, { version: 1 }))).add("preview", opt(bool())),
);
const RunsV3 = evolveTable(RunsV2, (table) => table.add("catchUp", opt(json(CatchUp, { version: 1 }))));
export const Runs = evolveTable(RunsV3, (table) => table.add("delivery", opt(json(DeliveryState, { version: 1 }))));

export const Deliveries = projectsPlugin.table("pulse-deliveries", {
	version: 1,
	columns: {
		project: ThingId,
		card: str(),
		revision: int(),
		runId: str(),
		resultId: str(),
		pull: str(),
		generation: int(),
		expiresAt: int(),
		tryAt: int(),
		token: str(),
	},
	key: ["project", "card", "revision", "runId"],
	indexes: { by_try: ["tryAt"] },
});
export type Delivery = RowOf<ColumnsOf<typeof Deliveries>>;

/** The latest completion survives history pruning and is retained after explicit resume. */
export const Completions = projectsPlugin.table("pulse-completions", {
	version: 1,
	columns: {
		project: ThingId,
		card: str(),
		revision: int(),
		origin: json(Origin, { version: 1 }),
		finishedAt: int(),
		outcome: json(Outcome, { version: 1 }),
		evidence: json(PulseEvidence, { version: 1 }),
		paused: bool(),
	},
	key: ["project", "card"],
});

// Server-private. An authorized project lifecycle will own plans and requests; the scheduler owns claims.
export const PulseStore = projectsPlugin.local("pulse-store", {
	version: 8,
	params: {},
	members: {
		deliveryValid: method(obj({ key: obj(deliveryKey), token: Token, now: SlotTime }), bool()),
		takeDelivery: method(obj({ now: SlotTime }), union([DeliveryClaim, nul()])),
		deliveryWake: method(obj({}), union([SlotTime, nul()])),
		finishDelivery: method(
			obj({ key: obj(deliveryKey), token: Token, now: SlotTime, outcome: oneOf("admitted", "blocked", "retry") }),
			bool(),
		),
		listCards: method(obj({ project: ThingId }), PulseCardList),
		setEnabled: method(
			obj({
				project: ThingId,
				enabled: bool(),
				now: ClockTime,
				replacements: arr(obj({ card: cardKey.card, revision: Revision, nextAt: ClockTime }), {
					max: PROJECT_PLANS_MAX,
				}),
			}),
			bool(),
		),
		replacePlan: method(
			obj({ ...cardKey, expectedRevision: int({ min: 0 }), nextAt: ClockTime }),
			union([Revision, nul()]),
		),
		saveCalendar: method(
			obj({
				...cardKey,
				expectedRevision: int({ min: 0 }),
				now: SlotTime,
				schedule: PulseScheduleInput,
				config: opt(PulseCardConfig),
				grant: opt(PulseHandoffGrant),
				actor: opt(PersonId),
			}),
			union([Revision, nul()]),
		),
		armCalendar: method(obj({ ...cardKey, expectedRevision: Revision, now: SlotTime }), union([Revision, nul()])),
		calendarState: method(CardKey, union([CalendarState, nul()])),
		requestCheck: method(obj({ ...revisionKey, now: SlotTime }), union([RequestId, nul()])),
		nextWake: method(DispatchWindow, union([ClockTime, nul()])),
		due: method(DispatchWindow, arr(OccurrenceKey, { max: PULSE_CONCURRENCY })),
		claim: method(obj({ key: OccurrenceKey, now: ClockTime }), union([Token, nul()])),
		renew: method(obj({ key: OccurrenceKey, token: Token, now: ClockTime }), bool()),
		claimedCalendar: method(
			obj({ key: OccurrenceKey, token: Token, now: ClockTime }),
			union([ClaimedCalendar, nul()]),
		),
		settle: method(
			obj({
				key: OccurrenceKey,
				token: Token,
				now: ClockTime,
				outcome: Outcome,
				nextAt: ClockTime,
				evidence: opt(PulseEvidence),
				silentStreak: opt(SilentStreak),
				catchUp: opt(CatchUp),
			}),
			bool(),
		),
		completionState: method(CardKey, union([CompletionState, nul()])),
		resumeCompleted: method(
			obj({ ...cardKey, expectedRevision: Revision, now: ClockTime, nextAt: SlotTime }),
			union([Revision, nul()]),
		),
		history: method(CardKey, arr(Receipt, { max: PULSE_RUNS_KEPT })),
	},
});
