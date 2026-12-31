import { type Context, reportError, sleep } from "@earendil-works/pi-roam/v1";

/** Keep background project scans serial, and retry a failed scan on the next tick. */
export async function runProjectPasses(
	name: string,
	everyMs: number,
	pass: () => Promise<void>,
	ctx: Context,
): Promise<void> {
	for (;;) {
		await sleep(everyMs, ctx);
		ctx.abortSignal?.throwIfAborted();
		try {
			await pass();
		} catch (error) {
			ctx.abortSignal?.throwIfAborted();
			reportError(`projects: ${name} pass failed; will retry`, error, ctx);
		}
	}
}
