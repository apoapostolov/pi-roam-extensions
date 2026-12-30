// A thread's report to the orchestrator: the message it becomes, when a row flags it, how the panel's threads carry
// it, and what both roles are told about reporting.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import type { Report } from "../contract.ts";
import { projectPrompt, type ToolNames } from "../src/agents/prompt.ts";
import { flagged, flagsRow, REPORT_HEAD, reportText } from "../src/shared/report.ts";
import { threadGroups } from "../src/shared/threads.ts";
import { todoTally } from "../src/shared/todos.ts";

const tools: ToolNames = {
	spawn: "spawn",
	send: "send",
	stop: "stop",
	ask: "ask",
	note: "note",
	report: "report",
	addFiles: "add",
	remember: "remember",
	editMemory: "edit",
	makeWorktree: "make",
	bindWorktree: "bind",
	removeWorktree: "remove",
	verify: "verify",
	learn: "learn",
	unlearn: "unlearn",
	recallKnowledge: "recall-knowledge",
	resolveRole: "resolve-role",
	startIntent: "start-intent",
};

const nothing = { instructions: "", memory: "", places: [], roles: [], pins: [], files: [] };

it("says what kind of report it is on its first line, and keeps details under it", () => {
	assert.equal(reportText("problem", "  No sandbox token  "), `${REPORT_HEAD} (problem): No sandbox token`);
	assert.equal(
		reportText("stalled", "Tried three ways to boot it", "All fail at step 2.\nAsk for a machine with more memory."),
		`${REPORT_HEAD} (stalled): Tried three ways to boot it\n\nAll fail at step 2.\nAsk for a machine with more memory.`,
	);
	assert.equal(reportText("progress", "Export works", "   "), `${REPORT_HEAD} (progress): Export works`);
});

it("flags a row for a stall or a problem, never for work going on, and lets it go once the thread is ready or resolved", () => {
	const report = (kind: Report["kind"]): Report => ({ kind, summary: "It stands", at: 1 as EpochMs });
	assert.equal(flagged(undefined), false);
	assert.equal(flagged(report("progress")), false);
	assert.equal(flagged(report("stalled")), true);
	assert.equal(flagged(report("problem")), true);
	assert.equal(flagsRow({ group: "working", report: report("problem") }), true);
	assert.equal(flagsRow({ group: "waiting", report: report("stalled") }), true);
	assert.equal(flagsRow({ group: "working", report: report("progress") }), false);
	assert.equal(flagsRow({ group: "working", report: undefined }), false);
	assert.equal(flagsRow({ group: "ready", report: report("problem") }), false);
	assert.equal(flagsRow({ group: "resolved", report: report("problem") }), false);
});

it("hands each thread in the list its last report, and none to the others", () => {
	const row = (key: string, name: string): SubagentRow => ({
		conversation: key as ConversationKey,
		name,
		run: { kind: "busy" },
		lastActivityAt: 10 as EpochMs,
		model: null,
		location: null,
		forked: false,
	});
	const report: Report = { kind: "problem", summary: "The key is missing", at: 3 as EpochMs };
	const groups = threadGroups({
		open: [row("1", "Upload the cuts"), row("2", "Write the notes")],
		archived: [],
		notes: {},
		reports: { 1: report },
		outputs: {},
		pulls: {},
		questions: new Map(),
	});
	const threads = [...groups.values()].flat();
	assert.deepEqual(
		threads.map(({ name, report: its }) => [name, its]),
		[
			["Upload the cuts", report],
			["Write the notes", undefined],
		],
	);
});

it("tells threads when to report, and the orchestrator what to do about each kind", () => {
	const thread = projectPrompt("thread", nothing, tools);
	assert.match(thread, /Report to the orchestrator as you go with report/);
	for (const kind of ["progress", "stalled", "problem"]) assert.ok(thread.includes(`\`${kind}\``), kind);
	assert.match(thread, /does not end your turn/);
	const orchestrator = projectPrompt("orchestrator", nothing, tools);
	assert.ok(orchestrator.includes("Thread report (progress)"));
	assert.ok(orchestrator.includes("(stalled) or (problem)"));
	assert.match(orchestrator, /send it what unblocks it with send/);
	assert.match(orchestrator, /scope its work again or start another thread/);
	assert.match(orchestrator, /ask them with ask/);
});

it("counts completed of the tasks not cancelled or deleted, and nothing with no task", () => {
	const tasks = (...statuses: string[]) => statuses.map((status) => ({ status }));
	assert.equal(todoTally([]), undefined);
	assert.equal(todoTally(tasks("cancelled", "deleted")), undefined);
	assert.deepEqual(
		todoTally(tasks("completed", "completed", "completed", "in_progress", "pending", "pending", "pending")),
		{
			done: 3,
			total: 7,
		},
	);
	assert.deepEqual(todoTally(tasks("completed", "cancelled", "pending", "deleted")), { done: 1, total: 2 });
});
