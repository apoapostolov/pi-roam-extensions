// The conductor tools (`apo__conductor__tools__*`), behind code mode, main conversations only. Each tool is a
// thin shell over the pure control plane (graph.ts, verify.ts, budget.ts), the filesystem store (store.ts) and the
// session's durable runtime (compaction, usage, nested subagent tools). World-effects stay in the runtime; the
// conductor model decides what work exists and how to shape it.

import {
	arr,
	bool,
	described,
	int,
	invalid,
	lit,
	map,
	nul,
	obj,
	oneOf,
	opt,
	str,
	union,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId } from "@earendil-works/pi-roam/v1/harness";
import { type ToolExecutionApi, UsageDoc, type UsageState } from "@earendil-works/pi-roam/v1/worker";
import { answered, type CodeModeTool, defineTool, type OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import {
	budgetWarnings,
	checkBudgets,
	compactionUrgencyAt,
	contextForModel,
	effectiveContextBudget,
	mergeConfig,
	remaining,
} from "./budget.ts";
import { type CompactArgs, observeContext, runCompaction, settlePendingCompaction } from "./compact.ts";
import { type ClampedField, configChanges, DEFAULT_POLICY, resolveConfig } from "./config.ts";
import {
	activeRoleCount,
	addTask,
	addTasks,
	checkPriority,
	claimTask,
	classifyFailure,
	GraphError,
	invalidateDownstream,
	nextTaskNumber,
	readyTasks,
	renewLease,
	requireTask,
	taskId,
	transitionTask,
	updateTask,
} from "./graph.ts";
import { buildContextPackage, PATHS, statusCounts, truncate } from "./layout.ts";
import {
	AGENT_SEND_TOOL,
	AGENT_STOP_TOOL,
	AGENTS_TOOL,
	BUDGET_TOOL,
	CHECKPOINT_TOOL,
	COMPACT_TOOL,
	CONFIGURE_TOOL,
	DELEGATE_TOOL,
	INIT_TOOL,
	KNOWLEDGE_TOOL,
	NEXT_TASKS_TOOL,
	RECOVER_TOOL,
	STATUS_TOOL,
	SUBAGENT_ANSWER_TOOL,
	SUBAGENT_LIST_TOOL,
	SUBAGENT_SEND_TOOL,
	SUBAGENT_SPAWN_TOOL,
	SUBAGENT_STOP_TOOL,
	TASK_ADD_TOOL,
	TASK_INVALIDATE_TOOL,
	TASK_LIST_TOOL,
	TASK_UPDATE_TOOL,
	VALIDATE_TOOL,
} from "./names.ts";
import { applyPreset, configForNewProject, detectPreset } from "./presets.ts";
import { type Snapshot, Store } from "./store.ts";
import type {
	AgentRecord,
	AgentResult,
	AgentStatus,
	ConductorConfigShape,
	ConfigPatch,
	PolicyShape,
	PresetName,
	Priority,
	RoleTemplate,
	Task,
	TaskInput,
	ValidationOutcome,
} from "./types.ts";
import {
	AGENT_RESULT_JSON_SCHEMA,
	checkAgentResult,
	cleanList,
	correctiveTaskInput,
	decideValidation,
	parseAgentResult,
	requireIndependentValidator,
} from "./verify.ts";

/** A live handle to the session's harness registry (its value is current at each call). */
export type HarnessSource = { readonly value: OpenHarness | undefined };

/** The place policy in effect for this worker's session, kept current by the worker's shaping part. */
export type PolicySource = { value: PolicyShape };

/** The shared runtime the tools close over. */
export type ToolDeps = { readonly harness: HarnessSource; readonly policy?: PolicySource };

/** The place policy in effect (the built-in policy when no policy source is wired, as in pure tests). */
export function policyOf(deps: ToolDeps): PolicyShape {
	return deps.policy?.value ?? DEFAULT_POLICY;
}

/** A snapshot whose configuration is the effective one after place policy caps, with every clamp applied. */
export type ResolvedSnapshot = Snapshot & { readonly clamped: readonly ClampedField[] };

/** Resolves a raw filesystem snapshot against the worker's place policy. */
export function withPolicy(snap: Snapshot, deps: ToolDeps): ResolvedSnapshot {
	const resolved = resolveConfig(snap.config, policyOf(deps));
	return { ...snap, config: resolved.config, clamped: resolved.clamped };
}

/** Thrown when state was never initialised or a rule refused; turned into a tool error by the harness. */
function invalidArg(message: string): Error {
	return invalid("args", message);
}

/**
 * A code-mode success reply. The value is JSON at run time; its TypeScript shape is checked against the tool's output
 * schema at the call site's schema literal, not here, so the generic reply helper leaves it unchecked (`never`).
 */
function reply(value: unknown): never {
	return answered(value as never) as never;
}

/** The session's working folder (`api.env.cwd`); the conductor refuses to guess one. */
function cwdOf(api: ToolExecutionApi, context: string): string {
	const cwd = api.env?.cwd;
	if (cwd === undefined || cwd === "") {
		throw invalidArg(
			`conductor: ${context} needs the session to work in a folder on a machine (no working folder here). Choose one for the session first.`,
		);
	}
	return cwd;
}

/** The task lease length in milliseconds from the configuration's minutes. */
function leaseMsOf(config: ConductorConfigShape): number {
	return Math.max(1, Math.round(config.scheduling.leaseMinutes * 60_000));
}

/** The scheduler with the project's scheduling settings (priority order, critical path, slots). */
function scheduleOf(tasks: readonly Task[], config: ConductorConfigShape, now: number): ReturnType<typeof readyTasks> {
	return readyTasks(tasks, {
		maxConcurrent: config.scheduling.maxConcurrentAgents,
		now,
		priorityOrder: config.scheduling.priorityOrder,
		useCriticalPath: config.scheduling.useCriticalPath,
		criticalPathWeight: config.scheduling.criticalPathWeight,
	});
}

/** The session's open harness, or a refusal. */
function openOf(deps: ToolDeps): OpenHarness {
	const open = deps.harness.value;
	if (open === undefined)
		throw invalidArg("conductor: the session's runtime is not ready yet; try again in a moment.");
	return open;
}

/** Loads the snapshot fresh, first settling a compaction whose summary has now been placed. */
async function fresh(
	deps: ToolDeps,
	store: Store,
	api: ToolExecutionApi,
	context: Parameters<typeof observeContext>[2],
	options: { readonly autoRecover?: boolean } = {},
): Promise<ResolvedSnapshot> {
	const open = deps.harness.value;
	const now = api.now();
	if (open !== undefined) await settlePendingCompaction(store, open, api.conversationId, context, now);
	let resolved = withPolicy(await store.load(), deps);
	if (options.autoRecover !== false && resolved.config.recovery.autoRecoverOnOpen) {
		const needsRecovery =
			resolved.metrics.pendingCompaction !== null ||
			resolved.tasks.some((task) => task.status === "RUNNING" && task.lease !== null && task.lease.expiresAt <= now);
		if (needsRecovery) {
			await store.recover(now, "automatic recovery on open");
			resolved = withPolicy(await store.load(), deps);
		}
	}
	return resolved;
}
/** Whether a config path is covered by a human-only pattern (`budgets.*`, a prefix or an exact path). */
function pathIsHumanOnly(path: string, patterns: readonly string[]): boolean {
	for (const pattern of patterns) {
		if (pattern === path) return true;
		if (pattern.endsWith(".*")) {
			const prefix = pattern.slice(0, -2);
			if (path === prefix || path.startsWith(`${prefix}.`)) return true;
		} else if (pattern.endsWith("*") && path.startsWith(pattern.slice(0, -1))) {
			return true;
		}
	}
	return false;
}

/**
 * Refuses an agent's project settings change the place policy reserves: `allowAgentConfig` off, or any changed path
 * covered by `humanOnlyPaths` (budgets and validation by default). Computes the exact paths the change would touch
 * from the current project config without writing anything.
 */
async function checkAgentConfigChange(
	deps: ToolDeps,
	store: Store,
	change: ConfigPatch | undefined,
	profile: PresetName | undefined,
): Promise<void> {
	const policy = policyOf(deps);
	const hasChange = change !== undefined && Object.keys(change).length > 0;
	if (!hasChange && profile === undefined) return;
	if (!policy.caps.allowAgentConfig) {
		throw invalidArg(
			"conductor: changing project settings is not allowed for agents at this place; ask a person to change them.",
		);
	}
	if (policy.caps.humanOnlyPaths.length === 0) return;
	const current = await store.readConfig();
	let candidate = current;
	if (profile !== undefined) candidate = applyPreset(candidate, profile);
	if (hasChange) candidate = mergeConfig(candidate, change as ConfigPatch);
	candidate = { ...candidate, preset: detectPreset(candidate) };
	const blocked = configChanges(current, candidate)
		.map((entry) => entry.path)
		.filter((path) => pathIsHumanOnly(path, policy.caps.humanOnlyPaths));
	if (blocked.length > 0) {
		throw invalidArg(
			`conductor: ${blocked.join(", ")} ${blocked.length === 1 ? "is" : "are"} human-only by place policy; ask a person to change ${blocked.length === 1 ? "it" : "them"}.`,
		);
	}
}

/** One agent-driven configuration patch through the shared policy checks and `Store.patchConfig`. */
async function patchConfigAsAgent(
	deps: ToolDeps,
	store: Store,
	api: ToolExecutionApi,
	change: ConfigPatch | undefined,
	profile: PresetName | undefined,
	options: { readonly resume?: boolean } = {},
): Promise<Awaited<ReturnType<Store["patchConfig"]>>> {
	await checkAgentConfigChange(deps, store, change, profile);
	return store.patchConfig(change ?? {}, "agent", api.now(), {
		policy: policyOf(deps),
		...(profile === undefined ? {} : { profile }),
		...(options.resume === true ? { resume: true } : {}),
	});
}

/** Writes the generated views from the current snapshot (after a metrics-only change). */
async function refreshViews(store: Store, snap: Snapshot, metrics = snap.metrics): Promise<void> {
	await store.writeViews(snap.state, snap.config, snap.tasks, snap.agents, metrics, snap.knowledge, snap.checkpoint);
}

/** Writes an automatic checkpoint for a trigger when recovery.checkpointOn enables it (never throws). */
async function autoCheckpoint(
	store: Store,
	snap: Snapshot,
	kind: "taskCreated" | "taskCompleted" | "taskFailed" | "delegation",
	now: number,
): Promise<string | null> {
	if (!snap.config.recovery.checkpointOn[kind]) return null;
	try {
		const checkpoint = await store.writeCheckpoint(
			{
				keep: snap.config.recovery.maxCheckpoints,
				note: `automatic (${kind})`,
				state: snap.state,
				config: snap.config,
				tasks: snap.tasks,
				agents: snap.agents,
				metrics: snap.metrics,
			},
			now,
		);
		return checkpoint.checkpointId;
	} catch {
		return null;
	}
}

/** Writes a periodic checkpoint when recovery.periodicCheckpointMinutes elapsed since the newest one. */
async function maybePeriodicCheckpoint(store: Store, snap: ResolvedSnapshot, now: number): Promise<boolean> {
	const minutes = snap.config.recovery.periodicCheckpointMinutes;
	if (minutes === null) return false;
	const last = snap.checkpoint?.at;
	if (last !== undefined && now - last < minutes * 60_000) return false;
	try {
		await store.withLock("periodic-checkpoint", now, async () => {
			const current = await store.load();
			const checkpoint = await store.writeCheckpoint(
				{
					keep: current.config.recovery.maxCheckpoints,
					note: "periodic",
					state: current.state,
					config: current.config,
					tasks: current.tasks,
					agents: current.agents,
					metrics: current.metrics,
				},
				now,
			);
			await store.appendEvent(
				{ type: "checkpoint.created", checkpoint: checkpoint.checkpointId, data: { periodic: true } },
				now,
				current.metrics,
			);
		});
		return true;
	} catch {
		return false;
	}
}

/** Sums a durable usage ledger into input/output/total tokens and cost (USD). */
export function usageTotals(usage: UsageState): { input: number; output: number; total: number; cost: number } {
	let input = 0;
	let output = 0;
	let cost = 0;
	for (const bucket of [usage.models, usage.tools]) {
		for (const entry of Object.values(bucket)) {
			const u = entry as {
				input?: number;
				output?: number;
				cacheRead?: number;
				cacheWrite?: number;
				cost?: { total?: number };
			};
			input += (u.input ?? 0) + (u.cacheRead ?? 0) + (u.cacheWrite ?? 0);
			output += u.output ?? 0;
			cost += typeof u.cost?.total === "number" && Number.isFinite(u.cost.total) ? u.cost.total : 0;
		}
	}
	return { input, output, total: input + output, cost };
}

/** The total tokens a delegated agent's conversation has spent (models + tools), or null when unreadable. */
async function conversationTokens(
	open: OpenHarness | undefined,
	key: string | null,
	context: Parameters<typeof observeContext>[2],
): Promise<number | null> {
	if (open === undefined || key === null || key === "") return null;
	try {
		const usage = await open.durable.snapshot(UsageDoc, conversationId(key as ConversationKey), context);
		return usage === undefined ? null : usageTotals(usage).total;
	} catch {
		return null;
	}
}

/** Harvests session usage into the metrics file (best-effort), returning the tokens now. */
async function harvestUsage(
	deps: ToolDeps,
	store: Store,
	metrics: Snapshot["metrics"],
	context: Parameters<typeof observeContext>[2],
	now: number,
): Promise<Snapshot["metrics"]> {
	const open = deps.harness.value;
	if (open === undefined) return metrics;
	let used = { input: 0, output: 0, total: 0, cost: 0 };
	try {
		used = usageTotals(await open.durable.usage(context));
	} catch {
		return metrics;
	}
	if (
		used.input === metrics.tokens.sessionInput &&
		used.output === metrics.tokens.sessionOutput &&
		used.total === metrics.tokens.sessionTotal &&
		used.cost === (metrics.tokens.sessionCost ?? 0)
	) {
		return metrics;
	}
	const next = {
		...metrics,
		tokens: {
			sessionInput: used.input,
			sessionOutput: used.output,
			sessionTotal: used.total,
			sessionCost: used.cost,
			lastObservedAt: now,
		},
	};
	await store.writeMetrics(next);
	return next;
}

/** The active (non-final) agent records. */
function activeAgents(agents: readonly AgentRecord[]): AgentRecord[] {
	return agents.filter((agent) => agent.status === "spawned" || agent.status === "running" || agent.status === "idle");
}

/** A task as tools answer it: compact, with the fields a caller reads. */
function brief(task: Task): Record<string, unknown> {
	return {
		id: task.id,
		title: task.title,
		status: task.status,
		priority: task.priority,
		dependencies: [...task.dependencies],
		assigned_agent: task.assignedAgent,
		attempts: task.attempts,
		max_attempts: task.maxAttempts,
		token_budget: task.tokenBudget,
		spent_tokens: task.spentTokens,
		acceptance_criteria: [...task.acceptanceCriteria],
		required_artifacts: [...task.requiredArtifacts],
		result_reference: task.resultReference,
		last_failure: task.lastFailure,
		invalidated_by: task.invalidatedBy,
	};
}

/** The budget state for a snapshot: totals from the durable usage ledger if the harness answers. */
async function budgetState(
	deps: ToolDeps,
	store: Store,
	snap: Snapshot,
	context: Parameters<typeof observeContext>[2],
	now: number,
	extra: { readonly taskTokens?: number; readonly agentTokens?: number } = {},
): Promise<{
	usage: Snapshot["metrics"]["tokens"];
	exhausted: boolean;
	reasons: readonly string[];
	warnings: readonly string[];
	effectiveBudget: number;
}> {
	const metrics = await harvestUsage(deps, store, snap.metrics, context, now);
	const spentByTask = snap.tasks.reduce((most, task) => Math.max(most, task.spentTokens), 0);
	const snapshot = {
		totalTokens: metrics.tokens.sessionTotal,
		taskTokens: extra.taskTokens ?? spentByTask,
		agentTokens: extra.agentTokens ?? spentByTask,
		activeAgents: activeAgents(snap.agents).length,
		now,
		costUsd: metrics.tokens.sessionCost ?? 0,
		compactions: metrics.counters.compactions_completed + metrics.counters.compactions_failed,
	};
	const checked = checkBudgets(snap.config, snap.state, snapshot);
	const warnings = budgetWarnings(snap.config, snap.state, snapshot);
	// A soft warning is reported once per crossing (journaled as budget.warning, metrics remember it).
	if (checked.exhausted) {
		if (metrics.budgetWarned === true) await store.writeMetrics({ ...metrics, budgetWarned: false });
	} else if (warnings.length > 0 && metrics.budgetWarned !== true) {
		const counted = await store.appendEvent({ type: "budget.warning", data: { warnings: [...warnings] } }, now, {
			...metrics,
			budgetWarned: true,
		});
		if (counted.metrics !== metrics) await store.writeMetrics(counted.metrics);
	} else if (warnings.length === 0 && metrics.budgetWarned === true) {
		await store.writeMetrics({ ...metrics, budgetWarned: false });
	}
	return {
		usage: metrics.tokens,
		exhausted: checked.exhausted,
		reasons: checked.reasons,
		warnings,
		effectiveBudget: effectiveContextBudget(snap.config),
	};
}

/** Persists the safe-suspension state when a budget is exhausted (spec §17), once. */
async function suspendIfExhausted(
	store: Store,
	snap: Snapshot,
	exhausted: boolean,
	reasons: readonly string[],
	now: number,
): Promise<boolean> {
	if (!exhausted) return false;
	// finishCurrent: let a running task finish (it can still be validated) before the suspension lands.
	if (
		snap.config.budgets.onExhaustion === "finishCurrent" &&
		snap.tasks.some((task) => task.status === "RUNNING") &&
		snap.state.phase !== "budget_exhausted"
	) {
		return false;
	}
	if (snap.state.phase === "budget_exhausted") return true;
	const state = {
		...snap.state,
		phase: "budget_exhausted" as const,
		pausedReason: reasons.join("; "),
		updatedAt: now,
	};
	await store.writeState(state);
	await store.appendEvent({ type: "budget.exhausted", data: { reasons: [...reasons] } }, now, snap.metrics);
	return true;
}

/** Refuses mutating work while the conductor is suspended for budget or a person's pause. */
async function refuseWhenSuspended(snap: Snapshot): Promise<void> {
	if (snap.state.phase === "budget_exhausted") {
		throw invalidArg(
			`conductor: budget exhausted (${snap.state.pausedReason ?? "a limit was reached"}); state is persisted. Raise the limit with budget before delegating more work.`,
		);
	}
	if (snap.state.phase === "paused") {
		throw invalidArg(
			`conductor: execution is paused (${snap.state.pausedReason ?? "no reason"}); resume it before continuing.`,
		);
	}
}

/** Runs a graph mutation, converting a `GraphError` into a readable tool refusal (with its code as the detail). */
function graphArgs<T>(work: () => T): T {
	try {
		return work();
	} catch (error) {
		if (error instanceof GraphError) throw invalid("args", `conductor: ${error.message}`, { code: error.code });
		throw error;
	}
}

/** Whether the conversation's tool registry offers `name` (a subagent tool the conductor delegates through). */
function hasTool(api: ToolExecutionApi, name: string): boolean {
	return api.registry.tools().some((entry) => entry.tool.name === name);
}

/** Unwraps a nested tool call: its structured value or a readable error. */
function nested(result: {
	isError: boolean;
	structuredOutput?: unknown;
	diagnostics?: readonly { message: string }[];
}): {
	ok: boolean;
	value: unknown;
	error: string;
} {
	if (!result.isError) return { ok: true, value: result.structuredOutput, error: "" };
	const message = (result.diagnostics ?? [])
		.map((diagnostic) => diagnostic.message)
		.filter((one) => one !== "")
		.join("; ");
	return { ok: false, value: undefined, error: message || "the subagent tool failed" };
}

/** Every direct tool and code-mode namespace a subagent allowlist can name here (for subtracting forbidden tools). */
function allowableToolNames(api: ToolExecutionApi): string[] {
	const names = new Set<string>(["codemode"]);
	for (const { tool } of api.registry.tools()) {
		if ((tool as { direct?: boolean }).direct === true) names.add(tool.name);
		else if (tool.name.includes("__")) names.add(tool.name.slice(0, tool.name.lastIndexOf("__")));
	}
	return [...names];
}

/**
 * The tools a delegated subagent may receive: the call's list, else the project's default list, else every direct
 * tool and namespace ("all"); filtered by the place policy's forbidden list and tool ceiling. `null` means all (only
 * when no forbidden tool or ceiling applies).
 */
export function effectiveSubagentTools(
	api: ToolExecutionApi,
	config: ConductorConfigShape,
	policy: PolicyShape,
	requested: readonly string[] | undefined,
): string[] | null {
	const forbidden = new Set(policy.caps.forbiddenSubagentTools);
	const ceiling = policy.caps.subagentToolCeiling;
	let base: readonly string[] | null = requested !== undefined ? requested : config.delegation.defaultTools;
	if (base === null && forbidden.size === 0 && ceiling === null) return null;
	if (base === null) base = allowableToolNames(api);
	let names = base.filter((name) => !forbidden.has(name));
	if (ceiling !== null) names = names.filter((name) => ceiling.includes(name));
	return [...new Set(names)];
}

/** Reads a subagent `answer` value into the registry's fields. */
function agentFromAnswer(
	current: AgentRecord,
	value: unknown,
	now: number,
): { record: AgentRecord; result: AgentResult | null; text: string | null } {
	const answer = (value ?? {}) as { state?: string; text?: string; result?: unknown; error?: string };
	const state = answer.state;
	const mapped: AgentStatus =
		state === "working"
			? "running"
			: state === "idle" || state === "completed"
				? "idle"
				: state === "failed"
					? "failed"
					: state === "stopped"
						? "stopped"
						: "unknown";
	const result = parseAgentResult(answer.result, current.taskId);
	const text = typeof answer.text === "string" && answer.text.trim() !== "" ? answer.text : null;
	const record: AgentRecord = {
		...current,
		status: result !== null ? "completed" : mapped,
		lastAnswer: text ?? current.lastAnswer,
		result: result ?? current.result,
		updatedAt: now,
	};
	return { record, result, text };
}

/** Ends a task's run when its agent finished with a result: result files written, task awaiting validation. */
async function recordAgentResult(
	store: Store,
	tasks: readonly Task[],
	taskId_: string,
	agentName: string,
	result: AgentResult,
	now: number,
): Promise<{ task: Task; tasks: Task[]; warnings: string[] }> {
	const tasks_ = [...tasks];
	const index = tasks_.findIndex((one) => one.id === taskId_);
	if (index < 0) throw new Error(`No task ${taskId_} for the agent's result.`);
	const task = tasks_[index]!;
	const check = checkAgentResult(task, result);
	const reference = await store.writeResult(task, result, agentName);
	const next: Task = {
		...task,
		status:
			task.status === "RUNNING" || task.status === "READY" || task.status === "PENDING"
				? "AWAITING_VALIDATION"
				: task.status,
		assignedAgent: agentName,
		lease: null,
		resultReference: reference,
		lastFailure: result.status === "failed" ? result.summary || "the agent reported failure" : task.lastFailure,
		failureCategory: result.status === "failed" ? "model_reasoning" : task.failureCategory,
		updatedAt: now,
	};
	tasks_[index] = next;
	const statusOk =
		task.status === "RUNNING" ||
		task.status === "READY" ||
		task.status === "PENDING" ||
		task.status === "AWAITING_VALIDATION";
	const transitioned = statusOk
		? next
		: transitionTask(tasks, taskId_, "AWAITING_VALIDATION", now, { resultReference: reference, lease: null }).task;
	if (statusOk) tasks_[index] = transitioned;
	return { task: transitioned, tasks: tasks_, warnings: check.warnings };
}

/** Parses a "provider/modelId" routing string into a subagent's ModelChoice; `null` for absent. */
function parseModelRef(ref: string | null | undefined): { provider: string; model: string; thinking: "medium" } | null {
	if (ref === null || ref === undefined || ref.trim() === "") return null;
	const at = ref.indexOf("/");
	if (at <= 0 || at === ref.length - 1) return null;
	return { provider: ref.slice(0, at), model: ref.slice(at + 1), thinking: "medium" };
}

/** Picks a model for a task from the explicit choice, else the routing table by priority and role. */
/** The delegation role template whose `role` or `match` names `role` (case-insensitive), if any. */
export function templateForRole(config: ConductorConfigShape, role: string): RoleTemplate | undefined {
	const lower = role.trim().toLowerCase();
	return config.delegation.roles.find(
		(template) => template.role.trim().toLowerCase() === lower || template.match.trim().toLowerCase() === lower,
	);
}

/**
 * The model a delegated task is routed to: an explicit choice, else `modelRouting.byPriority` for the task's
 * priority, else the routing table by role and priority (verification, reasoning, light, general), else the session's
 * model (null). Whether the model is offered in the session, and the explicit fallback, are checked by the caller.
 */
export function routeModel(
	config: ConductorConfigShape,
	task: Task,
	role: string,
	explicit: string | null | undefined,
): { ref: string | null; route: string } {
	if (explicit !== undefined && explicit !== null && explicit.trim() !== "") {
		return { ref: explicit.trim(), route: "explicit" };
	}
	const byPriority = config.modelRouting.byPriority[task.priority];
	if (byPriority !== null) return { ref: byPriority, route: "byPriority" };
	const roleLower = role.toLowerCase();
	const byRole = /verif|review|test|audit/.test(roleLower)
		? config.modelRouting.verification
		: /architect|plan|design|debug/.test(roleLower)
			? config.modelRouting.reasoning
			: /format|lint|extract|rename|simple/.test(roleLower) || task.priority === "low"
				? config.modelRouting.light
				: config.modelRouting.general;
	if (byRole !== null) return { ref: byRole, route: "routing" };
	if (task.priority === "critical" && config.modelRouting.reasoning !== null)
		return { ref: config.modelRouting.reasoning, route: "routing" };
	return { ref: null, route: "inherit" };
}

/** A subagent-safe name for a task and role: lowercase letters, digits and dashes, unique in the registry. */
function agentNameFor(
	taskId_: string,
	role: string,
	wanted: string | undefined,
	agents: readonly AgentRecord[],
): string {
	const base = (wanted ?? `${taskId_.toLowerCase()}-${role}`)
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 40);
	const stem = base === "" ? taskId_.toLowerCase() : base;
	const living = new Set(agents.filter((agent) => agent.status !== "archived").map((agent) => agent.name));
	if (!living.has(stem)) return stem;
	for (let n = 2; n < 100; n++) {
		const candidate = `${stem}-${n}`;
		if (!living.has(candidate)) return candidate;
	}
	return `${stem}-${Date.now()}`;
}

// ── Schemas ──────────────────────────────────────────────────────────────────────────────────────────────────────

const Contractish = map(unknown());
const TaskId = str({ min: 1, max: 40 });
const PriorityField = oneOf("low", "normal", "high", "critical");
const StatusField = oneOf(
	"PENDING",
	"READY",
	"RUNNING",
	"AWAITING_VALIDATION",
	"COMPLETED",
	"FAILED",
	"BLOCKED",
	"CANCELLED",
	"SUPERSEDED",
);
const OutcomeField = oneOf("PASS", "PASS_WITH_WARNINGS", "FAIL", "INSUFFICIENT_EVIDENCE");
const KnowledgeKindField = oneOf(
	"architecture",
	"domain",
	"lesson",
	"decision",
	"constraint",
	"assumption",
	"question",
);
const KnowledgeStatusField = oneOf("verified", "assumption", "question", "superseded");

const ClampedOut = arr(obj({ path: str(), requested: unknown(), effective: unknown(), cap: unknown(), why: str() }));
const ProfileField = oneOf("economy", "balanced", "thorough");

const TaskAddItem = obj({
	title: described(str({ min: 1, max: 300 }), "Short imperative title"),
	objective: described(str({ min: 1, max: 8000 }), "What the task must achieve, self-contained"),
	dependencies: opt(described(arr(TaskId, { max: 20 }), "Ids of tasks that must complete first")),
	priority: opt(described(PriorityField, "low, normal (default), high or critical")),
	max_attempts: opt(described(int({ min: 1, max: 20 }), "How many times the task may be attempted (default 3)")),
	token_budget: opt(described(union([int({ min: 1 }), nul()]), "Token budget for this task, or null")),
	acceptance_criteria: opt(
		described(arr(str({ min: 1, max: 500 }), { max: 30 }), "What must be evidenced for completion"),
	),
	required_artifacts: opt(
		described(arr(str({ min: 1, max: 300 }), { max: 30 }), "Files, relative to the working folder, that must exist"),
	),
});

const TasksOut = arr(
	obj({
		id: str(),
		title: str(),
		status: str(),
		priority: str(),
		dependencies: arr(str()),
		assigned_agent: union([str(), nul()]),
		attempts: int(),
		max_attempts: int(),
		token_budget: union([int(), nul()]),
		spent_tokens: int(),
		acceptance_criteria: arr(str()),
		required_artifacts: arr(str()),
		result_reference: union([str(), nul()]),
		last_failure: union([str(), nul()]),
		invalidated_by: union([str(), nul()]),
	}),
);

const AgentView = obj({
	name: str(),
	task_id: str(),
	role: str(),
	conversation: union([str(), nul()]),
	model: union([str(), nul()]),
	status: str(),
	persistence_mode: str(),
	started_at: int(),
	updated_at: int(),
	last_answer: union([str(), nul()]),
	result: opt(unknown()),
	error: union([str(), nul()]),
});

const AgentListView = arr(AgentView);

/** Builds the conductor's tools for one session worker. */
export function conductorTools(deps: ToolDeps): CodeModeTool[] {
	return [
		initTool(deps),
		statusTool(deps),
		taskAddTool(deps),
		taskUpdateTool(deps),
		taskListTool(),
		nextTasksTool(deps),
		taskInvalidateTool(deps),
		delegateTool(deps),
		agentsTool(deps),
		agentSendTool(deps),
		agentStopTool(deps),
		compactTool(deps),
		checkpointTool(deps),
		recoverTool(),
		validateTool(deps),
		knowledgeTool(deps),
		budgetTool(deps),
		configureTool(deps),
	];
}

// ── init ─────────────────────────────────────────────────────────────────────────────────────────────────────────

function initTool(deps: ToolDeps): CodeModeTool {
	return defineTool({
		name: INIT_TOOL,
		scope: "main",
		description:
			"Establishes the durable conductor state in .conductor for `objective`: writes config (from the place " +
			"policy, optional `profile` bundle and `config` patch), the objective and its acceptance criteria, the " +
			"constraints, the empty task graph, the journal and the first checkpoint. Call once per objective; answers " +
			"`{ initialized, objective, profile, config, checkpoint, root }`.",
		parameters: obj({
			objective: described(str({ min: 1, max: 8000 }), "The original objective, verbatim as far as possible"),
			acceptance_criteria: opt(
				described(arr(str({ min: 1, max: 500 }), { max: 40 }), "What must hold for the objective to be done"),
			),
			constraints: opt(
				described(arr(str({ min: 1, max: 500 }), { max: 40 }), "Binding user constraints every step must respect"),
			),
			profile: opt(
				described(
					ProfileField,
					"Preset bundle: economy, balanced or thorough (default: the place policy's profile)",
				),
			),
			config: opt(
				described(
					Contractish,
					"Partial configuration patch (planning, scheduling, context, delegation, modelRouting, validation, budgets, recovery, knowledge, observability)",
				),
			),
		}),
		structuredOutputSchema: obj({
			initialized: lit(true),
			objective: str(),
			acceptance_criteria: arr(str()),
			constraints: arr(str()),
			profile: str(),
			config: unknown(),
			checkpoint: union([str(), nul()]),
			root: str(),
		}),
		execute: async (args, api, _context) => {
			const cwd = cwdOf(api, "init");
			const store = new Store(cwd);
			if (await store.initialized()) {
				throw invalidArg("conductor: already initialised here (.conductor exists); use status to read it.");
			}
			let snap: Snapshot;
			try {
				const initial = configForNewProject(
					policyOf(deps),
					(args.config ?? {}) as ConfigPatch,
					args.profile as PresetName | undefined,
				);
				snap = await store.init(
					{
						objective: args.objective,
						acceptanceCriteria: args.acceptance_criteria ?? [],
						constraints: args.constraints ?? [],
						initialConfig: initial,
					},
					api.now(),
				);
			} catch (error) {
				throw invalidArg(`conductor: ${(error as Error).message}`);
			}
			return reply({
				initialized: true as const,
				objective: snap.state.objective,
				acceptance_criteria: [...snap.state.acceptanceCriteria],
				constraints: [...snap.state.constraints],
				profile: snap.config.preset,
				config: snap.config,
				checkpoint: snap.checkpoint?.checkpointId ?? null,
				root: PATHS.root,
			});
		},
	});
}

// ── status ───────────────────────────────────────────────────────────────────────────────────────────────────────

function statusTool(deps: ToolDeps): CodeModeTool {
	return defineTool({
		name: STATUS_TOOL,
		scope: "main",
		description:
			"Reads the orchestration's operational status: phase, objective, task counts and next actions, active agents, " +
			"context use against the effective budget, checkpoint, metrics and budget limits. Also renews the generated " +
			"views and settles a compaction whose summary was placed.",
		parameters: obj({}),
		structuredOutputSchema: union([
			obj({ initialized: lit(false), root: str(), hint: str() }),
			obj({
				initialized: lit(true),
				phase: str(),
				paused_reason: union([str(), nul()]),
				objective: str(),
				acceptance_criteria: arr(str()),
				constraints: arr(str()),
				checkpoint: union([str(), nul()]),
				tasks: obj({
					total: int(),
					counts: unknown(),
					ready: arr(str()),
					running: arr(str()),
					awaiting_validation: arr(str()),
				}),
				next_actions: arr(str()),
				agents: AgentListView,
				context: obj({
					tokens: union([int(), nul()]),
					effective_budget: int(),
					ceiling: int(),
					urgency: str(),
				}),
				metrics: unknown(),
				tokens: unknown(),
				budget: obj({ exhausted: bool(), reasons: arr(str()), limits: unknown() }),
				clamped: arr(obj({ path: str(), requested: unknown(), effective: unknown(), cap: unknown(), why: str() })),
				warnings: arr(str()),
				notices: arr(
					obj({
						id: str(),
						event: str(),
						severity: str(),
						message: str(),
						at: int(),
						task_id: union([str(), nul()]),
					}),
				),
			}),
		]),
		execute: async (_args, api, context) => {
			const cwd = cwdOf(api, "status");
			const store = new Store(cwd);
			if (!(await store.initialized())) {
				return reply({
					initialized: false as const,
					root: PATHS.root,
					hint: "This working folder has no orchestration state yet. Call init once to establish it.",
				});
			}
			const now = api.now();
			let snap = await fresh(deps, store, api, context);
			if (await maybePeriodicCheckpoint(store, snap, now)) snap = withPolicy(await store.load(), deps);
			const open = deps.harness.value;
			const observed =
				open === undefined
					? null
					: await observeContext(open, api.conversationId, context, snap.config.context.estimateCharsPerToken);
			const budget = await budgetState(deps, store, snap, context, now);
			let modelContext: ReturnType<typeof contextForModel> | null = null;
			try {
				const agent = await api.agent(context);
				modelContext = contextForModel(snap.config, agent.model ?? null);
			} catch {
				modelContext = null;
			}
			const effectiveBudget = modelContext?.effectiveBudget ?? budget.effectiveBudget;
			const metrics = snap.metrics;
			await suspendIfExhausted(store, snap, budget.exhausted, budget.reasons, now);
			await refreshViews(store, snap, metrics);
			const counts = statusCounts(snap.tasks);
			const schedule = scheduleOf(snap.tasks, snap.config, now);
			const urgency =
				observed === null
					? "unknown"
					: compactionUrgencyAt(
							observed.tokens,
							effectiveBudget,
							modelContext?.softRatio ?? snap.config.context.softRatio,
							modelContext?.hardRatio ?? snap.config.context.hardRatio,
						);
			const warnings = [...snap.warnings, ...budget.warnings];
			const openCount = snap.tasks.filter(
				(task) => task.status !== "COMPLETED" && task.status !== "CANCELLED" && task.status !== "SUPERSEDED",
			).length;
			if (snap.config.planning.maxOpenTasks !== null && openCount > snap.config.planning.maxOpenTasks) {
				warnings.push(
					`open tasks (${openCount}) exceed planning.maxOpenTasks (${snap.config.planning.maxOpenTasks})`,
				);
			}
			return reply({
				initialized: true as const,
				phase: snap.state.phase,
				paused_reason: snap.state.pausedReason,
				objective: snap.state.objective,
				acceptance_criteria: [...snap.state.acceptanceCriteria],
				constraints: [...snap.state.constraints],
				checkpoint: snap.checkpoint?.checkpointId ?? null,
				tasks: {
					total: snap.tasks.length,
					counts,
					ready: schedule.eligible.map((task) => task.id),
					running: snap.tasks.filter((task) => task.status === "RUNNING").map((task) => task.id),
					awaiting_validation: snap.tasks
						.filter((task) => task.status === "AWAITING_VALIDATION")
						.map((task) => task.id),
				},
				next_actions: nextActionsOf(snap.tasks, snap.agents),
				agents: snap.agents.map(agentView),
				context: {
					tokens: observed?.tokens ?? null,
					effective_budget: effectiveBudget,
					ceiling: modelContext?.ceiling ?? snap.config.context.targetCeilingTokens,
					urgency,
				},
				metrics: microMetrics(snap),
				tokens: metrics.tokens,
				budget: { exhausted: budget.exhausted, reasons: [...budget.reasons], limits: snap.config.budgets },
				clamped: [...snap.clamped],
				warnings,
				notices: noticesFor({
					config: snap.config,
					state: snap.state,
					metrics: snap.metrics,
					events: (await store.readEvents()).events,
				}).map((notice) => ({
					id: notice.id,
					event: notice.event,
					severity: notice.severity,
					message: notice.message,
					at: notice.at,
					task_id: notice.taskId ?? null,
				})),
			});
		},
	});
}

function nextActionsOf(tasks: readonly Task[], agents: readonly AgentRecord[]): string[] {
	// Reuse the layout's ordering through a section render would truncate; compute the short list directly here.
	const out: string[] = [];
	for (const task of tasks.filter((one) => one.status === "READY").slice(0, 5))
		out.push(`start ${task.id}: ${truncate(task.title, 80)}`);
	for (const task of tasks.filter((one) => one.status === "AWAITING_VALIDATION").slice(0, 3))
		out.push(`validate ${task.id}`);
	for (const task of tasks.filter((one) => one.status === "RUNNING").slice(0, 3)) {
		const agent = agents.find((one) => one.name === task.assignedAgent);
		out.push(
			`track ${task.id}${task.assignedAgent === null ? "" : ` (${task.assignedAgent}: ${agent?.status ?? "unknown"})`}`,
		);
	}
	return out.slice(0, 8);
}

function microMetrics(snap: Snapshot): Record<string, unknown> {
	const c = snap.metrics.counters;
	const total = c.validations_passed + c.validations_failed;
	return { ...c, validation_pass_rate: total === 0 ? null : c.validations_passed / total };
}

function agentView(agent: AgentRecord): Record<string, unknown> {
	return {
		name: agent.name,
		task_id: agent.taskId,
		role: agent.role,
		conversation: agent.conversation,
		model: agent.model,
		status: agent.status,
		persistence_mode: agent.persistenceMode,
		started_at: agent.startedAt,
		updated_at: agent.updatedAt,
		last_answer: agent.lastAnswer,
		result: agent.result,
		error: agent.error,
	};
}

// ── task_add ─────────────────────────────────────────────────────────────────────────────────────────────────────

function taskAddTool(deps: ToolDeps): CodeModeTool {
	return defineTool({
		name: TASK_ADD_TOOL,
		scope: "main",
		description:
			"Adds one or more tasks to the durable task graph: `tasks` items `{ title, objective, dependencies?, priority?, " +
			"max_attempts?, token_budget?, acceptance_criteria?, required_artifacts? }`. Ids are assigned (TASK-001, …); a " +
			"task without unmet dependencies starts READY, otherwise PENDING. Dependencies must exist and must not form a " +
			"cycle. Answers `{ tasks }`.",
		parameters: obj({ tasks: arr(TaskAddItem, { min: 1, max: 50 }) }),
		structuredOutputSchema: obj({ tasks: TasksOut }),
		execute: async (args, api, _context) => {
			const store = new Store(cwdOf(api, "task_add"));
			await store.requireInit().catch(() => {
				throw invalidArg("conductor: not initialised here; call init first.");
			});
			const now = api.now();
			return await store.withLock("task-add", now, async () => {
				const snap = withPolicy(await store.load(), deps);
				await refuseWhenSuspended(snap);
				const config = snap.config;
				if (args.tasks.length > config.planning.maxTasksPerAdd) {
					throw invalidArg(
						`conductor: one task_add may add at most ${config.planning.maxTasksPerAdd} tasks (asked ${args.tasks.length}).`,
					);
				}
				if (
					config.planning.maxTasksPerGraph !== null &&
					snap.tasks.length + args.tasks.length > config.planning.maxTasksPerGraph
				) {
					throw invalidArg(
						`conductor: the task graph is limited to ${config.planning.maxTasksPerGraph} tasks (has ${snap.tasks.length}, asked to add ${args.tasks.length}).`,
					);
				}
				const inputs: TaskInput[] = args.tasks.map((item) => {
					const title = item.title.trim();
					if (config.planning.requireAcceptanceCriteria && (item.acceptance_criteria ?? []).length === 0) {
						throw invalidArg(
							`conductor: task "${title}" needs at least one acceptance criterion (planning.requireAcceptanceCriteria is on).`,
						);
					}
					if (config.planning.requireRequiredArtifacts && (item.required_artifacts ?? []).length === 0) {
						throw invalidArg(
							`conductor: task "${title}" needs at least one required artifact (planning.requireRequiredArtifacts is on).`,
						);
					}
					return {
						title: item.title,
						objective: item.objective,
						priority: (item.priority ?? config.planning.defaultTaskPriority) as Priority,
						dependencies: item.dependencies,
						maxAttempts: item.max_attempts ?? config.budgets.maxAttempts,
						tokenBudget: item.token_budget !== undefined ? item.token_budget : config.planning.defaultTokenBudget,
						acceptanceCriteria: item.acceptance_criteria,
						requiredArtifacts: item.required_artifacts,
					};
				});
				const added = graphArgs(() => addTasks(snap.tasks, inputs, now));
				await store.saveTasks(added.added);
				let metrics = {
					...snap.metrics,
					counters: {
						...snap.metrics.counters,
						tasks_created: snap.metrics.counters.tasks_created + added.added.length,
					},
				};
				for (const task of added.added) {
					const counted = await store.appendEvent(
						{
							type: "task.created",
							taskId: task.id,
							data: { title: task.title, priority: task.priority, dependencies: [...task.dependencies] },
						},
						now,
						metrics,
					);
					metrics = counted.metrics;
				}
				const state =
					snap.state.phase === "complete" || snap.state.phase === "idle"
						? { ...snap.state, phase: "executing" as const, pausedReason: null, updatedAt: now }
						: snap.state;
				if (state !== snap.state) await store.writeState(state);
				await autoCheckpoint(store, { ...snap, state, tasks: added.tasks, metrics }, "taskCreated", now);
				await store.writeViews(
					state,
					snap.config,
					added.tasks,
					snap.agents,
					metrics,
					snap.knowledge,
					snap.checkpoint,
				);
				return reply({ tasks: added.added.map(brief) as never });
			});
		},
	});
}

// ── task_update ──────────────────────────────────────────────────────────────────────────────────────────────────

function taskUpdateTool(deps: ToolDeps): CodeModeTool {
	return defineTool({
		name: TASK_UPDATE_TOOL,
		scope: "main",
		description:
			"Changes task `id`: its `status` (explicit transitions only: claim a READY task RUNNING, move RUNNING to " +
			"AWAITING_VALIDATION, reopen, BLOCKED, CANCELLED, SUPERSEDED; COMPLETED is refused here — use validate with " +
			"evidence), or its content (`title`, `objective`, `priority`, `dependencies`, `max_attempts`, `token_budget`, " +
			"`acceptance_criteria`, `required_artifacts`). `note` records why (last failure or blocker). Set " +
			"`invalidate_downstream: true` when a completed or changed task invalidates dependents' results. Answers " +
			"`{ task, changed, invalidated }`.",
		parameters: obj({
			id: TaskId,
			status: opt(StatusField),
			note: opt(str({ max: 2000 })),
			title: opt(str({ min: 1, max: 300 })),
			objective: opt(str({ min: 1, max: 8000 })),
			priority: opt(PriorityField),
			dependencies: opt(arr(TaskId, { max: 20 })),
			max_attempts: opt(int({ min: 1, max: 20 })),
			token_budget: opt(union([int({ min: 1 }), nul()])),
			acceptance_criteria: opt(arr(str({ min: 1, max: 500 }), { max: 30 })),
			required_artifacts: opt(arr(str({ min: 1, max: 300 }), { max: 30 })),
			failure_category: opt(str({ max: 60 })),
			invalidate_downstream: opt(bool()),
		}),
		structuredOutputSchema: obj({ task: unknown(), changed: arr(str()), invalidated: arr(str()) }),
		execute: async (args, api, _context) => {
			const store = new Store(cwdOf(api, "task_update"));
			await store.requireInit().catch(() => {
				throw invalidArg("conductor: not initialised here; call init first.");
			});
			const now = api.now();
			return await store.withLock("task-update", now, async () => {
				const snap = withPolicy(await store.load(), deps);
				await refuseWhenSuspended(snap);
				const before = graphArgs(() => requireTask(snap.tasks, args.id));
				let working = [...snap.tasks] as Task[];
				const changed: string[] = [];
				const patch: Parameters<typeof updateTask>[2] = {};
				if (args.title !== undefined) patch.title = args.title;
				if (args.objective !== undefined) patch.objective = args.objective;
				if (args.priority !== undefined) patch.priority = checkPriority(args.priority);
				if (args.dependencies !== undefined) patch.dependencies = args.dependencies;
				if (args.max_attempts !== undefined) patch.maxAttempts = args.max_attempts;
				if (args.token_budget !== undefined) patch.tokenBudget = args.token_budget;
				if (args.acceptance_criteria !== undefined) patch.acceptanceCriteria = args.acceptance_criteria;
				if (args.required_artifacts !== undefined) patch.requiredArtifacts = args.required_artifacts;
				if (Object.keys(patch).length > 0) {
					const updated = graphArgs(() => updateTask(working, args.id, patch, now));
					working = updated.tasks;
					changed.push(...Object.keys(patch));
				}
				let metrics = { ...snap.metrics, counters: { ...snap.metrics.counters } };
				if (args.status !== undefined) {
					if (args.status === "COMPLETED") {
						throw invalidArg(
							`conductor: ${args.id} cannot be completed through task_update; move it to AWAITING_VALIDATION and call validate with evidence.`,
						);
					}
					const current = graphArgs(() => requireTask(working, args.id));
					const nextStatus = args.status;
					if (nextStatus === "RUNNING") {
						const claimed = graphArgs(() =>
							claimTask(working, args.id, "conductor", now, leaseMsOf(snap.config)),
						);
						working = claimed.tasks;
						changed.push("status", "assigned_agent", "attempts");
						metrics = { ...metrics, counters: { ...metrics.counters } };
					} else if (current.status !== nextStatus) {
						const moved = graphArgs(() =>
							transitionTask(working, args.id, nextStatus, now, {
								...(args.note === undefined
									? {}
									: {
											lastFailure:
												nextStatus === "READY" && current.status === "AWAITING_VALIDATION"
													? args.note
													: nextStatus === "FAILED" || nextStatus === "BLOCKED"
														? args.note
														: null,
											failureCategory:
												nextStatus === "FAILED"
													? (classifyFailure(args.note, args.failure_category) as Task["failureCategory"])
													: null,
										}),
							}),
						);
						working = moved.tasks;
						changed.push("status");
						if (nextStatus === "FAILED") metrics.counters.tasks_failed += 1;
						if (
							nextStatus === "READY" &&
							(current.status === "FAILED" || current.status === "AWAITING_VALIDATION")
						) {
							metrics.counters.tasks_retried += 1;
						}
					}
				}
				const invalidated: string[] = [];
				if (args.invalidate_downstream === true) {
					const result = graphArgs(() =>
						invalidateDownstream(working, args.id, now, args.note ?? "upstream task changed"),
					);
					working = result.tasks;
					invalidated.push(...result.reopened);
					metrics = {
						...metrics,
						counters: {
							...metrics.counters,
							invalidations: metrics.counters.invalidations + result.reopened.length,
						},
					};
				}
				const after = graphArgs(() => requireTask(working, args.id));
				const dirty = working.filter((task) => {
					const old = snap.tasks.find((one) => one.id === task.id);
					return old === undefined || JSON.stringify(old) !== JSON.stringify(task);
				});
				await store.saveTasks(dirty);
				let counted = await store.appendEvent(
					{
						type: "task.updated",
						taskId: args.id,
						data: {
							from: before.status,
							to: after.status,
							changed,
							...(args.note === undefined ? {} : { note: args.note }),
						},
					},
					now,
					metrics,
				);
				metrics = counted.metrics;
				for (const id of invalidated) {
					counted = await store.appendEvent(
						{ type: "task.invalidated", taskId: id, data: { by: args.id } },
						now,
						metrics,
					);
					metrics = counted.metrics;
				}
				if (metrics !== snap.metrics) await store.writeMetrics(metrics);
				await store.writeViews(
					snap.state,
					snap.config,
					working,
					snap.agents,
					metrics,
					snap.knowledge,
					snap.checkpoint,
				);
				return reply({ task: brief(after), changed, invalidated });
			});
		},
	});
}

// ── task_list ────────────────────────────────────────────────────────────────────────────────────────────────────

function taskListTool(): CodeModeTool {
	return defineTool({
		name: TASK_LIST_TOOL,
		scope: "main",
		description:
			"Lists the task graph's tasks, optionally only `status` (one of PENDING, READY, RUNNING, AWAITING_VALIDATION, " +
			"COMPLETED, FAILED, BLOCKED, CANCELLED, SUPERSEDED) or `include_closed: true` for all. Answers `{ tasks }`.",
		parameters: obj({ status: opt(StatusField), include_closed: opt(bool()) }),
		structuredOutputSchema: obj({ tasks: TasksOut }),
		execute: async (args, api) => {
			const store = new Store(cwdOf(api, "task_list"));
			await store.requireInit().catch(() => {
				throw invalidArg("conductor: not initialised here; call init first.");
			});
			const { tasks } = await store.readTasks();
			const filtered = tasks.filter((task) => {
				if (args.status !== undefined) return task.status === args.status;
				if (args.include_closed === true) return true;
				return task.status !== "CANCELLED" && task.status !== "SUPERSEDED";
			});
			return reply({ tasks: filtered.map(brief) as never });
		},
	});
}

// ── next_tasks ───────────────────────────────────────────────────────────────────────────────────────────────────

function nextTasksTool(deps: ToolDeps): CodeModeTool {
	return defineTool({
		name: NEXT_TASKS_TOOL,
		scope: "main",
		description:
			"The scheduler: READY tasks whose dependencies are satisfied, in scheduling order (priority, then critical " +
			"path, then id), cut to the free concurrency slots, with the blocked ones and why. Read-only. Answers " +
			"`{ eligible, running, slots, blocked, budget_exhausted }`.",
		parameters: obj({ limit: opt(int({ min: 1, max: 20 })) }),
		structuredOutputSchema: obj({
			eligible: TasksOut,
			running: int(),
			slots: int(),
			blocked: arr(obj({ id: str(), reason: str() })),
			budget_exhausted: bool(),
			reasons: arr(str()),
		}),
		execute: async (args, api, context) => {
			const store = new Store(cwdOf(api, "next_tasks"));
			await store.requireInit().catch(() => {
				throw invalidArg("conductor: not initialised here; call init first.");
			});
			const now = api.now();
			const snap = await fresh(deps, store, api, context);
			const budget = await budgetState(deps, store, snap, context, now);
			await suspendIfExhausted(store, snap, budget.exhausted, budget.reasons, now);
			const schedule = scheduleOf(snap.tasks, snap.config, now);
			const limit = args.limit ?? 10;
			return reply({
				eligible: schedule.eligible.slice(0, limit).map(brief) as never,
				running: schedule.running,
				slots: budget.exhausted ? 0 : schedule.slots,
				blocked: [...schedule.blocked],
				budget_exhausted: budget.exhausted,
				reasons: [...budget.reasons],
			});
		},
	});
}

// ── task_invalidate ──────────────────────────────────────────────────────────────────────────────────────────────

function taskInvalidateTool(deps: ToolDeps): CodeModeTool {
	return defineTool({
		name: TASK_INVALIDATE_TOOL,
		scope: "main",
		description:
			"Reopens completed downstream results that depended on task `id` after it changed (spec: invalidation): every " +
			"transitive dependent that was COMPLETED, AWAITING_VALIDATION or FAILED returns to PENDING with its " +
			"verification and result cleared and `invalidated_by` set. Answers `{ task, reopened }`.",
		parameters: obj({ id: TaskId, reason: opt(str({ max: 500 })) }),
		structuredOutputSchema: obj({ task: str(), reopened: arr(str()) }),
		execute: async (args, api) => {
			const store = new Store(cwdOf(api, "task_invalidate"));
			await store.requireInit().catch(() => {
				throw invalidArg("conductor: not initialised here; call init first.");
			});
			const now = api.now();
			return await store.withLock("task-invalidate", now, async () => {
				const snap = withPolicy(await store.load(), deps);
				const result = graphArgs(() =>
					invalidateDownstream(snap.tasks, args.id, now, args.reason ?? "upstream task changed"),
				);
				await store.saveTasks(
					result.tasks.filter((task) => {
						const old = snap.tasks.find((one) => one.id === task.id);
						return old === undefined || JSON.stringify(old) !== JSON.stringify(task);
					}),
				);
				let metrics = {
					...snap.metrics,
					counters: {
						...snap.metrics.counters,
						invalidations: snap.metrics.counters.invalidations + result.reopened.length,
					},
				};
				for (const id of result.reopened) {
					const counted = await store.appendEvent(
						{ type: "task.invalidated", taskId: id, data: { by: args.id } },
						now,
						metrics,
					);
					metrics = counted.metrics;
				}
				if (result.reopened.length === 0) {
					metrics = (await store.appendEvent({ type: "task.invalidate_none", taskId: args.id }, now, metrics))
						.metrics;
				}
				await store.writeMetrics(metrics);
				await store.writeViews(
					snap.state,
					snap.config,
					result.tasks,
					snap.agents,
					metrics,
					snap.knowledge,
					snap.checkpoint,
				);
				return reply({ task: args.id, reopened: result.reopened });
			});
		},
	});
}

// ── delegate ─────────────────────────────────────────────────────────────────────────────────────────────────────

function delegateTool(deps: ToolDeps): CodeModeTool {
	return defineTool({
		name: DELEGATE_TOOL,
		scope: "main",
		description:
			"Delegates task `task_id` to an isolated subagent through the subagents tools: builds a bounded context " +
			"package (objective, acceptance criteria, constraints, decisions, references, result contract — never your " +
			"whole context), claims the task RUNNING with a lease and an attempt, and spawns (or reuses a persistent " +
			"worker for the same `role`). With `wait: true` waits for its structured result and moves the task to " +
			"AWAITING_VALIDATION; without it, answers at once and the agent's report arrives as a message (collect it with " +
			"agents). Refuses when a budget is exhausted or the concurrency limit is reached. Answers `{ agent, task_id, " +
			"reused, status, task_status, result? }`.",
		parameters: obj({
			task_id: TaskId,
			role: described(str({ min: 1, max: 60 }), "What the agent is for, e.g. backend, reviewer, researcher"),
			instructions: opt(described(str({ max: 4000 }), "Specific instructions for this delegation")),
			context_references: opt(
				described(
					arr(str({ min: 1, max: 500 }), { max: 30 }),
					"File paths, task ids or notes the agent should read",
				),
			),
			model: opt(described(str({ max: 300 }), "Model as provider/modelId; left out: the routing table chooses")),
			tools: opt(
				described(arr(str({ min: 1, max: 200 }), { max: 60 }), "Subagent tools allowlist; left out: all of yours"),
			),
			wait: opt(described(bool(), "Wait for its result instead of receiving a report later")),
			persistence_mode: opt(
				described(
					oneOf("ephemeral", "persistent"),
					"ephemeral (default) ends with the task; persistent keeps a worker for reuse",
				),
			),
			name: opt(described(str({ min: 1, max: 60 }), "The subagent's name; left out: made from the task and role")),
			create_corrective: opt(bool()),
		}),
		structuredOutputSchema: obj({
			agent: str(),
			task_id: str(),
			reused: bool(),
			status: str(),
			task_status: str(),
			model: union([str(), nul()]),
			result: opt(unknown()),
			text: union([str(), nul()]),
			warnings: opt(arr(str())),
		}),
		execute: async (args, api, context) => {
			const cwd = cwdOf(api, "delegate");
			const store = new Store(cwd);
			await store.requireInit().catch(() => {
				throw invalidArg("conductor: not initialised here; call init first.");
			});
			const policy = policyOf(deps);
			if (!policy.caps.allowDelegation) {
				throw invalidArg("conductor: delegation to subagents is not allowed by place policy.");
			}
			const now = api.now();
			const depsSnap = await fresh(deps, store, api, context);
			await refuseWhenSuspended(depsSnap);
			const budget = await budgetState(deps, store, depsSnap, context, now);
			if (budget.exhausted) {
				await suspendIfExhausted(store, depsSnap, true, budget.reasons, now);
				throw invalidArg(
					`conductor: budget exhausted — ${budget.reasons.join("; ")}. State is persisted; raise the limit with budget.`,
				);
			}
			const _open = openOf(deps);
			if (!hasTool(api, SUBAGENT_SPAWN_TOOL)) {
				throw invalidArg(
					"conductor: delegation needs the subagents tools here. Switch the Subagents thing on for this session (and ensure its plugin is loaded) and try again.",
				);
			}
			const template = templateForRole(depsSnap.config, args.role);
			const persistence =
				args.persistence_mode ?? template?.persistenceMode ?? depsSnap.config.delegation.defaultPersistenceMode;
			const reusable = depsSnap.agents.find(
				(agent) =>
					agent.role === args.role &&
					agent.persistenceMode === "persistent" &&
					persistence === "persistent" &&
					agent.taskId !== args.task_id &&
					(agent.status === "idle" || agent.status === "completed"),
			);
			const task = graphArgs(() => requireTask(depsSnap.tasks, args.task_id));
			if (task.status !== "READY") {
				throw invalidArg(
					`conductor: ${task.id} is ${task.status}; only a READY task can be delegated (reconcile readiness or reopen it first).`,
				);
			}
			const active = activeAgents(depsSnap.agents);
			if (reusable === undefined && active.length >= depsSnap.config.scheduling.maxConcurrentAgents) {
				throw invalidArg(
					`conductor: ${active.length} agents are active and the limit is ${depsSnap.config.scheduling.maxConcurrentAgents}; wait for one to finish or raise scheduling.maxConcurrentAgents.`,
				);
			}
			const roleLimit = depsSnap.config.scheduling.roleConcurrency[args.role];
			if (
				reusable === undefined &&
				roleLimit !== undefined &&
				activeRoleCount(depsSnap.agents, args.role) >= roleLimit
			) {
				throw invalidArg(
					`conductor: at most ${roleLimit} active ${args.role} agents are allowed by scheduling.roleConcurrency.`,
				);
			}
			const instructions = args.instructions ?? template?.instructions ?? "";
			if (instructions.length > depsSnap.config.delegation.maxInstructionsChars) {
				throw invalidArg(
					`conductor: instructions are ${instructions.length} characters; delegation.maxInstructionsChars allows ${depsSnap.config.delegation.maxInstructionsChars}.`,
				);
			}
			const explicitModel = args.model ?? template?.model ?? null;
			if (explicitModel !== null && explicitModel !== undefined && parseModelRef(explicitModel) === null) {
				throw invalidArg(`conductor: model "${explicitModel}" must look like provider/modelId.`);
			}
			let route = routeModel(depsSnap.config, task, args.role, explicitModel);
			if (
				explicitModel === null &&
				depsSnap.config.modelRouting.escalateAfterAttempt !== null &&
				task.attempts >= depsSnap.config.modelRouting.escalateAfterAttempt &&
				depsSnap.config.modelRouting.reasoning !== null
			) {
				route = { ref: depsSnap.config.modelRouting.reasoning, route: "escalation" };
			}
			if (route.ref !== null) {
				const offered = (ref: string): boolean => {
					const choice = parseModelRef(ref);
					return choice !== null && api.models.getModel(choice.provider, choice.model) !== undefined;
				};
				if (!offered(route.ref)) {
					const fallback = depsSnap.config.modelRouting.fallback;
					if (fallback !== null && offered(fallback)) route = { ref: fallback, route: "fallback" };
					else {
						throw invalidArg(
							`conductor: the routed model ${route.ref} is not offered in this session; set modelRouting.fallback to an offered model or pass model explicitly.`,
						);
					}
				}
			}
			const modelChoice = parseModelRef(route.ref);
			const agentName = reusable?.name ?? agentNameFor(task.id, args.role, args.name, depsSnap.agents);
			const requestedTools = args.tools ?? template?.tools ?? undefined;
			const delegateTools = effectiveSubagentTools(api, depsSnap.config, policy, requestedTools);
			const packageText = buildContextPackage({
				task,
				state: depsSnap.state,
				tasks: depsSnap.tasks,
				knowledge: depsSnap.knowledge,
				references: args.context_references ?? [],
				instructions,
				allowedTools: delegateTools ?? "all",
				tokenBudget: task.tokenBudget ?? depsSnap.config.budgets.maxTaskTokens,
				agentName,
				packageConfig: depsSnap.config.delegation.contextPackage,
			});
			const claimed = graphArgs(() =>
				claimTask(depsSnap.tasks, task.id, agentName, now, leaseMsOf(depsSnap.config)),
			);
			let workingTasks = claimed.tasks;
			const wait = args.wait !== undefined ? args.wait : depsSnap.config.delegation.waitByDefault;

			let value: unknown;
			let reused = false;
			if (reusable !== undefined) {
				reused = true;
				const sent = nested(
					await api.executeTool(
						SUBAGENT_SEND_TOOL,
						{ to: reusable.name, message: packageText, ...(wait ? { wait: true } : {}) },
						context,
					),
				);
				if (!sent.ok) {
					await rollbackClaim(store, depsSnap, claimed.task.id, now);
					throw invalidArg(`conductor: sending to the persistent agent ${reusable.name} failed: ${sent.error}`);
				}
				value = sent.value;
			} else {
				const spawnArgs: Record<string, unknown> = {
					name: agentName,
					task: packageText,
					context: depsSnap.config.delegation.defaultContextMode,
					...(modelChoice === null ? {} : { model: modelChoice }),
					...(delegateTools === null ? {} : { tools: delegateTools }),
					...(wait ? { wait: true, schema: AGENT_RESULT_JSON_SCHEMA } : {}),
					...(wait && persistence === "ephemeral" && depsSnap.config.delegation.autoArchiveEphemeral
						? { once: true }
						: {}),
				};
				const spawned = nested(await api.executeTool(SUBAGENT_SPAWN_TOOL, spawnArgs as never, context));
				if (!spawned.ok) {
					await rollbackClaim(store, depsSnap, claimed.task.id, now);
					throw invalidArg(`conductor: spawning the subagent failed: ${spawned.error}`);
				}
				value = spawned.value;
			}

			// The agent record and, when the result already came (wait), the result files and AWAITING_VALIDATION.
			const answer = value as {
				name?: string;
				text?: string;
				result?: unknown;
				error?: string;
				conversation?: string;
				tools?: string[];
			};
			const result = parseAgentResult(answer.result, task.id);
			const text = typeof answer.text === "string" ? answer.text : null;
			let status: AgentStatus = result !== null ? "completed" : "running";
			const error: string | null = typeof answer.error === "string" ? answer.error : null;
			if (error !== null) status = "failed";
			const existingIndex = depsSnap.agents.findIndex((agent) => agent.name === agentName);
			const previous = existingIndex >= 0 ? depsSnap.agents[existingIndex]! : undefined;
			const record: AgentRecord = {
				name: agentName,
				taskId: task.id,
				role: args.role,
				conversation:
					typeof answer.conversation === "string" ? answer.conversation : (previous?.conversation ?? null),
				model: route.ref,
				tools: delegateTools ?? "all",
				status,
				persistenceMode: persistence,
				startedAt: previous?.startedAt ?? now,
				updatedAt: now,
				lastAnswer: text ?? previous?.lastAnswer ?? null,
				result: result ?? previous?.result ?? null,
				error,
			};
			const agents =
				existingIndex >= 0
					? depsSnap.agents.map((agent, i) => (i === existingIndex ? record : agent))
					: [...depsSnap.agents, record];
			let metrics = {
				...budgetMetrics(depsSnap),
				counters: {
					...budgetMetrics(depsSnap).counters,
					agents_spawned: budgetMetrics(depsSnap).counters.agents_spawned + (reused ? 0 : 1),
					agents_reused: budgetMetrics(depsSnap).counters.agents_reused + (reused ? 1 : 0),
				},
			};
			let taskAfter = claimed.task;
			let warnings: string[] = [];
			const metered = await conversationTokens(
				deps.harness.value,
				typeof answer.conversation === "string" ? answer.conversation : (previous?.conversation ?? null),
				context,
			);
			if (metered !== null && metered > taskAfter.spentTokens) {
				taskAfter = { ...taskAfter, spentTokens: metered };
				workingTasks = workingTasks.map((one) => (one.id === taskAfter.id ? taskAfter : one));
			}
			if (result !== null) {
				const recorded = await recordAgentResult(store, workingTasks, task.id, agentName, result, now);
				workingTasks = recorded.tasks;
				taskAfter = recorded.task;
				warnings = recorded.warnings;
			} else if (wait && text !== null && status !== "failed") {
				// Wait without a structured result: store the text as the result summary; validation still needs evidence.
				const plain: AgentResult = {
					task_id: task.id,
					status: "completed",
					summary: text,
					artifacts: [],
					validation_evidence: [],
					unresolved_issues: [],
					recommended_followups: [],
				};
				const recorded = await recordAgentResult(store, workingTasks, task.id, agentName, plain, now);
				workingTasks = recorded.tasks;
				taskAfter = recorded.task;
			} else if (wait && error !== null) {
				const moved = graphArgs(() =>
					transitionTask(workingTasks, task.id, "FAILED", now, {
						lastFailure: error,
						failureCategory: classifyFailure(error),
					}),
				);
				workingTasks = moved.tasks;
				taskAfter = moved.task;
				metrics = {
					...metrics,
					counters: { ...metrics.counters, tasks_failed: metrics.counters.tasks_failed + 1 },
				};
			}
			const dirtyTasks = workingTasks.filter((one) => {
				const old = depsSnap.tasks.find((task_) => task_.id === one.id);
				return old === undefined || JSON.stringify(old) !== JSON.stringify(one);
			});
			await store.saveTasks(dirtyTasks);
			await store.writeAgents(agents);
			let counted = await store.appendEvent(
				{
					type: reused ? "agent.reused" : "agent.spawned",
					taskId: task.id,
					agent: agentName,
					data: { role: args.role, model: route.ref, route: route.route, persistence, wait },
				},
				now,
				metrics,
			);
			metrics = counted.metrics;
			counted = await store.appendEvent(
				{ type: "task.started", taskId: task.id, agent: agentName, data: { attempt: taskAfter.attempts } },
				now,
				metrics,
			);
			metrics = counted.metrics;
			await store.writeMetrics(metrics);
			const snapAfter = { ...depsSnap, tasks: workingTasks, agents, metrics };
			await autoCheckpoint(store, snapAfter, "delegation", now);
			await store.writeViews(
				snapAfter.state,
				snapAfter.config,
				workingTasks,
				agents,
				metrics,
				snapAfter.knowledge,
				snapAfter.checkpoint,
			);
			return reply({
				agent: agentName,
				task_id: task.id,
				reused,
				status: record.status,
				task_status: taskAfter.status,
				model: route.ref,
				...(result === null ? {} : { result }),
				text: result === null ? text : null,
				...(warnings.length > 0 ? { warnings } : {}),
			} as never);
		},
	});
}

function budgetMetrics(snap: Snapshot): Snapshot["metrics"] {
	return snap.metrics;
}

/** Puts a claimed task back to READY when the spawn failed, without consuming an attempt. */
async function rollbackClaim(store: Store, snap: Snapshot, id: string, now: number): Promise<void> {
	try {
		const tasks = await store.readTasks();
		const task = tasks.tasks.find((one) => one.id === id);
		if (task === undefined) return;
		const restored = {
			...task,
			status: "READY" as const,
			assignedAgent: null,
			lease: null,
			attempts: Math.max(0, task.attempts - 1),
			updatedAt: now,
		};
		await store.saveTask(restored);
		await store.appendEvent({ type: "task.claim_rolled_back", taskId: id }, now, snap.metrics);
	} catch {
		// Recovery reconciles a claim left behind.
	}
}

// ── agents ──────────────────────────────────────────────────────────────────────────────────────────────────────

function agentsTool(deps: ToolDeps): CodeModeTool {
	return defineTool({
		name: AGENTS_TOOL,
		scope: "main",
		description:
			"Lists the agent registry and reconciles it with the subagent runtime: for each active agent asks the " +
			"subagents' `answer` tool for its latest state, text and structured result; a finished result is written to " +
			"results/ and moves its task to AWAITING_VALIDATION. With `name`, runs only that agent and returns its answer. " +
			"Pass `sync: false` to read the registry alone. Answers `{ agents, subagents_available, answer? }`.",
		parameters: obj({ name: opt(str({ min: 1, max: 200 })), archived: opt(bool()), sync: opt(bool()) }),
		structuredOutputSchema: obj({
			agents: AgentListView,
			subagents_available: bool(),
			answer: opt(unknown()),
			warnings: arr(str()),
		}),
		execute: async (args, api, context) => {
			const store = new Store(cwdOf(api, "agents"));
			await store.requireInit().catch(() => {
				throw invalidArg("conductor: not initialised here; call init first.");
			});
			const now = api.now();
			return await store.withLock("agents-sync", now, async () => {
				const snap = await fresh(deps, store, api, context, { autoRecover: false });
				const available = hasTool(api, SUBAGENT_ANSWER_TOOL) || hasTool(api, SUBAGENT_LIST_TOOL);
				let agents = [...snap.agents];
				let tasks = [...snap.tasks];
				const warnings: string[] = [];
				let answer: unknown = null;
				if (args.sync !== false && hasTool(api, SUBAGENT_LIST_TOOL)) {
					const listed = nested(
						await api.executeTool(
							SUBAGENT_LIST_TOOL,
							{ ...(args.archived === true ? { archived: true } : {}) },
							context,
						),
					);
					if (listed.ok) {
						const rows = (listed.value as { agents?: { name: string; state?: string }[] }).agents ?? [];
						agents = agents.map((agent) => {
							const row = rows.find((one) => one.name === agent.name);
							if (row === undefined) return agent;
							if (agent.status === "archived" || agent.status === "completed") return agent;
							const state = row.state;
							const status: AgentStatus =
								state === "working"
									? "running"
									: state === "failed"
										? "failed"
										: state === "stopped"
											? "stopped"
											: state === "idle"
												? "idle"
												: "unknown";
							return status === agent.status ? agent : { ...agent, status, updatedAt: now };
						});
					} else {
						warnings.push(`could not list subagents: ${listed.error}`);
					}
				}
				const selected = args.name === undefined ? agents : agents.filter((agent) => agent.name === args.name);
				if (args.name !== undefined && selected.length === 0)
					throw invalidArg(`conductor: no agent named ${args.name} in the registry.`);
				if (args.sync !== false && hasTool(api, SUBAGENT_ANSWER_TOOL)) {
					for (const agent of selected) {
						if (agent.status === "archived" || agent.status === "completed") continue;
						if (args.name === undefined && !["running", "spawned", "idle"].includes(agent.status)) continue;
						const answered = nested(await api.executeTool(SUBAGENT_ANSWER_TOOL, { name: agent.name }, context));
						if (!answered.ok) {
							warnings.push(`${agent.name}: ${answered.error}`);
							continue;
						}
						if (args.name !== undefined) answer = answered.value;
						const { record, result } = agentFromAnswer(agent, answered.value, now);
						agents = agents.map((one) => (one.name === agent.name ? record : one));
						if (result !== null) {
							const recorded = await recordAgentResult(store, tasks, agent.taskId, agent.name, result, now);
							tasks = recorded.tasks;
							warnings.push(...recorded.warnings);
							agents = agents.map((one) =>
								one.name === agent.name ? { ...one, result, status: "completed", updatedAt: now } : one,
							);
							if (
								snap.config.delegation.autoArchiveEphemeral &&
								agent.persistenceMode === "ephemeral" &&
								hasTool(api, SUBAGENT_STOP_TOOL)
							) {
								const archived = nested(
									await api.executeTool(SUBAGENT_STOP_TOOL, { name: agent.name, archive: true }, context),
								);
								if (archived.ok) {
									agents = agents.map((one) =>
										one.name === agent.name ? { ...one, status: "archived", updatedAt: now } : one,
									);
								}
							}
						}
					}
				}
				if (snap.config.scheduling.leaseRenewal) {
					for (const agent of selected) tasks = renewLease(tasks, agent.name, now, leaseMsOf(snap.config));
				}
				for (const agent of selected) {
					const tokens = await conversationTokens(deps.harness.value, agent.conversation, context);
					if (tokens === null) continue;
					const task = tasks.find((one) => one.id === agent.taskId);
					if (task !== undefined && tokens > task.spentTokens) {
						tasks = tasks.map((one) =>
							one.id === task.id ? { ...one, spentTokens: tokens, updatedAt: now } : one,
						);
					}
				}
				const dirtyTasks = tasks.filter((task) => {
					const old = snap.tasks.find((one) => one.id === task.id);
					return old === undefined || JSON.stringify(old) !== JSON.stringify(task);
				});
				if (dirtyTasks.length > 0) await store.saveTasks(dirtyTasks);
				if (JSON.stringify(agents) !== JSON.stringify(snap.agents)) await store.writeAgents(agents);
				if (dirtyTasks.length > 0) {
					for (const task of dirtyTasks)
						await store.appendEvent(
							{ type: "agent.result_ingested", taskId: task.id, data: { status: task.status } },
							now,
							snap.metrics,
						);
					await store.writeViews(
						snap.state,
						snap.config,
						tasks,
						agents,
						snap.metrics,
						snap.knowledge,
						snap.checkpoint,
					);
				}
				return reply({
					agents: (args.name === undefined ? agents : agents.filter((agent) => agent.name === args.name)).map(
						agentView,
					),
					subagents_available: available,
					...(answer === null ? {} : { answer }),
					warnings,
				} as never);
			});
		},
	});
}

// ── agent_send / agent_stop ─────────────────────────────────────────────────────────────────────────────────────

function agentSendTool(deps: ToolDeps): CodeModeTool {
	return defineTool({
		name: AGENT_SEND_TOOL,
		scope: "main",
		description:
			"Sends `message` to agent `agent` through the subagents tools. With `wait: true` resolves with its next answer " +
			"(and ingests a structured result); without, the message reaches it at its next step. Answers `{ agent, " +
			"sent, text?, result?, task_status }`.",
		parameters: obj({ agent: str({ min: 1, max: 200 }), message: str({ min: 1, max: 20000 }), wait: opt(bool()) }),
		structuredOutputSchema: obj({
			agent: str(),
			sent: bool(),
			text: union([str(), nul()]),
			result: opt(unknown()),
			task_status: str(),
		}),
		execute: async (args, api, context) => {
			const store = new Store(cwdOf(api, "agent_send"));
			await store.requireInit().catch(() => {
				throw invalidArg("conductor: not initialised here; call init first.");
			});
			if (!hasTool(api, SUBAGENT_SEND_TOOL))
				throw invalidArg("conductor: the subagents tools are not available here.");
			const now = api.now();
			return await store.withLock("agent-send", now, async () => {
				const snap = await fresh(deps, store, api, context, { autoRecover: false });
				const agent = snap.agents.find((one) => one.name === args.agent);
				if (agent === undefined) throw invalidArg(`conductor: no agent named ${args.agent}.`);
				const sendArgs = { to: agent.name, message: args.message, ...(args.wait === true ? { wait: true } : {}) };
				const sent = nested(await api.executeTool(SUBAGENT_SEND_TOOL, sendArgs as never, context));
				if (!sent.ok) throw invalidArg(`conductor: sending to ${agent.name} failed: ${sent.error}`);
				const value = (sent.value ?? {}) as { text?: string; result?: unknown };
				const result = parseAgentResult(value.result, agent.taskId);
				const text = typeof value.text === "string" ? value.text : null;
				const agents = snap.agents.map((one) =>
					one.name === agent.name
						? {
								...one,
								status: result !== null ? ("completed" as const) : one.status,
								lastAnswer: text ?? one.lastAnswer,
								result: result ?? one.result,
								updatedAt: now,
							}
						: one,
				);
				let tasks = [...snap.tasks];
				if (snap.config.scheduling.leaseRenewal) {
					tasks = renewLease(tasks, agent.name, now, leaseMsOf(snap.config));
				}
				let taskAfter = tasks.find((one) => one.id === agent.taskId);
				if (result !== null && taskAfter !== undefined) {
					const recorded = await recordAgentResult(store, tasks, agent.taskId, agent.name, result, now);
					tasks = recorded.tasks;
					taskAfter = recorded.task;
					await store.saveTasks([taskAfter]);
				}
				await store.writeAgents(agents);
				await store.appendEvent(
					{ type: "agent.message", agent: agent.name, taskId: agent.taskId, data: { wait: args.wait === true } },
					now,
					snap.metrics,
				);
				await store.writeViews(
					snap.state,
					snap.config,
					tasks,
					agents,
					snap.metrics,
					snap.knowledge,
					snap.checkpoint,
				);
				return reply({
					agent: agent.name,
					sent: true,
					text: text ?? null,
					...(result === null ? {} : { result }),
					task_status: taskAfter?.status ?? "unknown",
				} as never);
			});
		},
	});
}

function agentStopTool(deps: ToolDeps): CodeModeTool {
	return defineTool({
		name: AGENT_STOP_TOOL,
		scope: "main",
		description:
			"Stops agent `agent`'s work through the subagents tools and releases its task: a RUNNING task returns to READY " +
			"with its attempt kept and `last_failure` noting the stop. With `archive: true` the agent is archived too " +
			"(its name is freed). Answers `{ agent, status, task_id, task_status }`.",
		parameters: obj({ agent: str({ min: 1, max: 200 }), archive: opt(bool()) }),
		structuredOutputSchema: obj({ agent: str(), status: str(), task_id: str(), task_status: str() }),
		execute: async (args, api, context) => {
			const store = new Store(cwdOf(api, "agent_stop"));
			await store.requireInit().catch(() => {
				throw invalidArg("conductor: not initialised here; call init first.");
			});
			if (!hasTool(api, SUBAGENT_STOP_TOOL))
				throw invalidArg("conductor: the subagents tools are not available here.");
			const now = api.now();
			return await store.withLock("agent-stop", now, async () => {
				const snap = await fresh(deps, store, api, context);
				const agent = snap.agents.find((one) => one.name === args.agent);
				if (agent === undefined) throw invalidArg(`conductor: no agent named ${args.agent}.`);
				const stopped = nested(
					await api.executeTool(
						SUBAGENT_STOP_TOOL,
						{ name: agent.name, ...(args.archive === true ? { archive: true } : {}) },
						context,
					),
				);
				if (!stopped.ok) throw invalidArg(`conductor: stopping ${agent.name} failed: ${stopped.error}`);
				const status: AgentStatus = args.archive === true ? "archived" : "stopped";
				const agents = snap.agents.map((one) =>
					one.name === agent.name ? { ...one, status, updatedAt: now } : one,
				);
				let tasks = [...snap.tasks];
				if (snap.config.scheduling.leaseRenewal) {
					tasks = renewLease(tasks, agent.name, now, leaseMsOf(snap.config));
				}
				let taskAfter = tasks.find((one) => one.id === agent.taskId);
				if (taskAfter !== undefined && taskAfter.status === "RUNNING" && taskAfter.assignedAgent === agent.name) {
					const moved = graphArgs(() =>
						transitionTask(tasks, taskAfter!.id, "READY", now, {
							lastFailure: `agent ${agent.name} was stopped by the conductor`,
							failureCategory: "irrecoverable",
						}),
					);
					tasks = moved.tasks;
					taskAfter = moved.task;
					await store.saveTasks([taskAfter]);
				}
				await store.writeAgents(agents);
				await store.appendEvent(
					{
						type: args.archive === true ? "agent.archived" : "agent.stopped",
						agent: agent.name,
						taskId: agent.taskId,
					},
					now,
					snap.metrics,
				);
				await store.writeViews(
					snap.state,
					snap.config,
					tasks,
					agents,
					snap.metrics,
					snap.knowledge,
					snap.checkpoint,
				);
				return reply({
					agent: agent.name,
					status,
					task_id: agent.taskId,
					task_status: taskAfter?.status ?? "unknown",
				});
			});
		},
	});
}

// ── compact ──────────────────────────────────────────────────────────────────────────────────────────────────────

function compactTool(deps: ToolDeps): CodeModeTool {
	return defineTool({
		name: COMPACT_TOOL,
		scope: "main",
		description:
			"Compacts this conversation's context as a recoverable transaction: persists the state and active agents, " +
			"writes a versioned checkpoint, records `compaction.started`, runs Durable's summarization with your " +
			"`instructions` (and `preserve_topics`), verifies the summary was admitted, reconciles running tasks and " +
			"records completion. The conductor state is reinjected into your prompt automatically before the next " +
			"request and the run continues without a new message. Answers `{ compacted, checkpoint, tokens_before, " +
			"instructions, reason? }`; `compacted: false` means there was nothing to compact or it was stopped.",
		parameters: obj({
			instructions: opt(described(str({ max: 8000 }), "What the summary must keep and drop")),
			preserve_topics: opt(described(arr(str({ min: 1, max: 200 }), { max: 20 }), "Topics to preserve above all")),
			checkpoint_id: opt(described(str({ max: 40 }), "checkpoint-NNNN; left out: the next number")),
		}),
		structuredOutputSchema: obj({
			compacted: bool(),
			checkpoint: str(),
			tokens_before: int(),
			instructions: str(),
			reason: opt(str()),
		}),
		execute: async (args, api, context) => {
			const store = new Store(cwdOf(api, "compact"));
			const open = openOf(deps);
			const outcome = await runCompaction({
				store,
				open,
				conversationId: api.conversationId,
				args: args as CompactArgs,
				context,
				now: api.now(),
				policy: policyOf(deps),
			});
			return reply({
				compacted: outcome.compacted,
				checkpoint: outcome.checkpointId,
				tokens_before: outcome.tokensBefore,
				instructions: outcome.instructions,
				...(outcome.reason === undefined ? {} : { reason: outcome.reason }),
			});
		},
	});
}

// ── checkpoint / recover ────────────────────────────────────────────────────────────────────────────────────────

function checkpointTool(deps: ToolDeps): CodeModeTool {
	return defineTool({
		name: CHECKPOINT_TOOL,
		scope: "main",
		description:
			"Writes a numbered checkpoint (checkpoints/checkpoint-NNNN.json) of the whole state: task graph, agents, " +
			"metrics and objectives, with `note`. Answers `{ checkpoint, seq, tasks, at }`.",
		parameters: obj({ note: opt(str({ max: 500 })), checkpoint_id: opt(str({ max: 40 })) }),
		structuredOutputSchema: obj({ checkpoint: str(), seq: int(), tasks: int(), at: int() }),
		execute: async (args, api) => {
			const store = new Store(cwdOf(api, "checkpoint"));
			await store.requireInit().catch(() => {
				throw invalidArg("conductor: not initialised here; call init first.");
			});
			const now = api.now();
			return await store.withLock("checkpoint", now, async () => {
				const snap = withPolicy(await store.load(), deps);
				const checkpoint = await store.writeCheckpoint(
					{
						...(args.checkpoint_id === undefined ? {} : { checkpointId: args.checkpoint_id }),
						note: args.note ?? "manual checkpoint",
						state: snap.state,
						config: snap.config,
						tasks: snap.tasks,
						agents: snap.agents,
						metrics: snap.metrics,
					},
					now,
				);
				const counted = await store.appendEvent(
					{ type: "checkpoint.created", checkpoint: checkpoint.checkpointId, data: { note: checkpoint.note } },
					now,
					snap.metrics,
				);
				await store.writeViews(snap.state, snap.config, snap.tasks, snap.agents, counted.metrics, snap.knowledge, {
					checkpointId: checkpoint.checkpointId,
					seq: checkpoint.seq,
					tasks: snap.tasks.length,
					at: now,
				});
				return reply({
					checkpoint: checkpoint.checkpointId,
					seq: checkpoint.seq,
					tasks: snap.tasks.length,
					at: checkpoint.createdAt,
				});
			});
		},
	});
}

function recoverTool(): CodeModeTool {
	return defineTool({
		name: RECOVER_TOOL,
		scope: "main",
		description:
			"Recovers the orchestration after a crash, restart, interrupted compaction or ambiguous state: loads the latest " +
			"valid checkpoint, reads the journal after it, reconciles RUNNING tasks (a live lease is kept; a dead one " +
			"returns to READY with its attempt kept; an agent that finished moves its task to AWAITING_VALIDATION), " +
			"closes an interrupted compaction as failed, marks orphan agents unknown and writes a recovery checkpoint. " +
			"Answers `{ checkpoint, checkpoint_after, replayed_events, findings, warnings }`.",
		parameters: obj({}),
		structuredOutputSchema: obj({
			checkpoint: union([str(), nul()]),
			checkpoint_after: str(),
			replayed_events: int(),
			findings: arr(obj({ kind: str(), task_id: opt(str()), agent: opt(str()), action: str() })),
			warnings: arr(str()),
		}),
		execute: async (_args, api) => {
			const store = new Store(cwdOf(api, "recover"));
			await store.requireInit().catch(() => {
				throw invalidArg("conductor: not initialised here; call init first.");
			});
			const report = await store.recover(api.now(), "recover tool");
			return reply({
				checkpoint: report.checkpoint,
				checkpoint_after: report.checkpointAfter,
				replayed_events: report.replayedEvents,
				findings: report.findings.map((finding) => ({
					kind: finding.kind,
					...(finding.taskId === undefined ? {} : { task_id: finding.taskId }),
					...(finding.agent === undefined ? {} : { agent: finding.agent }),
					action: finding.action,
				})),
				warnings: [...report.warnings],
			});
		},
	});
}

// ── validate ────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Runs the project's deterministic validation commands (config.validation.commands) in the session's execution
 * environment, each bounded by its timeout and an output tail. Answers evidence lines and the required failures.
 */
async function runValidationCommands(
	api: ToolExecutionApi,
	config: ConductorConfigShape,
	context: Parameters<typeof observeContext>[2],
): Promise<{ evidence: string[]; failures: string[] }> {
	const evidence: string[] = [];
	const failures: string[] = [];
	for (const command of config.validation.commands) {
		const timeout = Math.min(command.timeoutMs || config.validation.commandTimeoutMs, 600_000);
		if (api.env === undefined) {
			evidence.push(`${command.name}: could not run (no execution environment here)`);
			if (command.required) failures.push(`${command.name} could not run: no execution environment`);
			continue;
		}
		let output = "";
		let exitCode: number | null = null;
		let error: string | null = null;
		try {
			const result = await api.env.exec(
				command.command,
				{
					timeout,
					onOutput: (text: string) => {
						if (output.length < 4000) output += text;
					},
				},
				context,
			);
			if (result.ok) exitCode = result.value.exitCode;
			else error = result.error.message;
		} catch (cause) {
			error = String((cause as Error).message ?? cause);
		}
		const passed = error === null && exitCode === 0;
		const tail = output.trim().replace(/\s+/g, " ").slice(-160);
		evidence.push(
			`${command.name}: ${passed ? "passed" : "failed"}${error === null ? "" : ` (${error})`}${!passed && tail !== "" ? ` — ${tail}` : ""}`,
		);
		if (!passed && command.required) {
			failures.push(`${command.name} failed${error === null ? ` (exit ${exitCode})` : `: ${error}`}`);
		}
	}
	return { evidence, failures };
}

function validateTool(deps: ToolDeps): CodeModeTool {
	return defineTool({
		name: VALIDATE_TOOL,
		scope: "main",
		description:
			"Records independent verification of task `task_id` (which must be AWAITING_VALIDATION): `outcome` is PASS, " +
			"PASS_WITH_WARNINGS, FAIL or INSUFFICIENT_EVIDENCE, with the `evidence` that proves it and optional `notes` " +
			"and `validator`. Deterministically checks every required artifact exists (a missing one means FAIL) and " +
			"refuses PASS without evidence. Accepted results complete the task (and finish the orchestration when every " +
			"task is closed); a failed validation reopens the task for bounded corrective work until max_attempts, then " +
			"FAILS it and adds one bounded corrective task. Answers `{ task, outcome, accepted, reasons, retryable, " +
			"corrective_task? }`.",
		parameters: obj({
			task_id: TaskId,
			outcome: described(OutcomeField, "The verifier's verdict"),
			evidence: opt(
				described(arr(str({ min: 1, max: 1000 }), { max: 50 }), "Commands run, results checked, files inspected"),
			),
			notes: opt(str({ max: 4000 })),
			validator: opt(str({ max: 200 })),
		}),
		structuredOutputSchema: obj({
			task: unknown(),
			outcome: str(),
			accepted: bool(),
			reasons: arr(str()),
			retryable: bool(),
			corrective_task: opt(unknown()),
		}),
		execute: async (args, api, context) => {
			const store = new Store(cwdOf(api, "validate"));
			await store.requireInit().catch(() => {
				throw invalidArg("conductor: not initialised here; call init first.");
			});
			const now = api.now();
			return await store.withLock("validate", now, async () => {
				const snap = withPolicy(await store.load(), deps);
				const task = graphArgs(() => requireTask(snap.tasks, args.task_id));
				if (task.status !== "AWAITING_VALIDATION") {
					throw invalidArg(
						`conductor: ${task.id} is ${task.status}; move it to AWAITING_VALIDATION before validating it.`,
					);
				}
				const config = snap.config;
				const artifacts = [];
				for (const path of task.requiredArtifacts) artifacts.push({ path, exists: await store.exists(path) });
				const commands = await runValidationCommands(api, config, context);
				const evidence = cleanList([...(args.evidence ?? []), ...commands.evidence]);
				let outcome = args.outcome as ValidationOutcome;
				let notes = args.notes ?? "";
				if (commands.failures.length > 0) {
					outcome = "FAIL";
					notes = [notes, ...commands.failures].filter((line) => line !== "").join("; ");
				}
				const validator = args.validator?.trim() || "conductor";
				let decision = decideValidation(
					task,
					{ outcome, evidence, notes, validator, artifacts },
					{
						minEvidenceItems: config.validation.minEvidenceItems,
						minEvidenceChars: config.validation.minEvidenceChars,
						requireCriteriaForPass: config.validation.requireCriteriaForPass,
						checkRequiredArtifacts: config.validation.checkRequiredArtifacts,
					},
				);
				if (decision.accepted) {
					const independence = requireIndependentValidator({
						priority: task.priority,
						requirement: config.validation.independentVerifier,
						allowSelfValidation: config.validation.allowSelfValidation,
						validator: args.validator,
						assignedAgent: task.assignedAgent,
					});
					if (independence !== null) {
						decision = { outcome: "INSUFFICIENT_EVIDENCE", accepted: false, reasons: [independence] };
					}
				}
				const verification = {
					outcome: decision.outcome,
					evidence,
					validator,
					notes,
					at: now,
					checkedArtifacts: artifacts,
				};
				await store.writeAtomic(
					`${PATHS.results}/${task.id}/verification.json`,
					`${JSON.stringify({ taskId: task.id, verification }, null, "\t")}\n`,
				);
				let tasks = [...snap.tasks] as Task[];
				let metrics = { ...snap.metrics, counters: { ...snap.metrics.counters } };
				let taskAfter: Task;
				let retryable = false;
				let correctiveTask: Task | undefined;
				const stateAfter = { ...snap.state };
				if (decision.accepted) {
					const moved = graphArgs(() =>
						transitionTask(tasks, task.id, "COMPLETED", now, {
							verification,
							lastFailure: null,
							failureCategory: null,
						}),
					);
					tasks = moved.tasks;
					taskAfter = moved.task;
					metrics = {
						...metrics,
						counters: {
							...metrics.counters,
							validations_passed: metrics.counters.validations_passed + 1,
							tasks_completed: metrics.counters.tasks_completed + 1,
						},
					};
					const allClosed = tasks.every(
						(one) => one.status === "COMPLETED" || one.status === "CANCELLED" || one.status === "SUPERSEDED",
					);
					if (allClosed) {
						Object.assign(stateAfter, { phase: "complete" as const, pausedReason: null, updatedAt: now });
					}
				} else {
					metrics = {
						...metrics,
						counters: { ...metrics.counters, validations_failed: metrics.counters.validations_failed + 1 },
					};
					const reason = decision.reasons.join("; ");
					if (task.attempts < task.maxAttempts) {
						const moved = graphArgs(() =>
							transitionTask(tasks, task.id, "READY", now, {
								verification,
								lastFailure: reason,
								failureCategory: "validation",
							}),
						);
						tasks = moved.tasks;
						taskAfter = moved.task;
						retryable = true;
						metrics = {
							...metrics,
							counters: { ...metrics.counters, tasks_retried: metrics.counters.tasks_retried + 1 },
						};
					} else {
						const moved = graphArgs(() =>
							transitionTask(tasks, task.id, "FAILED", now, {
								verification,
								lastFailure: reason,
								failureCategory: "validation",
							}),
						);
						tasks = moved.tasks;
						taskAfter = moved.task;
						metrics = {
							...metrics,
							counters: { ...metrics.counters, tasks_failed: metrics.counters.tasks_failed + 1 },
						};
						if (config.validation.correctiveTask.enabled) {
							const input = {
								...correctiveTaskInput(taskAfter, reason),
								priority: config.validation.correctiveTask.priority,
								maxAttempts: config.validation.correctiveTask.maxAttempts,
							};
							const added = graphArgs(() => addTask(tasks, input, now, taskId(nextTaskNumber(tasks))));
							tasks = added.tasks;
							correctiveTask = added.task;
							await store.saveTask(correctiveTask);
							metrics = {
								...metrics,
								counters: { ...metrics.counters, tasks_created: metrics.counters.tasks_created + 1 },
							};
						}
					}
				}
				const dirty = tasks.filter((one) => {
					const old = snap.tasks.find((known) => known.id === one.id);
					return old === undefined || JSON.stringify(old) !== JSON.stringify(one);
				});
				await store.saveTasks(dirty.length > 0 ? dirty : [taskAfter]);
				if (stateAfter.phase !== snap.state.phase || stateAfter.updatedAt !== snap.state.updatedAt)
					await store.writeState(stateAfter);
				let counted = await store.appendEvent(
					{
						type: decision.accepted ? "validation.passed" : "validation.failed",
						taskId: task.id,
						data: { outcome: decision.outcome, reasons: [...decision.reasons], evidence },
					},
					now,
					metrics,
				);
				metrics = counted.metrics;
				counted = await store.appendEvent(
					{
						type: decision.accepted ? "task.completed" : retryable ? "task.reopened" : "task.failed",
						taskId: task.id,
						data: { status: taskAfter.status },
					},
					now,
					metrics,
				);
				metrics = counted.metrics;
				if (correctiveTask !== undefined) {
					counted = await store.appendEvent(
						{ type: "task.created", taskId: correctiveTask.id, data: { corrective_for: task.id } },
						now,
						metrics,
					);
					metrics = counted.metrics;
				}
				await store.writeMetrics(metrics);
				await autoCheckpoint(
					store,
					{ ...snap, state: stateAfter, tasks, metrics },
					decision.accepted ? "taskCompleted" : taskAfter.status === "FAILED" ? "taskFailed" : "taskCreated",
					now,
				);
				await store.writeViews(
					stateAfter,
					snap.config,
					tasks,
					snap.agents,
					metrics,
					snap.knowledge,
					snap.checkpoint,
				);
				return reply({
					task: brief(taskAfter),
					outcome: decision.outcome,
					accepted: decision.accepted,
					reasons: [...decision.reasons],
					retryable,
					...(correctiveTask === undefined ? {} : { corrective_task: brief(correctiveTask) }),
				});
			});
		},
	});
}

// ── knowledge ───────────────────────────────────────────────────────────────────────────────────────────────────

function knowledgeTool(deps: ToolDeps): CodeModeTool {
	return defineTool({
		name: KNOWLEDGE_TOOL,
		scope: "main",
		description:
			"Records one knowledge entry in KNOWLEDGE.md (decisions and architecture also in DECISIONS.md) with its " +
			"`kind` (architecture, domain, lesson, decision, constraint, assumption, question), its `status` " +
			"(verified, assumption, question, superseded), `title`, `content` and `provenance` (where the finding came " +
			"from: a command, a file, a test). Only mark `verified` with provenance; an agent's conclusion is an assumption " +
			"until checked. Answers the entry `{ id, kind, status, title, content, provenance, at }`.",
		parameters: obj({
			kind: KnowledgeKindField,
			status: KnowledgeStatusField,
			title: str({ min: 1, max: 300 }),
			content: str({ min: 1, max: 20_000 }),
			provenance: opt(str({ max: 1000 })),
		}),
		structuredOutputSchema: obj({
			id: str(),
			kind: str(),
			status: str(),
			title: str(),
			content: str(),
			provenance: str(),
			at: int(),
		}),
		execute: async (args, api) => {
			const store = new Store(cwdOf(api, "knowledge"));
			await store.requireInit().catch(() => {
				throw invalidArg("conductor: not initialised here; call init first.");
			});
			const now = api.now();
			return await store.withLock("knowledge", now, async () => {
				const snap = withPolicy(await store.load(), deps);
				const knowledgeConfig = snap.config.knowledge;
				const kind = args.kind as KnowledgeEntryKind;
				if (!knowledgeConfig.kindsEnabled.includes(kind)) {
					throw invalidArg(`conductor: knowledge kind "${kind}" is disabled here (knowledge.kindsEnabled).`);
				}
				if (args.content.length > knowledgeConfig.maxContentChars) {
					throw invalidArg(
						`conductor: knowledge content is ${args.content.length} characters; knowledge.maxContentChars allows ${knowledgeConfig.maxContentChars}.`,
					);
				}
				const entry = await store.addKnowledge(
					{
						kind,
						status: args.status as KnowledgeEntryStatus,
						title: args.title,
						content: args.content,
						provenance: args.provenance ?? "",
					},
					now,
				);
				await store.appendEvent(
					{ type: "knowledge.added", data: { id: entry.id, kind: entry.kind, status: entry.status } },
					now,
					snap.metrics,
				);
				await store.writeViews(
					snap.state,
					snap.config,
					snap.tasks,
					snap.agents,
					snap.metrics,
					[...snap.knowledge, entry],
					snap.checkpoint,
				);
				return reply({
					id: entry.id,
					kind: entry.kind,
					status: entry.status,
					title: entry.title,
					content: entry.content,
					provenance: entry.provenance,
					at: entry.at,
				});
			});
		},
	});
}

type KnowledgeEntryKind = Parameters<Store["addKnowledge"]>[0]["kind"];
type KnowledgeEntryStatus = Parameters<Store["addKnowledge"]>[0]["status"];

// ── budget ──────────────────────────────────────────────────────────────────────────────────────────────────────

function budgetTool(deps: ToolDeps): CodeModeTool {
	return defineTool({
		name: BUDGET_TOOL,
		scope: "main",
		description:
			"Reads budget and context use: configured limits, the effective context budget, session tokens spent, what " +
			"remains, whether a limit is exhausted and the phase. With `change` it updates the configuration through the " +
			"same policy checks as configure (policy caps clamp it and are reported; budgets are human-only unless the " +
			"place policy allows agents) and resumes from budget_exhausted or paused. Answers `{ phase, profile, budgets, " +
			"context, model_routing, effective_context_budget, tokens, remaining, exhausted, reasons, clamped, requested, " +
			"effective }`.",
		parameters: obj({ change: opt(described(Contractish, "Partial configuration to deep-merge")) }),
		structuredOutputSchema: obj({
			phase: str(),
			profile: str(),
			budgets: unknown(),
			context: unknown(),
			model_routing: unknown(),
			effective_context_budget: int(),
			tokens: unknown(),
			remaining: unknown(),
			exhausted: bool(),
			reasons: arr(str()),
			clamped: ClampedOut,
			requested: unknown(),
			effective: unknown(),
		}),
		execute: async (args, api, context) => {
			const store = new Store(cwdOf(api, "budget"));
			await store.requireInit().catch(() => {
				throw invalidArg("conductor: not initialised here; call init first.");
			});
			const now = api.now();
			const baseSnap = await fresh(deps, store, api, context);
			const change = args.change as ConfigPatch | undefined;
			let clamped: readonly ClampedField[] = baseSnap.clamped;
			let requestedConfig: ConductorConfigShape;
			let config = baseSnap.config;
			if (change !== undefined && Object.keys(change).length > 0) {
				const result = await patchConfigAsAgent(deps, store, api, change, undefined, { resume: true });
				clamped = result.clamped;
				requestedConfig = result.requested;
				config = result.effective;
			} else {
				requestedConfig = await store.readConfig();
			}
			const snapForBudget: Snapshot & { clamped: readonly ClampedField[] } = { ...baseSnap, config, clamped };
			const budget = await budgetState(deps, store, snapForBudget, context, now);
			if (budget.exhausted) await suspendIfExhausted(store, snapForBudget, true, budget.reasons, now);
			const snapNow = withPolicy(await store.load(), deps);
			await refreshViews(store, snapNow, snapNow.metrics);
			const limits = snapNow.config.budgets;
			const used = budget.usage;
			return reply({
				phase: snapNow.state.phase,
				profile: snapNow.config.preset,
				budgets: limits,
				context: snapNow.config.context,
				model_routing: snapNow.config.modelRouting,
				effective_context_budget: budget.effectiveBudget,
				tokens: used,
				remaining: {
					total: remaining(limits.maxTotalTokens, used.sessionTotal),
					task: limits.maxTaskTokens,
				},
				exhausted: budget.exhausted,
				reasons: [...budget.reasons],
				clamped: [...clamped],
				requested: requestedConfig,
				effective: snapNow.config,
			});
		},
	});
}

// ── configure ────────────────────────────────────────────────────────────────────────────────────────────────────

function configureTool(deps: ToolDeps): CodeModeTool {
	return defineTool({
		name: CONFIGURE_TOOL,
		scope: "main",
		description:
			"Reads or changes this project's orchestration settings (.conductor/config.json) within the place policy: " +
			"`profile` applies a preset bundle (economy, balanced, thorough) first, `change` deep-merges a partial " +
			"configuration (planning, scheduling, context, delegation, modelRouting, validation, budgets, recovery, " +
			"knowledge, observability). Values capped by place policy are returned effective in `clamped`; paths the policy " +
			"reserves as human-only (budgets and validation by default) and any change where agents may not configure are " +
			"refused. With no arguments it answers the current configuration. Journaled as config.updated (actor agent). " +
			"Answers `{ profile, requested, effective, clamped, checkpoint }`.",
		parameters: obj({
			change: opt(described(Contractish, "Partial configuration to deep-merge")),
			profile: opt(described(ProfileField, "Preset bundle to apply before the change")),
		}),
		structuredOutputSchema: obj({
			profile: str(),
			requested: unknown(),
			effective: unknown(),
			clamped: ClampedOut,
			checkpoint: union([str(), nul()]),
		}),
		execute: async (args, api, context) => {
			const store = new Store(cwdOf(api, "configure"));
			await store.requireInit().catch(() => {
				throw invalidArg("conductor: not initialised here; call init first.");
			});
			const policy = policyOf(deps);
			const change = args.change as ConfigPatch | undefined;
			const profile = args.profile as PresetName | undefined;
			if ((change === undefined || Object.keys(change).length === 0) && profile === undefined) {
				// Read-only: current saved configuration and its effective (policy-resolved) view, without writing.
				const snap = await store.load();
				const resolved = resolveConfig(snap.config, policy);
				return reply({
					profile: resolved.config.preset,
					requested: snap.config,
					effective: resolved.config,
					clamped: [...resolved.clamped],
					checkpoint: null,
				});
			}
			const now = api.now();
			const result = await patchConfigAsAgent(deps, store, api, change, profile, { resume: true });
			// If the new settings still leave a budget exhausted, suspend again like the budget tool does.
			const rawNow = await store.load();
			const resolvedNow = withPolicy(rawNow, deps);
			const budget = await budgetState(deps, store, resolvedNow, context, now);
			if (budget.exhausted) await suspendIfExhausted(store, resolvedNow, true, budget.reasons, now);
			const snapNow = withPolicy(await store.load(), deps);
			await refreshViews(store, snapNow, snapNow.metrics);
			return reply({
				profile: result.effective.preset,
				requested: result.requested,
				effective: result.effective,
				clamped: [...result.clamped],
				checkpoint: result.checkpoint,
			});
		},
	});
}

import { noticesFor } from "./notices.ts";
