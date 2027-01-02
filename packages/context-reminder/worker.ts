// Where the agents run: the hooks, with the settings of the nearest reminder they hold.

import { contribute, defineFacet, reportError, withTicks } from "@earendil-works/pi-roam/v1";
import { inputDraft } from "@earendil-works/pi-roam/v1/harness";
import { againWhen, SessionHarness, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ReminderKind, type Settings } from "./contract.ts";
import { ReminderEntry } from "./entry.ts";
import { thisPlugin } from "./plugin.ts";
import { reminderHooks } from "./reminder.ts";
import { reminderText } from "./text.ts";

export default defineFacet((host) => {
	contribute(host, thisPlugin.id("worker"), (self) => {
		const harness = self.registry(SessionHarness);
		const author = { kind: "plugin", plugin: thisPlugin.name, name: "Context Reminder" } as const;
		let settings: Settings | undefined;
		// Made once: the harness compares hooks by identity.
		const hooks = reminderHooks({
			kind: ReminderEntry.kind,
			harness: () => (harness.value?.closing === false ? harness.value.durable : undefined),
			rules: () =>
				settings?.on === true
					? {
							large: { first: settings.largeFirst, step: settings.largeStep },
							small: { first: settings.smallFirst, step: settings.smallStep },
						}
					: undefined,
			permits: () => settings?.on === true && settings.handoff === "self",
			content: (tokens, main, permits) =>
				inputDraft(author, reminderText(tokens, main, permits ? "self" : "ask"), []).content.filter(
					(part) => part.type === "text",
				),
			failed: (error) => reportError(`${thisPlugin.name}: no reminder`, error),
		});
		thingHarness(self, ReminderKind, (things) => {
			// The nearest alone applies (held nearest last).
			const nearest = things.at(-1);
			const watched = nearest === undefined ? undefined : withTicks(nearest.ref, "read")?.settings;
			settings = watched?.value;
			if (watched === undefined) return {};
			return { hooks, again: againWhen([watched], (now) => JSON.stringify(now)) };
		});
	});
});
