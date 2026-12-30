// The plugin's data: the tools kind (one switch per tool), the settings kind (how the prose is read, at version 2)
// and the remote the check tool asks for those settings. Every facet imports this file.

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

/** What the settings start at: the file name decides the register, and prose em dashes are left alone. */
export const DEFAULT_CONTEXT: ContextChoice = "auto";
export const DEFAULT_PROSE_EM_DASH = false;

/** One file exception: the rule waived (a family name, or `all`) and the file globs it is waived for. */
export const ExceptionRow = obj({ rule: str({ min: 1, max: 60 }), globs: arr(str({ min: 1, max: 200 }), { max: 20 }) });
export type ExceptionRow = Static<typeof ExceptionRow>;

/**
 * Humanizer's settings (`apo.humanizer.settings`), one seeded configuration thing in Pi, version 1: the register the
 * checks read a document in, whether every prose em dash is flagged, and the owner's own words to watch for.
 */
export const HumanizerSettingsKindV1 = humanizerPlugin.thing("settings", {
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

/**
 * Humanizer's settings at version 2: version 1's fields plus the families switched off here (`off`) and the file
 * exceptions (`exceptions`: a rule waived for the files its globs match). Version 1's stored values keep their fields
 * and get an empty `off` and `exceptions` (see the value's migration in server.ts).
 */
export const HumanizerSettingsKind = HumanizerSettingsKindV1.evolve(
	(e) =>
		e
			.addState("off", arr(str()))
			.addState("exceptions", arr(ExceptionRow))
			.addMethod("setOff", obj({ rules: arr(str()) }), arr(str()))
			.addMethod("setExceptions", obj({ rows: arr(ExceptionRow) }), arr(ExceptionRow))
			.changeTick("read", { gives: ["context", "proseEmDash", "bannedWords", "off", "exceptions"] })
			.changeTick("edit", {
				gives: ["read", "setContext", "setProseEmDash", "setBannedWords", "setOff", "setExceptions"],
			}),
	{
		input: obj({
			context: opt(ContextChoice),
			proseEmDash: opt(bool()),
			bannedWords: opt(arr(str())),
			off: opt(arr(str())),
			exceptions: opt(arr(ExceptionRow)),
		}),
	},
);

/** A Humanizer settings thing's id. */
export type HumanizerSettingsId = IdOf<typeof HumanizerSettingsKind>;

/** The settings as the check tool reads them. */
export const HumanizerProfile = obj({
	/** A register name, or "" to take it from the file name. */
	context: str(),
	proseEmDash: bool(),
	bannedWords: arr(str()),
	off: arr(str()),
	exceptions: arr(ExceptionRow),
});
export type HumanizerProfile = Static<typeof HumanizerProfile>;

/** What the settings read as when the seeded thing is missing or cannot be read: the defaults. */
export const DEFAULT_PROFILE: HumanizerProfile = {
	context: "",
	proseEmDash: DEFAULT_PROSE_EM_DASH,
	bannedWords: [],
	off: [],
	exceptions: [],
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
