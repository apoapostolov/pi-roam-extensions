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

/** Check the actual project's current ticks, not access to its parent session. */
export function servePulseCards(host: FacetHost<PiRoamPrincipal>, requestWake?: () => void): void {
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
					const actor = ctx.principal;
					if (actor?.kind !== "person") throw forbidden("Pulse requires a signed-in person");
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
							actor: actor.person,
							...(grant === null ? {} : { grant }),
						},
						ctx,
					);
					if (revision === null) return null;
					requestWake?.();
					return { card, revision };
				},
				arm: async ({ card, revision }, ctx) => {
					await access(ctx, true);
					const armed = await store.armCalendar(
						{ project, card, expectedRevision: revision, now: Date.now() },
						ctx,
					);
					if (armed !== null) requestWake?.();
					return armed;
				},
				pause: async ({ card, revision }, ctx) => {
					await access(ctx, true);
					const paused = await store.pause({ project, card, revision }, ctx);
					if (paused !== null) requestWake?.();
					return paused;
				},
				remove: async ({ card, revision }, ctx) => {
					await access(ctx, true);
					const removed = await store.remove({ project, card, revision }, ctx);
					if (removed) requestWake?.();
					return removed;
				},
				history: async ({ card }, ctx) => {
					await access(ctx);
					return store.history({ project, card }, ctx);
				},
				setEnabled: async ({ enabled }, ctx) => {
					await access(ctx, true);
					const changed = await store.setEnabled({ project, enabled, now: Date.now(), replacements: [] }, ctx);
					if (changed) requestWake?.();
					return changed;
				},
				checkNow: async ({ card, revision }, ctx) => {
					await access(ctx, true);
					const request = await store.requestCheck({ project, card, revision, now: Date.now() }, ctx);
					if (request !== null) requestWake?.();
					return request;
				},
			};
		},
		{
			admit: (_params, principal) => constant(principal.kind === "person" ? allow({}) : deny("Pulse is for people")),
		},
	);
}
