// Indexed schedule rows and transactional settlement adapted from badlogic/pi-roam-automation store.ts at
// c67028500948c8c5cafb14057df8142e53a0e43c. See AUTOMATION-LICENSE for the upstream notice.
import {
	and,
	arr,
	bool,
	eq,
	type FacetHost,
	gt,
	int,
	json,
	lte,
	method,
	nul,
	obj,
	oneOf,
	type PiRoamPrincipal,
	query,
	type Static,
	str,
	ThingId,
	union,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { projectsPlugin } from "../../plugin.ts";

export const PULSE_LEASE_MS = 60_000;
export const PULSE_RUNS_KEPT = 40;
const DUE_PAGE_MAX = 32;
const OFF = 0;

const ClockTime = int({ min: 0 });
const Revision = int({ min: 1 });
const cardKey = { project: ThingId, card: str({ min: 1, max: 80 }) };
const occurrenceKey = { ...cardKey, revision: Revision, slotAt: int({ min: 1 }) };
const CardKey = obj(cardKey);
const OccurrenceKey = obj(occurrenceKey);
const Token = str({ min: 1, max: 64 });
const Outcome = oneOf("silent", "active", "needs-input", "failed", "missed");
const receiptColumns = { ...occurrenceKey, finishedAt: ClockTime, outcome: Outcome };
const Receipt = obj(receiptColumns);

const Plans = projectsPlugin.table("pulse-plans", {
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
	indexes: { by_due: ["dispatchAt"] },
});
const Receipts = projectsPlugin.table("pulse-receipts", {
	version: 1,
	columns: {
		project: ThingId,
		card: str(),
		revision: int(),
		slotAt: int(),
		finishedAt: int(),
		outcome: json(Outcome, { version: 1 }),
	},
	key: ["project", "card", "revision", "slotAt"],
	indexes: { by_card_end: ["project", "card", "finishedAt"] },
});

// Server-private. An authorized project lifecycle will own replacePlan, and the scheduler will own claims.
// A zero slot is disarmed. dispatchAt projects either the next slot or the current lease expiry into the due index.
export const PulseStore = projectsPlugin.local("pulse-store", {
	version: 1,
	params: {},
	members: {
		replacePlan: method(
			obj({ ...cardKey, expectedRevision: int({ min: 0 }), nextAt: ClockTime }),
			union([Revision, nul()]),
		),
		nextWake: method(obj({}), union([ClockTime, nul()])),
		due: method(obj({ now: ClockTime }), arr(OccurrenceKey, { max: DUE_PAGE_MAX })),
		claim: method(obj({ key: OccurrenceKey, now: ClockTime }), union([Token, nul()])),
		renew: method(obj({ key: OccurrenceKey, token: Token, now: ClockTime }), bool()),
		settle: method(
			obj({ key: OccurrenceKey, token: Token, now: ClockTime, outcome: Outcome, nextAt: ClockTime }),
			bool(),
		),
		history: method(CardKey, arr(Receipt, { max: PULSE_RUNS_KEPT })),
	},
});

function primary({ project, card }: Static<typeof CardKey>) {
	return { project, card };
}

function matches(
	plan: { readonly revision: number; readonly slotAt: number } | undefined,
	key: Static<typeof OccurrenceKey>,
) {
	return plan?.revision === key.revision && plan.slotAt === key.slotAt;
}

const armed = query(Plans)
	.where((row) => gt(row.dispatchAt, OFF))
	.orderBy((row) => row.dispatchAt, "asc");
const byCardEnd = ({ project, card }: Static<typeof CardKey>) =>
	query(Receipts)
		.where((row) => and(eq(row.project, project), eq(row.card, card)))
		.orderBy((row) => row.finishedAt, "desc");

export function servePulseStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(PulseStore, (_params, self) => {
		const plans = self.table(Plans);
		const receipts = self.table(Receipts);
		return {
			replacePlan: ({ project, card, expectedRevision, nextAt }, ctx) =>
				self.tx(async (tx) => {
					const plan = await tx.get(plans, { project, card });
					if ((plan?.revision ?? 0) !== expectedRevision) return null;
					const revision = expectedRevision + 1;
					tx.put(plans, {
						project,
						card,
						revision,
						slotAt: nextAt,
						dispatchAt: nextAt,
						token: "",
						leaseUntil: OFF,
					});
					return revision;
				}, ctx),
			nextWake: (_args, ctx) =>
				self.tx(async (tx) => (await tx.page(plans, armed, 1)).items[0]?.dispatchAt ?? null, ctx),
			due: ({ now }, ctx) =>
				self.tx(async (tx) => {
					const ripe = query(Plans)
						.where((row) => and(gt(row.dispatchAt, OFF), lte(row.dispatchAt, now)))
						.orderBy((row) => row.dispatchAt, "asc");
					return (await tx.page(plans, ripe, DUE_PAGE_MAX)).items.map(({ project, card, revision, slotAt }) => ({
						project,
						card,
						revision,
						slotAt,
					}));
				}, ctx),
			claim: ({ key, now }, ctx) =>
				self.tx(async (tx) => {
					const pk = primary(key);
					const plan = await tx.get(plans, pk);
					if (!plan || !matches(plan, key) || plan.slotAt > now || plan.leaseUntil > now) return null;
					const token = uuidv7();
					const leaseUntil = now + PULSE_LEASE_MS;
					tx.update(plans, pk, { token, leaseUntil, dispatchAt: leaseUntil });
					return token;
				}, ctx),
			renew: ({ key, token, now }, ctx) =>
				self.tx(async (tx) => {
					const pk = primary(key);
					const plan = await tx.get(plans, pk);
					if (!plan || !matches(plan, key) || plan.token !== token || plan.leaseUntil <= now) return false;
					const leaseUntil = Math.max(plan.leaseUntil, now + PULSE_LEASE_MS);
					tx.update(plans, pk, { leaseUntil, dispatchAt: leaseUntil });
					return true;
				}, ctx),
			settle: ({ key, token, now, outcome, nextAt }, ctx) =>
				self.tx(async (tx) => {
					const pk = primary(key);
					const plan = await tx.get(plans, pk);
					if (!plan || !matches(plan, key) || plan.token !== token || plan.leaseUntil <= now) return false;
					if (nextAt !== OFF && (nextAt <= now || nextAt <= key.slotAt)) return false;
					const already = await tx.get(receipts, key);
					if (already !== undefined) return false;
					const old = (await tx.page(receipts, byCardEnd(pk), PULSE_RUNS_KEPT)).items.at(PULSE_RUNS_KEPT - 1);
					if (old !== undefined) tx.delete(receipts, { ...pk, revision: old.revision, slotAt: old.slotAt });
					tx.put(receipts, { ...key, finishedAt: now, outcome });
					tx.update(plans, pk, { slotAt: nextAt, dispatchAt: nextAt, token: "", leaseUntil: OFF });
					return true;
				}, ctx),
			history: (key, ctx) =>
				self.tx(async (tx) => (await tx.page(receipts, byCardEnd(key), PULSE_RUNS_KEPT)).items, ctx),
		};
	});
}
