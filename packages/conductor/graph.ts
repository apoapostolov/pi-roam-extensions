// The deterministic control plane of the conductor: the durable task graph. Pure functions over plain data
// (no Pi Roam imports, no filesystem): task creation, dependency validation, explicit state transitions, dynamic
// readiness reconciliation, scheduling order, leases, downstream invalidation and metrics. The language model decides
// WHAT work to add; every guarantee here is enforced in code.

import {
	type AgentRecord,
	type FailureCategory,
	PRIORITIES,
	type Priority,
	TASK_STATUSES,
	type Task,
	type TaskInput,
	type TaskStatus,
	type Verification,
} from "./types.ts";

/** A refusal of the task graph's rules, with a stable code. */
export class GraphError extends Error {
	readonly code: string;
	constructor(code: string, message: string) {
		super(message);
		this.name = "GraphError";
		this.code = code;
	}
}

/** Which states each state may move to directly; completion and invalidation have guards of their own. */
const TRANSITIONS: Readonly<Record<TaskStatus, readonly TaskStatus[]>> = {
	PENDING: ["READY", "BLOCKED", "CANCELLED", "SUPERSEDED"],
	READY: ["PENDING", "RUNNING", "BLOCKED", "CANCELLED", "SUPERSEDED"],
	RUNNING: ["AWAITING_VALIDATION", "READY", "FAILED", "BLOCKED", "CANCELLED", "SUPERSEDED"],
	AWAITING_VALIDATION: ["COMPLETED", "READY", "FAILED", "BLOCKED", "SUPERSEDED"],
	FAILED: ["READY", "PENDING", "BLOCKED", "CANCELLED", "SUPERSEDED"],
	BLOCKED: ["PENDING", "READY", "CANCELLED", "SUPERSEDED"],
	COMPLETED: ["PENDING", "SUPERSEDED"],
	CANCELLED: ["SUPERSEDED"],
	SUPERSEDED: [],
};

/** Default attempts for a task made without one. */
export const DEFAULT_MAX_ATTEMPTS = 3;
/** Default lease a running task holds on its agent, unless the configuration sets another. */
export const DEFAULT_LEASE_MS = 30 * 60 * 1000;

/** Whether `from` may move directly to `to` (the raw table; completion has the extra verification guard in `transition`). */
export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
	return TRANSITIONS[from].includes(to);
}

/** The next task number a graph with `tasks` gives a new task. */
export function nextTaskNumber(tasks: readonly Task[]): number {
	let max = 0;
	for (const task of tasks) {
		const at = /^TASK-(\d+)$/.exec(task.id);
		if (at !== null) max = Math.max(max, Number(at[1]));
	}
	return max + 1;
}

/** The id of the `n`-th task: `TASK-001`. */
export function taskId(n: number): string {
	return `TASK-${String(n).padStart(3, "0")}`;
}

/** A required artifact's path, normalised relative to the session's working folder: no absolute path, no `..`. */
export function normalizeArtifactPath(path: string): string {
	const cleaned = path.trim().replaceAll("\\", "/").replace(/^\.\//, "");
	if (cleaned === "") throw new GraphError("invalid_artifact", "A required artifact path cannot be empty.");
	if (cleaned.startsWith("/") || /^[A-Za-z]:\//.test(cleaned)) {
		throw new GraphError("invalid_artifact", `A required artifact must be relative to the working folder: ${path}`);
	}
	if (cleaned.split("/").some((part) => part === "..")) {
		throw new GraphError("invalid_artifact", `A required artifact cannot leave the working folder: ${path}`);
	}
	return cleaned;
}

/** Validates a priority from untrusted input. */
export function checkPriority(priority: string | undefined): Priority {
	const value = priority ?? "normal";
	if (!(PRIORITIES as readonly string[]).includes(value)) {
		throw new GraphError("invalid_priority", `Unknown priority "${value}"; one of ${PRIORITIES.join(", ")}.`);
	}
	return value as Priority;
}

/** Throws `unknown_task` for an id no task of `tasks` has. */
export function requireTask(tasks: readonly Task[], id: string): Task {
	const task = tasks.find((one) => one.id === id);
	if (task === undefined) throw new GraphError("unknown_task", `No task ${id} in the task graph.`);
	return task;
}

/** The ids of tasks that depend on `id`, directly. */
export function dependentsOf(tasks: readonly Task[], id: string): string[] {
	return tasks.filter((task) => task.dependencies.includes(id)).map((task) => task.id);
}

/**
 * Whether a task created with `dependencies` would create a dependency cycle among `tasks` (its own future id is
 * `self`, if editing an existing task). A depth-first walk from each dependency through the dependencies it reaches:
 * reaching `self` is a cycle.
 */
export function wouldCreateCycle(tasks: readonly Task[], self: string, dependencies: readonly string[]): boolean {
	const byId = new Map(tasks.map((task) => [task.id, task] as const));
	const seen = new Set<string>();
	const stack = [...dependencies];
	while (stack.length > 0) {
		const id = stack.pop()!;
		if (id === self) return true;
		if (seen.has(id)) continue;
		seen.add(id);
		const task = byId.get(id);
		if (task !== undefined) stack.push(...task.dependencies);
	}
	return false;
}

/** Validates dependencies of a task (`self`, editing an existing one, or the future id when adding) against `tasks`. */
export function checkDependencies(tasks: readonly Task[], self: string, dependencies: readonly string[]): string[] {
	const unique = [...new Set(dependencies)];
	const known = new Set(tasks.map((task) => task.id));
	for (const id of unique) {
		if (id === self) throw new GraphError("cycle", `Task ${self} cannot depend on itself.`);
		if (!known.has(id) && id !== self) throw new GraphError("unknown_dependency", `Dependency ${id} does not exist.`);
	}
	if (wouldCreateCycle(tasks, self, unique)) {
		throw new GraphError("cycle", `Dependencies of ${self} would create a cycle: ${unique.join(", ")}.`);
	}
	return unique;
}

/** Whether every dependency of `task` is COMPLETED. */
export function dependenciesSatisfied(tasks: readonly Task[], task: Task): boolean {
	const byId = new Map(tasks.map((one) => [one.id, one] as const));
	return task.dependencies.every((id) => byId.get(id)?.status === "COMPLETED");
}

/** A dependency's state as readiness sees it: done, still coming, or never coming (cancelled or superseded). */
export function dependencyState(tasks: readonly Task[], task: Task): "satisfied" | "waiting" | "blocked" {
	const byId = new Map(tasks.map((one) => [one.id, one] as const));
	let waiting = false;
	for (const id of task.dependencies) {
		const dep = byId.get(id);
		if (dep === undefined) return "blocked";
		if (dep.status === "COMPLETED") continue;
		if (dep.status === "CANCELLED" || dep.status === "SUPERSEDED") return "blocked";
		waiting = true;
	}
	return waiting ? "waiting" : "satisfied";
}

/**
 * Reconciles dynamic readiness: a PENDING task whose dependencies are all COMPLETED becomes READY; a READY task whose
 * dependencies no longer are (a result invalidated or reopened) goes back to PENDING. Other states are left alone.
 */
export function reconcileReadiness(tasks: readonly Task[], now = 0): { tasks: Task[]; changed: string[] } {
	const changed: string[] = [];
	const next = tasks.map((task) => {
		if (task.status === "PENDING" && dependencyState(tasks, task) === "satisfied") {
			changed.push(task.id);
			return { ...task, status: "READY" as const, updatedAt: now || task.updatedAt };
		}
		if (task.status === "READY" && dependencyState(tasks, task) !== "satisfied") {
			changed.push(task.id);
			return { ...task, status: "PENDING" as const, updatedAt: now || task.updatedAt };
		}
		return task;
	});
	return { tasks: next, changed };
}

/** Adds one task to the graph; its status starts READY without unmet dependencies, PENDING otherwise. */
export function addTask(
	tasks: readonly Task[],
	input: TaskInput,
	now: number,
	id = taskId(nextTaskNumber(tasks)),
): { tasks: Task[]; task: Task } {
	const title = input.title.trim();
	if (title === "") throw new GraphError("invalid_task", "A task needs a non-empty title.");
	const objective = input.objective.trim();
	if (objective === "") throw new GraphError("invalid_task", "A task needs a non-empty objective.");
	const dependencies = checkDependencies(tasks, id, input.dependencies ?? []);
	const priority = checkPriority(input.priority);
	const maxAttempts = input.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
	if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 20) {
		throw new GraphError("invalid_task", "maxAttempts must be an integer from 1 to 20.");
	}
	if (input.tokenBudget !== undefined && input.tokenBudget !== null) {
		if (!Number.isInteger(input.tokenBudget) || input.tokenBudget < 1) {
			throw new GraphError("invalid_task", "tokenBudget must be a positive integer, or null.");
		}
	}
	const acceptanceCriteria = (input.acceptanceCriteria ?? []).map((one) => one.trim()).filter((one) => one !== "");
	const requiredArtifacts = (input.requiredArtifacts ?? []).map(normalizeArtifactPath);
	if (dependencies.some((dep) => tasks.find((task) => task.id === dep)?.status === undefined)) {
		throw new GraphError("unknown_dependency", "A dependency names an unknown task.");
	}
	const provisional: Task = {
		id,
		title,
		objective,
		status: "PENDING",
		priority,
		dependencies,
		assignedAgent: null,
		attempts: 0,
		maxAttempts,
		tokenBudget: input.tokenBudget ?? null,
		spentTokens: 0,
		acceptanceCriteria,
		requiredArtifacts,
		resultReference: null,
		verification: null,
		lease: null,
		lastFailure: null,
		failureCategory: null,
		correctiveFor: input.correctiveFor ?? null,
		invalidatedBy: null,
		createdAt: now,
		updatedAt: now,
	};
	const withNew = [...tasks, provisional];
	const ready = dependencyState(withNew, provisional) === "satisfied";
	const task: Task = ready ? { ...provisional, status: "READY" } : provisional;
	return { tasks: tasks.map((one) => one).concat(task), task };
}

/** Adds several tasks in order (each may depend on the ones before it). */
export function addTasks(
	tasks: readonly Task[],
	inputs: readonly TaskInput[],
	now: number,
): { tasks: Task[]; added: Task[] } {
	let current = [...tasks];
	const added: Task[] = [];
	for (const input of inputs) {
		const result = addTask(current, input, now);
		current = result.tasks;
		added.push(result.task);
	}
	return { tasks: current, added };
}

/** Fields `updateTask` may patch; id, status and counters have their own functions. */
export type TaskPatch = Partial<{
	title: string;
	objective: string;
	priority: Priority;
	dependencies: readonly string[];
	maxAttempts: number;
	tokenBudget: number | null;
	acceptanceCriteria: readonly string[];
	requiredArtifacts: readonly string[];
}>;

/** Applies a content patch to task `id` (never its status; dependencies are validated and re-reconciled). */
export function updateTask(
	tasks: readonly Task[],
	id: string,
	patch: TaskPatch,
	now: number,
): { tasks: Task[]; task: Task } {
	const task = requireTask(tasks, id);
	const next: Task = { ...task, updatedAt: now };
	const mutable = next as { -readonly [K in keyof Task]: Task[K] };
	if (patch.title !== undefined) {
		const title = patch.title.trim();
		if (title === "") throw new GraphError("invalid_task", "A task needs a non-empty title.");
		mutable.title = title;
	}
	if (patch.objective !== undefined) {
		const objective = patch.objective.trim();
		if (objective === "") throw new GraphError("invalid_task", "A task needs a non-empty objective.");
		mutable.objective = objective;
	}
	if (patch.priority !== undefined) mutable.priority = checkPriority(patch.priority);
	if (patch.maxAttempts !== undefined) {
		if (!Number.isInteger(patch.maxAttempts) || patch.maxAttempts < 1 || patch.maxAttempts > 20) {
			throw new GraphError("invalid_task", "maxAttempts must be an integer from 1 to 20.");
		}
		mutable.maxAttempts = patch.maxAttempts;
	}
	if (patch.tokenBudget !== undefined) {
		if (patch.tokenBudget !== null && (!Number.isInteger(patch.tokenBudget) || patch.tokenBudget < 1)) {
			throw new GraphError("invalid_task", "tokenBudget must be a positive integer, or null.");
		}
		mutable.tokenBudget = patch.tokenBudget;
	}
	if (patch.acceptanceCriteria !== undefined) {
		mutable.acceptanceCriteria = patch.acceptanceCriteria.map((one) => one.trim()).filter((one) => one !== "");
	}
	if (patch.requiredArtifacts !== undefined)
		mutable.requiredArtifacts = patch.requiredArtifacts.map(normalizeArtifactPath);
	if (patch.dependencies !== undefined) {
		mutable.dependencies = checkDependencies(tasks, id, patch.dependencies);
	}
	const replaced = tasks.map((one) => (one.id === id ? next : one));
	if (patch.dependencies !== undefined) {
		const reconciled = reconcileReadiness(replaced, now);
		return { tasks: reconciled.tasks, task: requireTask(reconciled.tasks, id) };
	}
	return { tasks: replaced, task: next };
}

/** What `transition` may set along with the new status. */
export type TransitionPatch = Partial<{
	assignedAgent: string | null;
	lease: Task["lease"];
	verification: Verification | null;
	resultReference: string | null;
	lastFailure: string | null;
	failureCategory: Task["failureCategory"];
	invalidatedBy: string | null;
	maxAttempts: number;
}>;

/**
 * Moves task `id` to `next` with the explicit state table, enforcing the completion guard: a task reaches COMPLETED
 * only from AWAITING_VALIDATION with a recorded PASS or PASS_WITH_WARNINGS verification. Returns the whole graph
 * (readiness reconciled) and the moved task.
 */
export function transitionTask(
	tasks: readonly Task[],
	id: string,
	next: TaskStatus,
	now: number,
	patch: TransitionPatch = {},
): { tasks: Task[]; task: Task } {
	const task = requireTask(tasks, id);
	if (!(TASK_STATUSES as readonly string[]).includes(next)) {
		throw new GraphError("invalid_status", `Unknown task status "${String(next)}".`);
	}
	if (task.status === next) {
		// A same-state patch (e.g. recording a lease or a note) is allowed without a transition edge.
		const patched: Task = { ...task, ...patch, status: next, updatedAt: now };
		const tasksNext = tasks.map((one) => (one.id === id ? patched : one));
		return { tasks: tasksNext, task: patched };
	}
	if (!canTransition(task.status, next)) {
		throw new GraphError("invalid_transition", `Task ${id} cannot move from ${task.status} to ${next}.`);
	}
	if (next === "COMPLETED") {
		const verification = patch.verification ?? task.verification;
		if (task.status !== "AWAITING_VALIDATION") {
			throw new GraphError("unverified", `Task ${id} must await validation before it can complete.`);
		}
		if (verification === null || (verification.outcome !== "PASS" && verification.outcome !== "PASS_WITH_WARNINGS")) {
			throw new GraphError(
				"unverified",
				`Task ${id} cannot complete without a PASS or PASS_WITH_WARNINGS verification.`,
			);
		}
	}
	if (next === "RUNNING" && task.status !== "READY") {
		throw new GraphError("invalid_transition", `Task ${id} must be READY to run.`);
	}
	if (next === "READY" && task.status === "COMPLETED") {
		throw new GraphError(
			"invalid_transition",
			`A completed task ${id} is reopened only by invalidating it from upstream.`,
		);
	}
	const patched: Task = {
		...task,
		...patch,
		status: next,
		updatedAt: now,
		...(next === "READY" ||
		next === "PENDING" ||
		next === "CANCELLED" ||
		next === "SUPERSEDED" ||
		next === "COMPLETED"
			? { lease: null }
			: {}),
	};
	const replaced = tasks.map((one) => (one.id === id ? patched : one));
	const reconciled = reconcileReadiness(replaced, now);
	return { tasks: reconciled.tasks, task: requireTask(reconciled.tasks, id) };
}

/**
 * Claims a READY task for `agent`: RUNNING with a lease, one more attempt. Refused when the task is not READY,
 * already leased to a live agent, or out of attempts.
 */
export function claimTask(
	tasks: readonly Task[],
	id: string,
	agent: string,
	now: number,
	leaseMs = DEFAULT_LEASE_MS,
): { tasks: Task[]; task: Task } {
	const task = requireTask(tasks, id);
	if (task.status !== "READY") {
		throw new GraphError(
			"not_ready",
			`Task ${id} is ${task.status}; only a READY task can be claimed (${task.status === "PENDING" ? "its dependencies are not complete" : "see its status"}).`,
		);
	}
	if (task.attempts >= task.maxAttempts) {
		throw new GraphError(
			"attempts_exhausted",
			`Task ${id} used ${task.attempts} of ${task.maxAttempts} attempts; recover it explicitly with a higher maxAttempts.`,
		);
	}
	const result = transitionTask(tasks, id, "RUNNING", now, {
		assignedAgent: agent,
		lease: { agent, claimedAt: now, expiresAt: now + Math.max(1, leaseMs) },
		lastFailure: null,
	});
	const claimed: Task = { ...result.task, attempts: task.attempts + 1 };
	return { tasks: result.tasks.map((one) => (one.id === id ? claimed : one)), task: claimed };
}

/** Whether a RUNNING task's lease has expired at `now`. */
export function leaseExpired(task: Task, now: number): boolean {
	return task.status === "RUNNING" && task.lease !== null && task.lease.expiresAt <= now;
}

/** The longest chain of dependents under each task (critical-path length, 1 for a leaf). */
export function criticalPathLengths(tasks: readonly Task[]): Map<string, number> {
	const byId = new Map(tasks.map((task) => [task.id, task] as const));
	const memo = new Map<string, number>();
	const visiting = new Set<string>();
	const lengthOf = (id: string): number => {
		const known = memo.get(id);
		if (known !== undefined) return known;
		if (visiting.has(id)) return 1;
		visiting.add(id);
		let best = 0;
		for (const dependent of dependentsOf(tasks, id)) {
			if (byId.has(dependent)) best = Math.max(best, lengthOf(dependent));
		}
		visiting.delete(id);
		const length = 1 + best;
		memo.set(id, length);
		return length;
	};
	for (const task of tasks) lengthOf(task.id);
	return memo;
}

/** What the scheduler sees: number of tasks running, free concurrency slots, and the eligible tasks in order. */
export type Schedule = {
	readonly eligible: readonly Task[];
	readonly running: number;
	readonly slots: number;
	readonly blocked: readonly { readonly id: string; readonly reason: string }[];
};

/**
 * The scheduler: READY tasks whose dependencies are satisfied, not leased, ordered by priority then critical path then
 * id, cut to the free concurrency slots. Read-only: claiming is a separate step.
 */
export function readyTasks(
	tasks: readonly Task[],
	options: {
		readonly maxConcurrent: number;
		readonly now: number;
		/** The priority order the scheduler weighs first (critical, high, normal, low by default). */
		readonly priorityOrder?: readonly Priority[];
		/** Whether the critical-path length breaks equal-priority ties (default true). */
		readonly useCriticalPath?: boolean;
		/** 0 ignores the critical path; any positive value breaks ties by it (default 1). */
		readonly criticalPathWeight?: number;
	},
): Schedule {
	const { maxConcurrent, now } = options;
	const order = options.priorityOrder ?? (["critical", "high", "normal", "low"] as const);
	const weight = new Map<string, number>(order.map((priority, index) => [priority, index]));
	const tieBreakPath = (options.useCriticalPath ?? true) && (options.criticalPathWeight ?? 1) > 0;
	const paths = criticalPathLengths(tasks);
	const running = tasks.filter(
		(task) => task.status === "RUNNING" && (task.lease === null || task.lease.expiresAt > now),
	).length;
	const slots = Math.max(0, maxConcurrent - running);
	const candidates = tasks
		.filter((task) => task.status === "READY" && dependencyState(tasks, task) === "satisfied")
		.sort(
			(a, b) =>
				(weight.get(a.priority) ?? 99) - (weight.get(b.priority) ?? 99) ||
				(tieBreakPath ? (paths.get(b.id) ?? 1) - (paths.get(a.id) ?? 1) : 0) ||
				a.id.localeCompare(b.id),
		);
	const blocked: { id: string; reason: string }[] = [];
	for (const task of tasks) {
		if (task.status === "PENDING") {
			const state = dependencyState(tasks, task);
			if (state === "blocked") blocked.push({ id: task.id, reason: "dependency cancelled or superseded" });
		}
		if (task.status === "READY" && task.attempts >= task.maxAttempts) {
			blocked.push({ id: task.id, reason: "attempts exhausted" });
		}
	}
	const eligible = candidates.slice(0, slots);
	return { eligible, running, slots, blocked };
}

/**
 * Reopens completed downstream results that depended on `upstreamId` after it changed: every transitive dependent in
 * COMPLETED, AWAITING_VALIDATION or FAILED returns to PENDING with `invalidatedBy` naming the upstream task, its
 * verification, result and assignment cleared. Readiness is reconciled afterwards.
 */
export function invalidateDownstream(
	tasks: readonly Task[],
	upstreamId: string,
	now: number,
	reason = "upstream task changed",
): { tasks: Task[]; reopened: string[] } {
	requireTask(tasks, upstreamId);
	const byId = new Map(tasks.map((task) => [task.id, task] as const));
	const affected = new Set<string>();
	const stack = dependententsClosure(tasks, upstreamId);
	for (const id of stack) {
		const task = byId.get(id);
		if (task === undefined) continue;
		if (task.status === "COMPLETED" || task.status === "AWAITING_VALIDATION" || task.status === "FAILED")
			affected.add(id);
	}
	const reopened = [...affected].sort();
	const next = tasks.map((task) => {
		if (!affected.has(task.id)) return task;
		const reopenedTask: Task = {
			...task,
			status: "PENDING",
			assignedAgent: null,
			lease: null,
			verification: null,
			resultReference: null,
			invalidatedBy: `${upstreamId}: ${reason}`,
			updatedAt: now,
		};
		return reopenedTask;
	});
	const reconciled = reconcileReadiness(next, now);
	return { tasks: reconciled.tasks, reopened };
}

/** Every task that transitively depends on `id` (not including `id`). */
export function dependententsClosure(tasks: readonly Task[], id: string): string[] {
	const seen = new Set<string>();
	const stack = dependentsOf(tasks, id);
	while (stack.length > 0) {
		const next = stack.pop()!;
		if (seen.has(next)) continue;
		seen.add(next);
		stack.push(...dependentsOf(tasks, next));
	}
	return [...seen];
}

/**
 * Classifies a failure into the recovery category that fits it (spec §21): by explicit category first, else by the
 * error's words (a permission, a missing dependency, a validation verdict, a budget or a provider error).
 */
export function classifyFailure(text: string | undefined, category?: string | null): FailureCategory {
	if (category !== undefined && category !== null && category !== "") return category as FailureCategory;
	const lower = (text ?? "").toLowerCase();
	if (/permission|forbidden|denied|not allowed|unauthori[sz]ed/.test(lower)) return "permission";
	if (/validation|acceptance|verdict|failed check/.test(lower)) return "validation";
	if (/budget|exhausted|rate limit|quota|too many/.test(lower)) return "resource_exhaustion";
	if (/dependency|missing|not found|enoent/.test(lower)) return "missing_dependency";
	if (/timeout|timed out|network|econn|temporar|503|502/.test(lower)) return "transient";
	if (/invalid task|malformed|schema|bad request/.test(lower)) return "invalid_specification";
	if (/external|upstream service|provider/.test(lower)) return "external_service";
	if (/reason|model error|refus/.test(lower)) return "model_reasoning";
	return "irrecoverable";
}

/**
 * Renews the lease of every RUNNING task assigned to `agentName` (lease renewal while an agent works): each lease
 * expires `leaseMs` from `now`, and the task's `updatedAt` moves with it. Tasks not assigned to the agent are returned
 * unchanged.
 */
export function renewLease(tasks: readonly Task[], agentName: string, now: number, leaseMs: number): Task[] {
	return tasks.map((task) => {
		if (task.status !== "RUNNING" || task.assignedAgent !== agentName) return task;
		const claimedAt = task.lease?.claimedAt ?? now;
		return {
			...task,
			lease: { agent: agentName, claimedAt, expiresAt: now + Math.max(1, leaseMs) },
			updatedAt: now,
		};
	});
}

/** How many active agents of `role` the registry holds (spawned, running or idle). */
export function activeRoleCount(agents: readonly AgentRecord[], role: string): number {
	return agents.filter(
		(agent) =>
			agent.role === role && (agent.status === "spawned" || agent.status === "running" || agent.status === "idle"),
	).length;
}
