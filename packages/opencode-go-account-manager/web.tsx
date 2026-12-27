// The plugin on the page: the pool's Settings part, its texts, and the title bar pill beside the account.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, KeyIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { TitleBarView } from "@earendil-works/pi-roam/v1/web/chrome";
import { PoolKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { QuotaBar } from "./pill.tsx";
import { PoolSettings, SETTINGS_READ } from "./settings.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	// The window's title bar: the built-in one, with the quota pill beside the account at its end.
	self.contribute(Components, [componentOf(TitleBarView, QuotaBar, { replaces: true })]);
	thingPage(self, PoolKind, {
		title: messages.message("kindTitle"),
		icon: KeyIcon,
		views: [],
		configuration: true,
		settings: { component: PoolSettings, read: SETTINGS_READ },
	});
});
