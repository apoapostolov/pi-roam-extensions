// The plugin on the page: the genui tools kind's Settings part and make form, the board's form, its texts, and the
// show tool's line in the transcript.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { AutoAwesomeIcon, requestForm, thingPage } from "@earendil-works/pi-roam/v1/web";
import { toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { GenuiRequest, GenuiToolsKind } from "./contract.ts";
import { GenuiForm } from "./form.tsx";
import { messages } from "./messages.ts";
import { GENUI_SHOW } from "./names.ts";
import { GenuiToolsMake, GenuiToolsSettings } from "./settings.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	// The genui tools kind: its Settings face (the show switch and the four groups of blocks) and its make form
	// (Override here, starting from the thing above).
	thingPage(self, GenuiToolsKind, {
		title: messages.message("kindTitle"),
		icon: AutoAwesomeIcon,
		configuration: true,
		views: [],
		make: { component: GenuiToolsMake },
		settings: { component: GenuiToolsSettings },
		hiddenLine: messages.message("hiddenLine"),
	});
	// The agents' board: its blocks drawn in the conversation's card.
	requestForm(self, GenuiRequest, GenuiForm, {
		title: messages.message("requestLabel"),
		icon: AutoAwesomeIcon,
	});
	// The tool's line in a run: what it did, without repeating its arguments.
	toolCard(self, GENUI_SHOW, {
		describe: () => ({ kind: "tool", verb: messages.message("drew") }),
		running: () => ({ kind: "tool", verb: messages.message("drawing") }),
		input: () => null,
		detail: () => null,
		callDetail: () => null,
	});
});
