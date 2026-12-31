import {
	type Ctx,
	forbidden,
	type IdOf,
	type PiRoamPrincipal,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ProjectKind } from "../../contract.ts";
import { evaluatePulseGoal, type PulseEvaluation, type PulseGoal } from "./evaluate.ts";

/** Read current project evidence with the caller's authority. Never invoke a connector, tool or model. */
export async function evaluateProjectPulse(
	{
		workspace,
		project,
		goal,
	}: { readonly workspace: WorkspaceId; readonly project: IdOf<typeof ProjectKind>; readonly goal: PulseGoal },
	ctx: Ctx<PiRoamPrincipal>,
): Promise<PulseEvaluation> {
	ctx.abortSignal?.throwIfAborted();
	const ref = await ctx.get(ProjectKind.contract, { workspace, thing: project });
	try {
		const readable = withTicks(ref, "read");
		if (readable === undefined) throw forbidden("Pulse cannot read this project");
		await Promise.all([
			until(readable.outputs, (value) => value !== undefined, ctx),
			until(readable.pulls, (value) => value !== undefined, ctx),
		]);
		ctx.abortSignal?.throwIfAborted();
		const current = withTicks(ref, "read");
		if (current === undefined) throw forbidden("Pulse cannot read this project");
		// These are local states on one reference. Sample both in one turn, after both have loaded.
		return evaluatePulseGoal(goal, { now: Date.now(), outputs: current.outputs.value, pulls: current.pulls.value });
	} finally {
		ref.release();
	}
}
