// The service plugin on the page: the Service artifact kind's browser view and its registration in the session's
// "+" dropdown (through the composer's invisible sync part), the tools kind's Settings page, the tools' lines in the
// transcript and its texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { PublicIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { composerPart, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { SERVICE_ARTIFACT_READ, SERVICE_SWITCHES, ServiceKind, ServiceToolsKind, ServiceViewId } from "./contract.ts";
import { messages } from "./messages.ts";
import { SERVICE_LIST, SERVICE_MODIFY, SERVICE_REGISTER } from "./names.ts";
import { servicePlugin } from "./plugin.ts";
import { ServiceArtifactView, ServiceSync } from "./service-pane.tsx";

/** The words each service tool's call shows: while it runs and once it ended. */
const CARD_WORDS = [
	{ tool: SERVICE_REGISTER, running: "registering", done: "registered" },
	{ tool: SERVICE_MODIFY, running: "modifying", done: "modified" },
	{ tool: SERVICE_LIST, running: "listing", done: "listed" },
] as const;

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	// The Service artifact: a thing per project service in the session, opened in the session's area; its view starts
	// the service and shows it in a browser.
	thingPage(self, ServiceKind, {
		title: messages.message("title"),
		icon: PublicIcon,
		views: [
			{
				id: ServiceViewId,
				title: messages.message("viewTitle"),
				area: "main",
				component: ServiceArtifactView,
				read: SERVICE_ARTIFACT_READ,
				keepMounted: true,
			},
		],
	});
	// The composer's invisible part registers the project's services as artifacts of the session.
	composerPart(self, { slot: "below", part: servicePlugin.id("sync"), component: ServiceSync });
	switchesPage(self, ServiceToolsKind, {
		title: messages.message("kindTitle"),
		icon: PublicIcon,
		switches: SERVICE_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			register: {
				heading: messages.message("settingsHeadTools"),
				label: messages.message("registerSwitch"),
				line: messages.message("registerSwitchLine"),
			},
			modify: { label: messages.message("modifySwitch"), line: messages.message("modifySwitchLine") },
			list: { label: messages.message("listSwitch"), line: messages.message("listSwitchLine") },
		},
	});
	for (const words of CARD_WORDS) {
		toolCard(self, words.tool, {
			describe: () => ({ kind: "tool", verb: messages.message(words.done) }),
			running: () => ({ kind: "tool", verb: messages.message(words.running) }),
			input: () => null,
			detail: () => null,
			callDetail: () => null,
		});
	}
});
