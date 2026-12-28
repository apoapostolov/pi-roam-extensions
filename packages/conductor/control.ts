// The conductor panel's control object (`ConductorControl`, served on a session's worker): one view of the
// project folder's `.conductor/` state, configuration validation and writes through `Store.patchConfig` under the
// place policy in effect, prompt preview, self-check and recent journal events. Admitted with `admitBySessionAccess`
// (people with Configure on the session, the session's own worker, the server); subagents never reach it because the
// conductor tools are main-scope and the panel contract is held by the page.

import {
	type Context,
	type FacetHost,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	until,
} from "@earendil-works/pi-roam/v1";
import { admitBySessionAccess } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { contextForModel, effectiveContextBudget } from "./budget.ts";
import { configChanges, mergeConfig, normalizePolicy, resolveConfig, validateConfig } from "./config.ts";
import { ConductorControl, type ControlCheck, type ControlView } from "./contract.ts";
import { renderPromptSection } from "./layout.ts";
import { noticesFor } from "./notices.ts";
import { configForNewProject, detectPreset } from "./presets.ts";
import { type Snapshot, Store } from "./store.ts";
import type { PolicySource } from "./tools.ts";
import type { ConductorConfigShape, ConfigPatch, PolicyShape, PresetName } from "./types.ts";

/** Sets one dotted config path on a patch object. */
function patchForPath(path: string, value: unknown): ConfigPatch {
	const parts = path.split(".");
	const root: Record<string, unknown> = {};
	let current = root;
	for (let index = 0; index < parts.length - 1; index++) {
		const next: Record<string, unknown> = {};
		current[parts[index]!] = next;
		current = next;
	}
	current[parts[parts.length - 1]!] = value;
	return root as ConfigPatch;
}

/** Reads a dotted path out of a config. */
function readPath(config: ConductorConfigShape, path: string): unknown {
	let current: unknown = config;
	for (const part of path.split(".")) {
		if (current === null || typeof current !== "object") return undefined;
		current = (current as Record<string, unknown>)[part];
	}
	return current;
}

/** The built-in defaults a reset restores: the place's default profile and policy defaults. */
function resetBase(policy: PolicyShape): ConductorConfigShape {
	return configForNewProject(policy, {}, policy.defaults.profile);
}

/** A short summary of task counts by status for the pill and overview. */
function countsOf(tasks: readonly { readonly status: string }[]): Record<string, number> {
	const counts: Record<string, number> = {};
	for (const task of tasks) counts[task.status] = (counts[task.status] ?? 0) + 1;
	return counts;
}

/** Serves `ConductorControl` on a session worker, reading the place policy in effect from `policy`. */
export function serveConductorControl(host: FacetHost<PiRoamPrincipal>, policy: PolicySource): void {
	const admit = admitBySessionAccess(ConductorControl);
	host.serve(
		ConductorControl,
		({ session }, principal, _admitted, self) => {
			const harnesses = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			const currentPolicy = (): PolicyShape => normalizePolicy(policy.value);
			const now = (): number => Date.now();
			const actorOf = (): string => (principal.kind === "person" ? principal.name : `${principal.kind}`);

			/** The session's working folder (the main conversation's location, from the harness and settings). */
			const folderOf = async (ctx: Context): Promise<string> => {
				const harness = await until(harnesses, (value) => value !== undefined, ctx);
				const known = await until(settings, (value) => value !== undefined, ctx);
				if (harness === undefined || known === undefined || known === null) {
					throw invalid("args", `conductor: the session (${session}) has no working folder yet`);
				}
				if (!known.known) throw invalid("args", "conductor: the session's settings are not known");
				const location = (await harness.location(known.main, ctx)) ?? known.location;
				const folder = location?.folder;
				if (typeof folder !== "string" || folder === "") {
					throw invalid("args", "conductor: this session has no working folder");
				}
				return folder;
			};
			const storeFor = async (ctx: Context): Promise<{ store: Store; folder: string }> => {
				const folder = await folderOf(ctx);
				return { store: new Store(folder), folder };
			};

			const viewOf = async (ctx: Context): Promise<ControlView> => {
				const { store, folder } = await storeFor(ctx);
				const placePolicy = currentPolicy();
				const base: ControlView = {
					initialized: false,
					folder,
					configVersion: 2,
					state: null,
					config: null,
					effective: null,
					preset: "custom",
					clamped: [],
					policy: placePolicy,
					tasks: [],
					agents: [],
					knowledge: [],
					metrics: null,
					checkpoint: null,
					warnings: [],
					notices: [],
					journal: [],
					prompt: "",
					budget: null,
				};
				if (!(await store.initialized())) return base;
				let snap: Snapshot;
				try {
					snap = await store.load();
				} catch (error) {
					return {
						...base,
						initialized: true,
						configVersion: 0,
						warnings: [(error as Error).message],
					};
				}
				const resolved = resolveConfig(snap.config, placePolicy);
				const effective = resolved.config;
				const context = contextForModel(effective);
				const journal = await store.readEvents();
				const running = snap.agents.filter((agent) => agent.status === "running").length;
				const prompt = renderPromptSection({
					state: snap.state,
					config: effective,
					tasks: snap.tasks,
					agents: snap.agents,
					knowledge: snap.knowledge,
					metrics: snap.metrics,
					checkpoint: snap.checkpoint,
					contextTokens: Math.max(0, snap.metrics.tokens.sessionInput),
				});
				return {
					...base,
					initialized: true,
					configVersion: snap.config.version,
					state: snap.state,
					config: snap.config,
					effective,
					preset: detectPreset(snap.config),
					clamped: [...resolved.clamped],
					policy: placePolicy,
					tasks: snap.tasks,
					agents: snap.agents,
					knowledge: snap.knowledge,
					metrics: snap.metrics,
					checkpoint: snap.checkpoint,
					warnings: [...snap.warnings, ...journal.warnings],
					notices: [
						...noticesFor({
							config: effective,
							state: snap.state,
							metrics: snap.metrics,
							events: journal.events,
						}),
					],
					journal: journal.events.slice(-100),
					prompt,
					budget: {
						contextTokens: Math.max(0, snap.metrics.tokens.sessionInput),
						effectiveBudget: effectiveContextBudget(effective),
						ceiling: context.ceiling,
						softRatio: context.softRatio,
						hardRatio: context.hardRatio,
						activeAgents: running,
						maxConcurrentAgents: effective.scheduling.maxConcurrentAgents,
						maxTotalTokens: effective.budgets.maxTotalTokens,
						maxCostUsd: effective.budgets.maxCostUsd,
						counts: countsOf(snap.tasks),
					},
				};
			};

			const loadForWrite = async (ctx: Context) => {
				const { store, folder } = await storeFor(ctx);
				if (!(await store.initialized())) {
					throw invalid("args", "conductor: not initialised here; call init first");
				}
				return { store, folder, snap: await store.load() };
			};

			const patch = async (
				change: ConfigPatch,
				ctx: Context,
				options: { readonly note?: string; readonly profile?: PresetName } = {},
			) => {
				const { store } = await loadForWrite(ctx);
				const written = await store.patchConfig(change, actorOf(), now(), {
					policy: currentPolicy(),
					...(options.profile === undefined ? {} : { profile: options.profile }),
					...(options.note === undefined ? {} : { note: options.note }),
				});
				return {
					requested: written.requested,
					effective: written.effective,
					clamped: [...written.clamped],
					changes: [...written.changes],
					checkpoint: written.checkpoint,
				};
			};

			return {
				view: (_args, ctx) => viewOf(ctx),
				validate: async ({ change }, ctx) => {
					const { snap } = await loadForWrite(ctx);
					let next: ConductorConfigShape;
					try {
						next = mergeConfig(snap.config as ConductorConfigShape, change as ConfigPatch);
						validateConfig(next);
					} catch (error) {
						const message = (error as Error).message;
						const path = /Configuration ([a-zA-Z0-9_.]+)/.exec(message)?.[1];
						return {
							ok: false,
							errors: [{ ...(path === undefined ? {} : { path }), message }],
							clamped: [],
							changes: [],
						};
					}
					const resolved = resolveConfig(next, currentPolicy());
					return {
						ok: true,
						errors: [],
						clamped: [...resolved.clamped],
						changes: [...configChanges(snap.config, next)],
					};
				},
				patch: async ({ change, actorNote }, ctx) => {
					if (principal.kind === "person" && _admitted === undefined) throw forbidden("conductor: not admitted");
					return patch(change as ConfigPatch, ctx, actorNote === undefined ? {} : { note: actorNote });
				},
				applyPreset: async ({ profile }, ctx) => {
					return patch({}, ctx, { profile: profile as PresetName, note: `preset ${profile}` });
				},
				reset: async ({ scope, path }, ctx) => {
					const { snap } = await loadForWrite(ctx);
					const base = resetBase(currentPolicy());
					if (scope === "all") {
						const next = { ...base };
						const { version: _version, ...rest } = next;
						return patch(rest as ConfigPatch, ctx, { note: "reset project" });
					}
					if (path === undefined || path === "") {
						throw invalid("args", "conductor: reset needs a path");
					}
					const value = scope === "group" ? readPath(base, path) : readPath(base, path);
					if (value === undefined) throw invalid("args", `conductor: unknown setting path ${path}`);
					if (scope === "group") {
						const basePatch = patchForPath(path, value);
						const desired = mergeConfig(snap.config, basePatch);
						const { version: _version, ...rest } = desired;
						return patch(rest as ConfigPatch, ctx, { note: `reset ${path}` });
					}
					return patch(patchForPath(path, value), ctx, { note: `reset ${path}` });
				},
				previewPrompt: async (_args, ctx) => {
					const view = await viewOf(ctx);
					if (!view.initialized) return { text: "The conductor is not initialised in this session yet." };
					return { text: view.prompt };
				},
				selfCheck: async (_args, ctx) => {
					const { store, folder } = await storeFor(ctx);
					const placePolicy = currentPolicy();
					const checks: ControlCheck[] = [];
					const initialized = await store.initialized();
					checks.push({
						id: "initialized",
						ok: initialized,
						label: "State folder",
						detail: initialized
							? `.conductor exists in ${folder}`
							: "No .conductor folder yet; the agent has not called init here.",
						...(initialized ? {} : { hint: "Ask the agent to call init with an objective." }),
					});
					if (!initialized) return { ok: false, checks };
					let snap: Snapshot;
					try {
						snap = await store.load();
					} catch (error) {
						checks.push({
							id: "config",
							ok: false,
							label: "Configuration",
							detail: (error as Error).message,
							hint: "Fix .conductor/config.json or start a new objective.",
						});
						return { ok: false, checks };
					}
					let valid = true;
					let detail = `version ${snap.config.version}, preset ${detectPreset(snap.config)}`;
					try {
						validateConfig(resolveConfig(snap.config, placePolicy).config);
					} catch (error) {
						valid = false;
						detail = (error as Error).message;
					}
					checks.push({ id: "config", ok: valid, label: "Configuration", detail });
					const effective = resolveConfig(snap.config, placePolicy).config;
					checks.push({
						id: "objective",
						ok: snap.state.objective.trim() !== "" && snap.state.acceptanceCriteria.length > 0,
						label: "Objective and acceptance criteria",
						detail:
							snap.state.acceptanceCriteria.length > 0
								? `${snap.state.acceptanceCriteria.length} acceptance criteria`
								: "No acceptance criteria recorded",
						hint: "An objective needs acceptance criteria so completion can be verified.",
					});
					const commands = effective.validation.commands.length;
					const commandsAllowed = placePolicy.caps.allowValidationCommands;
					checks.push({
						id: "validation-commands",
						ok: commands === 0 || commandsAllowed,
						label: "Validation commands",
						detail:
							commands === 0
								? "No deterministic validation commands configured"
								: commandsAllowed
									? `${commands} command${commands === 1 ? "" : "s"}, allowed by place policy`
									: `${commands} command${commands === 1 ? "" : "s"} configured but the place policy forbids running them`,
						...(commands === 0 || commandsAllowed
							? {}
							: {
									hint: "Turn on Allow validation commands in the place policy, or remove validation.commands.",
								}),
					});
					checks.push({
						id: "delegation",
						ok: placePolicy.caps.allowDelegation,
						label: "Delegation",
						detail: placePolicy.caps.allowDelegation
							? "Delegating to subagents is allowed"
							: "The place policy forbids delegating to subagents.",
						...(placePolicy.caps.allowDelegation
							? {}
							: { hint: "Agents will work the task graph themselves; the agent cannot change this." }),
					});
					const running = snap.agents.filter((agent) => agent.status === "running").length;
					const overCap =
						placePolicy.caps.maxConcurrentAgents !== null &&
						effective.scheduling.maxConcurrentAgents > placePolicy.caps.maxConcurrentAgents;
					checks.push({
						id: "concurrency",
						ok: !overCap && running <= effective.scheduling.maxConcurrentAgents,
						label: "Concurrency",
						detail: `${running} running of ${effective.scheduling.maxConcurrentAgents} allowed`,
						...(running > effective.scheduling.maxConcurrentAgents
							? { hint: "Running agents exceed scheduling.maxConcurrentAgents; wait or stop one." }
							: {}),
					});
					const context = contextForModel(effective);
					const tokens = Math.max(0, snap.metrics.tokens.sessionInput);
					const ratio = context.effectiveBudget > 0 ? tokens / context.effectiveBudget : 1;
					checks.push({
						id: "context",
						ok: ratio < context.hardRatio,
						label: "Context budget",
						detail: `~${tokens} observed tokens of ${context.effectiveBudget} effective (${Math.round(ratio * 100)}%)`,
						...(ratio >= context.hardRatio ? { hint: "Compaction is due (at or above context.hardRatio)." } : {}),
					});
					checks.push({
						id: "recovery",
						ok: snap.metrics.pendingCompaction === null || snap.checkpoint !== null,
						label: "Recovery readiness",
						detail:
							snap.metrics.pendingCompaction === null
								? `No interrupted compaction; last checkpoint ${snap.checkpoint?.checkpointId ?? "none"}`
								: `Compaction pending from ${snap.metrics.pendingCompaction.startedAt}; run recover`,
						hint:
							snap.metrics.pendingCompaction === null
								? undefined
								: "Run recover to reconcile the interrupted compaction.",
					});
					const warnings = snap.warnings;
					checks.push({
						id: "files",
						ok: warnings.length === 0,
						label: "State files",
						detail:
							warnings.length === 0
								? "All state files read cleanly"
								: `${warnings.length} warning(s): ${warnings.join("; ")}`,
					});
					return { ok: checks.every((entry) => entry.ok), checks };
				},
				journal: async ({ limit }, ctx) => {
					const { store } = await storeFor(ctx);
					const read = await store.readEvents();
					return { events: read.events.slice(-(limit ?? 50)) };
				},
			};
		},
		{
			admit: (params, principal, self) => {
				// The session's own worker is admitted all ticks by `admitBySessionAccess`; the conductor tools (main
				// scope only) refuse subagents before they can reach any control write.
				if (principal.kind === "worker" && principal.session !== params.session) {
					throw forbidden("conductor: a worker reaches only its own session's control");
				}
				return admit(params, principal, self);
			},
		},
	);
}
