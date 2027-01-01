// The plugin on the page: its texts, its drag-to-move section of the coding app's rail (a header section that draws
// nothing until a drag starts; its overlay, badge and toasts are portaled to the body), and its Settings part on the
// seeded configuration thing in Pi.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { MoveUpIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { DragToMoveSettingsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { dragSection } from "./rail.tsx";
import { DragToMoveSettings } from "./settings.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(CodingRailSections, [dragSection]);
	thingPage(self, DragToMoveSettingsKind, {
		title: messages.message("kindTitle"),
		icon: MoveUpIcon,
		views: [],
		configuration: true,
		settings: { component: DragToMoveSettings },
	});
});
