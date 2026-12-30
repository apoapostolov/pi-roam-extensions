// The page facet: the tools' Settings page (one switch per tool, "Agents pick their own tools" among them) and the
// seeded writing settings' face.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { CheckRow, DraftIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { HumanizerSettingsKind, HumanizerToolsKind, SWITCHES } from "./contract.ts";
import { messages } from "./messages.ts";
import { HumanizerSettings } from "./settings.tsx";

export default defineFacet((_host, self) => {
	switchesPage(self, HumanizerToolsKind, {
		title: messages.message("title"),
		icon: DraftIcon,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		switches: SWITCHES,
		labels: {
			check: { label: messages.message("checkSwitch"), line: messages.message("checkSwitchLine") },
			plan: { label: messages.message("planSwitch"), line: messages.message("planSwitchLine") },
		},
		makeRow: CheckRow,
	});
	// The seeded Humanizer settings thing: its Settings face edits how the checks read prose.
	thingPage(self, HumanizerSettingsKind, {
		title: messages.message("title"),
		icon: DraftIcon,
		views: [],
		configuration: true,
		settings: { component: HumanizerSettings },
	});
});
