// The plugin's data: the tools kind (one switch per tool), the settings kind (how the prose is read) and the remote
// the check tool asks for those settings. Every facet imports this file.

import {
	arr,
	bool,
	editor,
	type IdOf,
	method,
	obj,
	oneOf,
	opt,
	Server,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { humanizerPlugin } from "./plugin.ts";

/** The tools, in the order Settings lists them: each name is the last part of its tool's name. */
export const SWITCHES = ["check", "plan"] as const;

/** The Humanizer tools: one switch per tool; Use gives the agents those switched on. */
export const HumanizerToolsKind = humanizerPlugin.thing("tools", toolSwitches(SWITCHES, "Humanizer"));

/** The registers the settings offer: `auto` reads the file name, the rest are named registers of the rule engine. */
export const CONTEXTS = ["auto", "docs", "technical-blog", "blog", "casual", "linkedin", "investor-email"] as const;
export type ContextChoice = (typeof CONTEXTS)[number];
const ContextChoice = oneOf(...CONTEXTS);

/** What the settings start at: the file name decides the register, and prose em dashes are flagged. */
export const DEFAULT_CONTEXT: ContextChoice = "auto";
export const DEFAULT_PROSE_EM_DASH = true;

/**
 * Humanizer's settings (`apo.humanizer.settings`), one seeded configuration thing in Pi: the register the checks
 * read a document in, whether every prose em dash is flagged, and the owner's own words to watch for. Read by the
 * agent's check tool and by people on the settings face; edited with Edit.
 */
export const HumanizerSettingsKind = humanizerPlugin.thing("settings", {
	version: 1,
	state: {
		context: ContextChoice,
		proseEmDash: bool(),
		bannedWords: arr(str()),
	},
	methods: {
		/** Sets the register the checks read prose in (auto reads the file name); answers the value now. */
		setContext: method(obj({ context: ContextChoice }), ContextChoice),
		/** Sets whether every prose em dash is flagged; answers the value now. */
		setProseEmDash: method(obj({ on: bool() }), bool()),
		/** Sets the owner's own words to flag, trimmed and without blanks; answers the words now. */
		setBannedWords: method(obj({ words: arr(str()) }), arr(str())),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["context", "proseEmDash", "bannedWords"],
			atLeast: viewer,
		},
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["read", "setContext", "setProseEmDash", "setBannedWords"],
			atLeast: editor,
		},
	},
	input: obj({ context: opt(ContextChoice), proseEmDash: opt(bool()), bannedWords: opt(arr(str())) }),
	seed: { name: "Humanizer", input: {} },
});

/** A Humanizer settings thing's id. */
export type HumanizerSettingsId = IdOf<typeof HumanizerSettingsKind>;

/** The settings as the check tool reads them. */
export const HumanizerProfile = obj({
	/** A register name, or "" to take it from the file name. */
	context: str(),
	proseEmDash: bool(),
	bannedWords: arr(str()),
});
export type HumanizerProfile = Static<typeof HumanizerProfile>;

/** What the settings read as when the seeded thing is missing or cannot be read: the defaults. */
export const DEFAULT_PROFILE: HumanizerProfile = {
	context: "",
	proseEmDash: DEFAULT_PROSE_EM_DASH,
	bannedWords: [],
};

/** The settings, for a session's worker: the check tool holds it for one call. */
export const HumanizerConfig = humanizerPlugin.remote("config", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: { read: method(obj({}), HumanizerProfile) },
});
