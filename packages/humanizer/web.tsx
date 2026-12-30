// The page facet: the tools' Settings page (one switch per tool, "Agents pick their own tools" among them), the
// seeded writing settings' face and the Hemmingway settings face.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { CheckRow, DraftIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { HemmingwaySettingsKind, HumanizerSettingsKind, HumanizerToolsKind, SWITCHES } from "./contract.ts";
import { HemmingwaySettings } from "./hemmingway-settings.tsx";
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
			rewrite: { label: messages.message("rewriteSwitch"), line: messages.message("rewriteSwitchLine") },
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
	// The seeded Hemmingway settings thing: its Settings face holds the spending switch and the API key.
	thingPage(self, HemmingwaySettingsKind, {
		title: messages.message("hemmingwayTitle"),
		icon: DraftIcon,
		views: [],
		configuration: true,
		settings: { component: HemmingwaySettings },
	});
});
