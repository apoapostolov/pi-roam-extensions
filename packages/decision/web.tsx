// The plugin on the page: the Decision Settings part (the seeded Decision thing: selected classifier model, timeout,
// provider list), the provider kind's make form and Settings part, and the plugin's texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CallSplitIcon, KeyIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { DecisionProviderKind, DecisionSettingsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { DecisionProviderMake } from "./provider-make.tsx";
import { DecisionProviderSettings, PROVIDER_READ } from "./provider-settings.tsx";
import { DecisionSettings, SETTINGS_READ } from "./settings.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	// The seeded Decision thing: the selected classifier model, the request timeout and the configured providers.
	thingPage(self, DecisionSettingsKind, {
		title: messages.message("settingsKindTitle"),
		icon: CallSplitIcon,
		configuration: true,
		views: [],
		settings: { component: DecisionSettings, read: SETTINGS_READ },
	});
	// A classifier provider: made with a preset and endpoint, its key set on its Settings face.
	thingPage(self, DecisionProviderKind, {
		title: messages.message("providerKindTitle"),
		icon: KeyIcon,
		configuration: true,
		views: [],
		make: { component: DecisionProviderMake },
		settings: { component: DecisionProviderSettings, read: PROVIDER_READ },
	});
});
