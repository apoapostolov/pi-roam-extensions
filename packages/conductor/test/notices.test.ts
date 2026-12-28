// Notices derived from the journal: each kind enabled by observability.notifyOn appears once with the newest message,
// disabled kinds stay out, recovery with no findings is quiet, and objective completion only when the phase is complete.

import assert from "node:assert/strict";
import { it } from "node:test";
import { DEFAULT_CONFIG, mergeConfig } from "../config.ts";
import { noticesFor } from "../notices.ts";
import type { ConductorConfigShape } from "../types.ts";

const events: Parameters<typeof noticesFor>[0]["events"] = [
	{ seq: 1, at: 100, type: "budget.warning", data: { warnings: ["total tokens is at 85% of its limit 1000"] } },
	{ seq: 2, at: 200, type: "task.failed", taskId: "TASK-001" },
	{ seq: 3, at: 300, type: "task.failed", taskId: "TASK-001" },
	{ seq: 4, at: 400, type: "validation.failed", taskId: "TASK-002", data: { reasons: ["no evidence"] } },
	{ seq: 5, at: 500, type: "compaction.failed", data: { error: "summarizer down" } },
	{ seq: 6, at: 600, type: "recovery.completed", data: { findings: [{ kind: "lease-expired" }] } },
	{ seq: 7, at: 700, type: "recovery.completed", data: { findings: [] } },
];

it("collects one newest notice per event and task, filtered by observability.notifyOn", () => {
	const config: ConductorConfigShape = mergeConfig(DEFAULT_CONFIG, {
		observability: { notifyOn: { validationFailed: true } },
	});
	const all = noticesFor({ config, state: { phase: "executing", updatedAt: 50 }, events });
	const byEvent = (event: string) => all.filter((notice) => notice.event === event);
	assert.equal(byEvent("budgetWarning").length, 1);
	assert.equal(byEvent("taskFailed").length, 1, "one notice per task");
	assert.equal(byEvent("taskFailed")[0]!.id, "notice-3", "the newest task failure wins");
	assert.equal(byEvent("validationFailed").length, 1);
	assert.match(byEvent("validationFailed")[0]!.message, /no evidence/);
	assert.equal(byEvent("compactionFailed").length, 1);
	assert.match(byEvent("compactionFailed")[0]!.message, /summarizer down/);
	assert.equal(byEvent("recoveryFindings").length, 1, "a recovery with no findings raises no notice");
	assert.equal(byEvent("objectiveComplete").length, 0, "not complete yet");

	const off = mergeConfig(DEFAULT_CONFIG, {
		observability: {
			notifyOn: {
				budgetWarning: false,
				taskFailed: false,
				validationFailed: false,
				compactionFailed: false,
				recoveryFindings: false,
				budgetExhausted: false,
				objectiveComplete: false,
			},
		},
	});
	assert.deepEqual(noticesFor({ config: off, state: { phase: "complete", updatedAt: 900 }, events }), []);
});

it("raises budget exhausted and objective complete notices, including once when complete with no event", () => {
	const busy = [
		{ seq: 10, at: 1000, type: "budget.exhausted", data: { reasons: ["total tokens limit 1000 reached"] } },
	];
	const exhausted = noticesFor({
		config: DEFAULT_CONFIG,
		state: { phase: "budget_exhausted", updatedAt: 900 },
		events: busy,
	});
	assert.equal(exhausted.length, 1);
	assert.equal(exhausted[0]!.event, "budgetExhausted");
	assert.equal(exhausted[0]!.severity, "error");
	assert.match(exhausted[0]!.message, /total tokens limit 1000/);

	const complete = noticesFor({ config: DEFAULT_CONFIG, state: { phase: "complete", updatedAt: 1200 }, events: [] });
	assert.equal(complete.length, 1);
	assert.equal(complete[0]!.event, "objectiveComplete");
});
