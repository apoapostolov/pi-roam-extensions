// The filesystem control plane on a real temporary folder: the `.conductor/` layout init writes, task markdown
// round-trips, atomic writes, the lock directory and stale-lock breaking, the append-only journal, checkpoint
// numbering with corrupt files skipped, knowledge and result documents, and crash recovery reconciling every case.

import assert from "node:assert/strict";
import { access, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { DEFAULT_CONFIG } from "../budget.ts";
import { ConfigVersionError, DEFAULT_POLICY } from "../config.ts";
import { addTasks, claimTask } from "../graph.ts";
import { PATHS, resultPath, taskPath } from "../layout.ts";
import { LockBusyError, NotInitializedError, Store } from "../store.ts";
import type { AgentRecord, AgentResult, PolicyShape, Task } from "../types.ts";

const NOW = 2_000_000;

let dir: string;
let store: Store;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "conductor-store-"));
	store = new Store(dir);
});

afterEach(async () => {
	await rm(dir, { recursive: true, force: true });
});

const exists = async (relative: string): Promise<boolean> => {
	try {
		await access(join(dir, relative));
		return true;
	} catch {
		return false;
	}
};

async function initialized(): Promise<void> {
	await store.init({ objective: "Test objective", acceptanceCriteria: ["works"], constraints: ["be safe"] }, NOW);
}

it("init writes the whole layout, the first checkpoint, the config and the journal; reads back a snapshot", async () => {
	await assert.rejects(store.load(), NotInitializedError);
	assert.equal(await store.initialized(), false);
	await initialized();
	assert.equal(await store.initialized(), true);
	for (const path of [
		PATHS.config,
		PATHS.state,
		PATHS.objective,
		PATHS.constraints,
		PATHS.decisions,
		PATHS.knowledge,
		PATHS.stateDoc,
		PATHS.tasksDoc,
		PATHS.plan,
		PATHS.skill,
		PATHS.agents,
		PATHS.events,
		PATHS.metrics,
		PATHS.usage,
	]) {
		assert.equal(await exists(path), true, `${path} exists`);
	}
	assert.match(await readFile(join(dir, PATHS.objective), "utf8"), /# Objective\n\nTest objective/);
	assert.match(await readFile(join(dir, PATHS.constraints), "utf8"), /- be safe/);
	assert.match(await readFile(join(dir, PATHS.skill), "utf8"), /# Conductor skill/);
	const snap = await store.load();
	assert.equal(snap.state.phase, "executing");
	assert.equal(snap.state.objective, "Test objective");
	assert.deepEqual(snap.config, DEFAULT_CONFIG);
	assert.equal(snap.checkpoint?.checkpointId, "checkpoint-0001");
	assert.equal(snap.warnings.length, 0);
	const journal = (await readFile(join(dir, PATHS.events), "utf8")).trim().split("\n");
	assert.equal(journal.length, 1);
	assert.equal((JSON.parse(journal[0]!) as { type: string }).type, "conductor.initialized");
	// No temp files are left behind by the atomic writes.
	const root = await readdir(join(dir, PATHS.root), { recursive: true });
	assert.deepEqual(
		root.filter((name) => name.includes(".tmp-")),
		[],
	);
});

it("saves tasks atomically and reads them back; a malformed task file is skipped with a warning", async () => {
	await initialized();
	const { tasks, added } = addTasks(
		[],
		[
			{ title: "One", objective: "first" },
			{ title: "Two", objective: "second" },
		],
		NOW,
	);
	await store.saveTasks(added);
	const read = await store.readTasks();
	assert.deepEqual(read.tasks, tasks);
	assert.equal(read.warnings.length, 0);
	await writeFile(join(dir, PATHS.tasks, "TASK-999.md"), "---\nbroken: true\n---\n", "utf8");
	const withBroken = await store.readTasks();
	assert.equal(withBroken.tasks.length, 2);
	assert.match(withBroken.warnings[0] ?? "", /TASK-999\.md skipped/);
	// A file that is not TASK-<number>.md is never read as a task, whatever it holds.
	await writeFile(join(dir, PATHS.tasks, "evil.md"), "anything", "utf8");
	const withEvil = await store.readTasks();
	assert.equal(withEvil.tasks.length, 2);
	assert.match(withEvil.warnings.join(" "), /evil\.md skipped: not a TASK-<number>\.md file/);
	await rm(join(dir, PATHS.tasks, "evil.md"));
	await rm(join(dir, PATHS.tasks, "TASK-999.md"));
	// Overwriting an existing task replaces it whole (write + rename).
	const edited: Task = { ...tasks[0]!, title: "One (renamed)" };
	await store.saveTask(edited);
	assert.equal((await store.readTasks()).tasks[0]!.title, "One (renamed)");
	assert.equal(await exists(taskPath("TASK-001")), true);
});

it("the lock serialises holders, waits, breaks a stale lock and always releases", async () => {
	const release = await store.acquireLock("first", NOW, { ttlMs: 60_000, waitMs: 50 });
	await assert.rejects(store.acquireLock("second", NOW + 1, { ttlMs: 60_000, waitMs: 40 }), LockBusyError);
	// A lock whose owner's deadline passed is stale: the next holder takes it.
	const staleRelease = await store.acquireLock("after-stale", NOW + 60_001, { ttlMs: 60_000, waitMs: 50 });
	await staleRelease();
	await release();
	await release(); // idempotent
	// withLock releases on a throw too.
	await assert.rejects(
		store.withLock("throws", NOW + 70_000, async () => {
			throw new Error("boom");
		}),
		/boom/,
	);
	const again = await store.acquireLock("after", NOW + 70_001, { waitMs: 50 });
	await again();
});

it("appends journal events with increasing sequence numbers and skips a malformed journal line", async () => {
	await initialized();
	const first = await store.appendEvent({ type: "task.created", taskId: "TASK-001" }, NOW + 1);
	assert.equal(first.event.seq, 2);
	const second = await store.appendEvent(
		{ type: "task.updated", taskId: "TASK-001", data: { note: "x" } },
		NOW + 2,
		first.metrics,
	);
	assert.equal(second.event.seq, 3);
	const read = await store.readEvents();
	assert.deepEqual(
		read.events.map((event) => event.seq),
		[1, 2, 3],
	);
	assert.equal(read.events[2]!.data?.note, "x");
	// Simulate a crash mid-append: a partial last line.
	await writeFile(join(dir, PATHS.events), `${await readFile(join(dir, PATHS.events), "utf8")}{"seq":4,"ty`, "utf8");
	const afterCrash = await store.readEvents();
	assert.equal(afterCrash.events.length, 3);
	assert.match(afterCrash.warnings[0] ?? "", /journal line 4 skipped/);
});

it("numbers checkpoints and skips a corrupt newest one when finding the latest valid", async () => {
	await initialized();
	const snap = await store.load();
	const second = await store.writeCheckpoint(
		{
			note: "second",
			state: snap.state,
			config: snap.config,
			tasks: snap.tasks,
			agents: snap.agents,
			metrics: snap.metrics,
		},
		NOW + 1,
	);
	assert.equal(second.checkpointId, "checkpoint-0002");
	const third = await store.writeCheckpoint(
		{
			note: "third",
			state: snap.state,
			config: snap.config,
			tasks: snap.tasks,
			agents: snap.agents,
			metrics: snap.metrics,
		},
		NOW + 2,
	);
	assert.equal(third.checkpointId, "checkpoint-0003");
	// Corrupt the newest checkpoint; the previous one is still valid and reported with a warning.
	await writeFile(join(dir, PATHS.checkpoints, "checkpoint-0003.json"), "{not json", "utf8");
	const found = await store.latestValidCheckpoint();
	assert.equal(found.checkpoint?.checkpointId, "checkpoint-0002");
	assert.match(found.warnings.join(" "), /checkpoint-0003 is unreadable/);
	// An explicit id is honoured and a malformed one refused.
	const explicit = await store.writeCheckpoint(
		{
			checkpointId: "checkpoint-0006",
			note: "explicit",
			state: snap.state,
			config: snap.config,
			tasks: snap.tasks,
			agents: snap.agents,
			metrics: snap.metrics,
		},
		NOW + 3,
	);
	assert.equal(explicit.checkpointId, "checkpoint-0006");
	await assert.rejects(
		store.writeCheckpoint(
			{
				checkpointId: "latest",
				note: "",
				state: snap.state,
				config: snap.config,
				tasks: snap.tasks,
				agents: snap.agents,
				metrics: snap.metrics,
			},
			NOW + 4,
		),
		/must look like checkpoint-0001/,
	);
});

it("adds knowledge entries with provenance and writes result documents for a task", async () => {
	await initialized();
	const entry = await store.addKnowledge(
		{
			kind: "decision",
			status: "verified",
			title: "Use the store",
			content: "Files are authoritative.",
			provenance: "store.test.ts",
		},
		NOW + 1,
	);
	assert.equal(entry.id, "KN-001");
	const second = await store.addKnowledge(
		{ kind: "assumption", status: "assumption", title: "Maybe slow", content: "Perhaps.", provenance: "" },
		NOW + 2,
	);
	assert.equal(second.id, "KN-002");
	const entries = await store.readKnowledge();
	assert.equal(entries.length, 2);
	assert.equal(entries[0]!.status, "verified");
	assert.match(await readFile(join(dir, PATHS.decisions), "utf8"), /KN-001/);
	const { tasks } = addTasks([], [{ title: "T", objective: "do" }], NOW);
	const result: AgentResult = {
		task_id: "TASK-001",
		status: "completed",
		summary: "ok",
		artifacts: [],
		validation_evidence: [],
		unresolved_issues: [],
		recommended_followups: [],
	};
	const reference = await store.writeResult(tasks[0]!, result, "agent-1");
	assert.equal(reference, resultPath("TASK-001"));
	assert.equal(await exists(reference), true);
	assert.match(await readFile(join(dir, reference), "utf8"), /# Result of TASK-001: T/);
});

it("recovers every crash case: live lease kept, dead lease and never-started reopened, finished agent moved to validation", async () => {
	await initialized();
	const { tasks } = addTasks(
		[],
		[
			{ title: "Live", objective: "still running", maxAttempts: 3 },
			{ title: "Dead", objective: "agent died", maxAttempts: 3 },
			{ title: "Never", objective: "never started", maxAttempts: 3 },
			{ title: "Finished", objective: "result recorded by agent", maxAttempts: 3 },
			{ title: "Orphan", objective: "not running", maxAttempts: 3 },
		],
		NOW,
	);
	const live = claimTask(tasks, "TASK-001", "live-agent", NOW, 100_000); // lease ends NOW+100_000, still live at NOW+1_000
	const dead = claimTask(live.tasks, "TASK-002", "dead-agent", NOW, 1); // lease over by NOW+1_000
	const never: Task = {
		...dead.tasks.find((task) => task.id === "TASK-003")!,
		status: "RUNNING",
		attempts: 0,
		assignedAgent: "ghost",
	};
	const finished = claimTask(
		[...dead.tasks.filter((task) => task.id !== "TASK-003"), never],
		"TASK-004",
		"done-agent",
		NOW,
		1,
	);
	let all = finished.tasks;
	all = all.map((task) =>
		task.id === "TASK-004"
			? { ...task, status: "RUNNING" as const, lease: { agent: "done-agent", claimedAt: NOW, expiresAt: NOW } }
			: task,
	);
	await store.saveTasks(all);
	const result: AgentResult = {
		task_id: "TASK-004",
		status: "completed",
		summary: "finished before the crash",
		artifacts: [],
		validation_evidence: ["checked"],
		unresolved_issues: [],
		recommended_followups: [],
	};
	const agent = (name: string, taskId: string, status: AgentRecord["status"], withResult = false): AgentRecord => ({
		name,
		taskId,
		role: "worker",
		conversation: `c-${name}`,
		model: null,
		tools: "all",
		status,
		persistenceMode: "ephemeral",
		startedAt: NOW,
		updatedAt: NOW,
		lastAnswer: null,
		result: withResult ? result : null,
		error: null,
	});
	await store.writeAgents([
		agent("live-agent", "TASK-001", "running"),
		agent("dead-agent", "TASK-002", "running"),
		agent("done-agent", "TASK-004", "running", true),
		agent("orphan-agent", "TASK-005", "running"),
	]);
	// A compaction started and never settled before the crash.
	const metrics = await store.readMetrics();
	await store.writeMetrics({
		...metrics,
		pendingCompaction: {
			checkpointId: "checkpoint-0001",
			startedAt: NOW,
			tokensBefore: 100_000,
			reason: "manual",
			headBefore: null,
			by: "tool",
		},
	});

	const report = await store.recover(NOW + 1_000);
	const kinds = report.findings.map((finding) => `${finding.kind}:${finding.taskId ?? finding.agent ?? ""}`);
	assert.ok(kinds.includes("live-lease:TASK-001"), JSON.stringify(report.findings));
	assert.ok(kinds.includes("lease-expired:TASK-002"), JSON.stringify(report.findings));
	assert.ok(kinds.includes("never-started:TASK-003"), JSON.stringify(report.findings));
	assert.ok(kinds.includes("completed-not-recorded:TASK-004"), JSON.stringify(report.findings));
	assert.ok(kinds.includes("agent-orphan:TASK-005"), JSON.stringify(report.findings));
	assert.ok(kinds.includes("agent-completed:TASK-004"), JSON.stringify(report.findings));
	assert.ok(report.findings.some((finding) => finding.kind === "interrupted-compaction"));
	assert.equal(report.checkpoint, "checkpoint-0001");
	assert.match(report.checkpointAfter, /^checkpoint-\d{4}$/);

	const after = await store.load();
	const byId = new Map(after.tasks.map((task) => [task.id, task]));
	assert.equal(byId.get("TASK-001")!.status, "RUNNING", "a live lease is never re-run");
	assert.equal(byId.get("TASK-001")!.assignedAgent, "live-agent");
	assert.equal(byId.get("TASK-002")!.status, "READY");
	assert.equal(byId.get("TASK-002")!.attempts, 1, "the attempt is kept for an explicit retry");
	assert.match(byId.get("TASK-002")!.lastFailure ?? "", /interrupted/);
	assert.equal(byId.get("TASK-003")!.status, "READY");
	assert.equal(byId.get("TASK-003")!.attempts, 0);
	assert.equal(byId.get("TASK-004")!.status, "AWAITING_VALIDATION");
	assert.equal(byId.get("TASK-004")!.resultReference, resultPath("TASK-004"));
	assert.equal(await exists(resultPath("TASK-004")), true);
	assert.equal(after.agents.find((one) => one.name === "orphan-agent")!.status, "unknown");
	assert.equal(after.agents.find((one) => one.name === "done-agent")!.status, "completed");
	assert.equal(after.metrics.pendingCompaction, null);
	assert.equal(after.metrics.counters.compactions_failed, 1);
	assert.equal(after.metrics.counters.recovery_count, 1);
	const journal = await store.readEvents();
	assert.ok(journal.events.some((event) => event.type === "recovery.completed"));
	assert.ok(journal.events.some((event) => event.type === "compaction.interrupted"));
});

/** A real version 1 config.json as the previous plugin version wrote it. */
function legacyConfig(): Record<string, unknown> {
	return {
		version: 1,
		budgets: {
			maxTotalTokens: 75_000,
			maxTaskTokens: null,
			maxAgentTokens: null,
			maxConcurrentAgents: 4,
			maxAttempts: 2,
			maxExecutionMs: null,
			maxDelegationDepth: 1,
		},
		context: {
			targetCeilingTokens: 200_000,
			reservedOutputTokens: 16_000,
			reinjectionTokens: 4_000,
			safetyMarginTokens: 8_000,
			softRatio: 0.7,
			hardRatio: 0.9,
		},
		modelRouting: { light: null, general: null, reasoning: null, verification: null },
		leaseMs: 600_000,
		autoContinue: true,
		maxAgentsListed: 6,
		maxTasksInPrompt: 10,
	};
}

it("reads a real version 1 config file as version 2 without rewriting it, and upgrades only on write", async () => {
	await initialized();
	await writeFile(join(dir, PATHS.config), `${JSON.stringify(legacyConfig(), null, "\t")}\n`, "utf8");
	// Loading reads the old file through the migration: old paths appear at their new places.
	const snap = await store.load();
	assert.equal(snap.config.version, 2);
	assert.equal(snap.config.scheduling.maxConcurrentAgents, 4);
	assert.equal(snap.config.scheduling.leaseMinutes, 10);
	assert.equal(snap.config.budgets.maxTotalTokens, 75_000);
	assert.equal(snap.config.context.targetCeilingTokens, 200_000);
	assert.equal(snap.config.context.prompt.maxAgents, 6);
	assert.equal(snap.config.context.prompt.maxOpenTasks, 10);
	assert.equal(snap.config.preset, "custom");
	// Reading never rewrites the file: it is still the version 1 text.
	assert.equal(JSON.parse(await readFile(join(dir, PATHS.config), "utf8")).version, 1);
	// A write materialises version 2.
	await store.writeConfig(snap.config);
	const upgraded = JSON.parse(await readFile(join(dir, PATHS.config), "utf8")) as { version: number; preset: string };
	assert.equal(upgraded.version, 2);
	assert.equal(upgraded.preset, "custom");
});

it("refuses a config written by a newer version, read-only, leaving the file untouched", async () => {
	await initialized();
	const future = { ...DEFAULT_CONFIG, version: 7, preset: "thorough" };
	const text = `${JSON.stringify(future, null, "\t")}\n`;
	await writeFile(join(dir, PATHS.config), text, "utf8");
	await assert.rejects(store.load(), (error: unknown) => {
		assert.ok(error instanceof ConfigVersionError);
		assert.equal(error.version, 7);
		return true;
	});
	await assert.rejects(store.readConfig(), ConfigVersionError);
	assert.equal(await readFile(join(dir, PATHS.config), "utf8"), text, "a newer config is never rewritten");
});

it("rejects writing a configuration that violates its bounds", async () => {
	await initialized();
	await assert.rejects(
		store.writeConfig({ ...DEFAULT_CONFIG, budgets: { ...DEFAULT_CONFIG.budgets, maxAttempts: 0 } }),
		/maxAttempts/,
	);
});

it("patches the configuration under the lock: deep merge, requested saved, effective clamped, journaled with actor", async () => {
	await initialized();
	const policy: PolicyShape = {
		...DEFAULT_POLICY,
		caps: {
			...DEFAULT_POLICY.caps,
			maxConcurrentAgents: 2,
			verificationCap: "critical",
			allowValidationCommands: false,
			allowedProfiles: ["balanced", "economy"],
		},
	};
	const result = await store.patchConfig(
		{
			scheduling: { maxConcurrentAgents: 5 },
			validation: {
				independentVerifier: "high",
				commands: [{ name: "tests", command: "npm test", required: true, timeoutMs: 60_000 }],
			},
		},
		"person:ann",
		NOW + 500,
		{ policy, note: "tune", resume: true },
	);
	// The project stores what was asked; the effective view clamps it against the place policy.
	assert.equal(result.requested.scheduling.maxConcurrentAgents, 5);
	assert.equal(result.effective.scheduling.maxConcurrentAgents, 2);
	assert.equal(result.requested.validation.independentVerifier, "high");
	assert.equal(result.effective.validation.independentVerifier, "critical");
	assert.equal(result.requested.validation.commands.length, 1);
	assert.equal(result.effective.validation.commands.length, 0);
	const clampedPaths = result.clamped.map((entry) => entry.path).sort();
	assert.deepEqual(clampedPaths, [
		"scheduling.maxConcurrentAgents",
		"validation.commands",
		"validation.independentVerifier",
	]);
	const saved = JSON.parse(await readFile(join(dir, PATHS.config), "utf8")) as {
		scheduling: { maxConcurrentAgents: number };
		validation: { independentVerifier: string; commands: unknown[] };
		planning: { maxTasksPerAdd: number };
	};
	assert.equal(saved.scheduling.maxConcurrentAgents, 5, "the requested value is what config.json holds");
	assert.equal(saved.validation.independentVerifier, "high");
	assert.equal(saved.validation.commands.length, 1);
	assert.equal(saved.planning.maxTasksPerAdd, 50, "untouched values stay");
	// Journal event: actor, changed paths, requested/effective records and clamps.
	const read = await store.readEvents();
	const event = read.events.at(-1);
	assert.equal(event?.type, "config.updated");
	const data = event?.data as {
		actor: string;
		paths: string[];
		requested: Record<string, unknown>;
		effective: Record<string, unknown>;
		clamped: { path: string }[];
		note: string;
	};
	assert.equal(data.actor, "person:ann");
	assert.equal(data.note, "tune");
	assert.ok(data.paths.includes("scheduling.maxConcurrentAgents"));
	assert.ok(data.paths.includes("validation.independentVerifier"));
	assert.equal(data.requested["scheduling.maxConcurrentAgents"], 5);
	assert.equal(data.effective["scheduling.maxConcurrentAgents"], 2);
	assert.equal(data.effective["validation.independentVerifier"], "critical");
	assert.ok(data.clamped.some((entry) => entry.path === "scheduling.maxConcurrentAgents"));
	// Checkpoint when recovery.checkpointOn.settingsChange is on (the default).
	assert.match(result.checkpoint ?? "", /^checkpoint-\d{4}$/);
	assert.equal(result.seq, event?.seq);
	const checkpoint = await store.latestValidCheckpoint();
	assert.equal(checkpoint.checkpoint?.checkpointId, result.checkpoint);
});

it("applies a profile bundle in patchConfig and detects custom when a patch diverges", async () => {
	await initialized();
	const thorough = await store.patchConfig({}, "agent", NOW + 10, { profile: "thorough" });
	assert.equal(thorough.requested.preset, "thorough");
	assert.equal(thorough.requested.scheduling.maxConcurrentAgents, 5);
	assert.equal(thorough.effective.scheduling.maxConcurrentAgents, 5);
	assert.equal(thorough.checkpoint !== null, true);
	const custom = await store.patchConfig({ budgets: { maxTotalTokens: 1234 } }, "agent", NOW + 20);
	assert.equal(custom.requested.preset, "custom");
	assert.equal(custom.requested.budgets.maxTotalTokens, 1234);
	assert.equal(custom.requested.scheduling.maxConcurrentAgents, 5, "the earlier bundle is kept");
	const back = await store.patchConfig({}, "agent", NOW + 30, { profile: "balanced" });
	assert.equal(back.requested.scheduling.maxConcurrentAgents, 3, "the Balanced bundle's values are applied");
	assert.equal(back.requested.budgets.maxTotalTokens, 1234, "fields outside the bundle stay");
	assert.equal(back.requested.preset, "custom", "an override outside the bundle keeps the project custom");
});

it("refuses an invalid or newer-version config patch without touching the file, and skips checkpoints when configured", async () => {
	await initialized();
	const before = await readFile(join(dir, PATHS.config), "utf8");
	await assert.rejects(
		store.patchConfig({ scheduling: { maxConcurrentAgents: 0 } }, "agent", NOW + 1),
		/maxConcurrentAgents/,
	);
	assert.equal(await readFile(join(dir, PATHS.config), "utf8"), before, "an invalid patch writes nothing");
	// No checkpoint when settingsChange is off.
	await store.patchConfig({ recovery: { checkpointOn: { settingsChange: false } } }, "agent", NOW + 2);
	const patched = await store.patchConfig({ planning: { maxTasksPerAdd: 9 } }, "agent", NOW + 3);
	assert.equal(patched.checkpoint, null);
	assert.equal(patched.requested.recovery.checkpointOn.settingsChange, false);
	// A newer config version refuses the patch and keeps the file intact.
	const future = JSON.stringify({ ...DEFAULT_CONFIG, version: 9 });
	await writeFile(join(dir, PATHS.config), future, "utf8");
	await assert.rejects(store.patchConfig({ planning: { maxTasksPerAdd: 8 } }, "agent", NOW + 4), ConfigVersionError);
	assert.equal(await readFile(join(dir, PATHS.config), "utf8"), future);
});

it("applies recovery policies: fail or block on lease expiry, keep a pending compaction, trim old journal", async () => {
	await store.init(
		{
			objective: "Recovery policies",
			config: {
				recovery: {
					leaseExpiryPolicy: "fail",
					interruptedCompaction: "keepPending",
					journalRetentionDays: 1,
					journalLevel: "minimal",
				},
			},
		},
		NOW,
	);
	const { tasks } = addTasks([], [{ title: "A", objective: "a", acceptanceCriteria: ["done"] }], NOW);
	const claimed = claimTask(tasks, "TASK-001", "agent-x", NOW, 1);
	await store.saveTasks([claimed.task]);
	const metrics = await store.readMetrics();
	await store.writeMetrics({
		...metrics,
		pendingCompaction: {
			checkpointId: "checkpoint-0001",
			startedAt: NOW,
			tokensBefore: 10,
			reason: "manual",
			headBefore: null,
			by: "tool",
		},
	});
	// Minimal journal level keeps compaction/recovery events and skips ordinary task updates.
	const skipped = await store.appendEvent({ type: "task.updated", taskId: "TASK-001" }, NOW + 10);
	assert.equal(skipped.metrics.lastSeq, metrics.lastSeq, "a task event is skipped at the minimal level");
	const compactStarted = await store.appendEvent(
		{ type: "compaction.started", checkpoint: "checkpoint-0001" },
		NOW + 11,
	);
	assert.equal(compactStarted.metrics.lastSeq, metrics.lastSeq + 1, "a compaction event is kept");
	const report = await store.recover(NOW + 2 * 86_400_000);
	const kinds = report.findings.map((finding) => finding.kind);
	assert.ok(kinds.includes("lease-expired-failed"), JSON.stringify(report.findings));
	assert.ok(kinds.includes("interrupted-compaction"), JSON.stringify(report.findings));
	assert.ok(kinds.includes("journal-trimmed"), JSON.stringify(report.findings));
	const after = await store.load();
	assert.equal(after.tasks[0]!.status, "FAILED");
	assert.equal(after.tasks[0]!.failureCategory, "transient");
	assert.notEqual(after.metrics.pendingCompaction, null, "keepPending leaves the pending compaction");
	const journal = await store.readEvents();
	assert.ok(
		journal.events.every((event) => event.at >= NOW + 86_400_000),
		"events older than a day were dropped",
	);
});

it("blocks an expired lease when recovery.leaseExpiryPolicy is keepBlocked and keeps checkpoints to maxCheckpoints", async () => {
	await store.init(
		{ objective: "Blocked lease", config: { recovery: { leaseExpiryPolicy: "keepBlocked", maxCheckpoints: 5 } } },
		NOW,
	);
	const { tasks } = addTasks([], [{ title: "A", objective: "a", acceptanceCriteria: ["done"] }], NOW);
	const claimed = claimTask(tasks, "TASK-001", "agent-x", NOW, 1);
	await store.saveTasks([claimed.task]);
	const snap = await store.load();
	// Write more checkpoints than the configured keep (5) and confirm the old are pruned on later removals.
	for (let i = 0; i < 7; i++) {
		await store.writeCheckpoint(
			{
				keep: 5,
				note: `n${i}`,
				state: snap.state,
				config: snap.config,
				tasks: snap.tasks,
				agents: snap.agents,
				metrics: snap.metrics,
			},
			NOW + i,
		);
	}
	assert.ok((await store.listCheckpointNumbers()).length <= 5);
	const report = await store.recover(NOW + 100);
	assert.ok(report.findings.some((finding) => finding.kind === "lease-expired-blocked"));
	const after = await store.load();
	assert.equal(after.tasks[0]!.status, "BLOCKED");
	assert.match(after.tasks[0]!.lastFailure ?? "", /lease expired/);
});
