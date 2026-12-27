// The plugin on the server: its two request types (questions and handoffs, next-step options), which the agents raise
// from their session and a person answers in the transcript's cards, and its tools kind (one switch per tool plus the
// cards' settings, seeded in Pi): the switches live in the kind's switches value, the settings in its settings value,
// and its state and methods read and write both.

import {
	type Ctx,
	defineFacet,
	type FacetHost,
	type KindName,
	type PiRoamPrincipal,
	type ThingListRow,
	ThingsList,
} from "@earendil-works/pi-roam/v1";
import { MANAGE, switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveRequestTypes, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	ASK_NEXT_SETTINGS_DEFAULTS,
	ASK_NEXT_SWITCHES,
	type AskNextSettingName,
	AskNextSettings,
	type AskNextToolsId,
	AskNextToolsKind,
	AskRequest,
	NextStepsRequest,
} from "./contract.ts";
import { askNextPlugin } from "./plugin.ts";

/** The tools' switches, a value per thing: none off until written. */
const Switches = askNextPlugin.thingValue(AskNextToolsKind, "switches", switchesValue(ASK_NEXT_SWITCHES));

/** The cards' settings, a value per thing: `ASK_NEXT_SETTINGS_DEFAULTS` until written. */
const Settings = askNextPlugin.thingValue(AskNextToolsKind, "settings", {
	version: 1,
	schema: AskNextSettings,
	empty: ASK_NEXT_SETTINGS_DEFAULTS,
});

/** The settings with defaults filled in for any field a stored value lacks. */
function filled(settings: Partial<AskNextSettings>): AskNextSettings {
	return {
		recommended: settings.recommended ?? ASK_NEXT_SETTINGS_DEFAULTS.recommended,
		risky: settings.risky ?? ASK_NEXT_SETTINGS_DEFAULTS.risky,
		askOther: settings.askOther ?? ASK_NEXT_SETTINGS_DEFAULTS.askOther,
		askComments: settings.askComments ?? ASK_NEXT_SETTINGS_DEFAULTS.askComments,
		askRephrase: settings.askRephrase ?? ASK_NEXT_SETTINGS_DEFAULTS.askRephrase,
	};
}

/** A switch the kind knows: a tool's or `manage`. */
type SwitchName = (typeof ASK_NEXT_SWITCHES)[number] | typeof MANAGE;

/** The switch names the kind knows, in its order: the tools then `manage`. */
const KNOWN: readonly SwitchName[] = [...ASK_NEXT_SWITCHES, MANAGE];

/** `names` as switches in the kind's order, each once. */
function inOrder(names: readonly string[]): SwitchName[] {
	return KNOWN.filter((name) => names.includes(name));
}

/** The old separate plugins' tools kinds: their things are left in Pi when this plugin replaces them. */
const OLD_TOOLS_KINDS = ["apo.ask.tools", "apo.next-steps.tools"] as const;

/** Whether this server process has already found no old tools things left to remove. */
let oldToolsGone = false;

/**
 * Removes the things the old separate ask and next-steps plugins seeded in Pi (`OLD_TOOLS_KINDS`): without their kinds
 * registered they linger as settings pages with no content. Runs with the caller's rights, so a caller who may not
 * remove them in Pi leaves it for one who may; nothing to remove marks it done.
 */
async function forgetOldTools(ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	if (oldToolsGone) return;
	const things = await ctx.get(Things, {});
	const pi = await things.pi({}, ctx);
	for (const kind of OLD_TOOLS_KINDS) {
		const list = await ctx.get(ThingsList, { workspace: pi, kind: kind as KindName, from: "" });
		let rows: readonly ThingListRow[];
		try {
			const watching = await list.list.watch(ctx);
			rows = watching.value.rows;
			await watching.stop();
		} finally {
			list.release();
		}
		for (const row of rows) await things.remove({ thing: row.thing }, ctx);
	}
	oldToolsGone = true;
}

/**
 * Serves the tools kind: the switches value behind `disabled` (Read, Viewer) and `switchTool` (Edit, people at Editor,
 * agents at Admin), the settings value behind the five settings state members and `setSetting` (Edit), `making`
 * starting a made thing's switches from its input's `disabled`, and the removal of the old separate plugins' tools
 * things (`forgetOldTools`) when the thing opens for a caller who may remove them. The kind is seeded by `seed` with
 * every switch on and the default settings.
 */
function serveTools(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, AskNextToolsKind, {
		values: [Switches, Settings],
		implement: ({ thing, self }) => {
			const switches = Switches.at(self, thing as AskNextToolsId);
			const settings = Settings.at(self, thing as AskNextToolsId);
			const setting = (name: AskNextSettingName) => () =>
				self.derive([settings.value], ([stored]) => filled(stored)[name]);
			// Not a member: run once while the object lives; a caller who may not remove old things leaves it for one who may.
			self.open(
				async (ctx) => {
					try {
						await forgetOldTools(ctx as Ctx<PiRoamPrincipal>);
					} catch {
						// Not this caller's to do: the next one who opens the thing tries again.
					}
					return undefined;
				},
				() => undefined,
			);
			return {
				disabled: () => self.derive([switches.value], ([off]) => inOrder(off)),
				recommended: setting("recommended"),
				risky: setting("risky"),
				askOther: setting("askOther"),
				askComments: setting("askComments"),
				askRephrase: setting("askRephrase"),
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
					let next: AskNextSettings = { ...ASK_NEXT_SETTINGS_DEFAULTS };
					await settings.update((current) => {
						next = { ...filled(current), [name]: on };
						return next;
					}, ctx);
					return next;
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await Switches.start(thing as AskNextToolsId, inOrder(input.disabled), ctx);
		},
	});
}

export default defineFacet((host, self) => {
	serveRequestTypes(self, [AskRequest, NextStepsRequest]);
	serveTools(host);
});
