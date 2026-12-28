// Independent verification, pure: deterministic artifact checks, the evidence rule, the acceptance-criteria
// downgrade, corrective task generation and the agent result contract.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { AgentResult, Task } from "../types.ts";
import {
	AGENT_RESULT_JSON_SCHEMA,
	checkAgentResult,
	cleanList,
	correctiveTaskInput,
	decideValidation,
	parseAgentResult,
	requireIndependentValidator,
} from "../verify.ts";

function task(over: Partial<Task> = {}): Task {
	return {
		id: "TASK-001",
		title: "Write the report",
		objective: "Write it",
		status: "AWAITING_VALIDATION",
		priority: "normal",
		dependencies: [],
		assignedAgent: null,
		attempts: 1,
		maxAttempts: 3,
		tokenBudget: null,
		spentTokens: 0,
		acceptanceCriteria: ["report.md explains the result"],
		requiredArtifacts: ["report.md"],
		resultReference: null,
		verification: null,
		lease: null,
		lastFailure: null,
		failureCategory: null,
		correctiveFor: null,
		invalidatedBy: null,
		createdAt: 0,
		updatedAt: 0,
		...over,
	};
}

const present = [{ path: "report.md", exists: true }];
const missing = [{ path: "report.md", exists: false }];

it("accepts PASS and PASS_WITH_WARNINGS only with evidence and every required artifact present", () => {
	const ok = decideValidation(task(), {
		outcome: "PASS",
		evidence: ["ran the check"],
		notes: "",
		validator: "v",
		artifacts: present,
	});
	assert.deepEqual(ok, { outcome: "PASS", accepted: true, reasons: [] });
	const warned = decideValidation(task(), {
		outcome: "PASS_WITH_WARNINGS",
		evidence: ["ran the check"],
		notes: "minor wording",
		validator: "v",
		artifacts: present,
	});
	assert.equal(warned.outcome, "PASS_WITH_WARNINGS");
	assert.equal(warned.accepted, true);
	assert.deepEqual(warned.reasons, ["minor wording"]);
});

it("a missing required artifact fails the result whatever the verifier's verdict", () => {
	const decision = decideValidation(task(), {
		outcome: "PASS",
		evidence: ["said it exists"],
		notes: "",
		validator: "v",
		artifacts: missing,
	});
	assert.equal(decision.outcome, "FAIL");
	assert.equal(decision.accepted, false);
	assert.match(decision.reasons.join(" "), /required artifacts missing: report\.md/);
});

it("a PASS without evidence is insufficient evidence - an agent's claim is not completion", () => {
	const decision = decideValidation(task(), {
		outcome: "PASS",
		evidence: [],
		notes: "trust me",
		validator: "agent",
		artifacts: present,
	});
	assert.equal(decision.outcome, "INSUFFICIENT_EVIDENCE");
	assert.equal(decision.accepted, false);
	assert.match(decision.reasons.join(" "), /no validation evidence/);
	// Blank evidence lines are no evidence either.
	const blank = decideValidation(task(), {
		outcome: "PASS",
		evidence: ["   ", ""],
		notes: "",
		validator: "agent",
		artifacts: present,
	});
	assert.equal(blank.outcome, "INSUFFICIENT_EVIDENCE");
});

it("a PASS with no acceptance criteria is downgraded to PASS_WITH_WARNINGS", () => {
	const decision = decideValidation(task({ acceptanceCriteria: [] }), {
		outcome: "PASS",
		evidence: ["checked"],
		notes: "",
		validator: "v",
		artifacts: [],
	});
	assert.equal(decision.outcome, "PASS_WITH_WARNINGS");
	assert.equal(decision.accepted, true);
	assert.match(decision.reasons.join(" "), /no acceptance criteria/);
});

it("passes an explicit FAIL or INSUFFICIENT_EVIDENCE through as rejected", () => {
	const fail = decideValidation(task(), {
		outcome: "FAIL",
		evidence: ["test failed"],
		notes: "assert failed",
		validator: "v",
		artifacts: present,
	});
	assert.deepEqual(fail, { outcome: "FAIL", accepted: false, reasons: ["assert failed"] });
	const insufficient = decideValidation(task(), {
		outcome: "INSUFFICIENT_EVIDENCE",
		evidence: [],
		notes: "",
		validator: "v",
		artifacts: present,
	});
	assert.equal(insufficient.outcome, "INSUFFICIENT_EVIDENCE");
	assert.equal(insufficient.accepted, false);
});

it("builds a bounded corrective task from a rejected task's own contract and the failure", () => {
	const original = task({ id: "TASK-004", dependencies: ["TASK-001"], title: "Build the API", maxAttempts: 4 });
	const corrective = correctiveTaskInput(original, "tests failed: 3 assertions");
	assert.equal(corrective.correctiveFor, "TASK-004");
	assert.equal(corrective.priority, "high");
	assert.deepEqual(corrective.dependencies, ["TASK-001"]);
	assert.deepEqual(corrective.acceptanceCriteria, original.acceptanceCriteria);
	assert.deepEqual(corrective.requiredArtifacts, original.requiredArtifacts);
	assert.match(corrective.objective, /tests failed: 3 assertions/);
	assert.match(corrective.objective, /Build the API|Write the report|Build the API|Build the API/);
	assert.ok(corrective.title.length <= 200);
});

it("normalises an agent's structured result, rejects an unusable one, and checks its task id", () => {
	const good = {
		task_id: "TASK-001",
		status: "completed",
		summary: "Done.",
		artifacts: ["out.txt"],
		validation_evidence: ["ran tests"],
		unresolved_issues: [],
		recommended_followups: ["docs"],
	};
	assert.deepEqual(parseAgentResult(good, "TASK-001"), good);
	assert.equal(parseAgentResult({ summary: "  " }, "TASK-001"), null);
	assert.equal(parseAgentResult("text", "TASK-001"), null);
	// Missing fields are filled as empty lists; a missing task id is filled from the task waited on.
	const loose = parseAgentResult({ summary: "Done." }, "TASK-002");
	assert.equal(loose?.task_id, "TASK-002");
	assert.deepEqual(loose?.artifacts, []);
	assert.equal(loose?.status, "completed");
	const mismatch = checkAgentResult(task(), { ...(good as AgentResult), task_id: "TASK-999" });
	assert.equal(mismatch.ok, true);
	assert.match(mismatch.warnings.join(" "), /TASK-999.*TASK-001/);
	const failed = checkAgentResult(task(), { ...(good as AgentResult), status: "failed", summary: "could not" });
	assert.equal(failed.ok, false);
	assert.match(failed.warnings.join(" "), /could not/);
});

it("publishes a plain JSON Schema for the agent result with every field required", () => {
	assert.deepEqual([...AGENT_RESULT_JSON_SCHEMA.required].sort(), [
		"artifacts",
		"recommended_followups",
		"status",
		"summary",
		"task_id",
		"unresolved_issues",
		"validation_evidence",
	]);
	assert.deepEqual(AGENT_RESULT_JSON_SCHEMA.properties.status.enum, ["completed", "failed", "partial"]);
	assert.deepEqual(cleanList(["a", " a ", "", "b", "b"]), ["a", "b"]);
});

it("applies configured validation rules: evidence count and length, criteria and artifact checks", () => {
	const rules = {
		minEvidenceItems: 2,
		minEvidenceChars: 5,
		requireCriteriaForPass: false,
		checkRequiredArtifacts: false,
	};
	// Too few qualifying evidence lines: one is long enough, one is too short.
	const short = decideValidation(
		task(),
		{ outcome: "PASS", evidence: ["valid evidence here", "ok"], notes: "", validator: "v", artifacts: missing },
		rules,
	);
	assert.equal(short.outcome, "INSUFFICIENT_EVIDENCE");
	assert.match(short.reasons.join(" "), /only 1 of 2 required evidence items were at least 5 characters/);
	// The artifact check can be turned off, and no-criteria PASS is allowed when criteria are not required.
	const ok = decideValidation(
		task({ acceptanceCriteria: [] }),
		{ outcome: "PASS", evidence: ["first piece", "second piece"], notes: "", validator: "v", artifacts: missing },
		rules,
	);
	assert.equal(ok.outcome, "PASS");
	assert.equal(ok.accepted, true);
	// With criteria required (the default) the same MISSING artifact fails anyway.
	const failed = decideValidation(
		task({ acceptanceCriteria: [] }),
		{ outcome: "PASS", evidence: ["first piece", "second piece"], notes: "", validator: "v", artifacts: missing },
		{ ...rules, checkRequiredArtifacts: true, requireCriteriaForPass: true },
	);
	assert.equal(failed.outcome, "FAIL");
});

it("decides when an independent validator is required or self-validation is off", () => {
	const base = { priority: "critical" as const, validator: undefined, assignedAgent: "task-001-worker" };
	assert.equal(requireIndependentValidator({ ...base, requirement: "off", allowSelfValidation: true }), null);
	assert.equal(requireIndependentValidator({ ...base, requirement: "optional", allowSelfValidation: true }), null);
	// Critical requires a separate verifier for a critical task when the validator is absent, "conductor" or the agent itself.
	for (const validator of [undefined, "", "conductor", "task-001-worker"]) {
		assert.match(
			requireIndependentValidator({ ...base, validator, requirement: "critical", allowSelfValidation: true }) ?? "",
			/separate verifier's PASS is required for critical tasks/,
		);
	}
	assert.equal(
		requireIndependentValidator({
			...base,
			validator: "verifier-agent",
			requirement: "critical",
			allowSelfValidation: true,
		}),
		null,
	);
	// A high requirement only covers high and critical priorities.
	assert.equal(
		requireIndependentValidator({ ...base, priority: "normal", requirement: "critical", allowSelfValidation: true }),
		null,
	);
	assert.match(
		requireIndependentValidator({ ...base, priority: "high", requirement: "high", allowSelfValidation: true }) ?? "",
		/separate verifier's PASS is required for high tasks/,
	);
	// Self-validation off rejects every priority's self verdict.
	assert.match(
		requireIndependentValidator({ ...base, priority: "low", requirement: "off", allowSelfValidation: false }) ?? "",
		/self-validation is off/,
	);
	assert.equal(
		requireIndependentValidator({
			...base,
			priority: "low",
			validator: "verifier",
			requirement: "off",
			allowSelfValidation: false,
		}),
		null,
	);
});
