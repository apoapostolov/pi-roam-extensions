// Indexed schedule rows and transactional settlement adapted from badlogic/pi-roam-automation store.ts at
// c67028500948c8c5cafb14057df8142e53a0e43c. See AUTOMATION-LICENSE for the upstream notice.
import {
	and,
	arr,
	bool,
	eq,
	type FacetHost,
	gt,
	inArray,
	int,
	json,
	lte,
	method,
	not,
	nul,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	query,
	type Static,
	str,
	ThingId,
	type Tx,
	union,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { projectsPlugin } from "../../plugin.ts";

export const PULSE_LEASE_MS = 60_000;
export const PULSE_RUNS_KEPT = 40;
export const PULSE_CONCURRENCY = 4;
const PROJECT_PLANS_MAX = 32;
const OFF = 0;

const ClockTime = int({ min: 0 });
const Revision = int({ min: 1 });
const cardKey = { project: ThingId, card: str({ min: 1, max: 80 }) };
const occurrenceKey = { ...cardKey, revision: Revision, slotAt: int({ min: 1 }) };
const CardKey = obj(cardKey);
const OccurrenceKey = obj(occurrenceKey);
const Token = str({ min: 1, max: 64 });
const Outcome = oneOf("silent", "active", "needs-input", "failed", "missed");
export type PulseOccurrence = Static<typeof OccurrenceKey>;
export type PulseOutcome = Static<typeof Outcome>;
const DispatchWindow = obj({ now: ClockTime, exclude: opt(arr(ThingId, { max: PULSE_CONCURRENCY })) });
const receiptColumns = { ...occurrenceKey, finishedAt: ClockTime, outcome: Outcome };
const Receipt = obj(receiptColumns);

const Enabled = projectsPlugin.table("pulse-enabled", {
	version: 1,
	columns: { project: ThingId, enabled: bool() },
	key: ["project"],
});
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
	indexes: { by_due: ["dispatchAt"], by_lease: ["leaseUntil"] },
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
		nextWake: method(DispatchWindow, union([ClockTime, nul()])),
		due: method(DispatchWindow, arr(OccurrenceKey, { max: PULSE_CONCURRENCY })),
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

function dispatchOrder(excluded: readonly ThingId[], through?: number) {
	return query(Plans)
		.where((row) =>
			and(
				gt(row.dispatchAt, OFF),
				...(through === undefined ? [] : [lte(row.dispatchAt, through)]),
				...(excluded.length === 0 ? [] : [not(inArray(row.project, excluded))]),
			),
		)
		.orderBy((row) => row.dispatchAt, "asc");
}
const byCardEnd = ({ project, card }: Static<typeof CardKey>) =>
	query(Receipts)
		.where((row) => and(eq(row.project, project), eq(row.card, card)))
		.orderBy((row) => row.finishedAt, "desc");

export function servePulseStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(PulseStore, (_params, self) => {
		const plans = self.table(Plans);
		const receipts = self.table(Receipts);
		const switches = self.table(Enabled);
		const projectPlans = async (tx: Tx, project: ThingId) =>
			(
				await tx.page(
					plans,
					query(Plans).where((row) => eq(row.project, project)),
					PROJECT_PLANS_MAX,
				)
			).items;
		const active = async (tx: Tx, now: number) =>
			(
				await tx.page(
					plans,
					query(Plans)
						.where((row) => gt(row.leaseUntil, now))
						.orderBy((row) => row.leaseUntil, "asc"),
					PULSE_CONCURRENCY,
				)
			).items;
		return {
			setEnabled: ({ project, enabled, now, replacements }, ctx) =>
				self.tx(async (tx) => {
					const before = await tx.get(switches, { project });
					if ((before?.enabled ?? false) === enabled) return replacements.length === 0;
					if (!enabled && replacements.length !== 0) return false;
					const rows = await projectPlans(tx, project);
					const changed = new Map(replacements.map((plan) => [plan.card, plan]));
					if (enabled) {
						// An authorized lifecycle computes strictly future slots. The store will never replay off time.
						const elapsed = rows.filter(({ slotAt }) => slotAt > OFF && slotAt <= now);
						if (changed.size !== replacements.length || changed.size !== elapsed.length) return false;
						for (const row of elapsed) {
							const fresh = changed.get(row.card);
							if (fresh?.revision !== row.revision || (fresh.nextAt !== OFF && fresh.nextAt <= now))
								return false;
						}
					}
					tx.put(switches, { project, enabled });
					for (const row of rows) {
						const slotAt = changed.get(row.card)?.nextAt ?? row.slotAt;
						tx.update(plans, primary(row), {
							slotAt,
							dispatchAt: enabled ? slotAt : OFF,
							token: "",
							leaseUntil: OFF,
						});
					}
					return true;
				}, ctx),
			replacePlan: ({ project, card, expectedRevision, nextAt }, ctx) =>
				self.tx(async (tx) => {
					const plan = await tx.get(plans, { project, card });
					if ((plan?.revision ?? 0) !== expectedRevision) return null;
					if (plan === undefined && (await projectPlans(tx, project)).length >= PROJECT_PLANS_MAX) return null;
					const gate = await tx.get(switches, { project });
					const revision = expectedRevision + 1;
					tx.put(plans, {
						project,
						card,
						revision,
						slotAt: nextAt,
						dispatchAt: gate?.enabled === true ? nextAt : OFF,
						token: "",
						leaseUntil: OFF,
					});
					return revision;
				}, ctx),
			nextWake: ({ now, exclude = [] }, ctx) =>
				self.tx(async (tx) => {
					const leases = await active(tx, now);
					const expiry = leases[0]?.leaseUntil;
					if (leases.length >= PULSE_CONCURRENCY) return expiry ?? null;
					const skipped = [...exclude, ...leases.map(({ project }) => project)];
					const ready = (await tx.page(plans, dispatchOrder(skipped), 1)).items[0]?.dispatchAt;
					return ready === undefined ? (expiry ?? null) : Math.min(ready, expiry ?? ready);
				}, ctx),
			due: ({ now, exclude = [] }, ctx) =>
				self.tx(async (tx) => {
					const leases = await active(tx, now);
					const excluded = [...exclude, ...leases.map(({ project }) => project)];
					const free = PULSE_CONCURRENCY - leases.length;
					const candidates: Static<typeof OccurrenceKey>[] = [];
					// Offer one oldest slot per free project so a large project cannot occupy the entire bounded page.
					for (let index = 0; index < free; index++) {
						const row = (await tx.page(plans, dispatchOrder(excluded, now), 1)).items[0];
						if (row === undefined) break;
						const { project, card, revision, slotAt } = row;
						candidates.push({ project, card, revision, slotAt });
						excluded.push(project);
					}
					return candidates;
				}, ctx),
			claim: ({ key, now }, ctx) =>
				self.tx(async (tx) => {
					const pk = primary(key);
					const plan = await tx.get(plans, pk);
					if (!plan || !matches(plan, key) || plan.dispatchAt === OFF || plan.dispatchAt > now) return null;
					// due() is advisory. Check both caps in the same writer transaction that acquires the lease.
					const leases = await active(tx, now);
					if (leases.length >= PULSE_CONCURRENCY || leases.some(({ project }) => project === key.project))
						return null;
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
