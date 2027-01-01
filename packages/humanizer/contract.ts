// The plugin's data: the tools kind (one switch per tool), the settings kind (how the prose is read, at version 2)
// and the remote the check tool asks for those settings. Every facet imports this file.

import {
	arr,
	bool,
	editor,
	type IdOf,
	int,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	Server,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { switchSchemas, toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { humanizerPlugin } from "./plugin.ts";

/** The first tools kind: the two reading tools, check and plan (frozen: it is version 1's schema). */
export const SWITCHES_V1 = ["check", "plan"] as const;
export const HumanizerToolsKindV1 = humanizerPlugin.thing("tools", toolSwitches(SWITCHES_V1, "Humanizer"));

/** The tools, in the order Settings lists them: each name is the last part of its tool's name. */
export const SWITCHES = [...SWITCHES_V1, "rewrite"] as const;

const { Tool: HumanizerSwitch, Disabled: HumanizerDisabled } = switchSchemas(SWITCHES);

/**
 * The Humanizer tools, version 2: one switch per tool; Use gives the agents those switched on. Version 2 adds the
 * rewrite switch; a version 1 thing keeps its stored switches and the new switch starts on.
 */
export const HumanizerToolsKind = HumanizerToolsKindV1.evolve(
	(e) =>
		e
			.state("disabled", HumanizerDisabled)
			.method("switchTool", obj({ tool: HumanizerSwitch, on: bool() }), HumanizerDisabled),
	{ input: obj({ disabled: HumanizerDisabled }) },
);

/** The registers the settings offer: `auto` reads the file name, the rest are named registers of the rule engine. */
export const CONTEXTS = ["auto", "docs", "technical-blog", "blog", "casual", "linkedin", "investor-email"] as const;
export type ContextChoice = string;
const ContextChoice = str({ min: 1, max: 60 });

/** What the settings start at: the file name decides the register, and prose em dashes are left alone. */
export const DEFAULT_CONTEXT: ContextChoice = "auto";
export const DEFAULT_PROSE_EM_DASH = false;

/** One register (content type) the settings offer: its id is stored as the context, its label is shown. */
export const RegisterRow = obj({
	id: str({ min: 1, max: 60 }),
	label: str({ min: 1, max: 80 }),
	builtIn: bool(),
});
export type RegisterRow = Static<typeof RegisterRow>;

/** The registers a fresh settings thing starts with, in the order the page lists them. */
export const DEFAULT_REGISTERS: RegisterRow[] = [
	{ id: "auto", label: "Auto (from the file name)", builtIn: true },
	{ id: "docs", label: "Docs: READMEs, CHANGELOGs, guides", builtIn: true },
	{ id: "technical-blog", label: "Technical blog", builtIn: true },
	{ id: "blog", label: "Blog", builtIn: true },
	{ id: "casual", label: "Casual", builtIn: true },
	{ id: "linkedin", label: "Social posts", builtIn: true },
	{ id: "investor-email", label: "Professional email", builtIn: true },
];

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
	input: obj({
		context: opt(ContextChoice),
		proseEmDash: opt(bool()),
		bannedWords: opt(arr(str())),
		registers: opt(arr(RegisterRow)),
	}),
	seed: { name: "Humanizer", input: {} },
});

/**
 * Humanizer's settings at version 2: version 1's fields plus the families switched off here (`off`) and the file
 * exceptions (`exceptions`: a rule waived for the files its globs match). Version 1's stored values keep their fields
 * and get an empty `off` and `exceptions` (see the value's migration in server.ts).
 */
export const HumanizerSettingsKindV2 = HumanizerSettingsKindV1.evolve(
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

export const HumanizerSettingsKind = HumanizerSettingsKindV2.evolve(
	(e) =>
		e
			.addState("registers", arr(RegisterRow))
			.addMethod("setRegisters", obj({ rows: arr(RegisterRow) }), arr(RegisterRow))
			.addMethod("addRegister", obj({ label: str({ min: 1, max: 80 }) }), RegisterRow)
			.addMethod(
				"renameRegister",
				obj({ id: str({ min: 1, max: 60 }), label: str({ min: 1, max: 80 }) }),
				RegisterRow,
			)
			.addMethod("removeRegister", obj({ id: str({ min: 1, max: 60 }) }), nul())
			.changeTick("read", {
				gives: ["context", "proseEmDash", "bannedWords", "off", "exceptions", "registers"],
			})
			.changeTick("edit", {
				gives: [
					"read",
					"setContext",
					"setProseEmDash",
					"setBannedWords",
					"setOff",
					"setExceptions",
					"setRegisters",
					"addRegister",
					"renameRegister",
					"removeRegister",
				],
			}),
	{
		input: obj({
			context: opt(ContextChoice),
			proseEmDash: opt(bool()),
			bannedWords: opt(arr(str())),
			off: opt(arr(str())),
			exceptions: opt(arr(ExceptionRow)),
			registers: opt(arr(RegisterRow)),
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

/**
 * Hemmingway's settings (`apo.humanizer.hemmingway`), one seeded configuration thing in Pi: whether the rewrite tool
 * may spend on the Hemmingway writing model (`enabled`, off until a person turns it on), whether an API key is saved,
 * and its last four characters as a hint. The key itself is in Pi's vault, bound to this thing, never in a value or a
 * page. Read by people; edited with Edit (people only).
 */
export const HemmingwaySettingsKindV1 = humanizerPlugin.thing("hemmingway", {
	version: 1,
	state: {
		enabled: bool(),
		keySet: bool(),
		keyHint: str(),
	},
	methods: {
		/** Puts the key in Pi's vault for this thing, keeping only its last four characters as a hint; answers whether one is set. */
		setKey: method(obj({ key: str({ min: 1, max: 400 }) }), bool()),
		/** Forgets the key: its vault value removed and rewriting turned off; answers null. */
		removeKey: method(obj({}), nul()),
		/** Turns the rewrite tool's spending on or off; answers the value now. */
		setEnabled: method(obj({ on: bool() }), bool()),
	},
	ticks: {
		read: {
			label: messages.message("hemmingwayTickRead"),
			gives: ["enabled", "keySet", "keyHint"],
			atLeast: viewer,
		},
		edit: {
			label: messages.message("hemmingwayTickEdit"),
			for: "people",
			gives: ["read", "setKey", "removeKey", "setEnabled"],
			atLeast: editor,
		},
	},
	input: obj({ enabled: opt(bool()) }),
	seed: { name: "Hemmingway", input: {} },
});

/** The thinking levels the API takes: off (`enable_thinking: false`), or `reasoning_effort` low, medium or xhigh. */
export const HEMMINGWAY_THINKING = ["off", "low", "medium", "xhigh"] as const;
export type HemmingwayThinking = (typeof HEMMINGWAY_THINKING)[number];
const ThinkingChoice = oneOf(...HEMMINGWAY_THINKING);

/**
 * Hemmingway's settings at version 2: the model (chosen from the list `GET /v1/models` gives for the key, or typed
 * for a model newer than the list), the thinking level, and what rewriting spent in the last day and the last
 * thirty days. Older things keep their stored values; the new fields start at the defaults.
 */
export const HemmingwaySettingsKind = HemmingwaySettingsKindV1.evolve(
	(e) =>
		e
			.addState("model", str())
			.addState("thinking", str())
			.addState("models", arr(str()))
			.addState("spend24h", num())
			.addState("spend30d", num())
			.addState("rewrites24h", int())
			.addMethod("setModel", obj({ model: str({ min: 1, max: 80 }) }), str())
			.addMethod("setThinking", obj({ thinking: ThinkingChoice }), ThinkingChoice)
			.addMethod("refreshModels", obj({}), arr(str()))
			.changeTick("read", {
				gives: [
					"enabled",
					"keySet",
					"keyHint",
					"model",
					"thinking",
					"models",
					"spend24h",
					"spend30d",
					"rewrites24h",
				],
			})
			.changeTick("edit", {
				gives: ["read", "setKey", "removeKey", "setEnabled", "setModel", "setThinking", "refreshModels"],
			}),
	{
		input: obj({
			enabled: opt(bool()),
			model: opt(str({ min: 1, max: 80 })),
			thinking: opt(ThinkingChoice),
		}),
	},
);

/** A Hemmingway settings thing's id. */
export type HemmingwaySettingsId = IdOf<typeof HemmingwaySettingsKind>;

/** What one rewrite answers the rewrite tool: the text, the model and what it cost, or why it did not run. */
export const RewriteAnswer = obj({
	ok: bool(),
	text: str(),
	model: str(),
	promptTokens: int(),
	cachedTokens: int(),
	completionTokens: int(),
	costUsd: num(),
	error: opt(str()),
});
export type RewriteAnswer = Static<typeof RewriteAnswer>;

/**
 * One rewrite through the Hemmingway writing model, on the server (the session's worker holds it for one call): the
 * key stays in Pi's vault and the request leaves from the server, never from a worker with the key in hand.
 */
export const HemmingwayRewrite = humanizerPlugin.remote("hemmingway-rewrite", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: { rewrite: method(obj({ text: str({ min: 1, max: 100_000 }) }), RewriteAnswer) },
});
