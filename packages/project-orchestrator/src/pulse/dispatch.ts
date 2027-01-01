import type { Ctx, PiRoamPrincipal, Reference, ThingId } from "@earendil-works/pi-roam/v1";
import { type CatchUp, planAfterScheduledCheck } from "./cadence.ts";
import { openPulseCalendar, type PulseCalendar } from "./calendar.ts";
import { createPulseClock } from "./clock.ts";
import { determinePulseResult, type PulseEvidence } from "./evaluate.ts";
import {
	PULSE_CONCURRENCY,
	PULSE_LEASE_MS,
	type PulseOccurrence,
	type PulseOutcome,
	type PulseStore,
	type ScheduledOccurrence,
} from "./store.ts";
import type { PulseCheckConfig } from "./store-schema.ts";

// Keep the read-only evaluation deadline comfortably inside the durable lease. There is no model/tool execution here.
const CHECK_DEADLINE_MS = PULSE_LEASE_MS / 3;
const ONE_OFF_GRACE_MS = 30 * 60_000;

/** One clock coordinates read-only checks and a separately bounded delivery lane. */
export function createPulseDispatcher({
	store,
	ctx,
	check,
	deliver,
	nextSlot,
	now = Date.now,
	onError,
}: {
	readonly store: Reference<typeof PulseStore>;
	readonly ctx: Ctx<PiRoamPrincipal>;
	readonly check: (key: PulseOccurrence, signal: AbortSignal, config?: PulseCheckConfig) => Promise<PulseEvidence>;
	readonly deliver?: (signal: AbortSignal) => Promise<void>;
	/** Only used by the isolated raw-slot fixtures. Configured cards always use their saved rule. */
	readonly nextSlot?: (key: ScheduledOccurrence, outcome: PulseOutcome, now: number) => number;
	readonly now?: () => number;
	readonly onError: (error: unknown) => void;
}): { readonly request: () => void; readonly close: () => void } {
	const running = new Set<ThingId>();
	let delivering = false;
	let deliveryAfter = 0;
	const clock = createPulseClock({
		async step(signal) {
			let nextDelivery: number | undefined;
			if (deliver !== undefined && !delivering) {
				const queued = await store.deliveryWake({}, ctx);
				nextDelivery = queued === null ? undefined : Math.max(queued, deliveryAfter);
				if (!signal.aborted && nextDelivery !== undefined && nextDelivery <= now()) {
					delivering = true;
					nextDelivery = undefined;
					void deliver(signal)
						.then(() => {
							deliveryAfter = now() + 100;
						})
						.catch((error: unknown) => {
							deliveryAfter = now() + 1_000;
							if (!signal.aborted) onError(error);
						})
						.finally(() => {
							delivering = false;
							clock.request();
						});
				}
			}
			if (signal.aborted || running.size >= PULSE_CONCURRENCY) return nextDelivery;
			const due = await store.due({ now: now(), exclude: [...running] }, ctx);
			for (const key of due) {
				if (signal.aborted || running.size >= PULSE_CONCURRENCY) break;
				const token = await store.claim({ key, now: now() }, ctx);
				if (token === null || signal.aborted) continue;
				running.add(key.project);
				void run(key, token, signal)
					.catch((error: unknown) => {
						if (!signal.aborted) onError(error);
					})
					.finally(() => {
						running.delete(key.project);
						clock.request();
					});
			}
			if (signal.aborted || running.size >= PULSE_CONCURRENCY) return nextDelivery;
			const nextCheck = (await store.nextWake({ now: now(), exclude: [...running] }, ctx)) ?? undefined;
			return nextCheck === undefined ? nextDelivery : Math.min(nextCheck, nextDelivery ?? nextCheck);
		},
		onError,
	});

	async function run(key: PulseOccurrence, token: string, owner: AbortSignal): Promise<void> {
		const plan = await store.claimedCalendar({ key, token, now: now() }, ctx);
		if (plan === null || owner.aborted) return;
		let calendar: PulseCalendar | undefined;
		let outcome: PulseOutcome = "failed";
		let evidence: PulseEvidence | undefined;
		let completed = false;
		if (plan.kind === "calendar") {
			try {
				const compiled = openPulseCalendar(plan.rule);
				if (compiled.kind === "refused") throw new RangeError(`Pulse ${compiled.field}: ${compiled.reason}`);
				calendar = compiled;
			} catch (error) {
				onError(error);
				await store.settle({ key, token, now: now(), outcome, nextAt: 0 }, ctx);
				return;
			}
		}
		if (calendar !== undefined && "slotAt" in key && outsideCatchUp(calendar.rule, key.slotAt, now())) {
			await store.settle({ key, token, now: now(), outcome: "missed", nextAt: 0 }, ctx);
			return;
		}
		try {
			const { goal, review, completion } = await checkBeforeDeadline(owner, (signal) =>
				check(key, signal, plan.kind === "calendar" ? plan.check : undefined),
			);
			evidence = { goal, review, completion };
			({ outcome, completed } = determinePulseResult(evidence));
		} catch (error) {
			if (owner.aborted) return;
			onError(error);
			evidence = undefined;
		}
		if (owner.aborted) return;
		const settledAt = now();
		let nextAt = 0;
		let silentStreak = 0;
		let catchUp: CatchUp | undefined;
		try {
			if (!completed && plan.kind === "calendar" && calendar !== undefined) {
				if ("slotAt" in key) {
					const next = planAfterScheduledCheck({
						mode: calendar.rule.kind === "once" ? "standard" : calendar.rule.mode,
						due: key.slotAt,
						settledAt,
						silentStreak: plan.silentStreak,
						outcome,
						next: calendar.next,
					});
					nextAt = next.nextAt ?? 0;
					silentStreak = next.silentStreak;
					catchUp = next.catchUp;
				} else if (outcome === "active" && plan.slotAt > settledAt) {
					const strict = calendar.next(settledAt)?.at;
					if (strict !== undefined && strict < plan.slotAt) nextAt = strict;
				}
			} else if (!completed && "slotAt" in key) {
				nextAt = nextSlot?.(key, outcome, settledAt) ?? 0;
				if (nextAt !== 0 && (!Number.isSafeInteger(nextAt) || nextAt <= settledAt || nextAt <= key.slotAt)) {
					throw new RangeError("Pulse calendar did not advance to a future occurrence");
				}
			}
		} catch (error) {
			// A broken calendar must not re-arm the same occurrence on every pass.
			onError(error);
			outcome = "failed";
			evidence = undefined;
			nextAt = 0;
			silentStreak = 0;
		}
		await store.settle(
			{
				key,
				token,
				now: settledAt,
				outcome,
				nextAt,
				silentStreak,
				...(evidence === undefined ? {} : { evidence }),
				...(catchUp === undefined ? {} : { catchUp }),
			},
			ctx,
		);
	}

	function close() {
		ctx.abortSignal?.removeEventListener("abort", close);
		clock.close();
	}
	if (ctx.abortSignal?.aborted === true) close();
	else ctx.abortSignal?.addEventListener("abort", close, { once: true });
	return { request: clock.request, close };
}

function outsideCatchUp(rule: PulseCalendar["rule"], slotAt: number, now: number): boolean {
	return rule.kind === "once" ? now - slotAt > ONE_OFF_GRACE_MS : rule.endsAt !== undefined && now >= rule.endsAt;
}

async function checkBeforeDeadline(owner: AbortSignal, check: (signal: AbortSignal) => Promise<PulseEvidence>) {
	const signal = AbortSignal.any([owner, AbortSignal.timeout(CHECK_DEADLINE_MS)]);
	signal.throwIfAborted();
	const stopped = Promise.withResolvers<never>();
	const abort = () => stopped.reject(signal.reason);
	signal.addEventListener("abort", abort, { once: true });
	try {
		return await Promise.race([check(signal), stopped.promise]);
	} finally {
		signal.removeEventListener("abort", abort);
	}
}
