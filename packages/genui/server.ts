// The plugin on the server: its board request type, and the genui tools kind (`show` and every block kind as a
// switch, seeded in Pi, overridden per place). The switches are a value per thing: one flips in the value's
// transaction, a group flips all its kinds in it, and a thing's first value is its input's. The stored value is
// version 8 adds the advancedCharts switch; version 7 the ideas chip switch; version 6 added the dashboard tool; version 5 the tools beside show; version 4 the block kinds after parity; version 3 was "show" and the 31 kinds before 0.6 parity; version 2 "show" and the first 30;
// version 1 only "show" beside "manage"), migrated
// by dropping names no longer known.

import type {
	Contract,
	Ctx,
	FacetHost,
	JsonValue,
	PiRoamPrincipal,
	ThingId,
	ThingKind,
} from "@earendil-works/pi-roam/v1";
import { contribute, defineFacet, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import {
	Http,
	serveRequestTypes,
	type ThingImplementArgs,
	type ThingImplementation,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { groupSwitches } from "./blocks.ts";
import { serveConnections } from "./connection.ts";
import {
	type BlockGroupName,
	Disabled,
	GENUI_SWITCHES,
	GenuiRequest,
	type GenuiSwitch,
	GenuiToolsKind,
} from "./contract.ts";
import { serveMarketConnections } from "./market-connection.ts";
import { serveMarketSearch } from "./market-server.ts";
import { serveOpenverseConnections } from "./openverse-connection.ts";
import { servePhotos } from "./photos-server.ts";
import { genuiPlugin } from "./plugin.ts";
import { type PresetName, presetKeptOff } from "./presets.ts";
import { serveUnsplashConnections } from "./unsplash-connection.ts";
import { serveVideoConnections } from "./video-connection.ts";
import { serveVideoSearch } from "./video-server.ts";
import { serveWeatherConnections } from "./weather-connection.ts";
import { serveWeatherSearch } from "./weather-server.ts";

/** The switches named in `names`, in the order Settings lists them (names no longer known are left out). */
export function inOrder(names: readonly string[]): GenuiSwitch[] {
	return GENUI_SWITCHES.filter((name) => names.includes(name));
}

/** A stored value of an older version as the switches of version 8: `show`, the block kinds and tools it knows kept. */
export function migrateSwitches(old: JsonValue, from: number): GenuiSwitch[] {
	if (from > 8 || !Array.isArray(old)) return [];
	return inOrder(old.filter((name): name is string => typeof name === "string"));
}

/** The switches off with `tool` switched on or off, in Settings order. */
export function flipSwitch(off: readonly GenuiSwitch[], tool: GenuiSwitch, on: boolean): GenuiSwitch[] {
	return inOrder(on ? off.filter((name) => name !== tool) : [...off, tool]);
}

/** The switches off with every kind of `group` switched on or off, in Settings order; the rest stay. */
export function flipGroup(off: readonly GenuiSwitch[], group: BlockGroupName, on: boolean): GenuiSwitch[] {
	const kinds = groupSwitches(group) as readonly GenuiSwitch[];
	const rest = off.filter((name) => !kinds.includes(name));
	return inOrder(on ? rest : [...rest, ...kinds]);
}

/** The switches, a value per thing: none off until written; version 8 is the surface switches (show, ideas, advancedCharts), every block kind and every tool. */
export const Switches = genuiPlugin.thingValue(GenuiToolsKind, "switches", {
	version: 8,
	schema: Disabled,
	empty: [],
	migrate: migrateSwitches,
});

/**
 * Registers genui tools kind `Kind` on `host` over its switches value `Switches`: `disabled` in Settings order, a
 * flip of one switch, a flip of a whole group, and a made thing's switches from its input.
 */
function serveTools<C extends Contract, I extends { readonly disabled?: readonly GenuiSwitch[] }, F>(
	host: FacetHost<PiRoamPrincipal>,
	Kind: ThingKind<C, I, F>,
): void {
	const implementation = {
		values: [Switches],
		implement: ({ thing, self, workspace }: ThingImplementArgs<C>) => {
			const switches = Switches.at(self, thing as never);
			return {
				disabled: () => self.derive([switches.value], ([off]) => inOrder(off)),
				switchTool: async ({ tool, on }: { tool: GenuiSwitch; on: boolean }, ctx: Ctx<PiRoamPrincipal>) => {
					// The switches as this flip wrote them, the others as the value held them then.
					let written: GenuiSwitch[] = [];
					await switches.update((off) => {
						written = flipSwitch(off, tool, on);
						return written;
					}, ctx);
					return written;
				},
				switchGroup: async ({ group, on }: { group: BlockGroupName; on: boolean }, ctx: Ctx<PiRoamPrincipal>) => {
					// The group's kinds all on or all off; the rest stay as they were.
					let written: GenuiSwitch[] = [];
					await switches.update((off) => {
						written = flipGroup(off, group, on);
						return written;
					}, ctx);
					return written;
				},
				/** Writes the switches to one preset's mask, keeping ideas off when turned off by hand; answers the switches off. */
				setPreset: async ({ preset }: { preset: PresetName }, ctx: Ctx<PiRoamPrincipal>) => {
					let written: GenuiSwitch[] = [];
					await switches.update((off) => {
						written = presetKeptOff(off, preset) as GenuiSwitch[];
						return written;
					}, ctx);
					return written;
				},
				/** Deletes this place's override so the one above applies again: removing is deleting. */
				inherit: async (_args: Record<string, never>, ctx: Ctx<PiRoamPrincipal>) => {
					const move = withTicks(await ctx.get(Workspace, { workspace }), "move");
					if (move === undefined)
						throw new Error("Removing this override here needs the Move tick at this place.");
					await move.removeThing({ thing }, ctx);
					return true;
				},
			};
		},
		making: async ({ thing, input }: { readonly thing: ThingId; readonly input: I }, ctx: Ctx<PiRoamPrincipal>) => {
			await Switches.start(thing as never, inOrder(input.disabled ?? []), ctx);
		},
	};
	// The kind's members are the ones the declaration names; TypeScript can't follow them through the generic call.
	thingServer(host, Kind, implementation as unknown as ThingImplementation<C, I, F>);
}

// A photo block (`image`, `images`) shows a photo straight from its https url: the page lets `https:` images in for us.
const PHOTO_CSP: Readonly<Record<string, readonly string[]>> = { "img-src": ["https:"] };
// A video block embeds the YouTube and Vimeo players, or plays an https file: only those frames and media pass.
const VIDEO_CSP: Readonly<Record<string, readonly string[]>> = {
	"frame-src": ["https://www.youtube-nocookie.com", "https://www.youtube.com", "https://player.vimeo.com"],
	"media-src": ["https:"],
};

export default defineFacet((host, self) => {
	serveRequestTypes(self, [GenuiRequest]);
	serveTools(host, GenuiToolsKind);
	serveConnections(host);
	serveMarketConnections(host);
	serveMarketSearch(host);
	serveOpenverseConnections(host);
	serveVideoConnections(host);
	serveVideoSearch(host);
	serveUnsplashConnections(host);
	serveWeatherConnections(host);
	serveWeatherSearch(host);
	// The page's CSP starts with 'self' data: blob: for images; ours adds any https host the board's photos come from.
	contribute(host, genuiPlugin.id("page-photos"), (self) =>
		self.contribute(Http, { csp: { ...PHOTO_CSP, ...VIDEO_CSP } }),
	);
	// The photos settings kind (the Unsplash access key in Pi's vault) and the photo search the agents' tool asks.
	servePhotos(host);
});
