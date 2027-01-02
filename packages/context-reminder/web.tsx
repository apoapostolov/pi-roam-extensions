// The plugin on the page: its settings, and its line in the chat.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { HistoryIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import { ReminderKind } from "./contract.ts";
import { ReminderEntry } from "./entry.ts";
import { messages } from "./messages.ts";
import { ReminderLine, ReminderMake, ReminderSettings } from "./settings.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, ReminderKind, {
		title: messages.message("title"),
		icon: HistoryIcon,
		views: [],
		configuration: true,
		make: { component: ReminderMake },
		settings: { component: ReminderSettings },
		hiddenLine: messages.message("hidden"),
	});
	entryRenderer(self, ReminderEntry, ReminderLine);
	self.contribute(Translations, messages.translations);
});
