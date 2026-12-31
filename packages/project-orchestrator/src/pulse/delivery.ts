import {
	type Ctx,
	type Host,
	type PiRoamPrincipal,
	type Reference,
	reportError,
	sessionOf,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { PulseAdmission } from "./admission-contract.ts";
import { resolvePulseHandoffGrant } from "./authority.ts";
import type { PulseStore } from "./store.ts";

/** Attempts at most one leased handoff. A failed transport never causes the original check to run again. */
export async function deliverPulseResult(
	host: Host<PiRoamPrincipal>,
	store: Reference<typeof PulseStore>,
	ctx: Ctx<PiRoamPrincipal>,
	now: () => number = Date.now,
): Promise<void> {
	const intent = await store.takeDelivery({ now: now() }, ctx);
	if (intent === null) return;
	const { key, token, grant, workspace, resultId, pull } = intent;
	const deadline = withAbortSignal(AbortSignal.timeout(20_000), ctx);
	let outcome: "blocked" | "admitted" | "retry" = "retry";
	try {
		const allowed = async () => {
			const current = await host.root(
				(actor) => resolvePulseHandoffGrant({ project: key.project, workspace }, actor),
				deadline,
				{ principal: { kind: "person", person: grant.person, name: "Pulse grant holder" } },
			);
			return (
				current?.destination === grant.destination &&
				(await store.deliveryValid({ key, token, now: now() }, deadline))
			);
		};
		if (!(await allowed())) outcome = "blocked";
		else
			outcome = await host.root(
				async (server) => {
					const transport = await server.get(PulseAdmission, { session: sessionOf(workspace) });
					try {
						if (!(await allowed())) return "blocked";
						const receipt = await transport.admit({ destination: grant.destination, resultId, pull }, server);
						return receipt.kind === "busy" ? "retry" : receipt.kind === "admitted" ? "admitted" : "blocked";
					} finally {
						transport.release();
					}
				},
				deadline,
				{ principal: { kind: "server" } },
			);
	} catch (error) {
		ctx.abortSignal?.throwIfAborted();
		reportError("projects: Pulse handoff attempt could not finish", error, ctx);
	}
	await store.finishDelivery({ key, token, now: now(), outcome }, ctx);
}
