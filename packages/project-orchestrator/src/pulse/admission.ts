import type { Context } from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId, inputDraft } from "@earendil-works/pi-roam/v1/harness";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { PULL_PATTERN } from "../../contract.ts";
import { projectsPlugin } from "../../plugin.ts";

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
