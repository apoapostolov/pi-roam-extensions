// Timer ownership and earliest-due arming adapted from badlogic/pi-roam-automation store.ts at
// c67028500948c8c5cafb14057df8142e53a0e43c. See AUTOMATION-LICENSE for the upstream notice.

const CONTINUE_MS = 100;
const RETRY_FIRST_MS = 250;
const RETRY_MAX_MS = 30_000;
const WALL_CLOCK_RECHECK_MS = 60_000;

/** One server clock. A pass returns the next *eligible* due time, or none when idle or at capacity. */
export function createPulseClock({
	step,
	onError,
}: {
	readonly step: (signal: AbortSignal) => Promise<number | undefined>;
	readonly onError: (error: unknown) => void;
}): { readonly request: () => void; readonly close: () => void } {
	const lifetime = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let alarmAt: number | undefined;
	let busy = false;
	let requested = false;
	let retryAt = 0;
	let backoff = RETRY_FIRST_MS;

	function arm(at: number) {
		const now = Date.now();
		const wakeAt = Math.min(Math.max(at, retryAt, now), now + WALL_CLOCK_RECHECK_MS);
		if (alarmAt !== undefined && alarmAt <= wakeAt) return;
		clearTimeout(timer);
		alarmAt = wakeAt;
		timer = setTimeout(() => void wake(), wakeAt - now);
	}

	async function wake() {
		timer = undefined;
		alarmAt = undefined;
		if (lifetime.signal.aborted) return;
		if (retryAt > Date.now()) {
			arm(retryAt);
			return;
		}
		busy = true;
		requested = false;
		let nextAt: number | undefined;
		try {
			nextAt = await step(lifetime.signal);
			if (nextAt !== undefined && !Number.isSafeInteger(nextAt))
				throw new RangeError("Pulse clock received an invalid due time");
			retryAt = 0;
			backoff = RETRY_FIRST_MS;
		} catch (error) {
			if (!lifetime.signal.aborted) {
				retryAt = Date.now() + backoff;
				backoff = Math.min(RETRY_MAX_MS, backoff * 2);
				onError(error);
			}
		} finally {
			busy = false;
			if (!lifetime.signal.aborted) {
				if (retryAt !== 0) arm(retryAt);
				else if (requested) arm(Date.now());
				else if (nextAt !== undefined) {
					const now = Date.now();
					// Yield between bounded batches. An unchanged due row cannot create a zero-delay wake loop.
					arm(nextAt <= now ? now + CONTINUE_MS : nextAt);
				}
			}
		}
	}

	return {
		request() {
			if (lifetime.signal.aborted) return;
			requested = true;
			if (!busy) arm(Date.now());
		},
		close() {
			lifetime.abort();
			clearTimeout(timer);
			timer = undefined;
			alarmAt = undefined;
		},
	};
}
