import {
	contribute,
	type FacetHost,
	forbidden,
	type PiRoamPrincipal,
	reportError,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { projectsPlugin } from "../../plugin.ts";
import { servePulseCards } from "./cards.ts";
import { deliverPulseResult, servePulseDeliveryPermit } from "./delivery.ts";
import { createPulseDispatcher } from "./dispatch.ts";
import { evaluateProjectPulse } from "./project-evidence.ts";
import { PulseStore } from "./store.ts";

/** A single server-owned clock, independent of the page and of any project's worker. */
export function servePulseRuntime(facetHost: FacetHost<PiRoamPrincipal>): void {
	let request: (() => void) | undefined;
	servePulseCards(facetHost, () => request?.());
	servePulseDeliveryPermit(facetHost);
	contribute(facetHost, projectsPlugin.id("pulse-runtime"), (self) => {
		const store = self.get(PulseStore, {});
		const runtime = self.registry(ServerRuntime);
		self.onLive((ctx) => {
			const host = runtime.value.host;
			const clock = createPulseDispatcher({
				store,
				ctx,
				check: ({ project }, signal, config) => {
					if (config === undefined) throw forbidden("Pulse check has no project editor grant");
					const { workspace, goal, actor } = config;
					return host.root(
						(caller) => evaluateProjectPulse({ workspace, project, goal, requireEditor: true }, caller),
						withAbortSignal(signal, ctx),
						{ principal: { kind: "person", person: actor, name: "Pulse editor" } },
					);
				},
				deliver: (signal) =>
					host.root((caller) => deliverPulseResult(host, store, caller), withAbortSignal(signal, ctx), {
						principal: { kind: "server" },
					}),
				onError: (error) => reportError("projects: Pulse runtime could not complete its pass", error, ctx),
			});
			request = clock.request;
			ctx.abortSignal?.addEventListener(
				"abort",
				() => {
					if (request === clock.request) request = undefined;
				},
				{ once: true },
			);
			clock.request();
		});
		return {};
	});
}
