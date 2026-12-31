import type { Ctx, PiRoamPrincipal, Reference, ThingId } from "@earendil-works/pi-roam/v1";
import { createPulseClock } from "./clock.ts";
import {
	PULSE_CONCURRENCY,
	PULSE_LEASE_MS,
	type PulseOccurrence,
	type PulseOutcome,
	type PulseStore,
	type ScheduledOccurrence,
} from "./store.ts";

// Keep the read-only evaluation deadline comfortably inside the durable lease. There is no model/tool execution here.
const CHECK_DEADLINE_MS = PULSE_LEASE_MS / 3;

/** A testable, server-side composition of the clock and private store. No transport or orchestrator delivery. */
export function createPulseDispatcher({
	store,
	ctx,
	check,
	nextSlot,
	onError,
}: {
	readonly store: Reference<typeof PulseStore>;
	readonly ctx: Ctx<PiRoamPrincipal>;
	readonly check: (key: PulseOccurrence, signal: AbortSignal) => Promise<PulseOutcome>;
	readonly nextSlot: (key: ScheduledOccurrence, outcome: PulseOutcome, now: number) => number;
	readonly onError: (error: unknown) => void;
}): { readonly request: () => void; readonly close: () => void } {
	const running = new Set<ThingId>();
	const clock = createPulseClock({
		async step(signal) {
			if (running.size >= PULSE_CONCURRENCY) return undefined;
			const due = await store.due({ now: Date.now(), exclude: [...running] }, ctx);
			for (const key of due) {
				if (signal.aborted || running.size >= PULSE_CONCURRENCY) break;
				const token = await store.claim({ key, now: Date.now() }, ctx);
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
			if (signal.aborted || running.size >= PULSE_CONCURRENCY) return undefined;
			return (await store.nextWake({ now: Date.now(), exclude: [...running] }, ctx)) ?? undefined;
		},
		onError,
	});

	async function run(key: PulseOccurrence, token: string, owner: AbortSignal): Promise<void> {
		let outcome: PulseOutcome;
		try {
			outcome = await checkBeforeDeadline(owner, (signal) => check(key, signal));
		} catch (error) {
			if (owner.aborted) return;
			onError(error);
			outcome = "failed";
		}
		if (owner.aborted) return;
		const now = Date.now();
		let nextAt = 0;
		if ("slotAt" in key) {
			try {
				nextAt = nextSlot(key, outcome, now);
				if (nextAt !== 0 && (!Number.isSafeInteger(nextAt) || nextAt <= now || nextAt <= key.slotAt)) {
					throw new RangeError("Pulse calendar did not advance to a future occurrence");
				}
			} catch (error) {
				// A broken calendar must not re-arm the same occurrence on every pass.
				onError(error);
				outcome = "failed";
				nextAt = 0;
			}
		}
		await store.settle({ key, token, now, outcome, nextAt }, ctx);
	}

	function close() {
		ctx.abortSignal?.removeEventListener("abort", close);
		clock.close();
	}
	if (ctx.abortSignal?.aborted === true) close();
	else ctx.abortSignal?.addEventListener("abort", close, { once: true });
	return { request: clock.request, close };
}

async function checkBeforeDeadline(owner: AbortSignal, check: (signal: AbortSignal) => Promise<PulseOutcome>) {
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
