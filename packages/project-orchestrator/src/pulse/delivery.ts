import {
	allow,
	type Context,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	forbidden,
	type Host,
	type PiRoamPrincipal,
	type Reference,
	reportError,
	sessionOf,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { PulseAdmission, PulseDeliveryPermit } from "./admission-contract.ts";
import { resolvePulseHandoffGrant } from "./authority.ts";
import { PulseStore } from "./store.ts";

type Store = Reference<typeof PulseStore>;
type Intent = NonNullable<Awaited<ReturnType<Store["deliveryLease"]>>>;

async function grantIsCurrent(host: Host<PiRoamPrincipal>, { key, grant, workspace }: Intent, ctx: Context) {
	const current = await host.root(
		(actor) => resolvePulseHandoffGrant({ project: key.project, workspace }, actor),
		ctx,
		{ principal: { kind: "person", person: grant.person, name: "Pulse grant holder" } },
	);
	return current?.destination === grant.destination;
}

/** Answers only for this worker's exact leased result. This runs after worker readiness, just before admission. */
export function servePulseDeliveryPermit(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		PulseDeliveryPermit,
		({ session }, _principal, _admitted, self) => {
			const store = self.get(PulseStore, {});
			const runtime = self.registry(ServerRuntime);
			return {
				async verify({ key, token, destination, resultId, pull }, ctx) {
					if (ctx.principal?.kind !== "worker" || ctx.principal.session !== session)
						throw forbidden("Pulse delivery permission is only available to the destination worker");
					const intent = await store.deliveryLease({ key, token, now: Date.now() }, ctx);
					if (
						intent === null ||
						sessionOf(intent.workspace) !== session ||
						intent.grant.destination !== destination ||
						intent.resultId !== resultId ||
						intent.pull !== pull
					)
						return false;
					return (
						(await grantIsCurrent(runtime.value.host, intent, ctx)) &&
						(await store.deliveryLease({ key, token, now: Date.now() }, ctx)) !== null
					);
				},
			};
		},
		{
			admit: ({ session }, principal) =>
				constant(
					principal.kind === "worker" && principal.session === session
						? allow({})
						: deny("Pulse permits are destination-worker only"),
				),
		},
	);
}

/** Attempts at most one leased handoff. A failed transport never causes the original check to run again. */
export async function deliverPulseResult(
	host: Host<PiRoamPrincipal>,
	store: Store,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const intent = await store.takeDelivery({ now: Date.now() }, ctx);
	if (intent === null) return;
	const { key, token, grant, workspace, resultId, pull } = intent;
	const deadline = withAbortSignal(AbortSignal.timeout(20_000), ctx);
	let outcome: "blocked" | "admitted" | "retry" = "retry";
	try {
		if (
			!(await grantIsCurrent(host, intent, deadline)) ||
			(await store.deliveryLease({ key, token, now: Date.now() }, deadline)) === null
		)
			outcome = "blocked";
		else
			outcome = await host.root(
				async (server) => {
					const transport = await server.get(PulseAdmission, { session: sessionOf(workspace) });
					try {
						const receipt = await transport.admit(
							{ key, token, destination: grant.destination, resultId, pull },
							server,
						);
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
	await store.finishDelivery({ key, token, now: Date.now(), outcome }, ctx);
}
