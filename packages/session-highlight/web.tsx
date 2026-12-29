// The plugin on the page: its texts, its page-lifetime host (the rail's highlight styles and the dialog), its
// "Highlight…" item on every session row's menu, its session in the person's settings with the theme row under
// Appearance.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DrawIcon, pageHold } from "@earendil-works/pi-roam/v1/web";
import { CodingRailActions } from "@earendil-works/pi-roam/v1/web/coding";
import { preferenceSection, preferenceView } from "@earendil-works/pi-roam/v1/web/preferences";
import { HighlightThemePreference } from "./contract.ts";
import { SessionHighlightHost } from "./host.tsx";
import { messages } from "./messages.ts";
import { sessionHighlightPlugin } from "./plugin.ts";
import { HighlightThemeRow, SessionHighlightSettings } from "./settings.tsx";
import { openHighlight } from "./store.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	pageHold(self, SessionHighlightHost);
	self.contribute(CodingRailActions, [
		{
			id: sessionHighlightPlugin.id("open"),
			title: messages.message("menuItem"),
			icon: DrawIcon,
			order: 75,
			appliesTo: (row) => row.kind === "workspace" && row.workspaceKind === SessionWorkspace.name,
			run: async (row) => {
				openHighlight({ session: row.workspace, name: row.name });
			},
		},
	]);
	preferenceSection(self, {
		name: "session-highlight",
		title: messages.message("settingsTitle"),
		icon: DrawIcon,
		component: SessionHighlightSettings,
	});
	preferenceView(self, {
		preference: HighlightThemePreference,
		title: messages.message("themePreferenceTitle"),
		description: messages.message("themePreferenceLine"),
		group: messages.message("appearanceGroup"),
		component: HighlightThemeRow,
	});
});
