// The readable layout, pure: a task markdown file round-trips, knowledge entries parse back, the prompt section stays
// bounded and deterministic and carries the objective, constraints, active tasks, agents and next actions, the
// context package is task-specific and the result document carries the structured fields.

import assert from "node:assert/strict";
import { it } from "node:test";
import { DEFAULT_CONFIG, mergeConfig } from "../budget.ts";
import { addTasks } from "../graph.ts";
import {
	buildContextPackage,
	checkpointId,
	evidencePath,
	formatKnowledgeEntry,
	isTaskId,
	nextKnowledgeNumber,
	PATHS,
	parseKnowledge,
	parseTaskMarkdown,
	renderPromptSection,
	renderResultDoc,
	renderStateDoc,
	resultPath,
	SECTION_DIGEST_CHARS,
	SKILL_BRIEF,
	SKILL_TEXT,
	serializeTask,
	statusCounts,
	taskPath,
	truncate,
} from "../layout.ts";
import type { AgentRecord, AgentResult, KnowledgeEntry, MetricsRecord, StateRecord, Task } from "../types.ts";

const T0 = Date.UTC(2026, 0, 1);

const state: StateRecord = {
	version: 1,
	phase: "executing",
	objective: "Ship the durable conductor with verified results",
	acceptanceCriteria: ["state survives restart", "compaction keeps the objective"],
	constraints: ["never touch main", "ask before installing packages"],
	createdAt: T0,
	updatedAt: T0,
	pausedReason: null,
};

function metrics(): MetricsRecord {
	return {
		version: 1,
		lastSeq: 3,
		counters: {
			tasks_created: 3,
			tasks_completed: 1,
			tasks_failed: 0,
			tasks_retried: 1,
			agents_spawned: 1,
			agents_reused: 0,
			compactions_completed: 2,
			compactions_failed: 0,
			validations_passed: 1,
			validations_failed: 1,
			recovery_count: 0,
			invalidations: 0,
		},
		pendingCompaction: null,
		lastCompaction: { checkpointId: "checkpoint-0001", at: T0, tokensBefore: 30_000, tokensAfter: 9_000 },
		tokens: { sessionInput: 1000, sessionOutput: 200, sessionTotal: 1200, lastObservedAt: T0 },
	};
}

function tasks(): Task[] {
	return addTasks(
		[],
		[
			{
				title: "Research the constraints",
				objective: "Find them",
				priority: "normal",
				acceptanceCriteria: ["written"],
			},
			{
				title: "Implement the store",
				objective: "Build it",
				dependencies: ["TASK-001"],
				priority: "high",
				acceptanceCriteria: ["builds cleanly"],
			},
			{ title: "Verify the result", objective: "Check it", priority: "critical" },
		],
		T0,
	).tasks;
}

const agents: AgentRecord[] = [
	{
		name: "task-002-backend",
		taskId: "TASK-002",
		role: "backend",
		conversation: "c-1",
		model: "anthropic/claude",
		tools: "all",
		status: "running",
		persistenceMode: "ephemeral",
		startedAt: T0,
		updatedAt: T0,
		lastAnswer: null,
		result: null,
		error: null,
	},
];

const knowledge: KnowledgeEntry[] = [
	{
		id: "KN-001",
		kind: "decision",
		status: "verified",
		title: "Use atomic renames for state",
		content: "Write a temp file then rename, so a crash never leaves half a file.",
		provenance: "store.test.ts",
		at: T0,
	},
	{
		id: "KN-002",
		kind: "lesson",
		status: "assumption",
		title: "Compaction needs big context",
		content: "Durable keeps 20k tokens verbatim.",
		provenance: "",
		at: T0,
	},
];

it("serialises a task to markdown and parses every field back", () => {
	const task: Task = {
		...tasks()[1]!,
		assignedAgent: "task-002-backend",
		attempts: 2,
		tokenBudget: 50_000,
		spentTokens: 1200,
		requiredArtifacts: ["src/store.ts", "docs/architecture.md"],
		resultReference: "results/TASK-002/result.md",
		verification: {
			outcome: "PASS_WITH_WARNINGS",
			evidence: ["tests passed", "manual review"],
			validator: "reviewer",
			notes: "minor naming",
			at: T0,
			checkedArtifacts: [{ path: "src/store.ts", exists: true }],
		},
		lease: { agent: "task-002-backend", claimedAt: T0, expiresAt: T0 + 60_000 },
		lastFailure: "first attempt failed",
		failureCategory: "validation",
		correctiveFor: "TASK-000",
		invalidatedBy: "TASK-001: changed",
	};
	const markdown = serializeTask(task);
	assert.match(markdown, /^---\nid: "TASK-002"\n/);
	assert.match(markdown, /## Objective\n\nBuild it/);
	assert.deepEqual(parseTaskMarkdown(markdown), task);
	// A file with a broken front matter or non-JSON value is refused, never half-read.
	assert.throws(() => parseTaskMarkdown("# no front matter"), /no front matter/);
	assert.throws(() => parseTaskMarkdown("---\nid: TASK-001\n---\nbody"), /not JSON/);
	assert.throws(() => parseTaskMarkdown('---\nid: "TASK-001"\n---\nbody'), /title/);
	// A task id has one shape: anything else (a path, a relative id) is refused on the way in and out.
	const sneaky = serializeTask({ ...task, id: "../../../escaped" as Task["id"] });
	assert.throws(() => parseTaskMarkdown(sneaky), /task id must look like TASK-001/);
	assert.equal(isTaskId("TASK-001"), true);
	assert.equal(isTaskId("../TASK-001"), false);
	assert.throws(() => taskPath("../../../escaped"), /task id must look like TASK-001/);
	assert.throws(() => resultPath("../../escaped"), /task id must look like TASK-001/);
	assert.throws(() => evidencePath(".."), /task id must look like TASK-001/);
});

it("formats knowledge entries and parses them back with status, kind, provenance and date", () => {
	const markdown = [
		"# Project knowledge",
		"",
		formatKnowledgeEntry(knowledge[0]!),
		formatKnowledgeEntry(knowledge[1]!),
	].join("\n");
	const parsed = parseKnowledge(markdown);
	assert.equal(parsed.length, 2);
	assert.equal(parsed[0]!.id, "KN-001");
	assert.equal(parsed[0]!.kind, "decision");
	assert.equal(parsed[0]!.status, "verified");
	assert.equal(parsed[0]!.title, "Use atomic renames for state");
	assert.match(parsed[0]!.content, /temp file then rename/);
	assert.equal(parsed[0]!.provenance, "store.test.ts");
	assert.equal(parsed[0]!.at, T0);
	assert.equal(parsed[1]!.status, "assumption");
	assert.equal(parsed[1]!.provenance, "");
	assert.equal(nextKnowledgeNumber(parsed), 3);
});

it("renders a bounded deterministic prompt section carrying objective, constraints, tasks, agents and next actions", () => {
	const section = renderPromptSection({
		state,
		config: DEFAULT_CONFIG,
		tasks: tasks(),
		agents,
		knowledge,
		metrics: metrics(),
		checkpoint: { checkpointId: "checkpoint-0004", seq: 9, tasks: 3, at: T0 },
		contextTokens: 20_000,
	});
	assert.ok(section.length <= SECTION_DIGEST_CHARS, `section is bounded: ${section.length}`);
	assert.match(section, /^# Conductor\n/);
	assert.ok(section.includes(SKILL_BRIEF));
	assert.match(section, /Objective: Ship the durable conductor with verified results/);
	assert.match(section, /Acceptance criteria: state survives restart; compaction keeps the objective/);
	assert.match(section, /Constraints: never touch main; ask before installing packages/);
	assert.match(section, /Checkpoint: checkpoint-0004/);
	assert.match(section, /TASK-001 \[READY\].*Research the constraints/);
	assert.match(section, /TASK-002 \[PENDING\/high\].*deps:TASK-001/);
	assert.match(section, /TASK-003 \[READY\/critical\]/);
	assert.match(section, /task-002-backend \(backend\) → TASK-002 · running/);
	assert.match(section, /Verified knowledge:\n- KN-001 Use atomic renames/);
	assert.doesNotMatch(section, /KN-002/, "assumptions are not presented as verified knowledge");
	assert.match(section, /Next actions: start TASK-003.*start TASK-001/);
	assert.match(section, /Context: ~20000 tokens of effective budget 222000/);
	// Same state, same text: Durable only resends a section that changed.
	assert.equal(
		renderPromptSection({
			state,
			config: DEFAULT_CONFIG,
			tasks: tasks(),
			agents,
			knowledge,
			metrics: metrics(),
			checkpoint: { checkpointId: "checkpoint-0004", seq: 9, tasks: 3, at: T0 },
			contextTokens: 20_000,
		}),
		section,
	);
});

it("keeps the prompt section bounded when the task graph and objective are huge, referencing the full list", () => {
	const many = addTasks(
		[],
		Array.from({ length: 60 }, (_, i) => ({ title: `Task ${i} ${"x".repeat(200)}`, objective: "huge ".repeat(500) })),
		T0,
	).tasks;
	const section = renderPromptSection({
		state: {
			...state,
			objective: "long objective ".repeat(1000),
			constraints: Array.from({ length: 30 }, (_, i) => `constraint ${i} `.repeat(50)),
		},
		config: mergeConfig(DEFAULT_CONFIG, { context: { prompt: { maxOpenTasks: 12 } } }),
		tasks: many,
		agents: [],
		knowledge: [],
		metrics: metrics(),
		checkpoint: null,
		contextTokens: null,
	});
	assert.ok(section.length <= SECTION_DIGEST_CHARS, `bounded: ${section.length}`);
	assert.match(section, /more open tasks in \.conductor\/TASKS\.md/);
	assert.match(section, /Checkpoint: none yet/);
	assert.match(section, /Effective|effective budget 222000/);
});

it("builds a task-specific context package with the contract and without unrelated task objectives", () => {
	const all = tasks();
	const target = all.find((task) => task.id === "TASK-002")!;
	const bigOther = { ...all[0]!, objective: "UNRELATED-MARKER ".repeat(500) };
	const packageText = buildContextPackage({
		task: target,
		state,
		tasks: [bigOther, ...all.slice(1)],
		knowledge,
		references: ["docs/architecture.md:40", "TASK-001 results"],
		instructions: "Prefer the existing store module.",
		allowedTools: ["read", "edit"],
		tokenBudget: 20_000,
		agentName: "task-002-backend",
	});
	assert.match(packageText, /# Task TASK-002: Implement the store/);
	assert.match(packageText, /## Acceptance criteria/);
	assert.match(packageText, /never touch main/);
	assert.match(packageText, /## Dependencies\n- TASK-001/);
	assert.match(packageText, /KN-001 \(verified\) Use atomic renames/);
	assert.match(packageText, /docs\/architecture\.md:40/);
	assert.match(packageText, /Prefer the existing store module\./);
	assert.match(packageText, /read, edit/);
	assert.match(packageText, /Budget: 20000 tokens/);
	assert.match(packageText, /"task_id": "TASK-002"/);
	assert.doesNotMatch(packageText, /UNRELATED-MARKER/, "another task's whole objective is not copied in");
});

it("renders the result document and the state view from the structured state", () => {
	const task = tasks()[2]!;
	const result: AgentResult = {
		task_id: task.id,
		status: "completed",
		summary: "Verified everything.",
		artifacts: ["report.md"],
		validation_evidence: ["ran tests"],
		unresolved_issues: [],
		recommended_followups: ["publish"],
	};
	const doc = renderResultDoc(task, result, "task-003-reviewer");
	assert.match(doc, /# Result of TASK-003: Verify the result/);
	assert.match(doc, /Agent: task-003-reviewer · Status: completed/);
	assert.match(doc, /## Summary\n\nVerified everything\./);
	assert.match(doc, /## Artifacts\n\n- report\.md/);
	assert.match(doc, /## Recommended follow-ups\n\n- publish/);
	const view = renderStateDoc({
		state,
		tasks: tasks(),
		agents,
		metrics: metrics(),
		config: DEFAULT_CONFIG,
		checkpoint: null,
	});
	assert.match(view, /\*\*Phase:\*\* executing/);
	assert.match(view, /\*\*Tasks:\*\* 3 — PENDING 1, READY 2/);
	assert.match(view, /task-002-backend → TASK-002 · running/);
	assert.match(view, /Effective context budget: 222000 tokens/);
	assert.match(view, /Compactions: 2 completed, 0 failed/);
	assert.equal(statusCounts(tasks()).READY, 2);
	assert.equal(checkpointId(7), "checkpoint-0007");
	assert.equal(PATHS.state, ".conductor/state.json");
	assert.equal(truncate("abcdef", 4), "abc…");
	assert.match(SKILL_TEXT, /The conductor/);
});

it("renders only enabled prompt blocks, bounds the objective and section, and can count assumptions", () => {
	const config = mergeConfig(DEFAULT_CONFIG, {
		context: {
			prompt: {
				maxChars: 2000,
				maxObjectiveChars: 120,
				blocks: { agents: false, knowledge: false, nextActions: false },
				showAssumptionCount: true,
			},
		},
	});
	const section = renderPromptSection({
		state: { ...state, objective: `Objective head that is long ${"tail ".repeat(40)}UNIQUE-TAIL-MARKER` },
		config,
		tasks: tasks(),
		agents,
		knowledge: [...knowledge, { ...knowledge[1]!, id: "KN-003", status: "assumption" }],
		metrics: metrics(),
		checkpoint: { checkpointId: "checkpoint-0004", seq: 9, tasks: 3, at: T0 },
		contextTokens: 20_000,
	});
	assert.ok(section.length <= 2000, `bounded by prompt.maxChars: ${section.length}`);
	assert.match(section, /Objective: Objective head/);
	assert.doesNotMatch(section, /UNIQUE-TAIL-MARKER/, "objective truncated to maxObjectiveChars");
	assert.doesNotMatch(section, /Agents:/, "agents block off");
	assert.doesNotMatch(section, /Verified knowledge:/, "knowledge block off");
	assert.doesNotMatch(section, /Next actions:/, "next actions block off");
	assert.match(section, /Assumptions: 2 unverified in \.conductor\/KNOWLEDGE\.md/);
	assert.match(section, /TASK-001/);
});

it("builds the context package from delegation.contextPackage switches and caps", () => {
	const all = tasks();
	const target = all.find((task) => task.id === "TASK-002")!;
	const pkg = buildContextPackage({
		task: target,
		state,
		tasks: all,
		knowledge,
		references: ["ref.ts"],
		instructions: "",
		allowedTools: "all",
		tokenBudget: null,
		agentName: "a",
		packageConfig: {
			constraints: false,
			decisions: 1,
			verifiedKnowledge: 0,
			dependencies: false,
			requiredArtifacts: false,
			resultContract: false,
			entryLimitChars: 40,
		},
	});
	assert.match(pkg, /## Objective/);
	assert.doesNotMatch(pkg, /Applicable constraints/);
	assert.match(pkg, /## Architectural decisions/);
	assert.doesNotMatch(pkg, /## Verified project knowledge/);
	assert.doesNotMatch(pkg, /## Dependencies/);
	assert.doesNotMatch(pkg, /## Required artifacts/);
	assert.doesNotMatch(pkg, /## Expected result/);
	assert.match(pkg, /ref\.ts/);
	// The decision's content is cut to entryLimitChars.
	const decisionLine = pkg.split("\n").find((line) => line.startsWith("- KN-001")) ?? "";
	assert.ok(decisionLine.length < 130, "entry content capped");
});
