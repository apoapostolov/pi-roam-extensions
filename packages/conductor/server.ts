// The conductor on the server: its tools kind's switches and place policy. The kind (version 2) carries the
// switches value (one switch per tool, seeded all on) and the policy value (defaults, caps and guardrails for new
// orchestrations at this place, seeded with the built-in balanced policy). Edit (people at Editor, agents at Admin)
// flips one switch (`switchTool`) or changes the policy (`setPolicy`, `resetPolicy`); Read (Viewer) gives both to the
// worker, the Settings page and anything else that holds the thing. Override here, Disable here and pi.json lock work
// as for every other thing; nothing else lives on the server — the orchestration state is files in the working folder.

import { defineFacet, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { MANAGE, switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { clonePolicy, DEFAULT_POLICY, mergePolicy, normalizePolicy } from "./config.ts";
import {
	CONDUCTOR_SWITCHES,
	type ConductorSwitch,
	type ConductorToolsId,
	ConductorToolsKind,
	PolicySchema,
} from "./contract.ts";
import { conductorPlugin } from "./plugin.ts";
import type { PolicyShape } from "./types.ts";

/** The switch names the kind knows, in its order: the tools then `manage`. */
const KNOWN: readonly ConductorSwitch[] = [...CONDUCTOR_SWITCHES, MANAGE];

/** A stored list of switches as the kind's order, known names only, each once (an older list drops unknown names). */
function inOrder(names: readonly string[]): ConductorSwitch[] {
	return KNOWN.filter((name) => names.includes(name));
}

export function migrateSwitches(old: unknown): ConductorSwitch[] {
	if (!Array.isArray(old)) return [];
	return inOrder(old.filter((name): name is string => typeof name === "string"));
}

/** The tools' switches, a value per thing: every switch on until written; version 2 adds `configure` (starts on). */
const Switches = conductorPlugin.thingValue(ConductorToolsKind, "switches", {
	version: 2,
	schema: switchesValue(CONDUCTOR_SWITCHES).schema,
	empty: [],
	migrate: migrateSwitches,
});

/** The place policy, a value per thing: the built-in Balanced policy until written. */
const PolicyValues = conductorPlugin.thingValue(ConductorToolsKind, "policy", {
	version: 1,
	schema: PolicySchema,
	empty: DEFAULT_POLICY,
});

/** The policy a stored value stands for (filled from defaults and validated). */
function filledPolicy(stored: unknown): PolicyShape {
	return normalizePolicy(stored);
}

function serveTools(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, ConductorToolsKind, {
		values: [Switches, PolicyValues],
		implement: ({ thing, self }) => {
			const switches = Switches.at(self, thing as ConductorToolsId);
			const policy = PolicyValues.at(self, thing as ConductorToolsId);
			return {
				disabled: () => self.derive([switches.value], ([off]) => inOrder(migrateSwitches(off))),
				policy: () => self.derive([policy.value], ([stored]) => filledPolicy(stored)),
				switchTool: async ({ tool, on }: { tool: string; on: boolean }, ctx) => {
					// The switches as this flip wrote them, the others as the value held them then.
					let written: ConductorSwitch[] = [];
					await switches.update((off) => {
						written = inOrder(on ? off.filter((name) => name !== tool) : [...off, tool]);
						return written;
					}, ctx);
					return written;
				},
				setPolicy: async ({ patch }: { patch: Record<string, unknown> }, ctx) => {
					let next: PolicyShape = filledPolicy(policy.value);
					await policy.update((current) => {
						next = mergePolicy(filledPolicy(current), patch);
						return next;
					}, ctx);
					return next;
				},
				resetPolicy: async (_args: Record<string, never>, ctx) => {
					const next = clonePolicy(DEFAULT_POLICY);
					await policy.update(() => next, ctx);
					return next;
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await Switches.start(thing as ConductorToolsId, inOrder(migrateSwitches(input.disabled)), ctx);
		},
	});
}

export default defineFacet((host) => {
	serveTools(host);
});
