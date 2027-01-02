import { editor, method, obj, opt, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { skillsFolderManagerPlugin } from "./plugin.ts";

export const FoldersView = skillsFolderManagerPlugin.view("folders");

export const FoldersKind = skillsFolderManagerPlugin.thing("folders", {
	version: 1,
	make: { atLeast: editor },
	state: { enabled: str() },
	methods: {
		set: method(obj({ enabled: str() })),
		scan: method(undefined, str()),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["enabled", "scan", "set"], atLeast: viewer },
		write: { label: messages.message("tickWrite"), gives: ["read", "set"], atLeast: editor },
	},
	input: { enabled: opt(str()) },
	seed: { name: "Skill Folders", input: { enabled: "[]" } },
});
