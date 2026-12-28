// The plugin on the page: the genui tools kind's Settings part and make form, the board's form, its texts, and the
// show tool's line in the transcript.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { AutoAwesomeIcon, command, ImageIcon, requestForm, thingPage } from "@earendil-works/pi-roam/v1/web";
import { composerPart, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { GenuiPhotosKind, GenuiRequest, GenuiToolsKind } from "./contract.ts";
import { GenuiForm } from "./form.tsx";
import { messages } from "./messages.ts";
import { GENUI_SHOW } from "./names.ts";
import { GenuiPhotosSettings, PHOTOS_READ } from "./photos-settings.tsx";
import { genuiPlugin } from "./plugin.ts";
import { ChoosePreset, GenuiCommandSource, PresetCommand } from "./preset-command.tsx";
import { PromptIdeasButton } from "./prompt-button.tsx";
import { GenuiToolsMake, GenuiToolsSettings } from "./settings.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	// GenUI: Choose preset… in the command menu (⌘K), handled while a composer is mounted.
	command(self, ChoosePreset);
	composerPart(self, { slot: "below", part: genuiPlugin.id("preset-command"), component: PresetCommand });
	// /genui in the "/" completion list, beside the prompt templates and /compact.
	composerPart(self, {
		slot: "suggestions",
		part: genuiPlugin.id("commands"),
		trigger: { character: "/", position: "start" },
		completes: { kind: "text", title: messages.message("commandsTitle"), source: GenuiCommandSource },
	});
	// The ✦ prompt ideas button in the row of chips under the composer.
	composerPart(self, { slot: "below", part: genuiPlugin.id("prompt-ideas"), component: PromptIdeasButton });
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
	// The photo search's settings: the Unsplash access key (GenUI Photos, seeded in Pi, owners only).
	thingPage(self, GenuiPhotosKind, {
		title: messages.message("photosKindTitle"),
		icon: ImageIcon,
		configuration: true,
		views: [],
		settings: { component: GenuiPhotosSettings, read: PHOTOS_READ },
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
