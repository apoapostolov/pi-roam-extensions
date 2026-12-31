import {
	allow,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	uuidv7,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ProjectKind } from "../../contract.ts";
import { resolvePulseHandoffGrant } from "./authority.ts";
import { PulseCards } from "./cards-contract.ts";
import { PulseStore, servePulseStore } from "./store.ts";

/** Development facet only. Check the actual project's current ticks, not access to its parent session. */
export function servePulseCards(host: FacetHost<PiRoamPrincipal>): void {
	servePulseStore(host);
	host.serve(
		PulseCards,
		({ workspace, project }, _principal, _admitted, self) => {
			const store = self.get(PulseStore, {});
			const access = async (ctx: Ctx<PiRoamPrincipal>, write = false) => {
				if (ctx.principal?.kind !== "person") throw forbidden("Pulse requires a signed-in person");
				const ref = await ctx.get(ProjectKind.contract, { workspace, thing: project });
				try {
					const canEdit = withTicks(ref, "edit") !== undefined;
					if (withTicks(ref, "read") === undefined || (write && !canEdit))
						throw forbidden("Pulse requires access to this project");
					return canEdit;
				} finally {
					ref.release();
				}
			};
			return {
				list: async (_args, ctx) => {
					const canEdit = await access(ctx);
					return { ...(await store.listCards({ project }, ctx)), canEdit };
				},
				save: async (args, ctx) => {
					await access(ctx, true);
					const name = args.name.trim();
					if (name === "") throw invalid("args", "Pulse name is required");
					const goal = { ...args.goal, instruction: args.goal.instruction.trim() };
					if (goal.instruction === "") throw invalid("args", "Pulse goal is required");
					const grant = args.handoff === true ? await resolvePulseHandoffGrant({ project, workspace }, ctx) : null;
					if (args.handoff === true && grant === null)
						throw forbidden("Pulse handoff requires permission to send to this project's orchestrator");
					const card = args.kind === "create" ? uuidv7() : args.card;
					const revision = await store.saveCalendar(
						{
							project,
							card,
							now: Date.now(),
							expectedRevision: args.kind === "create" ? 0 : args.expectedRevision,
							schedule: args.schedule,
							config: { workspace, name, goal },
							...(grant === null ? {} : { grant }),
						},
						ctx,
					);
					return revision === null ? null : { card, revision };
				},
				arm: async ({ card, revision }, ctx) => {
					await access(ctx, true);
					return store.armCalendar({ project, card, expectedRevision: revision, now: Date.now() }, ctx);
				},
				setEnabled: async ({ enabled }, ctx) => {
					await access(ctx, true);
					return store.setEnabled({ project, enabled, now: Date.now(), replacements: [] }, ctx);
				},
				checkNow: async ({ card, revision }, ctx) => {
					await access(ctx, true);
					return store.requestCheck({ project, card, revision, now: Date.now() }, ctx);
				},
			};
		},
		{
			admit: (_params, principal) => constant(principal.kind === "person" ? allow({}) : deny("Pulse is for people")),
		},
	);
}
