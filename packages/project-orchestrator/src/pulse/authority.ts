import {
	type Ctx,
	isChordError,
	type PiRoamPrincipal,
	sessionOf,
	type ThingId,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { ProjectKind } from "../../contract.ts";

/** A background grant never substitutes for the person's current project and session privileges. */
export async function resolvePulseHandoffGrant(
	{ project, workspace }: { readonly project: ThingId; readonly workspace: WorkspaceId },
	ctx: Ctx<PiRoamPrincipal>,
) {
	const principal = ctx.principal;
	if (principal?.kind !== "person") return null;
	try {
		const ref = await ctx.get(ProjectKind.contract, { workspace, thing: project });
		try {
			if (withTicks(ref, "edit") === undefined) return null;
			const access = await ctx.get(SessionAccess, {
				session: sessionOf(workspace),
				callerKey: callerKey(principal),
			});
			try {
				const answer = await until(access.answer, (value) => value !== undefined, ctx);
				if (answer === null || !answer.ticks.includes("send")) return null;
				const agent = await ctx.get(AgentKind.contract, { workspace, thing: answer.agentThing });
				try {
					const destination = await until(agent.main, (value) => value !== undefined, ctx);
					if (
						destination === null ||
						withTicks(ref, "edit") === undefined ||
						withTicks(agent, "send") === undefined
					)
						return null;
					return { person: principal.person, destination };
				} finally {
					agent.release();
				}
			} finally {
				access.release();
			}
		} finally {
			ref.release();
		}
	} catch (error) {
		if (isChordError(error, "forbidden")) return null;
		throw error;
	}
}
