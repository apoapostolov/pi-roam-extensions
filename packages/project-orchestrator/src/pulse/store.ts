// Indexed schedule rows and transactional settlement adapted from badlogic/pi-roam-automation store.ts at
// c67028500948c8c5cafb14057df8142e53a0e43c. See AUTOMATION-LICENSE for the upstream notice.
import {
	and,
	eq,
	type FacetHost,
	gt,
	inArray,
	invalid,
	lte,
	not,
	type PiRoamPrincipal,
	query,
	type ThingId,
	type Tx,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { openPulseCalendar, preparePulseCalendar } from "./calendar.ts";
import { determinePulseResult } from "./evaluate.ts";
import {
	Completions,
	Enabled,
	OFF,
	type Plan,
	Plans,
	PROJECT_PLANS_MAX,
	PULSE_CONCURRENCY,
	PULSE_LEASE_MS,
	PULSE_RUNS_KEPT,
	type PulseCardKey,
	type PulseOccurrence,
	PulseStore,
	Runs,
} from "./store-schema.ts";

export type { PulseOccurrence, PulseOutcome, ScheduledOccurrence } from "./store-schema.ts";
export { PULSE_CONCURRENCY, PULSE_LEASE_MS, PULSE_RUNS_KEPT, PulseStore } from "./store-schema.ts";

const NO_LEASE = { token: "", leaseUntil: OFF, leasedManual: false } as const;
const NO_MANUAL = { manualAt: OFF, manualId: "" } as const;
const RESET_PLAN = { ...NO_LEASE, ...NO_MANUAL, silentStreak: 0 } as const;

function primary({ project, card }: PulseCardKey) {
	return { project, card };
}

/** A zero time is disarmed. The due index points at the lease expiry, or the oldest waiting occurrence. */
function nextDispatch(slotAt: number, manualAt: number): number {
	if (slotAt === OFF) return manualAt;
	return manualAt === OFF ? slotAt : Math.min(slotAt, manualAt);
}

function occurrence(plan: Plan): PulseOccurrence {
	const { project, card, revision, slotAt, manualAt, manualId, token, leasedManual } = plan;
	// Reclaim an expired lease for its original occurrence even if another request was added in the meantime.
	const manual = token !== "" ? leasedManual : manualAt !== OFF && (slotAt === OFF || manualAt < slotAt);
	return manual ? { project, card, revision, requestId: manualId } : { project, card, revision, slotAt };
}

function originOf(key: PulseOccurrence) {
	return "requestId" in key ? { requestId: key.requestId } : { slotAt: key.slotAt };
}

function runId(key: PulseOccurrence): string {
	return "requestId" in key ? `manual:${key.requestId}` : `scheduled:${key.slotAt}`;
}

function matches(plan: Plan, key: PulseOccurrence): boolean {
	return plan.revision === key.revision && runId(occurrence(plan)) === runId(key);
}

function owns(plan: Plan, key: PulseOccurrence, token: string, now: number): boolean {
	return plan.token === token && plan.leaseUntil > now && matches(plan, key);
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
const byCardEnd = ({ project, card }: PulseCardKey) =>
	query(Runs)
		.where((row) => and(eq(row.project, project), eq(row.card, card)))
		.orderBy((row) => row.finishedAt, "desc");

export function servePulseStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(PulseStore, (_params, self) => {
		const plans = self.table(Plans);
		const runs = self.table(Runs);
		const completions = self.table(Completions);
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
			listCards: ({ project }, ctx) =>
				self.tx(
					async (tx) => ({
						enabled: (await tx.get(switches, { project }))?.enabled === true,
						cards: (await projectPlans(tx, project)).flatMap(({ card, revision, config, rule, slotAt }) =>
							config === undefined || rule === undefined
								? []
								: [{ card, revision, name: config.name, goal: config.goal, rule, slotAt }],
						),
					}),
					ctx,
				),
			setEnabled: ({ project, enabled, now, replacements }, ctx) =>
				self.tx(async (tx) => {
					const before = await tx.get(switches, { project });
					if ((before?.enabled ?? false) === enabled) return replacements.length === 0;
					if (!enabled && replacements.length !== 0) return false;
					const rows = await projectPlans(tx, project);
					const changed = new Map(replacements.map((plan) => [plan.card, plan]));
					if (enabled) {
						// An authorized lifecycle computes strictly future slots. The store will never replay off time.
						const elapsed = rows.filter(
							({ rule, slotAt }) => rule === undefined && slotAt > OFF && slotAt <= now,
						);
						if (changed.size !== replacements.length || changed.size !== elapsed.length) return false;
						for (const row of elapsed) {
							const fresh = changed.get(row.card);
							if (fresh?.revision !== row.revision || (fresh.nextAt !== OFF && fresh.nextAt <= now))
								return false;
						}
					}
					tx.put(switches, { project, enabled });
					for (const row of rows) {
						let slotAt = changed.get(row.card)?.nextAt ?? row.slotAt;
						if (enabled && row.rule !== undefined && slotAt !== OFF) {
							const calendar = openPulseCalendar(row.rule);
							if (calendar.kind === "refused") throw invalid("args", "Pulse could not resume a saved calendar");
							slotAt = calendar.next(now)?.at ?? OFF;
						}
						tx.update(plans, primary(row), { slotAt, dispatchAt: enabled ? slotAt : OFF, ...RESET_PLAN });
					}
					return true;
				}, ctx),
			replacePlan: ({ project, card, expectedRevision, nextAt }, ctx) =>
				self.tx(async (tx) => {
					const plan = await tx.get(plans, { project, card });
					if ((plan?.revision ?? 0) !== expectedRevision || plan?.rule !== undefined) return null;
					if (plan === undefined && (await projectPlans(tx, project)).length >= PROJECT_PLANS_MAX) return null;
					if (nextAt !== OFF && (await tx.get(completions, { project, card }))?.paused === true) return null;
					const gate = await tx.get(switches, { project });
					const revision = expectedRevision + 1;
					tx.put(plans, {
						project,
						card,
						revision,
						slotAt: nextAt,
						dispatchAt: gate?.enabled === true ? nextAt : OFF,
						...RESET_PLAN,
					});
					return revision;
				}, ctx),
			saveCalendar: ({ project, card, expectedRevision, now, schedule, config }, ctx) => {
				const calendar = preparePulseCalendar(schedule, now);
				if (calendar.kind === "refused") throw invalid("args", `Pulse ${calendar.field}: ${calendar.reason}`);
				return self.tx(async (tx) => {
					const plan = await tx.get(plans, { project, card });
					if ((plan?.revision ?? OFF) !== expectedRevision) return null;
					if (plan === undefined && (await projectPlans(tx, project)).length >= PROJECT_PLANS_MAX) return null;
					const armed = plan !== undefined && plan.slotAt !== OFF;
					const slotAt = armed ? (calendar.next(now)?.at ?? OFF) : OFF;
					if (armed && slotAt === OFF) return null;
					const enabled = (await tx.get(switches, { project }))?.enabled === true;
					const revision = expectedRevision + 1;
					tx.put(plans, {
						project,
						card,
						revision,
						rule: calendar.rule,
						config: config ?? plan?.config,
						slotAt,
						dispatchAt: enabled ? slotAt : OFF,
						...RESET_PLAN,
					});
					return revision;
				}, ctx);
			},
			armCalendar: ({ project, card, expectedRevision, now }, ctx) =>
				self.tx(async (tx) => {
					const pk = { project, card };
					const plan = await tx.get(plans, pk);
					if (plan?.revision !== expectedRevision || plan.rule === undefined || plan.slotAt !== OFF) return null;
					if ((await tx.get(switches, { project }))?.enabled !== true) return null;
					const calendar = openPulseCalendar(plan.rule);
					const slotAt = calendar.kind === "ready" ? calendar.next(now)?.at : undefined;
					if (slotAt === undefined) return null;
					const revision = expectedRevision + 1;
					if ((await tx.get(completions, pk))?.paused === true) tx.update(completions, pk, { paused: false });
					tx.update(plans, pk, { revision, slotAt, dispatchAt: slotAt, ...RESET_PLAN });
					return revision;
				}, ctx),
			calendarState: (card, ctx) =>
				self.tx(async (tx) => {
					const plan = await tx.get(plans, card);
					if (plan?.rule === undefined) return null;
					const { revision, rule, slotAt, silentStreak } = plan;
					return { revision, rule, slotAt, silentStreak };
				}, ctx),
			requestCheck: ({ project, card, revision, now }, ctx) =>
				self.tx(async (tx) => {
					const plan = await tx.get(plans, { project, card });
					if (plan?.revision !== revision || (await tx.get(switches, { project }))?.enabled !== true) return null;
					if (plan.manualId !== "") return plan.manualId;
					const manualId = uuidv7();
					tx.update(
						plans,
						{ project, card },
						{
							manualAt: now,
							manualId,
							dispatchAt: plan.token === "" ? nextDispatch(plan.slotAt, now) : plan.leaseUntil,
						},
					);
					return manualId;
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
					const candidates: PulseOccurrence[] = [];
					// Offer one oldest slot per free project so a large project cannot occupy the entire bounded page.
					for (let index = 0; index < free; index++) {
						const row = (await tx.page(plans, dispatchOrder(excluded, now), 1)).items[0];
						if (row === undefined) break;
						candidates.push(occurrence(row));
						excluded.push(row.project);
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
					tx.update(plans, pk, { token, leaseUntil, dispatchAt: leaseUntil, leasedManual: "requestId" in key });
					return token;
				}, ctx),
			renew: ({ key, token, now }, ctx) =>
				self.tx(async (tx) => {
					const pk = primary(key);
					const plan = await tx.get(plans, pk);
					if (!plan || !owns(plan, key, token, now)) return false;
					const leaseUntil = Math.max(plan.leaseUntil, now + PULSE_LEASE_MS);
					tx.update(plans, pk, { leaseUntil, dispatchAt: leaseUntil });
					return true;
				}, ctx),
			claimedCalendar: ({ key, token, now }, ctx) =>
				self.tx(async (tx) => {
					const plan = await tx.get(plans, primary(key));
					if (plan === undefined || !owns(plan, key, token, now)) return null;
					const { rule, slotAt, silentStreak } = plan;
					return rule === undefined ? { kind: "raw" } : { kind: "calendar", rule, slotAt, silentStreak };
				}, ctx),
			settle: ({ key, token, now, outcome, nextAt, evidence, silentStreak = 0, catchUp }, ctx) =>
				self.tx(async (tx) => {
					const pk = primary(key);
					const plan = await tx.get(plans, pk);
					if (!plan || !owns(plan, key, token, now)) return false;
					const manual = "requestId" in key;
					const preview = manual && plan.slotAt === OFF;
					if (
						catchUp !== undefined &&
						(manual ||
							plan.rule === undefined ||
							plan.rule.kind === "once" ||
							catchUp.from <= key.slotAt ||
							catchUp.through < catchUp.from ||
							catchUp.through > now)
					)
						return false;
					if (nextAt !== OFF) {
						if (nextAt <= now) return false;
						if (
							manual
								? plan.rule === undefined || outcome !== "active" || nextAt >= plan.slotAt
								: nextAt <= key.slotAt
						)
							return false;
					}
					const result = evidence === undefined ? undefined : determinePulseResult(evidence);
					if (result !== undefined && result.outcome !== outcome) return false;
					const pause = result?.completed === true && !preview;
					const identity = { ...pk, revision: key.revision, runId: runId(key) };
					if ((await tx.get(runs, identity)) !== undefined) return false;
					const old = (await tx.page(runs, byCardEnd(pk), PULSE_RUNS_KEPT)).items.at(PULSE_RUNS_KEPT - 1);
					if (old !== undefined) tx.delete(runs, { ...pk, revision: old.revision, runId: old.runId });
					const receipt = { origin: originOf(key), finishedAt: now, outcome };
					tx.put(runs, {
						...identity,
						...receipt,
						...(evidence === undefined ? {} : { evidence }),
						...(preview ? { preview } : {}),
						...(catchUp === undefined ? {} : { catchUp }),
					});
					if (pause && evidence !== undefined) {
						tx.put(completions, { ...pk, revision: key.revision, ...receipt, evidence, paused: true });
					}
					const slotAt = pause ? OFF : manual && nextAt === OFF ? plan.slotAt : nextAt;
					const quiet =
						slotAt === OFF
							? 0
							: manual
								? outcome === "active"
									? 0
									: plan.silentStreak
								: outcome === "silent"
									? silentStreak
									: 0;
					const clearManual = manual || pause;
					tx.update(plans, pk, {
						slotAt,
						dispatchAt: nextDispatch(slotAt, clearManual ? OFF : plan.manualAt),
						silentStreak: quiet,
						...NO_LEASE,
						...(clearManual ? NO_MANUAL : {}),
					});
					return true;
				}, ctx),
			completionState: (card, ctx) =>
				self.tx(async (tx) => {
					const done = await tx.get(completions, card);
					if (done === undefined) return null;
					const { revision, origin, finishedAt, outcome, evidence, paused } = done;
					return { revision, origin, finishedAt, outcome, evidence, paused };
				}, ctx),
			resumeCompleted: ({ project, card, expectedRevision, now, nextAt }, ctx) =>
				self.tx(async (tx) => {
					if (nextAt <= now || (await tx.get(switches, { project }))?.enabled !== true) return null;
					const pk = { project, card };
					const plan = await tx.get(plans, pk);
					if (
						plan?.revision !== expectedRevision ||
						plan.rule !== undefined ||
						(await tx.get(completions, pk))?.paused !== true
					)
						return null;
					const revision = plan.revision + 1;
					tx.update(completions, pk, { paused: false });
					tx.update(plans, pk, { revision, slotAt: nextAt, dispatchAt: nextAt, ...NO_LEASE, ...NO_MANUAL });
					return revision;
				}, ctx),
			history: (key, ctx) =>
				self.tx(async (tx) => {
					const page = await tx.page(runs, byCardEnd(key), PULSE_RUNS_KEPT);
					return page.items.map(
						({ project, card, revision, origin, finishedAt, outcome, evidence, preview, catchUp }) => ({
							project,
							card,
							revision,
							...origin,
							finishedAt,
							outcome,
							...(evidence === undefined ? {} : { evidence }),
							...(preview === true ? { preview } : {}),
							...(catchUp === undefined ? {} : { catchUp }),
						}),
					);
				}, ctx),
		};
	});
}
