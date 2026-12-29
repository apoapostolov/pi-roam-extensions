// The plugin on the page: its texts, its Settings part (a seeded configuration thing in Pi, so it shows in Global
// Settings), the Sessions heading of the coding app's rail, the page hold that deletes old archived sessions and the one
// that reverts the composer's Enter and Option/Alt+Enter roles for the person signed in.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { ArchiveIcon, pageHold, thingPage } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { CleanupHold } from "./cleanup.tsx";
import { CaretakerSettingsKind } from "./contract.ts";
import { SendKeysHold } from "./keys.tsx";
import { messages } from "./messages.ts";
import { sessionsSection } from "./rail.tsx";
import { CaretakerSettings } from "./settings.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, CaretakerSettingsKind, {
		title: messages.message("kindTitle"),
		icon: ArchiveIcon,
		views: [],
		configuration: true,
		settings: { component: CaretakerSettings },
	});
	self.contribute(CodingRailSections, [sessionsSection]);
	pageHold(self, CleanupHold);
	pageHold(self, SendKeysHold);
});
