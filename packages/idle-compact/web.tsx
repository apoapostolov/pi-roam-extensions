// The plugin on the page: its texts and the composer footer replacement that puts the idle-compact section inside the
// context figure's popover.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, CompressIcon, componentOf, thingPage } from "@earendil-works/pi-roam/v1/web";
import { ComposerFooterView } from "@earendil-works/pi-roam/v1/web/transcript";
import { IdleSettingsKind } from "./contract.ts";
import { IdleCompactFooter } from "./hover.tsx";
import { messages } from "./messages.ts";
import { IdleCompactSettings } from "./settings.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(Components, [componentOf(ComposerFooterView, IdleCompactFooter, { replaces: true })]);
	thingPage(self, IdleSettingsKind, {
		title: messages.message("kindTitle"),
		icon: CompressIcon,
		views: [],
		configuration: true,
		settings: { component: IdleCompactSettings },
	});
});
