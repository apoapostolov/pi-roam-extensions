// The plugin on a session's worker: one controller per worker facet attempt, its always-installed Durable extension
// (request capture, run-end scheduling, warm summaries and the idle timer task), a close that stops old hooks from
// acting after a reload, and the live status object the composer's context popover holds.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { admitBySessionAccess } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, HeldThings, SessionHarness, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { emptyIdleCompactState, type IdleCompactState, IdleCompactStatus, IdleSettingsKind } from "./contract.ts";
import { IdleCompactController } from "./controller.ts";
import { idleSettingsFrom } from "./idle-settings.ts";
import { idleCompactPlugin } from "./plugin.ts";
import { IdleCompactDoc } from "./state.ts";

const NO_DOCUMENT = { value: null as IdleCompactState | null, detach: () => {} };

export default defineFacet((host, self) => {
	// The context popover's status: the conversation's own document, followed once per reader through the harness.
	host.serve(
		IdleCompactStatus,
		({ conversation }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			self.retryOn(harness);
			const id = conversationId(conversation);
			const followed = self.follow(harness, async (open, observer, ctx) => {
				if ((await open.durable.conversation(id, ctx)) === undefined) return NO_DOCUMENT;
				const observed = await open.durable.observeDoc(IdleCompactDoc, id, observer, ctx);
				if (observed !== undefined) return observed;
				// The document is created lazily on the first schedule: make it now so this hold follows it from here on.
				await open.durable.commit(async (tx) => {
					await tx.doc(IdleCompactDoc, id);
				}, ctx);
				return (await open.durable.observeDoc(IdleCompactDoc, id, observer, ctx)) ?? NO_DOCUMENT;
			});
			return {
				info: () => self.derive([followed], ([value]) => value ?? emptyIdleCompactState()),
			};
		},
		{ admit: admitBySessionAccess(IdleCompactStatus) },
	);
	// The settings kind is held by the session's agents so the controller can read the seeded thing through HeldThings.
	thingHarness(self, IdleSettingsKind, () => ({}));
	contribute(host, idleCompactPlugin.id("controller"), (part) => {
		const held = part.registry(HeldThings);
		const controller = new IdleCompactController(part.registry(SessionHarness), () =>
			idleSettingsFrom(held.value ?? undefined),
		);
		part.contribute(HarnessPlugins, [controller.extension()]);
		// Keep the controller as the object's open value so its close runs when the plugin reloads or the worker ends.
		part.open(
			async () => controller,
			async (value) => value.close(),
		);
	});
});
