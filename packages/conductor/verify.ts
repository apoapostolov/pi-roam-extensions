// Independent quality verification (spec §19): deterministic checks over the task's required artifacts, acceptance
// criteria and evidence, and the decision that turns a verification into completion or bounded corrective work. Pure:
// the caller supplies the artifact facts (the store checks the disk).

import type {
	AgentResult,
	ArtifactCheck,
	Priority,
	Task,
	TaskInput,
	ValidationOutcome,
	VerifierRequirement,
} from "./types.ts";

/** What a verifier brings to `decideValidation`. */
export type ValidationInput = {
	readonly outcome: ValidationOutcome;
	readonly evidence: readonly string[];
	readonly notes: string;
	readonly validator: string;
	readonly artifacts: readonly ArtifactCheck[];
	readonly alreadyRecorded?: boolean;
};

/** The decision of a verification: the effective outcome, whether the task is accepted, and why not. */
export type ValidationDecision = {
	readonly outcome: ValidationOutcome;
	readonly accepted: boolean;
	readonly reasons: readonly string[];
};

/** The deterministic evidence and artifact rules a verification applies (from config.validation). */
export type ValidationRules = {
	readonly minEvidenceItems: number;
	readonly minEvidenceChars: number;
	readonly requireCriteriaForPass: boolean;
	readonly checkRequiredArtifacts: boolean;
};

/** The built-in verification rules: one non-empty evidence item, artifacts checked, criteria required for PASS. */
export const DEFAULT_VALIDATION_RULES: ValidationRules = {
	minEvidenceItems: 1,
	minEvidenceChars: 0,
	requireCriteriaForPass: true,
	checkRequiredArtifacts: true,
};

/** The maximum number of evidence lines kept from one verification. */
const EVIDENCE_MAX = 50;

/**
 * Decides a verification from deterministic checks and the verifier's verdict (spec §19):
 * - a missing required artifact makes the result FAIL, whatever the verdict;
 * - PASS or PASS_WITH_WARNINGS without evidence is INSUFFICIENT_EVIDENCE: an agent's claim is not evidence;
 * - PASS with no acceptance criteria is downgraded to PASS_WITH_WARNINGS (nothing was checked against them);
 * - PASS_WITH_WARNINGS stands as accepted.
 * Only PASS and PASS_WITH_WARNINGS accept.
 */
export function decideValidation(
	task: Task,
	input: ValidationInput,
	rules: ValidationRules = DEFAULT_VALIDATION_RULES,
): ValidationDecision {
	const reasons: string[] = [];
	const evidence = cleanList(input.evidence).slice(0, EVIDENCE_MAX);
	const qualifying = evidence.filter((line) => [...line].length >= rules.minEvidenceChars);
	if (rules.checkRequiredArtifacts) {
		const missing = input.artifacts.filter((check) => !check.exists).map((check) => check.path);
		if (missing.length > 0) {
			reasons.push(`required artifacts missing: ${missing.join(", ")}`);
			return { outcome: "FAIL", accepted: false, reasons };
		}
	}
	if (input.outcome === "FAIL" || input.outcome === "INSUFFICIENT_EVIDENCE") {
		if (input.outcome === "INSUFFICIENT_EVIDENCE") reasons.push("the verifier found insufficient evidence");
		else reasons.push(input.notes.trim() === "" ? "the verifier failed the result" : input.notes.trim());
		return { outcome: input.outcome, accepted: false, reasons };
	}
	const needed = Math.max(1, rules.minEvidenceItems);
	if (qualifying.length < needed) {
		if (evidence.length === 0) {
			reasons.push("no validation evidence was given; an agent's claim of success is not evidence");
		} else if (rules.minEvidenceChars > 0) {
			reasons.push(
				`only ${qualifying.length} of ${needed} required evidence items were at least ${rules.minEvidenceChars} characters long`,
			);
		} else {
			reasons.push(`validation needs at least ${needed} evidence items (got ${qualifying.length})`);
		}
		return { outcome: "INSUFFICIENT_EVIDENCE", accepted: false, reasons };
	}
	if (input.outcome === "PASS" && task.acceptanceCriteria.length === 0 && rules.requireCriteriaForPass) {
		reasons.push("the task has no acceptance criteria; accepted with a warning");
		return { outcome: "PASS_WITH_WARNINGS", accepted: true, reasons };
	}
	if (input.outcome === "PASS_WITH_WARNINGS") {
		reasons.push(input.notes.trim() === "" ? "accepted with a warning" : input.notes.trim());
		return { outcome: "PASS_WITH_WARNINGS", accepted: true, reasons };
	}
	return { outcome: "PASS", accepted: true, reasons };
}

/**
 * Whether the independent verifier rule rejects a passing verdict: a self-validation (no validator named, `conductor`
 * or the task's own agent) is refused when self-validation is off or when the project requires an independent verifier
 * at the task's priority. Answers the reason, or null when the verdict may stand.
 */
export function requireIndependentValidator(input: {
	readonly priority: Priority;
	readonly requirement: VerifierRequirement;
	readonly allowSelfValidation: boolean;
	readonly validator: string | undefined;
	readonly assignedAgent: string | null;
}): string | null {
	const validator = (input.validator ?? "").trim();
	const self =
		validator === "" ||
		validator.toLowerCase() === "conductor" ||
		(input.assignedAgent !== null && validator === input.assignedAgent);
	if (!self) return null;
	if (!input.allowSelfValidation) {
		return "self-validation is off (validation.allowSelfValidation): a separate verifier must record the verdict";
	}
	const required =
		input.requirement === "high"
			? input.priority === "high" || input.priority === "critical"
			: input.requirement === "critical"
				? input.priority === "critical"
				: false;
	if (!required) return null;
	return `a separate verifier's PASS is required for ${input.priority} tasks (validation.independentVerifier = ${input.requirement}); pass validator naming the verifier`;
}

/** Non-empty, trimmed, de-duplicated lines. */
export function cleanList(values: readonly string[] | undefined): string[] {
	const seen = new Set<string>();
	const out: string[] = [];
	for (const value of values ?? []) {
		const line = String(value).trim();
		if (line === "" || seen.has(line)) continue;
		seen.add(line);
		out.push(line);
	}
	return out;
}

/** What a failed validation leaves as corrective work: the task's own contract, with the failure written in. */
export function correctiveTaskInput(task: Task, failure: string): TaskInput {
	const reasons = cleanList([failure]);
	return {
		title: `Correct ${task.id}: ${task.title}`.slice(0, 200),
		objective:
			`Corrective work for ${task.id} (${task.title}).\n\n` +
			`The previous result was rejected by validation:\n${reasons.join("\n") || "no reason recorded"}\n\n` +
			`Original objective:\n${task.objective}`,
		priority: "high",
		dependencies: [...task.dependencies],
		maxAttempts: Math.max(1, task.maxAttempts),
		acceptanceCriteria: [...task.acceptanceCriteria],
		requiredArtifacts: [...task.requiredArtifacts],
		correctiveFor: task.id,
	};
}

/** Checks a subagent's structured result against the task it claimed (spec §9), returning warnings rather than throwing. */
export function checkAgentResult(task: Task, result: AgentResult): { ok: boolean; warnings: string[] } {
	const warnings: string[] = [];
	if (result.task_id.trim() !== task.id) {
		warnings.push(`the agent answered for ${result.task_id || "(no task id)"} but was given ${task.id}`);
	}
	if (result.status === "failed")
		warnings.push(result.summary.trim() === "" ? "the agent reported failure" : result.summary);
	if (result.status !== "completed" && result.status !== "partial" && result.status !== "failed") {
		return { ok: false, warnings: [...warnings, `unknown agent status "${String(result.status)}"`] };
	}
	return { ok: result.status !== "failed", warnings };
}

/** A loose parse of an agent's structured JSON result into the normalised `AgentResult`, or `null` when unusable. */
export function parseAgentResult(value: unknown, taskId: string): AgentResult | null {
	if (value === null || typeof value !== "object") return null;
	const record = value as Record<string, unknown>;
	const summary = typeof record.summary === "string" ? record.summary.trim() : "";
	if (summary === "") return null;
	const status = record.status;
	const normalisedStatus: AgentResult["status"] =
		status === "completed" || status === "failed" || status === "partial" ? status : "completed";
	const list = (key: string): string[] =>
		Array.isArray(record[key])
			? (record[key] as unknown[]).filter((item): item is string => typeof item === "string")
			: [];
	return {
		task_id: typeof record.task_id === "string" && record.task_id.trim() !== "" ? record.task_id.trim() : taskId,
		status: normalisedStatus,
		summary,
		artifacts: list("artifacts"),
		validation_evidence: list("validation_evidence"),
		unresolved_issues: list("unresolved_issues"),
		recommended_followups: list("recommended_followups"),
	};
}

/** The plain JSON Schema of `AgentResult`, as the subagents plugin's `schema` argument takes it. */
export const AGENT_RESULT_JSON_SCHEMA = {
	type: "object",
	additionalProperties: false,
	required: [
		"task_id",
		"status",
		"summary",
		"artifacts",
		"validation_evidence",
		"unresolved_issues",
		"recommended_followups",
	],
	properties: {
		task_id: { type: "string" },
		status: { type: "string", enum: ["completed", "failed", "partial"] },
		summary: { type: "string" },
		artifacts: { type: "array", items: { type: "string" } },
		validation_evidence: { type: "array", items: { type: "string" } },
		unresolved_issues: { type: "array", items: { type: "string" } },
		recommended_followups: { type: "array", items: { type: "string" } },
	},
} as const;
