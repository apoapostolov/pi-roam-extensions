// The conductor on a session's worker: its tools through the conductor tools kind (with the place policy read
// from the nearest held thing and kept in a live source the tools, prompt section and hook share), and one
// always-installed extension carrying the prompt section that reinjects the orchestration state before every request
// (so after every compaction, automatically) and the `beforeCompact` hook that checkpoints the state before any
// compaction Durable or the `compact` tool runs.

import {
	type Context,
	contribute,
	defineFacet,
	forbidden,
	type NativeWatchable,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { MANAGE, switchOf } from "@earendil-works/pi-roam/v1/harness";
import { CompactionTask, defineExtension, hook, section } from "@earendil-works/pi-roam/v1/worker";
import {
	againAll,
	againWhen,
	type CodeModeTool,
	HarnessPlugins,
	type HeldThing,
	managedPart,
	SessionHarness,
	switchesTools,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { noteAutomaticCompaction } from "./compact.ts";
import { DEFAULT_POLICY, normalizePolicy, resolveConfig } from "./config.ts";
import { CONDUCTOR_SWITCHES, ConductorToolsKind } from "./contract.ts";
import { serveConductorControl } from "./control.ts";
import { renderPromptSection, SKILL_SECTION_UNINITIALIZED } from "./layout.ts";
import { CONDUCTOR_TOOL_PREFIX } from "./names.ts";
import { conductorPlugin } from "./plugin.ts";
import { Store } from "./store.ts";
import { conductorTools, type PolicySource } from "./tools.ts";

/** The namespace's one line in every request's code-mode section. */
export const CONDUCTOR_DESCRIPTION =
	"Conductor: durable task graph, subagent delegation, verified validation, transactional compaction, checkpoints and budgets under .conductor.";

/** What the model reads on demand (`api("apo__conductor__tools")`). */
export const CONDUCTOR_INSTRUCTIONS = `init({ objective, acceptance_criteria?, constraints?, config? }); status({}); task_add({ tasks: [{ title, objective, dependencies?, priority?, max_attempts?, token_budget?, acceptance_criteria?, required_artifacts? }] }); task_update({ id, status?, note?, ...fields, invalidate_downstream? }); task_list({ status?, include_closed? }); next_tasks({ limit? }); task_invalidate({ id, reason? }); delegate({ task_id, role, instructions?, context_references?, model?, tools?, wait?, persistence_mode?, name? }); agents({ name?, archived?, sync? }); agent_send({ agent, message, wait? }); agent_stop({ agent, archive? }); compact({ instructions?, preserve_topics?, checkpoint_id? }); checkpoint({ note?, checkpoint_id? }); recover({}); validate({ task_id, outcome, evidence?, notes?, validator? }); knowledge({ kind, status, title, content, provenance? }); budget({ change? }); configure({ change?, profile? }). Task statuses: PENDING, READY, RUNNING, AWAITING_VALIDATION, COMPLETED, FAILED, BLOCKED, CANCELLED, SUPERSEDED. Never complete a task with task_update: move it to AWAITING_VALIDATION and validate with evidence.`;

/** The held conductor tools thing's Read members as the worker reads them. */
type HeldRead = {
	readonly disabled: NativeWatchable<readonly string[]>;
	readonly policy?: NativeWatchable<unknown>;
};

/**
 * Waits until the held reference leaves `loading` (a link down a moment, a reload): its grant and state are only its
 * last values until then, so a call waits rather than reading stale switches or policy.
 */
async function settled(held: HeldThing, context: Context): Promise<void> {
	try {
		await until(held.ref.state, (now) => now.kind !== "loading", context);
	} catch {
		context.abortSignal?.throwIfAborted();
	}
}

/**
 * A tool guarded by its held thing: the call waits for a loading reference, refuses once the thing is no longer the
 * one in effect or its reference no longer gives the agents Use, is refused when its switch is off now, and refreshes
 * the shared policy source from the reference's current policy before running.
 */
function guardedTool(
	tool: CodeModeTool,
	held: HeldThing,
	inEffect: (thing: HeldThing["thing"]) => boolean,
	policy: PolicySource,
): CodeModeTool {
	return {
		...tool,
		execute: async (args, api, context) => {
			if (held.ref.state.value.kind === "loading") await settled(held, context);
			if (!inEffect(held.thing)) {
				throw forbidden(`conductor: ${tool.name} comes from conductor tools no longer in effect`);
			}
			const use = held.ref.state.value.kind === "live" ? withTicks(held.ref, "use") : undefined;
			if (use === undefined) throw forbidden(`conductor: ${tool.name} is no longer given here`);
			const read = use as unknown as HeldRead;
			if ((read.disabled.value as readonly string[]).includes(switchOf(tool.name))) {
				throw forbidden(`conductor: ${tool.name} is switched off here`);
			}
			if (read.policy?.value !== undefined) policy.value = normalizePolicy(read.policy.value);
			return tool.execute(args, api, context);
		},
	} as CodeModeTool;
}

export default defineFacet((host, self) => {
	// The place policy in effect, updated by the tools kind's part (and refreshed at each guarded call).
	const policy: PolicySource = { value: DEFAULT_POLICY };
	serveConductorControl(host, policy);
	contribute(host, conductorPlugin.id("prompt"), (part) => {
		part.contribute(HarnessPlugins, [
			defineExtension({
				name: conductorPlugin.id("prompt"),
				sections: [
					section("conductor", async (input, _context) => {
						// The section only exists while the conductor tools are callable (switched on and held here).
						if (!input.agent.callable.some((tool) => tool.name.startsWith(CONDUCTOR_TOOL_PREFIX)))
							return undefined;
						const cwd = input.env?.cwd ?? input.agent.cwd;
						if (cwd === undefined) return SKILL_SECTION_UNINITIALIZED;
						const store = new Store(cwd);
						try {
							if (!(await store.initialized())) return SKILL_SECTION_UNINITIALIZED;
							const snap = await store.load();
							const effective = resolveConfig(snap.config, normalizePolicy(policy.value)).config;
							return renderPromptSection({
								state: snap.state,
								config: effective,
								tasks: snap.tasks,
								agents: snap.agents,
								knowledge: snap.knowledge,
								metrics: snap.metrics,
								checkpoint: snap.checkpoint,
								contextTokens: null,
							});
						} catch (error) {
							return `## Conductor\nState could not be read (${(error as Error).message}). Use status to diagnose.`;
						}
					}),
				],
				hooks: [
					hook(CompactionTask, {
						beforeCompact: async (compaction, api, context) => {
							try {
								const agent = await api.agent(context);
								const cwd = agent.cwd;
								if (cwd === undefined) return undefined;
								const store = new Store(cwd);
								const first = compaction.entries[0] as { id?: unknown; head?: unknown } | undefined;
								const headBefore =
									first !== undefined && first.head !== undefined && typeof first.id === "number"
										? first.id
										: null;
								await noteAutomaticCompaction(
									store,
									{ reason: compaction.reason, messages: compaction.messages, headBefore },
									api.now(),
								);
							} catch {
								// A checkpoint before compaction is best-effort: never block compaction for it.
							}
							return undefined;
						},
					}),
				],
			}),
		]);
	});
	contribute(host, conductorPlugin.id("tools"), (part) => {
		const harness = part.registry(SessionHarness);
		const tools = conductorTools({ harness, policy });
		// The thing the part was last given as the nearest: a nearer one made since (or none held any more) calls the
		// part again, and a tool built from the one before refuses its call from then on.
		let nearestNow: HeldThing["thing"] | undefined;
		const inEffect = (thing: HeldThing["thing"]) => thing === (nearestNow as HeldThing["thing"] | undefined);
		thingHarness(part, ConductorToolsKind, (things) => {
			const nearest = things.at(-1);
			nearestNow = nearest?.thing;
			const use = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
			if (nearest === undefined || use === undefined) {
				policy.value = DEFAULT_POLICY;
				return {};
			}
			const read = use as unknown as HeldRead;
			policy.value = normalizePolicy(read.policy?.value);
			const off = read.disabled.value;
			const switchNames = [...tools.map((tool) => switchOf(tool.name)), MANAGE];
			const again = againAll(
				againWhen([read.disabled], (now) => switchNames.filter((name) => now.includes(name)).join(",")),
				...(read.policy === undefined ? [] : [againWhen([read.policy], (value) => JSON.stringify(value ?? null))]),
			);
			return {
				tools: tools
					.filter((tool) => !(off as readonly string[]).includes(switchOf(tool.name)))
					.map((tool) => guardedTool(tool, nearest as unknown as HeldThing, inEffect, policy)),
				...managedPart(off),
				again,
			};
		});
	});
	switchesTools(self, ConductorToolsKind, {
		description: CONDUCTOR_DESCRIPTION,
		instructions: CONDUCTOR_INSTRUCTIONS,
		names: CONDUCTOR_SWITCHES,
		seed: "Conductor",
	});
});
