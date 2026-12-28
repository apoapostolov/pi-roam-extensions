// The deterministic task-graph control plane, pure: creation and dependency validation, cycles, explicit transitions
// and the completion guard, readiness reconciliation, leases and attempts, scheduling order and concurrency slots,
// downstream invalidation and failure classification.

import assert from "node:assert/strict";
import { it } from "node:test";
import {
	activeRoleCount,
	addTask,
	addTasks,
	canTransition,
	claimTask,
	classifyFailure,
	criticalPathLengths,
	dependencyState,
	GraphError,
	invalidateDownstream,
	leaseExpired,
	nextTaskNumber,
	readyTasks,
	reconcileReadiness,
	renewLease,
	requireTask,
	transitionTask,
	updateTask,
} from "../graph.ts";
import type { Task, TaskInput, Verification } from "../types.ts";

const T0 = 1_000_000;

function pass(at = T0): Verification {
	return { outcome: "PASS", evidence: ["test passed"], validator: "test", notes: "", at, checkedArtifacts: [] };
}

function input(over: Partial<TaskInput> & { title: string }): TaskInput {
	return { objective: `objective of ${over.title}`, ...over };
}

/** Runs a graph error check and answers its code. */
function codeOf(work: () => unknown): string {
	try {
		work();
	} catch (error) {
		assert.ok(error instanceof GraphError, `expected a GraphError, got ${String(error)}`);
		return error.code;
	}
	assert.fail("expected a GraphError");
}

it("assigns ids, starts tasks READY without unmet dependencies and PENDING behind them", () => {
	const a = addTask([], input({ title: "A" }), T0);
	assert.equal(a.task.id, "TASK-001");
	assert.equal(a.task.status, "READY");
	assert.equal(a.task.attempts, 0);
	assert.equal(a.task.maxAttempts, 3);
	const b = addTask(a.tasks, input({ title: "B", dependencies: ["TASK-001"] }), T0 + 1);
	assert.equal(b.task.id, "TASK-002");
	assert.equal(b.task.status, "PENDING");
	assert.equal(nextTaskNumber(b.tasks), 3);
	assert.equal(dependencyState(b.tasks, b.task), "waiting");
	const many = addTasks([], [input({ title: "X" }), input({ title: "Y", dependencies: ["TASK-001"] })], T0);
	assert.deepEqual(
		many.added.map((task) => task.status),
		["READY", "PENDING"],
	);
});

it("refuses unknown dependencies, self-dependencies and cycles", () => {
	assert.equal(
		codeOf(() => addTask([], input({ title: "A", dependencies: ["TASK-009"] }), T0)),
		"unknown_dependency",
	);
	const a = addTask([], input({ title: "A" }), T0);
	const b = addTask(a.tasks, input({ title: "B", dependencies: ["TASK-001"] }), T0);
	// Making A depend on B after B depends on A is a cycle too (would need B's chain to reach A).
	const edited = addTask(b.tasks, input({ title: "C" }), T0);
	// Add a cycle only possible through editing: B already depends on A; nothing depends on B yet.
	assert.equal(
		codeOf(() => updateTask(edited.tasks, "TASK-001", { dependencies: ["TASK-002"] }, T0)),
		"cycle",
	);
	assert.equal(
		codeOf(() => updateTask(edited.tasks, "TASK-001", { dependencies: ["TASK-001"] }, T0)),
		"cycle",
	);
});

it("enforces explicit transitions and the completion guard", () => {
	const g = addTask([], input({ title: "A" }), T0);
	assert.equal(canTransition("PENDING", "RUNNING"), false);
	assert.equal(
		codeOf(() => transitionTask(g.tasks, "TASK-001", "COMPLETED", T0)),
		"invalid_transition",
	);
	assert.equal(
		codeOf(() => transitionTask(g.tasks, "TASK-001", "AWAITING_VALIDATION", T0)),
		"invalid_transition",
	);
	const running = transitionTask(g.tasks, "TASK-001", "RUNNING", T0 + 1).tasks;
	const awaiting = transitionTask(running, "TASK-001", "AWAITING_VALIDATION", T0 + 2).tasks;
	assert.equal(
		codeOf(() => transitionTask(awaiting, "TASK-001", "COMPLETED", T0 + 3)),
		"unverified",
	);
	assert.equal(
		codeOf(() =>
			transitionTask(awaiting, "TASK-001", "COMPLETED", T0 + 3, {
				verification: { outcome: "FAIL", evidence: [], validator: "test", notes: "", at: T0, checkedArtifacts: [] },
			}),
		),
		"unverified",
	);
});

it("completes only with a PASS or PASS_WITH_WARNINGS verification recorded while AWAITING_VALIDATION", () => {
	const g = addTask([], input({ title: "A" }), T0);
	const running = transitionTask(g.tasks, "TASK-001", "RUNNING", T0 + 1).tasks;
	const awaiting = transitionTask(running, "TASK-001", "AWAITING_VALIDATION", T0 + 2).tasks;
	const completed = transitionTask(awaiting, "TASK-001", "COMPLETED", T0 + 3, { verification: pass(T0 + 3) });
	assert.equal(completed.task.status, "COMPLETED");
	assert.equal(completed.task.verification?.outcome, "PASS");
	// COMPLETED cannot reopen to READY directly: only invalidation from upstream does that.
	assert.equal(
		codeOf(() => transitionTask(completed.tasks, "TASK-001", "READY", T0 + 4)),
		"invalid_transition",
	);
	assert.equal(canTransition("COMPLETED", "SUPERSEDED"), true);
});

it("claims a READY task with a lease and one more attempt, bounded by max_attempts", () => {
	const g = addTask([], input({ title: "A", maxAttempts: 2 }), T0);
	const claimed = claimTask(g.tasks, "TASK-001", "agent-a", T0 + 1, 5_000);
	assert.equal(claimed.task.status, "RUNNING");
	assert.equal(claimed.task.attempts, 1);
	assert.deepEqual(claimed.task.lease, { agent: "agent-a", claimedAt: T0 + 1, expiresAt: T0 + 5001 });
	assert.equal(leaseExpired(claimed.task, T0 + 5000), false);
	assert.equal(leaseExpired(claimed.task, T0 + 5001), true);
	assert.equal(
		codeOf(() => claimTask(claimed.tasks, "TASK-001", "agent-b", T0 + 2)),
		"not_ready",
	);
	// Released back to READY, it can be claimed again; after maxAttempts it cannot.
	const released = transitionTask(claimed.tasks, "TASK-001", "READY", T0 + 2, { lastFailure: "stopped" }).tasks;
	const second = claimTask(released, "TASK-001", "agent-b", T0 + 3);
	assert.equal(second.task.attempts, 2);
	const releasedAgain = transitionTask(second.tasks, "TASK-001", "READY", T0 + 4).tasks;
	assert.equal(
		codeOf(() => claimTask(releasedAgain, "TASK-001", "agent-c", T0 + 5)),
		"attempts_exhausted",
	);
});

it("reconciles readiness dynamically as dependencies complete and reopen", () => {
	let g = addTasks([], [input({ title: "A" }), input({ title: "B", dependencies: ["TASK-001"] })], T0).tasks;
	assert.equal(requireTask(g, "TASK-002").status, "PENDING");
	g = transitionTask(g, "TASK-001", "RUNNING", T0 + 1).tasks;
	g = transitionTask(g, "TASK-001", "AWAITING_VALIDATION", T0 + 2).tasks;
	g = transitionTask(g, "TASK-001", "COMPLETED", T0 + 3, { verification: pass() }).tasks;
	assert.equal(requireTask(g, "TASK-002").status, "READY");
	// Adding a dependency that is not complete puts a READY task back to PENDING.
	const c = addTasks(g, [input({ title: "C" })], T0 + 4);
	const edited = updateTask(c.tasks, "TASK-003", { dependencies: ["TASK-002"] }, T0 + 5);
	assert.equal(edited.task.status, "PENDING");
	// A cancelled dependency blocks; a waiting dependency just waits.
	const cancelled = transitionTask(edited.tasks, "TASK-002", "CANCELLED", T0 + 6).tasks;
	assert.equal(dependencyState(cancelled, requireTask(cancelled, "TASK-003")), "blocked");
	const reconciled = reconcileReadiness(cancelled, T0 + 7);
	assert.equal(reconciled.changed.length, 0, "a blocked PENDING task is not made READY");
});

it("invalidates completed downstream results when an upstream task changes, transitively", () => {
	let g = addTasks(
		[],
		[
			input({ title: "A" }),
			input({ title: "B", dependencies: ["TASK-001"] }),
			input({ title: "C", dependencies: ["TASK-002"] }),
			input({ title: "D" }),
		],
		T0,
	).tasks;
	const complete = (tasks: Task[], id: string, at: number): Task[] => {
		let next = transitionTask(tasks, id, "RUNNING", at).tasks;
		next = transitionTask(next, id, "AWAITING_VALIDATION", at + 1).tasks;
		return transitionTask(next, id, "COMPLETED", at + 2, {
			verification: pass(at + 2),
			resultReference: `results/${id}/result.md`,
		}).tasks;
	};
	g = complete(g, "TASK-001", T0 + 10);
	g = complete(g, "TASK-002", T0 + 20);
	g = complete(g, "TASK-003", T0 + 30);
	g = complete(g, "TASK-004", T0 + 40);
	const invalidated = invalidateDownstream(g, "TASK-001", T0 + 50, "objective changed");
	assert.deepEqual(invalidated.reopened, ["TASK-002", "TASK-003"]);
	for (const id of ["TASK-002", "TASK-003"]) {
		const task = requireTask(invalidated.tasks, id);
		assert.equal(task.verification, null);
		assert.equal(task.resultReference, null);
		assert.match(task.invalidatedBy ?? "", /TASK-001: objective changed/);
	}
	// TASK-002 depends only on the completed TASK-001, so it is ready to run again; TASK-003 waits for TASK-002's new result.
	assert.equal(requireTask(invalidated.tasks, "TASK-002").status, "READY");
	assert.equal(requireTask(invalidated.tasks, "TASK-003").status, "PENDING");
	assert.equal(requireTask(invalidated.tasks, "TASK-004").status, "COMPLETED", "an independent task is untouched");
	assert.equal(requireTask(invalidated.tasks, "TASK-001").status, "COMPLETED");
});

it("schedules READY tasks by priority, then critical path, then id, cut to free concurrency slots", () => {
	const g = addTasks(
		[],
		[
			input({ title: "Chain start" }), // TASK-001, critical path 3
			input({ title: "Chain middle", dependencies: ["TASK-001"] }),
			input({ title: "Chain end", dependencies: ["TASK-002"] }),
			input({ title: "Urgent", priority: "critical" }), // TASK-004
			input({ title: "Normal", priority: "normal" }), // TASK-005
			input({ title: "Low", priority: "low" }), // TASK-006
		],
		T0,
	).tasks;
	const paths = criticalPathLengths(g);
	assert.equal(paths.get("TASK-001"), 3);
	assert.equal(paths.get("TASK-004"), 1);
	const schedule = readyTasks(g, { maxConcurrent: 10, now: T0 });
	assert.deepEqual(
		schedule.eligible.map((task) => task.id),
		["TASK-004", "TASK-001", "TASK-005", "TASK-006"],
	);
	assert.equal(schedule.running, 0);
	assert.equal(schedule.slots, 10);
	// With limited slots the most important go first; a running task takes a slot.
	const claimed = claimTask(g, "TASK-004", "agent-x", T0 + 1, 60_000).tasks;
	const limited = readyTasks(claimed, { maxConcurrent: 2, now: T0 + 2 });
	assert.equal(limited.running, 1);
	assert.equal(limited.slots, 1);
	assert.deepEqual(
		limited.eligible.map((task) => task.id),
		["TASK-001"],
	);
});

it("reports a cancelled dependency as blocked and a task out of attempts as blocked", () => {
	let g = addTasks([], [input({ title: "A" }), input({ title: "B", dependencies: ["TASK-001"] })], T0).tasks;
	g = transitionTask(g, "TASK-001", "CANCELLED", T0 + 1).tasks;
	const schedule = readyTasks(g, { maxConcurrent: 5, now: T0 + 2 });
	assert.deepEqual(schedule.blocked, [{ id: "TASK-002", reason: "dependency cancelled or superseded" }]);
	assert.equal(schedule.eligible.length, 0);
	const exhausted = addTask([], input({ title: "X", maxAttempts: 1 }), T0);
	const claimed = claimTask(exhausted.tasks, "TASK-001", "a", T0 + 1).tasks;
	const released = transitionTask(claimed, "TASK-001", "READY", T0 + 2).tasks;
	assert.deepEqual(readyTasks(released, { maxConcurrent: 5, now: T0 + 3 }).blocked, [
		{ id: "TASK-001", reason: "attempts exhausted" },
	]);
});

it("validates content edits: artifacts stay inside the working folder, empty titles refused", () => {
	const g = addTask([], input({ title: "A", requiredArtifacts: ["./out/result.md"] }), T0);
	assert.deepEqual(g.task.requiredArtifacts, ["out/result.md"]);
	assert.equal(
		codeOf(() => updateTask(g.tasks, "TASK-001", { requiredArtifacts: ["../escape.txt"] }, T0)),
		"invalid_artifact",
	);
	assert.equal(
		codeOf(() => updateTask(g.tasks, "TASK-001", { requiredArtifacts: ["/etc/passwd"] }, T0)),
		"invalid_artifact",
	);
	assert.equal(
		codeOf(() => updateTask(g.tasks, "TASK-001", { title: "   " }, T0)),
		"invalid_task",
	);
	assert.equal(
		codeOf(() => updateTask(g.tasks, "TASK-001", { priority: "urgent" as never }, T0)),
		"invalid_priority",
	);
	const edited = updateTask(g.tasks, "TASK-001", { title: "Renamed", priority: "high" }, T0 + 1);
	assert.equal(edited.task.title, "Renamed");
	assert.equal(edited.task.priority, "high");
	assert.equal(
		codeOf(() => requireTask(edited.tasks, "TASK-404")),
		"unknown_task",
	);
});

it("classifies failures into recovery categories", () => {
	assert.equal(classifyFailure("permission denied: /etc"), "permission");
	assert.equal(classifyFailure("validation failed: acceptance criterion missing"), "validation");
	assert.equal(classifyFailure("rate limit exceeded"), "resource_exhaustion");
	assert.equal(classifyFailure("dependency missing: TASK-009"), "missing_dependency");
	assert.equal(classifyFailure("request timed out"), "transient");
	assert.equal(classifyFailure("model error: refused"), "model_reasoning");
	assert.equal(classifyFailure("something odd"), "irrecoverable");
	assert.equal(classifyFailure("anything", "external_service"), "external_service");
});

it("honours a custom priority order, critical-path toggle and weight in the scheduler", () => {
	const g = addTasks(
		[],
		[
			{ title: "Chain start", objective: "a" }, // TASK-001, critical path 2
			{ title: "Chain end", objective: "b", dependencies: ["TASK-001"] },
			{ title: "High", objective: "c", priority: "high" },
			{ title: "Low", objective: "d", priority: "low" },
		],
		T0,
	).tasks;
	// Default order: high, then chain start (longer critical path), then low.
	assert.deepEqual(
		readyTasks(g, { maxConcurrent: 10, now: T0 }).eligible.map((task) => task.id),
		["TASK-003", "TASK-001", "TASK-004"],
	);
	// Low first: the custom priority order wins over the critical path.
	assert.deepEqual(
		readyTasks(g, { maxConcurrent: 10, now: T0, priorityOrder: ["low", "normal", "high", "critical"] }).eligible.map(
			(task) => task.id,
		),
		["TASK-004", "TASK-001", "TASK-003"],
	);
	// Same priority: with the critical path off (or weight 0), ids break ties.
	const same = addTasks(
		[],
		[
			{ title: "A", objective: "a" },
			{ title: "B", objective: "b" },
		],
		T0,
	).tasks;
	assert.deepEqual(
		readyTasks(same, { maxConcurrent: 10, now: T0, useCriticalPath: false }).eligible.map((task) => task.id),
		["TASK-001", "TASK-002"],
	);
	assert.deepEqual(
		readyTasks(same, { maxConcurrent: 10, now: T0, criticalPathWeight: 0 }).eligible.map((task) => task.id),
		["TASK-001", "TASK-002"],
	);
});

it("renews a running task's lease for its agent and counts active agents by role", () => {
	const claimed = claimTask(addTask([], input({ title: "A" }), T0).tasks, "TASK-001", "worker-a", T0, 1_000);
	const renewed = renewLease(claimed.tasks, "worker-a", T0 + 500, 10_000);
	assert.deepEqual(renewed[0]!.lease, { agent: "worker-a", claimedAt: T0, expiresAt: T0 + 10_500 });
	assert.equal(renewed[0]!.updatedAt, T0 + 500);
	assert.deepEqual(
		renewLease(claimed.tasks, "other-agent", T0 + 500, 10_000),
		claimed.tasks,
		"other agents untouched",
	);
	const agents = [
		{ name: "a", status: "running" as const, role: "backend" },
		{ name: "b", status: "idle" as const, role: "backend" },
		{ name: "c", status: "archived" as const, role: "backend" },
		{ name: "d", status: "running" as const, role: "reviewer" },
	];
	assert.equal(activeRoleCount(agents as never, "backend"), 2);
	assert.equal(activeRoleCount(agents as never, "reviewer"), 1);
	assert.equal(activeRoleCount(agents as never, "missing"), 0);
});
