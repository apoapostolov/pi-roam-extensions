// The plugin on the server: its two request types (questions and handoffs, next-step options), which the agents raise
// from their session and a person answers in the transcript's cards, and its tools kind (one switch per tool plus the
// cards' and the reply's settings, seeded in Pi): the switches live in the kind's switches value, the settings in its
// settings value, and its state and methods read and write both.

import { defineFacet, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { MANAGE, switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	ArtifactsRequest,
	ASK_NEXT_SETTINGS_DEFAULTS,
	ASK_NEXT_SWITCHES,
	type AskNextSettingName,
	AskNextSettings,
	type AskNextToolsId,
	AskNextToolsKind,
	AskRequest,
	NextStepsRequest,
	VoteRequest,
} from "./contract.ts";
import { askNextPlugin } from "./plugin.ts";

/** A stored value of an older version as the switches: known names kept, unknown ones dropped. */
export function migrateSwitches(old: unknown): string[] {
	if (!Array.isArray(old)) return [];
	const known = new Set<string>([...ASK_NEXT_SWITCHES, MANAGE]);
	const kept = old.filter((name): name is string => typeof name === "string" && known.has(name));
	return [...new Set(kept)];
}

/** The tools' switches, a value per thing: none off until written; version 2 adds `artifacts`, version 3 the new tools. */
const Switches = askNextPlugin.thingValue(AskNextToolsKind, "switches", {
	...switchesValue(ASK_NEXT_SWITCHES),
	version: 3,
	migrate: migrateSwitches,
});

/**
 * The cards' and the reply's settings, a value per thing: `ASK_NEXT_SETTINGS_DEFAULTS` until written. Version 2 adds
 * `proceed`; a version 1 value (the five card settings) is read with its default filled in.
 */
const Settings = askNextPlugin.thingValue(AskNextToolsKind, "settings", {
	version: 2,
	schema: AskNextSettings,
	empty: ASK_NEXT_SETTINGS_DEFAULTS,
	migrate: (old) => {
		const prior =
			typeof old === "object" && old !== null && !Array.isArray(old) ? (old as Partial<AskNextSettings>) : {};
		return filled(prior);
	},
});

/** The settings with defaults filled in for any field a stored value lacks. */
function filled(settings: Partial<AskNextSettings>): AskNextSettings {
	return {
		recommended: settings.recommended ?? ASK_NEXT_SETTINGS_DEFAULTS.recommended,
		risky: settings.risky ?? ASK_NEXT_SETTINGS_DEFAULTS.risky,
		askOther: settings.askOther ?? ASK_NEXT_SETTINGS_DEFAULTS.askOther,
		askComments: settings.askComments ?? ASK_NEXT_SETTINGS_DEFAULTS.askComments,
		askRephrase: settings.askRephrase ?? ASK_NEXT_SETTINGS_DEFAULTS.askRephrase,
		proceed: settings.proceed ?? ASK_NEXT_SETTINGS_DEFAULTS.proceed,
	};
}

/** The five card settings `setSetting` changes (version 2's schema; `proceed` has `setProceed`). */
type CardSettingName = Exclude<AskNextSettingName, "proceed">;

/** A switch the kind knows: a tool's or `manage`. */
type SwitchName = (typeof ASK_NEXT_SWITCHES)[number] | typeof MANAGE;

/** The switch names the kind knows, in its order: the tools then `manage`. */
const KNOWN: readonly SwitchName[] = [...ASK_NEXT_SWITCHES, MANAGE];

/** `names` as switches in the kind's order, each once. */
function inOrder(names: readonly string[]): SwitchName[] {
	return KNOWN.filter((name) => names.includes(name));
}

/** The five card settings as `setSetting` answers them (version 2's schema: no `proceed`). */
function cardSettings(settings: AskNextSettings) {
	return {
		recommended: settings.recommended,
		risky: settings.risky,
		askOther: settings.askOther,
		askComments: settings.askComments,
		askRephrase: settings.askRephrase,
	};
}

/**
 * Serves the tools kind: the switches value behind `disabled` (Read, Viewer) and `switchTool` (Edit, people at Editor,
 * agents at Admin), the settings value behind the six settings state members, `setSetting` (the five card settings)
 * and `setProceed` (Edit), and `making` starting a made thing's switches from its input's `disabled`. The kind is
 * seeded by `seed` with every switch on and the default settings.
 */
function serveTools(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, AskNextToolsKind, {
		values: [Switches, Settings],
		implement: ({ thing, self }) => {
			const switches = Switches.at(self, thing as AskNextToolsId);
			const settings = Settings.at(self, thing as AskNextToolsId);
			const setting = (name: AskNextSettingName) => () =>
				self.derive([settings.value], ([stored]) => filled(stored)[name]);
			return {
				disabled: () => self.derive([switches.value], ([off]) => inOrder(off)),
				recommended: setting("recommended"),
				risky: setting("risky"),
				askOther: setting("askOther"),
				askComments: setting("askComments"),
				askRephrase: setting("askRephrase"),
				proceed: setting("proceed"),
				switchTool: async ({ tool, on }, ctx) => {
					// The switches as this flip wrote them, the others as the value held them then.
					let written: SwitchName[] = [];
					await switches.update((off) => {
						written = inOrder(on ? off.filter((name) => name !== tool) : [...off, tool]);
						return written;
					}, ctx);
					return written;
				},
				setSetting: async ({ name, on }, ctx) => {
					let next: AskNextSettings = filled({});
					await settings.update((current) => {
						next = { ...filled(current), [name as CardSettingName]: on };
						return next;
					}, ctx);
					return cardSettings(next);
				},
				setProceed: async ({ on }, ctx) => {
					await settings.update((current) => ({ ...filled(current), proceed: on }), ctx);
					return on;
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await Switches.start(thing as AskNextToolsId, inOrder(input.disabled), ctx);
		},
	});
}

export default defineFacet((host, self) => {
	serveRequestTypes(self, [AskRequest, NextStepsRequest, ArtifactsRequest, VoteRequest]);
	serveTools(host);
});
