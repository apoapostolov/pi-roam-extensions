// The server's Pulse pass: every PULSE_EVERY_MS (PROJECT_ORCHESTRATOR_PULSE_MS for tests) it looks at every project's
// Pulse, asks the pure planner what (if anything) is due, and runs at most one deterministic, read-only project-state
// check per project, recording its outcome in the project's own ledger.
//
// What Pulse v1 deliberately does NOT do: it never wakes the orchestrator or any thread, never starts a model run,
// never sends a message, never calls a tool or network, and never reads anything beyond the project's own read tick and
// the session's own agent metadata (thread run states, review status, open questions, worktrees, pull states). A quiet
// result is stored in the project's history and nowhere else. The clock is the server's own in-process timer and the
// durable next slot lives in the project's `pulse` value, so a restart resumes from the stored slot instead of
// replaying missed ones (at most one catch-up inside the grace window; anything older is recorded once as missed).

import {
	type Ctx,
	contribute,
	type FacetHost,
	idOf,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	reportError,
	SelectionList,
	sessionOf,
	sleep,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ProjectKind, Projects } from "../contract.ts";
import { projectsPlugin } from "../plugin.ts";
import {
	PULSE_GRACE_MS,
	PULSE_LEASE_MS,
	PULSE_ON_TIME_MS,
	type PulseSnapshotSource,
	planPulse,
	pulseDiff,
	pulseSnapshot,
} from "./shared/pulse.ts";
import { sessionNow } from "./sweep.ts";

/** How often the Pulse pass looks; `PROJECT_ORCHESTRATOR_PULSE_MS` for tests. */
const EVERY_MS = Number(process.env.PROJECT_ORCHESTRATOR_PULSE_MS) || 15_000;

/** Serves the Pulse pass on `host`: one timer for the whole server, gone with it (`onLive`). */
export function servePulse(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, projectsPlugin.id("pulse-pass"), (self) => {
		self.onLive(async (ctx) => {
			for (;;) {
				await sleep(EVERY_MS, ctx);
				await pulsePass(ctx);
			}
		});
		return {};
	});
}

/** Test knobs for one pass: the clock instant and the timing limits (defaults are the shared constants). */
export type PulsePassOptions = {
	readonly now?: number;
	readonly leaseMs?: number;
	readonly graceMs?: number;
	readonly onTimeMs?: number;
};

/** One look at every project's Pulse. One project's failure never stops the others. */
export async function pulsePass(ctx: Ctx<PiRoamPrincipal>, options: PulsePassOptions = {}): Promise<void> {
	const pi = await ctx.get(Workspace, { workspace: PI_WORKSPACE });
	const { workspace } = pi.info.value;
	pi.release();
	const list = await ctx.get(SelectionList, { screen: "pulse", selection: Projects.name, workspace });
	try {
		const { rows } = await until(list.list, (now) => now !== undefined, ctx);
		for (const row of rows) {
			const thing = idOf(ProjectKind, { thing: row.row as never, kind: row.kind } as never);
			if (thing === undefined) continue;
			try {
				await project(row.parent, thing, ctx, options);
			} catch (error) {
				ctx.abortSignal?.throwIfAborted();
				reportError(`projects: the Pulse check of ${thing} could not run`, error, ctx);
			}
		}
	} finally {
		list.release();
	}
}

/** One project's Pulse step: plan, claim, read the deterministic snapshot, record. */
async function project(
	workspace: Parameters<typeof sessionOf>[0],
	thing: NonNullable<ReturnType<typeof idOf<typeof ProjectKind>>>,
	ctx: Ctx<PiRoamPrincipal>,
	options: PulsePassOptions,
): Promise<void> {
	const ref = await ctx.get(ProjectKind.contract, { workspace, thing });
	try {
		const read = withTicks(ref, "read");
		const write = withTicks(ref, "write");
		if (read === undefined || write === undefined) return;
		const state = read.pulse.value;
		if (state === undefined) return;
		const now = options.now ?? Date.now();
		const plan = planPulse(state, now, {
			prefix: `pulse:${thing}`,
			...(options.leaseMs === undefined ? {} : { leaseMs: options.leaseMs }),
			...(options.graceMs === undefined ? {} : { graceMs: options.graceMs }),
			...(options.onTimeMs === undefined ? {} : { onTimeMs: options.onTimeMs }),
		});
		switch (plan.kind) {
			case "idle":
				return;
			case "arm":
				await write.armPulse({ now }, ctx);
				return;
			case "stale":
				await write.failPulseRun(
					{
						now,
						runId: plan.runId,
						reason: "The check did not finish in time and was cleared; the next check runs on schedule.",
					},
					ctx,
				);
				return;
			case "missed":
				await write.missPulseRun({ now, runId: plan.runId, slot: plan.slot, plannedAt: plan.plannedAt }, ctx);
				return;
			case "run": {
				const claimed = await write.claimPulseRun(
					{ now, runId: plan.runId, trigger: plan.trigger, slot: plan.slot, plannedAt: plan.plannedAt },
					ctx,
				);
				if (!claimed.claimed) return;
				try {
					const [outputs, pulls, asked, worktrees] = await Promise.all([
						until(read.outputs, (value) => value !== undefined, ctx),
						until(read.pulls, (value) => value !== undefined, ctx),
						until(read.asked, (value) => value !== undefined, ctx),
						until(read.worktrees, (value) => value !== undefined, ctx),
					]);
					const snapshot =
						outputs === undefined || pulls === undefined || asked === undefined || worktrees === undefined
							? undefined
							: await snapshotOf(workspace, { outputs, pulls, asked, worktrees }, ctx);
					if (snapshot === undefined) {
						await write.completePulseRun(
							{
								now,
								runId: plan.runId,
								outcome: "failed",
								summary: "The project's state couldn't be read, so nothing was checked.",
								changes: [],
							},
							ctx,
						);
						return;
					}
					const diff = pulseDiff(
						state.runtime.lastFingerprint === undefined
							? undefined
							: {
									fingerprint: state.runtime.lastFingerprint,
									...(state.runtime.lastCounts === undefined ? {} : { counts: state.runtime.lastCounts }),
								},
						snapshot,
					);
					await write.completePulseRun(
						{
							now,
							runId: plan.runId,
							outcome: diff.changed ? "changed" : "quiet",
							summary: diff.changed ? `${snapshot.summary} (changed)` : snapshot.summary,
							changes: diff.changes,
							fingerprint: snapshot.fingerprint,
							counts: snapshot.counts,
						},
						ctx,
					);
				} catch {
					ctx.abortSignal?.throwIfAborted();
					try {
						await write.failPulseRun(
							{
								now,
								runId: plan.runId,
								reason: "The check failed while reading the project's state.",
							},
							ctx,
						);
					} catch {
						// The claim's lease clears it on a later pass.
					}
				}
				return;
			}
		}
	} finally {
		ref.release();
	}
}

/** Reads the deterministic project-state snapshot from the read values and the session's own agent metadata. */
async function snapshotOf(
	workspace: Parameters<typeof sessionOf>[0],
	values: Pick<PulseSnapshotSource, "outputs" | "pulls" | "asked" | "worktrees">,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<ReturnType<typeof pulseSnapshot> | undefined> {
	const session = sessionOf(workspace);
	const now = await sessionNow(session, workspace, ctx);
	if (now === undefined) return undefined;
	return pulseSnapshot({
		open: now.subagents,
		archived: now.archivedSubagents,
		...values,
	});
}

/** The timing limits the pass uses by default (exposed for tests that want to assert them). */
export const PULSE_TIMING = { leaseMs: PULSE_LEASE_MS, graceMs: PULSE_GRACE_MS, onTimeMs: PULSE_ON_TIME_MS } as const;
