// The plugin on the server: its three personal preference declarations, so Pi Roam's preferences plugin checks each
// write and serves the person's values. The plugin keeps nothing else on the server.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { HighlightRulesPreference, HighlightSessionsPreference, HighlightThemePreference } from "./contract.ts";

export default defineFacet((_host, self) => {
	self.contribute(Preferences, [HighlightThemePreference, HighlightRulesPreference, HighlightSessionsPreference]);
});
