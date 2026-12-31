import {
	allow,
	type Context,
	constant,
	deny,
	type FacetHost,
	forbidden,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId, inputDraft } from "@earendil-works/pi-roam/v1/harness";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { PULL_PATTERN } from "../../contract.ts";
import { projectsPlugin } from "../../plugin.ts";
import { PulseAdmission } from "./admission-contract.ts";

export function servePulseAdmission(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		PulseAdmission,
		({ session }, _principal, _admitted, self) => {
			const runtime = self.registry(WorkerRuntime);
			const harness = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			return {
				async admit(intent, ctx) {
					if (ctx.principal?.kind !== "server" || runtime.value.session !== session)
						throw forbidden("Pulse handoff is only available to the server on the destination worker");
					const open = harness.value;
					if (open === undefined) return { kind: "unavailable" };
					return admitPulseHandoff(
						open,
						intent,
						() => {
							const current = settings.value;
							return current?.known === true && !current.ended && harness.value === open
								? current.main
								: undefined;
						},
						ctx,
					);
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("Pulse handoff is server-only")),
		},
	);
}

const pullUrl = new RegExp(`^(?:${PULL_PATTERN})(?![\\s\\S])`);

/** Final worker-side admission after the server authorizes a durable Active intent. Never queues as a follow-up. */
export async function admitPulseHandoff(
	open: OpenHarness,
	{
		destination,
		resultId,
		pull,
	}: { readonly destination: ConversationKey; readonly resultId: string; readonly pull: string },
	currentDestination: () => ConversationKey | undefined,
	ctx: Context,
) {
	if (pull.length > 300 || !pullUrl.test(pull))
		throw new TypeError("Pulse handoff requires a canonical pull request URL");
	await open.ready(ctx);
	const target = await open.durable.conversation(conversationId(destination), ctx);
	ctx.abortSignal?.throwIfAborted();
	if (target === undefined || open.closing || currentDestination() !== destination)
		return { kind: "unavailable" } as const;
	try {
		const submission = await target.submit(
			{
				...inputDraft(
					{ kind: "plugin", plugin: projectsPlugin.name, name: "Project Orchestrator" },
					`Pulse result is Active for ${pull}. Review the observed project state and decide whether any follow-up is needed.`,
					[],
				),
				whenBusy: "reject",
				requestId: `project-orchestrator:pulse:${resultId}`,
			},
			ctx,
		);
		return { kind: "admitted", id: submission.id } as const;
	} catch (error) {
		if (error instanceof Error && error.name === "ConversationBusy") return { kind: "busy" } as const;
		throw error;
	}
}
