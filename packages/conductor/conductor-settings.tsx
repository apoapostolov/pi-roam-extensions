// The project settings editor in the Conductor panel's Settings tab: a catalog of the project configuration
// fields (groups, view levels, labels and descriptions), search, computed summary strip, clamped-field notes, saving
// one field at a time through ConductorControl.patch, one-step Undo, preset confirmation, group/project resets and
// the raw JSON editor with export.

import { Button, Stack } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	InputRow,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useState } from "react";
import { configChanges } from "./config.ts";
import type { ControlCheck, ControlPatchResult, ControlValidation, ControlView } from "./contract.ts";
import { messages } from "./messages.ts";
import { applyPreset } from "./presets.ts";
import type { ConductorConfigShape, PresetName } from "./types.ts";

/** The ConductorControl client methods the panel uses (grouped by tick by the held client). */
export type SettingsControl = {
	readonly view: (args: Record<string, never>, ctx: Context) => Promise<ControlView>;
	readonly previewPrompt: (args: Record<string, never>, ctx: Context) => Promise<{ readonly text: string }>;
	readonly selfCheck: (
		args: Record<string, never>,
		ctx: Context,
	) => Promise<{ readonly ok: boolean; readonly checks: readonly ControlCheck[] }>;
	readonly journal: (
		args: { readonly limit?: number },
		ctx: Context,
	) => Promise<{ readonly events: readonly unknown[] }>;
	readonly validate: (args: { readonly change: Record<string, unknown> }, ctx: Context) => Promise<ControlValidation>;
	readonly patch: (
		args: { readonly change: Record<string, unknown>; readonly actorNote?: string },
		ctx: Context,
	) => Promise<ControlPatchResult>;
	readonly applyPreset: (args: { readonly profile: PresetName }, ctx: Context) => Promise<ControlPatchResult>;
	readonly reset: (
		args: { readonly scope: "field" | "group" | "all"; readonly path?: string },
		ctx: Context,
	) => Promise<ControlPatchResult>;
};

type ViewLevel = 0 | 1 | 2;
type FieldType = "bool" | "number" | "float" | "text" | "textarea" | "select" | "chips" | "json";

export type FieldDef = {
	readonly path: string;
	readonly group: string;
	readonly level: ViewLevel;
	readonly label: string;
	readonly desc: string;
	readonly type: FieldType;
	readonly options?: readonly { readonly value: string; readonly label: string }[];
	readonly nullable?: boolean;
	readonly effect?: string;
};

export type GroupDef = {
	readonly id: string;
	readonly label: string;
	readonly prefix: string;
	readonly note: string;
};

/** Groups in the left navigation and the order they render in. */
export const PROJECT_GROUPS: readonly GroupDef[] = [
	{ id: "planning", label: "Planning", prefix: "planning", note: "Task defaults and graph guards." },
	{
		id: "scheduling",
		label: "Scheduling",
		prefix: "scheduling",
		note: "Concurrency, leases, priority and isolation.",
	},
	{ id: "context", label: "Context", prefix: "context", note: "Context budget and model overrides." },
	{
		id: "compaction",
		label: "Compaction",
		prefix: "context.compaction",
		note: "Summary instructions and compaction policy.",
	},
	{
		id: "prompt",
		label: "Prompt",
		prefix: "context.prompt",
		note: "What the reinjected prompt section shows and how long it is.",
	},
	{
		id: "delegation",
		label: "Delegation",
		prefix: "delegation",
		note: "Delegation defaults, role templates and package contents.",
	},
	{
		id: "modelRouting",
		label: "Model routing",
		prefix: "modelRouting",
		note: "Model references for delegated roles; empty uses the session model.",
	},
	{
		id: "validation",
		label: "Verification",
		prefix: "validation",
		note: "Evidence, independent verifiers, corrective work and commands.",
	},
	{
		id: "budgets",
		label: "Budgets",
		prefix: "budgets",
		note: "Limits on tokens, cost, time, attempts and compaction.",
	},
	{ id: "recovery", label: "Recovery", prefix: "recovery", note: "Recovery policies, checkpoints and the journal." },
	{
		id: "knowledge",
		label: "Knowledge",
		prefix: "knowledge",
		note: "Knowledge kinds, size bounds and consolidation.",
	},
	{
		id: "observability",
		label: "Observability",
		prefix: "observability",
		note: "Pill contents, notices and journal length.",
	},
	{ id: "advanced", label: "Advanced & raw", prefix: "", note: "Raw project JSON, import/export and reset." },
];

const VERIFIERS = [
	{ value: "off", label: "Off" },
	{ value: "optional", label: "Optional" },
	{ value: "critical", label: "Critical" },
	{ value: "high", label: "High+" },
];
const PRIORITIES = [
	{ value: "critical", label: "critical" },
	{ value: "high", label: "high" },
	{ value: "normal", label: "normal" },
	{ value: "low", label: "low" },
];

/** The whole field catalog: every editable project setting, its group, level and control. */
export const PROJECT_FIELDS: readonly FieldDef[] = [
	// planning
	{
		path: "planning.defaultTaskPriority",
		group: "planning",
		level: 0,
		type: "select",
		options: PRIORITIES,
		label: "Default task priority",
		desc: "Priority new tasks get when task_add omits one.",
	},
	{
		path: "planning.requireAcceptanceCriteria",
		group: "planning",
		level: 0,
		type: "bool",
		label: "Require acceptance criteria",
		desc: "task_add refuses a task without at least one acceptance criterion.",
	},
	{
		path: "planning.defaultTokenBudget",
		group: "planning",
		level: 1,
		type: "number",
		nullable: true,
		label: "Default task token budget",
		desc: "Per-task token budget when task_add omits one; empty means unlimited.",
	},
	{
		path: "planning.maxTasksPerAdd",
		group: "planning",
		level: 1,
		type: "number",
		label: "Max tasks per task_add",
		desc: "How many tasks one task_add call may add.",
	},
	{
		path: "planning.maxTasksPerGraph",
		group: "planning",
		level: 1,
		type: "number",
		nullable: true,
		label: "Max tasks per graph",
		desc: "Refuses task_add past this total; empty means unlimited.",
	},
	{
		path: "planning.maxOpenTasks",
		group: "planning",
		level: 1,
		type: "number",
		nullable: true,
		label: "Max open tasks",
		desc: "Refuses new tasks past this many open ones; empty means unlimited.",
	},
	{
		path: "planning.requireRequiredArtifacts",
		group: "planning",
		level: 1,
		type: "bool",
		label: "Require required artifacts",
		desc: "task_add refuses required_artifacts that are empty or relative outside the folder.",
	},
	{
		path: "planning.allowCancelledDependency",
		group: "planning",
		level: 2,
		type: "bool",
		label: "Allow cancelled dependency",
		desc: "Dependencies on cancelled tasks satisfy the dependency; off treats them as blockers.",
	},
	// scheduling
	{
		path: "scheduling.maxConcurrentAgents",
		group: "scheduling",
		level: 0,
		type: "number",
		label: "Max concurrent agents",
		desc: "Concurrent delegation slots; capped by the place policy.",
		effect: "Applies to the next delegation",
	},
	{
		path: "scheduling.leaseMinutes",
		group: "scheduling",
		level: 0,
		type: "number",
		label: "Lease (minutes)",
		desc: "How long a claimed task lease lasts; expired leases recover per recovery.leaseExpiryPolicy.",
	},
	{
		path: "scheduling.leaseRenewal",
		group: "scheduling",
		level: 1,
		type: "bool",
		label: "Renew lease while the agent works",
		desc: "Renews a delegated task's lease when agents() syncs a running agent.",
	},
	{
		path: "scheduling.useCriticalPath",
		group: "scheduling",
		level: 1,
		type: "bool",
		label: "Critical path ordering",
		desc: "Prefer tasks on the longest dependency chain when priorities tie.",
	},
	{
		path: "scheduling.criticalPathWeight",
		group: "scheduling",
		level: 1,
		type: "float",
		label: "Critical path weight",
		desc: "How much critical-path length boosts a task's score.",
	},
	{
		path: "scheduling.priorityOrder",
		group: "scheduling",
		level: 2,
		type: "chips",
		label: "Priority order",
		desc: "Order in which priorities are scheduled, highest first (comma separated).",
	},
	{
		path: "scheduling.roleConcurrency",
		group: "scheduling",
		level: 2,
		type: "json",
		label: "Per-role limits",
		desc: 'Maximum concurrent agents per role, e.g. {"reviewer": 1}.',
	},
	{
		path: "scheduling.worktreeIsolation.enabled",
		group: "scheduling",
		level: 2,
		type: "bool",
		label: "Worktree isolation (experimental)",
		desc: "When implemented, gives implementation delegations their own Git worktree.",
	},
	{
		path: "scheduling.worktreeIsolation.branchPrefix",
		group: "scheduling",
		level: 2,
		type: "text",
		label: "Worktree branch prefix",
		desc: "Branch name prefix for isolated worktrees.",
	},
	{
		path: "scheduling.worktreeIsolation.requireIntegrationTask",
		group: "scheduling",
		level: 2,
		type: "bool",
		label: "Require integration task",
		desc: "Requires an integration task before merge tasks depend on isolated work.",
	},
	// context
	{
		path: "context.targetCeilingTokens",
		group: "context",
		level: 0,
		type: "number",
		label: "Context ceiling (tokens)",
		desc: "Cap on the effective context budget; a smaller model window still wins.",
	},
	{
		path: "context.softRatio",
		group: "context",
		level: 0,
		type: "float",
		label: "Soft compaction ratio",
		desc: "At this share of the effective budget compaction is recommended.",
	},
	{
		path: "context.hardRatio",
		group: "context",
		level: 1,
		type: "float",
		label: "Hard compaction ratio",
		desc: "At this share compaction is required before the next step.",
	},
	{
		path: "context.reservedOutputTokens",
		group: "context",
		level: 1,
		type: "number",
		label: "Reserved output tokens",
		desc: "Subtracted from the ceiling for the answer.",
	},
	{
		path: "context.reinjectionTokens",
		group: "context",
		level: 1,
		type: "number",
		label: "Reinjection tokens",
		desc: "Subtracted from the ceiling for the reinjected conductor section.",
	},
	{
		path: "context.safetyMarginTokens",
		group: "context",
		level: 1,
		type: "number",
		label: "Safety margin tokens",
		desc: "Subtracted from the ceiling as a margin.",
	},
	{
		path: "context.estimateCharsPerToken",
		group: "context",
		level: 2,
		type: "float",
		label: "Chars per token",
		desc: "Rough characters-per-token estimate used for context observed from text.",
	},
	{
		path: "context.modelOverrides",
		group: "context",
		level: 2,
		type: "json",
		label: "Per-model context overrides",
		desc: "Array of { match, contextWindow, ceiling, softRatio, hardRatio } overrides.",
	},
	// compaction
	{
		path: "context.compaction.instructions",
		group: "compaction",
		level: 1,
		type: "textarea",
		label: "Compaction summary instructions",
		desc: "Extra focus sent to Durable's summarizer on every compaction.",
		effect: "Applies to the next compaction",
	},
	{
		path: "context.compaction.preserveTopics",
		group: "compaction",
		level: 1,
		type: "chips",
		label: "Preserve topics",
		desc: "Topics the summary and repaired context must keep (comma separated).",
	},
	{
		path: "context.compaction.keepRecentTokens",
		group: "compaction",
		level: 2,
		type: "number",
		nullable: true,
		label: "Keep recent tokens",
		desc: "Minimum recent tokens kept verbatim; empty leaves Durable's policy.",
	},
	{
		path: "context.compaction.reserveTokens",
		group: "compaction",
		level: 2,
		type: "number",
		nullable: true,
		label: "Compaction reserve tokens",
		desc: "Tokens reserved for compaction output; empty leaves Durable's policy.",
	},
	{
		path: "context.compaction.backgroundTokens",
		group: "compaction",
		level: 2,
		type: "number",
		nullable: true,
		label: "Background compaction threshold",
		desc: "Tokens at which background compaction runs; empty leaves Durable's policy.",
	},
	// prompt
	{
		path: "context.prompt.maxChars",
		group: "prompt",
		level: 1,
		type: "number",
		label: "Max prompt section characters",
		desc: "Hard bound on the reinjected conductor section.",
		effect: "Applies to the next request's prompt",
	},
	{
		path: "context.prompt.maxObjectiveChars",
		group: "prompt",
		level: 1,
		type: "number",
		label: "Max objective characters",
		desc: "The objective is truncated to this many characters in the prompt.",
	},
	{
		path: "context.prompt.maxOpenTasks",
		group: "prompt",
		level: 1,
		type: "number",
		label: "Max open tasks listed",
		desc: "How many open tasks the prompt lists.",
	},
	{
		path: "context.prompt.maxAgents",
		group: "prompt",
		level: 1,
		type: "number",
		label: "Max agents listed",
		desc: "How many active agents the prompt lists.",
	},
	{
		path: "context.prompt.maxVerifiedKnowledge",
		group: "prompt",
		level: 1,
		type: "number",
		label: "Max verified knowledge entries",
		desc: "How many verified knowledge entries the prompt shows.",
	},
	{
		path: "context.prompt.showAssumptionCount",
		group: "prompt",
		level: 1,
		type: "bool",
		label: "Show assumption count",
		desc: "Adds one line counting unverified assumptions.",
	},
	{
		path: "context.prompt.blocks.skill",
		group: "prompt",
		level: 2,
		type: "bool",
		label: "Prompt block: skill",
		desc: "Show the conductor how-to block.",
	},
	{
		path: "context.prompt.blocks.objective",
		group: "prompt",
		level: 2,
		type: "bool",
		label: "Prompt block: objective",
		desc: "Show the objective.",
	},
	{
		path: "context.prompt.blocks.acceptanceCriteria",
		group: "prompt",
		level: 2,
		type: "bool",
		label: "Prompt block: acceptance criteria",
		desc: "Show the objective's acceptance criteria.",
	},
	{
		path: "context.prompt.blocks.constraints",
		group: "prompt",
		level: 2,
		type: "bool",
		label: "Prompt block: constraints",
		desc: "Show the constraints.",
	},
	{
		path: "context.prompt.blocks.phase",
		group: "prompt",
		level: 2,
		type: "bool",
		label: "Prompt block: phase",
		desc: "Show the phase.",
	},
	{
		path: "context.prompt.blocks.checkpoint",
		group: "prompt",
		level: 2,
		type: "bool",
		label: "Prompt block: checkpoint",
		desc: "Show the latest checkpoint id.",
	},
	{
		path: "context.prompt.blocks.counts",
		group: "prompt",
		level: 2,
		type: "bool",
		label: "Prompt block: counts",
		desc: "Show tasks per status.",
	},
	{
		path: "context.prompt.blocks.tasks",
		group: "prompt",
		level: 2,
		type: "bool",
		label: "Prompt block: tasks",
		desc: "Show active tasks.",
	},
	{
		path: "context.prompt.blocks.agents",
		group: "prompt",
		level: 2,
		type: "bool",
		label: "Prompt block: agents",
		desc: "Show active agents.",
	},
	{
		path: "context.prompt.blocks.knowledge",
		group: "prompt",
		level: 2,
		type: "bool",
		label: "Prompt block: knowledge",
		desc: "Show verified knowledge.",
	},
	{
		path: "context.prompt.blocks.nextActions",
		group: "prompt",
		level: 2,
		type: "bool",
		label: "Prompt block: next actions",
		desc: "Show the next actions.",
	},
	{
		path: "context.prompt.blocks.context",
		group: "prompt",
		level: 2,
		type: "bool",
		label: "Prompt block: context",
		desc: "Show the context usage line.",
	},
	// delegation
	{
		path: "delegation.waitByDefault",
		group: "delegation",
		level: 0,
		type: "bool",
		label: "Wait for delegated agents by default",
		desc: "delegate waits until the agent ends unless wait: false is passed.",
	},
	{
		path: "delegation.defaultPersistenceMode",
		group: "delegation",
		level: 1,
		type: "select",
		options: [
			{ value: "ephemeral", label: "ephemeral" },
			{ value: "persistent", label: "persistent" },
		],
		label: "Default persistence mode",
		desc: "Whether delegated agents are archived after use.",
		effect: "Applies to the next delegation",
	},
	{
		path: "delegation.defaultContextMode",
		group: "delegation",
		level: 1,
		type: "select",
		options: [
			{ value: "fresh", label: "fresh" },
			{ value: "fork", label: "fork" },
		],
		label: "Default context mode",
		desc: "Fresh context or a fork of the conversation.",
		effect: "Applies to the next delegation",
	},
	{
		path: "delegation.autoArchiveEphemeral",
		group: "delegation",
		level: 1,
		type: "bool",
		label: "Auto-archive ephemeral agents",
		desc: "Archives an ephemeral agent once its result arrives.",
	},
	{
		path: "delegation.defaultTools",
		group: "delegation",
		level: 2,
		type: "chips",
		nullable: true,
		label: "Default tools",
		desc: "Tool names granted to delegated agents when delegate omits tools; empty means the role default.",
	},
	{
		path: "delegation.maxInstructionsChars",
		group: "delegation",
		level: 2,
		type: "number",
		label: "Max delegation instructions characters",
		desc: "Upper bound on instructions passed to delegate.",
	},
	{
		path: "delegation.roles",
		group: "delegation",
		level: 2,
		type: "json",
		label: "Role templates",
		desc: "Array of { role, match, instructions, model, tools, persistenceMode } templates.",
	},
	{
		path: "delegation.contextPackage.constraints",
		group: "delegation",
		level: 2,
		type: "bool",
		label: "Context package: constraints",
		desc: "Include applicable constraints.",
	},
	{
		path: "delegation.contextPackage.decisions",
		group: "delegation",
		level: 2,
		type: "number",
		label: "Context package: decisions",
		desc: "How many architectural decision entries to include.",
	},
	{
		path: "delegation.contextPackage.verifiedKnowledge",
		group: "delegation",
		level: 2,
		type: "number",
		label: "Context package: verified knowledge",
		desc: "How many verified knowledge entries to include.",
	},
	{
		path: "delegation.contextPackage.dependencies",
		group: "delegation",
		level: 2,
		type: "bool",
		label: "Context package: dependencies",
		desc: "Include dependency summaries.",
	},
	{
		path: "delegation.contextPackage.requiredArtifacts",
		group: "delegation",
		level: 2,
		type: "bool",
		label: "Context package: required artifacts",
		desc: "Include the required artifacts contract.",
	},
	{
		path: "delegation.contextPackage.resultContract",
		group: "delegation",
		level: 2,
		type: "bool",
		label: "Context package: result contract",
		desc: "Include the expected result format.",
	},
	{
		path: "delegation.contextPackage.entryLimitChars",
		group: "delegation",
		level: 2,
		type: "number",
		label: "Context package entry limit",
		desc: "Maximum characters per knowledge or decision entry.",
	},
	// model routing
	{
		path: "modelRouting.light",
		group: "modelRouting",
		level: 1,
		type: "text",
		nullable: true,
		label: "Light model",
		desc: "provider/modelId for extraction, formatting and low-priority work; empty uses the session model.",
		effect: "Applies to the next delegation",
	},
	{
		path: "modelRouting.general",
		group: "modelRouting",
		level: 1,
		type: "text",
		nullable: true,
		label: "General model",
		desc: "provider/modelId for bounded implementation tasks.",
	},
	{
		path: "modelRouting.reasoning",
		group: "modelRouting",
		level: 1,
		type: "text",
		nullable: true,
		label: "Reasoning model",
		desc: "provider/modelId for architecture, planning and difficult debugging.",
	},
	{
		path: "modelRouting.verification",
		group: "modelRouting",
		level: 1,
		type: "text",
		nullable: true,
		label: "Verification model",
		desc: "provider/modelId for verification, review, test and audit roles.",
	},
	// validation
	{
		path: "validation.independentVerifier",
		group: "validation",
		level: 0,
		type: "select",
		options: VERIFIERS,
		label: "Independent verifier",
		desc: "The highest priority needing a separate verifier's PASS; capped by place policy.",
		effect: "Applies to the next validation",
	},
	{
		path: "validation.minEvidenceItems",
		group: "validation",
		level: 1,
		type: "number",
		label: "Minimum evidence items",
		desc: "How many evidence items must meet the minimum length for a PASS.",
	},
	{
		path: "validation.minEvidenceChars",
		group: "validation",
		level: 1,
		type: "number",
		label: "Minimum evidence length",
		desc: "Minimum characters per qualifying evidence item.",
	},
	{
		path: "validation.requireCriteriaForPass",
		group: "validation",
		level: 1,
		type: "bool",
		label: "Require criteria for pass",
		desc: "A PASS records criterion evidence; off allows a bare PASS.",
	},
	{
		path: "validation.checkRequiredArtifacts",
		group: "validation",
		level: 1,
		type: "bool",
		label: "Check required artifacts",
		desc: "validate requires every required artifact to exist on disk.",
	},
	{
		path: "validation.allowSelfValidation",
		group: "validation",
		level: 1,
		type: "bool",
		label: "Allow self-validation",
		desc: "Off refuses a validator equal to the task's agent unless a separate verifier passes.",
	},
	{
		path: "validation.correctiveTask.enabled",
		group: "validation",
		level: 1,
		type: "bool",
		label: "Corrective tasks",
		desc: "Create a corrective task when attempts run out on a rejected validation.",
	},
	{
		path: "validation.correctiveTask.maxAttempts",
		group: "validation",
		level: 2,
		type: "number",
		label: "Corrective task attempts",
		desc: "Attempts the corrective task gets.",
	},
	{
		path: "validation.correctiveTask.priority",
		group: "validation",
		level: 2,
		type: "select",
		options: PRIORITIES,
		label: "Corrective task priority",
		desc: "Priority of the corrective task.",
	},
	{
		path: "validation.commands",
		group: "validation",
		level: 2,
		type: "json",
		label: "Validation commands",
		desc: "Array of { name, command, required, timeoutMs }; needs Allow validation commands in the place policy.",
	},
	{
		path: "validation.commandTimeoutMs",
		group: "validation",
		level: 2,
		type: "number",
		label: "Command timeout (ms)",
		desc: "Default timeout for validation commands.",
	},
	// budgets
	{
		path: "budgets.maxAttempts",
		group: "budgets",
		level: 0,
		type: "number",
		label: "Default attempts per task",
		desc: "Attempts a new task gets when task_add omits max_attempts.",
	},
	{
		path: "budgets.maxTotalTokens",
		group: "budgets",
		level: 1,
		type: "number",
		nullable: true,
		label: "Total token budget",
		desc: "Maximum tokens spent across the objective; empty means unlimited.",
		effect: "Applies to new and running objectives",
	},
	{
		path: "budgets.maxTaskTokens",
		group: "budgets",
		level: 1,
		type: "number",
		nullable: true,
		label: "Per-task token budget",
		desc: "Maximum tokens spent on one task; empty means unlimited.",
	},
	{
		path: "budgets.maxAgentTokens",
		group: "budgets",
		level: 1,
		type: "number",
		nullable: true,
		label: "Per-agent token budget",
		desc: "Maximum tokens spent by one delegated agent; empty means unlimited.",
	},
	{
		path: "budgets.maxCostUsd",
		group: "budgets",
		level: 1,
		type: "number",
		nullable: true,
		label: "Maximum cost (USD)",
		desc: "Stops work when reliable cost reaches this amount; empty means unlimited.",
	},
	{
		path: "budgets.maxExecutionMs",
		group: "budgets",
		level: 1,
		type: "number",
		nullable: true,
		label: "Maximum execution time (ms)",
		desc: "Wall-clock limit for the objective; empty means unlimited.",
	},
	{
		path: "budgets.maxCompactions",
		group: "budgets",
		level: 1,
		type: "number",
		nullable: true,
		label: "Maximum compactions",
		desc: "How many compactions the objective may run; empty means unlimited.",
	},
	{
		path: "budgets.maxDelegationDepth",
		group: "budgets",
		level: 2,
		type: "number",
		label: "Maximum delegation depth",
		desc: "How deep delegation may nest.",
	},
	{
		path: "budgets.softWarningRatio",
		group: "budgets",
		level: 1,
		type: "float",
		label: "Budget warning ratio",
		desc: "At this share of any limit status, the pill and notices warn once.",
	},
	{
		path: "budgets.onExhaustion",
		group: "budgets",
		level: 1,
		type: "select",
		options: [
			{ value: "suspend", label: "suspend" },
			{ value: "finishCurrent", label: "finishCurrent" },
		],
		label: "On budget exhaustion",
		desc: "Suspend at once, or let the running task finish before suspending.",
	},
	{
		path: "budgets.suspendOnCostOverflow",
		group: "budgets",
		level: 1,
		type: "bool",
		label: "Suspend on cost overflow",
		desc: "Suspends when reliable cost reaches budgets.maxCostUsd.",
	},
	// recovery
	{
		path: "recovery.autoRecoverOnOpen",
		group: "recovery",
		level: 1,
		type: "bool",
		label: "Auto-recover on open",
		desc: "Runs recovery on the next tool call if a lease expired or a compaction was interrupted.",
	},
	{
		path: "recovery.leaseExpiryPolicy",
		group: "recovery",
		level: 1,
		type: "select",
		options: [
			{ value: "release", label: "release" },
			{ value: "fail", label: "fail" },
			{ value: "keepBlocked", label: "keepBlocked" },
		],
		label: "Lease expiry policy",
		desc: "What recovery does with a task whose lease expired.",
	},
	{
		path: "recovery.interruptedCompaction",
		group: "recovery",
		level: 1,
		type: "select",
		options: [
			{ value: "countFailed", label: "countFailed" },
			{ value: "keepPending", label: "keepPending" },
		],
		label: "Interrupted compaction",
		desc: "Count it failed, or keep it pending for the next compact call.",
	},
	{
		path: "recovery.autoContinueAfterRecover",
		group: "recovery",
		level: 2,
		type: "bool",
		label: "Auto-continue after recover",
		desc: "After recovery the agent keeps working instead of waiting for a person.",
	},
	{
		path: "recovery.checkpointOn.taskCreated",
		group: "recovery",
		level: 1,
		type: "bool",
		label: "Checkpoint on task created",
		desc: "Write a checkpoint after task_add.",
	},
	{
		path: "recovery.checkpointOn.taskCompleted",
		group: "recovery",
		level: 1,
		type: "bool",
		label: "Checkpoint on task completed",
		desc: "Write a checkpoint after a validated completion.",
	},
	{
		path: "recovery.checkpointOn.taskFailed",
		group: "recovery",
		level: 1,
		type: "bool",
		label: "Checkpoint on task failed",
		desc: "Write a checkpoint after a task fails.",
	},
	{
		path: "recovery.checkpointOn.delegation",
		group: "recovery",
		level: 1,
		type: "bool",
		label: "Checkpoint on delegation",
		desc: "Write a checkpoint after delegate.",
	},
	{
		path: "recovery.checkpointOn.settingsChange",
		group: "recovery",
		level: 1,
		type: "bool",
		label: "Checkpoint on settings change",
		desc: "Write a checkpoint after a configuration change.",
	},
	{
		path: "recovery.maxCheckpoints",
		group: "recovery",
		level: 1,
		type: "number",
		label: "Maximum checkpoints",
		desc: "How many checkpoints to keep; older ones are pruned.",
	},
	{
		path: "recovery.periodicCheckpointMinutes",
		group: "recovery",
		level: 2,
		type: "number",
		nullable: true,
		label: "Periodic checkpoint (minutes)",
		desc: "Write a checkpoint this often while work runs; empty disables.",
	},
	{
		path: "recovery.journalRetentionDays",
		group: "recovery",
		level: 2,
		type: "number",
		nullable: true,
		label: "Journal retention (days)",
		desc: "Trim journal events older than this on recovery; empty keeps all.",
	},
	{
		path: "recovery.journalLevel",
		group: "recovery",
		level: 2,
		type: "select",
		options: [
			{ value: "minimal", label: "minimal" },
			{ value: "standard", label: "standard" },
			{ value: "verbose", label: "verbose" },
		],
		label: "Journal level",
		desc: "How much the journal records.",
	},
	{
		path: "recovery.resultRetention",
		group: "recovery",
		level: 2,
		type: "select",
		options: [
			{ value: "keep", label: "keep" },
			{ value: "archiveAfterDays", label: "archiveAfterDays" },
		],
		label: "Result retention",
		desc: "Whether result documents are kept or archived after some days.",
	},
	{
		path: "recovery.resultRetentionDays",
		group: "recovery",
		level: 2,
		type: "number",
		nullable: true,
		label: "Result retention days",
		desc: "Days before results are archived when resultRetention is archiveAfterDays.",
	},
	// knowledge
	{
		path: "knowledge.kindsEnabled",
		group: "knowledge",
		level: 1,
		type: "chips",
		label: "Enabled knowledge kinds",
		desc: "Kinds the knowledge tool accepts (comma separated).",
	},
	{
		path: "knowledge.maxContentChars",
		group: "knowledge",
		level: 1,
		type: "number",
		label: "Max knowledge content characters",
		desc: "Upper bound on a knowledge entry's content.",
	},
	{
		path: "knowledge.showAssumptionsInPrompt",
		group: "knowledge",
		level: 1,
		type: "bool",
		label: "Show assumptions in prompt",
		desc: "Mention assumptions in the reinjected prompt.",
	},
	{
		path: "knowledge.consolidation.enabled",
		group: "knowledge",
		level: 2,
		type: "bool",
		label: "Knowledge consolidation (experimental)",
		desc: "When implemented, periodically proposes merges and supersessions (never auto-verifies).",
	},
	{
		path: "knowledge.consolidation.everyNEntries",
		group: "knowledge",
		level: 2,
		type: "number",
		label: "Consolidate every N entries",
		desc: "How many new knowledge entries trigger a consolidation pass.",
	},
	{
		path: "knowledge.consolidation.model",
		group: "knowledge",
		level: 2,
		type: "text",
		nullable: true,
		label: "Consolidation model",
		desc: "provider/modelId for consolidation; empty uses the session model.",
	},
	// observability
	{
		path: "observability.showPill",
		group: "observability",
		level: 1,
		type: "bool",
		label: "Show pill above the composer",
		desc: "Whether the Conductor pill is shown in the session.",
	},
	{
		path: "observability.pillDetails.phase",
		group: "observability",
		level: 1,
		type: "bool",
		label: "Pill: phase",
		desc: "Show the phase in the pill.",
	},
	{
		path: "observability.pillDetails.progress",
		group: "observability",
		level: 1,
		type: "bool",
		label: "Pill: progress",
		desc: "Show done/total task progress in the pill.",
	},
	{
		path: "observability.pillDetails.context",
		group: "observability",
		level: 1,
		type: "bool",
		label: "Pill: context",
		desc: "Show context usage percentage in the pill.",
	},
	{
		path: "observability.pillDetails.budget",
		group: "observability",
		level: 1,
		type: "bool",
		label: "Pill: budget",
		desc: "Show budget exhaustion or warning in the pill.",
	},
	{
		path: "observability.notifyOn.budgetWarning",
		group: "observability",
		level: 2,
		type: "bool",
		label: "Notify: budget warning",
		desc: "Notify when a soft budget warning fires.",
	},
	{
		path: "observability.notifyOn.budgetExhausted",
		group: "observability",
		level: 2,
		type: "bool",
		label: "Notify: budget exhausted",
		desc: "Notify when a budget is exhausted.",
	},
	{
		path: "observability.notifyOn.taskFailed",
		group: "observability",
		level: 2,
		type: "bool",
		label: "Notify: task failed",
		desc: "Notify when a task fails.",
	},
	{
		path: "observability.notifyOn.validationFailed",
		group: "observability",
		level: 2,
		type: "bool",
		label: "Notify: validation failed",
		desc: "Notify when a validation rejects.",
	},
	{
		path: "observability.notifyOn.compactionFailed",
		group: "observability",
		level: 2,
		type: "bool",
		label: "Notify: compaction failed",
		desc: "Notify when a compaction fails.",
	},
	{
		path: "observability.notifyOn.objectiveComplete",
		group: "observability",
		level: 2,
		type: "bool",
		label: "Notify: objective complete",
		desc: "Notify when the objective completes.",
	},
	{
		path: "observability.notifyOn.recoveryFindings",
		group: "observability",
		level: 2,
		type: "bool",
		label: "Notify: recovery findings",
		desc: "Notify when recovery has findings.",
	},
	{
		path: "observability.verboseToolCards",
		group: "observability",
		level: 2,
		type: "bool",
		label: "Verbose tool cards",
		desc: "Show more detail in the agents' conductor tool cards.",
	},
	{
		path: "observability.journalInPanel",
		group: "observability",
		level: 2,
		type: "number",
		label: "Journal events in panel",
		desc: "How many recent journal events the Journal tab loads.",
	},
	// top-level
	{
		path: "autoContinue",
		group: "advanced",
		level: 1,
		type: "bool",
		label: "Auto-continue",
		desc: "The agent continues until the objective is verified, a person is needed or work is blocked.",
	},
];

/** Reads a dotted path out of the config. */
export function readPath(config: unknown, path: string): unknown {
	let current: unknown = config;
	for (const part of path.split(".")) {
		if (current === null || typeof current !== "object") return undefined;
		current = (current as Record<string, unknown>)[part];
	}
	return current;
}

/** Builds a nested patch from a dotted path and value. */
export function patchAt(path: string, value: unknown): Record<string, unknown> {
	const parts = path.split(".");
	const root: Record<string, unknown> = {};
	let current = root;
	for (let index = 0; index < parts.length - 1; index++) {
		const next: Record<string, unknown> = {};
		current[parts[index]!] = next;
		current = next;
	}
	current[parts[parts.length - 1]!] = value;
	return root;
}

/** Builds a nested patch setting every changed path to its before (or after) value. */
export function patchFromChanges(
	changes: readonly { readonly path: string; readonly before: unknown; readonly after: unknown }[],
	side: "before" | "after",
): Record<string, unknown> {
	let patch: Record<string, unknown> = {};
	for (const change of changes) {
		patch = mergeDeep(patch, patchAt(change.path, change[side]));
	}
	return patch;
}

function mergeDeep(a: Record<string, unknown>, b: Record<string, unknown>): Record<string, unknown> {
	const out: Record<string, unknown> = { ...a };
	for (const [key, value] of Object.entries(b)) {
		const left = out[key];
		if (
			value !== null &&
			typeof value === "object" &&
			!Array.isArray(value) &&
			left !== null &&
			typeof left === "object" &&
			!Array.isArray(left)
		) {
			out[key] = mergeDeep(left as Record<string, unknown>, value as Record<string, unknown>);
		} else {
			out[key] = value;
		}
	}
	return out;
}

function formatValue(value: unknown): string {
	if (value === null || value === undefined) return "none";
	if (typeof value === "string") return value === "" ? "(empty)" : value;
	return JSON.stringify(value);
}

/** One row for an editable field. */
function FieldRow({
	field,
	value,
	clamped,
	effectiveValue,
	onSave,
	disabled,
}: {
	readonly field: FieldDef;
	readonly value: unknown;
	readonly clamped: ControlView["clamped"][number] | undefined;
	readonly effectiveValue: unknown;
	readonly onSave: (value: unknown) => void;
	readonly disabled: boolean;
}) {
	const [draft, setDraft] = useState("");
	const shown = useMemo(() => {
		if (field.type === "chips" && Array.isArray(value)) return value.join(", ");
		if (field.type === "json") return JSON.stringify(value ?? null, null, 2);
		return value === null || value === undefined ? "" : String(value);
	}, [field.type, value]);
	useEffect(() => setDraft(shown), [shown]);
	const { t } = useMessages(messages);
	const [localError, setLocalError] = useState<string | undefined>(undefined);
	const dirty = draft !== shown;
	const note = clamped
		? `${field.desc} · Capped at ${formatValue(clamped.effective)} by place policy: ${clamped.why}`
		: field.effect !== undefined && value !== effectiveValue
			? `${field.desc} · Effective: ${formatValue(effectiveValue)}`
			: field.effect !== undefined
				? `${field.desc} · ${field.effect}`
				: field.desc;
	const data: Record<string, string> = { "data-orch-field": field.path };
	if (clamped !== undefined) data["data-orch-clamped"] = "true";
	const commit = (): void => {
		if (disabled || !dirty) return;
		setLocalError(undefined);
		if (field.type === "number" || field.type === "float") {
			if (draft.trim() === "" && field.nullable) {
				onSave(null);
				return;
			}
			const num = Number(draft.trim());
			if (!Number.isFinite(num)) {
				setLocalError(t("settingsEnterNumber"));
				return;
			}
			onSave(num);
			return;
		}
		if (field.type === "chips") {
			const list = draft
				.split(",")
				.map((item) => item.trim())
				.filter((item) => item !== "");
			onSave(field.nullable && list.length === 0 ? null : list);
			return;
		}
		if (field.type === "json") {
			try {
				const parsed = JSON.parse(draft);
				onSave(parsed);
			} catch (error) {
				setLocalError(t("settingsInvalidJson", (error as Error).message));
			}
			return;
		}
		if (field.type === "text" && field.nullable) {
			onSave(draft.trim() === "" ? null : draft);
			return;
		}
		if (field.type === "textarea") {
			onSave(draft);
			return;
		}
		onSave(draft);
	};
	if (field.type === "bool") {
		return (
			<SwitchRow
				checked={value === true}
				data={data}
				description={note}
				disabled={disabled}
				label={field.label}
				onChange={(on) => onSave(on)}
			/>
		);
	}
	if (field.type === "select") {
		return (
			<PickRow
				data={data}
				description={note}
				label={field.label}
				onPick={disabled ? undefined : (picked) => onSave(picked)}
				options={field.options ?? []}
				value={String(value ?? "")}
			/>
		);
	}
	if (field.type === "textarea" || field.type === "json" || field.type === "chips") {
		return (
			<ValueRow
				data={data}
				description={localError ?? note}
				label={field.label}
				value={
					<span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
						<textarea
							data-orch-input={field.path}
							disabled={disabled}
							onChange={(event) => setDraft(event.target.value)}
							rows={field.type === "json" ? 5 : 2}
							spellCheck={false}
							style={{
								width: "min(26rem, 55vw)",
								font: field.type === "json" ? "0.85em monospace" : undefined,
							}}
							value={draft}
						/>
						{dirty && !disabled ? (
							<Button data-orch-save={field.path} disabled={disabled} hierarchy="secondary" onClick={commit}>
								Save
							</Button>
						) : null}
					</span>
				}
			/>
		);
	}
	return (
		<InputRow
			data={data}
			description={localError ?? note}
			end={
				dirty && !disabled ? (
					<Button data-orch-save={field.path} disabled={disabled} hierarchy="secondary" onClick={commit}>
						Save
					</Button>
				) : undefined
			}
			label={field.label}
			onChange={disabled ? () => undefined : setDraft}
			onSubmit={commit}
			placeholder={field.nullable ? "none" : undefined}
			value={draft}
		/>
	);
}

type ConfirmState =
	| { readonly kind: "preset"; readonly profile: PresetName; readonly changes: number }
	| { readonly kind: "reset"; readonly scope: "group" | "all"; readonly path?: string; readonly label: string };

/** The project Settings tab: the deep editor of `.conductor/config.json` through ConductorControl. */
export function ConductorProjectSettings({
	view,
	control,
	onReload,
}: {
	readonly view: ControlView;
	readonly control: SettingsControl;
	readonly onReload: () => Promise<void>;
}) {
	const action = useAction();
	const { t } = useMessages(messages);
	const [level, setLevel] = useState<ViewLevel>(1);
	const [search, setSearch] = useState("");
	const [activeGroup, setActiveGroup] = useState("planning");
	const [error, setError] = useState<string | undefined>(undefined);
	const [notice, setNotice] = useState<string | undefined>(undefined);
	const [lastResult, setLastResult] = useState<ControlPatchResult | undefined>(undefined);
	const [confirm, setConfirm] = useState<ConfirmState | undefined>(undefined);
	const [rawDraft, setRawDraft] = useState("");
	const [exportText, setExportText] = useState<string | undefined>(undefined);
	const [rawEditing, setRawEditing] = useState(false);
	const config = view.config as ConductorConfigShape | null;
	const effective = view.effective as ConductorConfigShape | null;
	const policy = view.policy;
	const clampedByPath = useMemo(() => {
		const map = new Map<string, ControlView["clamped"][number]>();
		for (const entry of view.clamped) map.set(entry.path, entry);
		return map;
	}, [view.clamped]);
	useEffect(() => {
		if (!rawEditing) setRawDraft(config === null ? "" : JSON.stringify(config, null, 2));
	}, [config, rawEditing]);
	const rawChanged = useMemo(() => {
		if (config === null) return [];
		try {
			const parsed = JSON.parse(rawDraft);
			if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return [];
			return configChanges(config, parsed);
		} catch {
			return [];
		}
	}, [config, rawDraft]);
	if (config === null || effective === null) {
		return (
			<Stack data-orch-settings="" gap="xxSmall">
				<RowNote>{t("settingsNotInitialized")}</RowNote>
			</Stack>
		);
	}
	const searchText = search.trim().toLowerCase();
	const visible = PROJECT_FIELDS.filter((field) => {
		if (searchText !== "") {
			return (
				field.label.toLowerCase().includes(searchText) ||
				field.desc.toLowerCase().includes(searchText) ||
				field.path.toLowerCase().includes(searchText)
			);
		}
		return field.level <= level && field.group !== "advanced";
	});
	const clampedResult = lastResult?.clamped ?? [];
	const budget = view.budget as { effectiveBudget?: number; maxConcurrentAgents?: number } | null;
	const run = (task: (ctx: Context) => Promise<void>): void => {
		if (action.pending) return;
		setError(undefined);
		void action.run(async (ctx) => {
			try {
				await task(ctx);
			} catch (caught) {
				setError((caught as Error).message);
				throw caught;
			}
		});
	};
	const afterWrite = async (result: ControlPatchResult, message: string): Promise<void> => {
		setLastResult(result);
		const clampNote = result.clamped.length > 0 ? t("settingsClampedNote", result.clamped.length) : "";
		setNotice(`${message}${clampNote}`);
		await onReload();
	};
	const saveField = (field: FieldDef, value: unknown): void => {
		run(async (ctx) => {
			const result = await control.patch({ change: patchAt(field.path, value), actorNote: field.path }, ctx);
			await afterWrite(result, t("settingsSavedField", field.label));
		});
	};
	const applyProfile = (profile: PresetName): void => {
		const changes = configChanges(config, applyPreset(config, profile)).length;
		setConfirm({ kind: "preset", profile, changes });
	};
	const rawApply = (): void => {
		let parsed: unknown;
		try {
			parsed = JSON.parse(rawDraft);
		} catch (caught) {
			setError(t("settingsInvalidJson", (caught as Error).message));
			return;
		}
		if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
			setError(t("settingsObjectRequired"));
			return;
		}
		const { version: _version, ...change } = parsed as Record<string, unknown>;
		run(async (ctx) => {
			const result = await control.patch({ change, actorNote: "raw JSON" }, ctx);
			setRawEditing(false);
			await afterWrite(result, t("settingsAppliedRaw", result.changes.length));
		});
	};
	const undo = (): void => {
		if (lastResult === undefined || lastResult.changes.length === 0) return;
		const patch = patchFromChanges(lastResult.changes, "before");
		run(async (ctx) => {
			const result = await control.patch({ change: patch, actorNote: "undo" }, ctx);
			setLastResult(undefined);
			setNotice(t("settingsUndone"));
			await onReload();
			void result;
		});
	};
	const groupFields = (groupId: string): readonly FieldDef[] => visible.filter((field) => field.group === groupId);
	const onlySearch = searchText !== "";
	const activeView = onlySearch ? "search" : activeGroup;
	return (
		<Stack data-orch-settings="" gap="xxSmall">
			<div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
				<label>
					<span style={{ marginRight: 6 }}>{t("settingsProfile")}</span>
					<select
						data-orch-preset=""
						onChange={(event) => {
							const value = event.target.value;
							if (value === "economy" || value === "balanced" || value === "thorough") applyProfile(value);
						}}
						value={["economy", "balanced", "thorough"].includes(view.preset) ? view.preset : "custom"}
					>
						{view.preset === "custom" ? <option value="custom">{t("settingsProfileCustom")}</option> : null}
						<option value="economy">Economy</option>
						<option value="balanced">Balanced</option>
						<option value="thorough">Thorough</option>
					</select>
				</label>
				<fieldset
					aria-label={t("settingsLevelLabel")}
					style={{ display: "flex", gap: 4, border: 0, padding: 0, margin: 0 }}
				>
					{([t("settingsLevelBasic"), t("settingsLevelAdvanced"), t("settingsLevelExpert")] as const).map(
						(name, index) => (
							<Button
								aria-pressed={level === index}
								data-orch-level={["basic", "advanced", "expert"][index]}
								hierarchy={level === index ? "secondary" : "tertiary"}
								key={name}
								onClick={() => setLevel(index as ViewLevel)}
							>
								{name}
							</Button>
						),
					)}
				</fieldset>
				<input
					aria-label={t("settingsSearchLabel")}
					data-orch-search=""
					onChange={(event) => setSearch(event.target.value)}
					placeholder={t("settingsSearchPlaceholder")}
					type="search"
					value={search}
				/>
				{notice !== undefined ? (
					<output data-orch-saved="" style={{ color: "var(--semantic-color-text-secondary)" }}>
						{notice}
						{lastResult !== undefined && lastResult.changes.length > 0 ? (
							<Button data-orch-undo="" hierarchy="tertiary" onClick={undo}>
								{t("settingsUndo")}
							</Button>
						) : null}
					</output>
				) : null}
			</div>
			<RowList data={{ "data-orch-computed": "" }}>
				<ValueRow
					data={{ "data-orch-computed-budget": "" }}
					description={t("settingsEffectiveBudgetLine")}
					label={t("settingsEffectiveBudgetLabel")}
					value={t("settingsEffectiveBudgetValue", (budget?.effectiveBudget ?? 0).toLocaleString())}
				/>
				<ValueRow
					data={{ "data-orch-computed-agents": "" }}
					description={t("settingsAgentsLimitLine")}
					label={t("settingsAgentsLimitLabel")}
					value={`${budget?.maxConcurrentAgents ?? effective.scheduling.maxConcurrentAgents}`}
				/>
				<ValueRow
					data={{ "data-orch-computed-folder": "" }}
					description={t("settingsStateFolderLine")}
					label={t("settingsStateFolderLabel")}
					value={t("settingsStateFolderValue", view.configVersion)}
				/>
			</RowList>
			<div style={{ display: "flex", gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
				<nav
					aria-label="Setting groups"
					style={{ minWidth: 150, display: "flex", flexDirection: "column", gap: 2 }}
				>
					{PROJECT_GROUPS.map((group) => (
						<Button
							aria-pressed={activeView === group.id}
							data-orch-group-nav={group.id}
							hierarchy={activeView === group.id ? "secondary" : "tertiary"}
							key={group.id}
							onClick={() => {
								setActiveGroup(group.id);
								setSearch("");
							}}
						>
							{group.label}
						</Button>
					))}
				</nav>
				<div style={{ flex: 1, minWidth: 280, maxHeight: "55vh", overflowY: "auto" }}>
					{visible.length === 0 ? <RowNote>{t("settingsNoMatches")}</RowNote> : null}
					{PROJECT_GROUPS.filter(
						(group) =>
							(group.id === activeGroup || onlySearch) &&
							(group.id !== "advanced" || (level === 2 && !onlySearch)),
					).map((group) => {
						const fields = groupFields(group.id);
						if (fields.length === 0 && group.id !== "advanced") return null;
						return (
							<section data-orch-group={group.id} key={group.id}>
								<RowHeading>{group.label}</RowHeading>
								<RowNote>{group.note}</RowNote>
								{level >= 1 && !onlySearch && group.prefix !== "" ? (
									<Button
										data-orch-reset-group={group.id}
										hierarchy="tertiary"
										onClick={() =>
											setConfirm({
												kind: "reset",
												scope: "group",
												path: group.prefix,
												label: group.label,
											})
										}
									>
										{t("settingsResetGroup")}
									</Button>
								) : null}
								<RowList data={{ "data-orch-group-list": group.id }}>
									{fields.map((field) => (
										<FieldRow
											clamped={clampedByPath.get(field.path)}
											disabled={action.pending}
											effectiveValue={readPath(effective, field.path)}
											field={field}
											key={field.path}
											onSave={(value) => saveField(field, value)}
											value={readPath(config, field.path)}
										/>
									))}
								</RowList>
								{group.id === "advanced" && level === 2 ? (
									<RowList data={{ "data-orch-raw": "" }}>
										<ValueRow
											data={{ "data-orch-raw-row": "" }}
											description={`${t("settingsRawLine", rawChanged.length)} ${error ?? ""}`}
											label={t("settingsRawLabel")}
											value={
												<span
													style={{
														display: "flex",
														flexDirection: "column",
														alignItems: "flex-end",
														gap: 6,
													}}
												>
													<textarea
														data-orch-raw-textarea=""
														onChange={(event) => {
															setRawEditing(true);
															setRawDraft(event.target.value);
														}}
														onFocus={() => setRawEditing(true)}
														rows={10}
														spellCheck={false}
														style={{
															width: "min(32rem, 60vw)",
															fontFamily: "monospace",
															fontSize: "0.85em",
														}}
														value={rawDraft}
													/>
													<span style={{ display: "flex", gap: 6 }}>
														<Button
															data-orch-raw-apply=""
															hierarchy="secondary"
															onClick={rawApply}
															pending={action.pending}
														>
															Apply raw JSON
														</Button>
														<Button
															data-orch-export=""
															hierarchy="tertiary"
															onClick={() => setExportText(JSON.stringify(config, null, 2))}
														>
															Export config
														</Button>
														<Button
															data-orch-raw-reset=""
															hierarchy="tertiary"
															onClick={() => {
																setRawEditing(false);
																setRawDraft(JSON.stringify(config, null, 2));
															}}
														>
															Discard edits
														</Button>
													</span>
												</span>
											}
										/>
									</RowList>
								) : null}
							</section>
						);
					})}
				</div>
			</div>
			<div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
				<span data-orch-policy-note="" style={{ color: "var(--semantic-color-text-secondary)" }}>
					{t(
						"settingsPolicyNote",
						policy.defaults.profile,
						policy.caps.maxConcurrentAgents === null
							? t("settingsNoCap")
							: String(policy.caps.maxConcurrentAgents),
					)}
				</span>
				<Button
					data-orch-reset-button=""
					hierarchy="secondary"
					onClick={() => setConfirm({ kind: "reset", scope: "all", label: t("settingsThisProject") })}
				>
					{t("settingsResetProject")}
				</Button>
			</div>
			{clampedResult.length > 0 ? (
				<RowNote>
					{t(
						"settingsClampedSummary",
						clampedResult.length,
						clampedResult.map((entry) => `${entry.path} → ${formatValue(entry.effective)}`).join(", "),
					)}
				</RowNote>
			) : null}
			<ErrorLine text={error ?? action.error} />
			{confirm !== undefined ? (
				<dialog
					open
					data-orch-confirm={confirm.kind}
					aria-modal="true"
					style={{
						position: "fixed",
						inset: 0,
						zIndex: 1000,
						background: "rgba(0,0,0,0.35)",
						display: "flex",
						alignItems: "center",
						justifyContent: "center",
					}}
				>
					<div
						style={{
							background: "var(--semantic-color-background-surface)",
							color: "var(--semantic-color-text-primary)",
							padding: 16,
							borderRadius: 8,
							maxWidth: "min(28rem, 90vw)",
							boxShadow: "var(--semantic-shadow-popup)",
						}}
					>
						{confirm.kind === "preset" ? (
							<>
								<RowHeading>{t("settingsConfirmApplyTitle", confirm.profile)}</RowHeading>
								<RowNote>{t("settingsConfirmApplyLine", confirm.changes)}</RowNote>
								<div style={{ display: "flex", gap: 8, marginTop: 10 }}>
									<Button
										data-orch-confirm-cancel=""
										hierarchy="tertiary"
										onClick={() => setConfirm(undefined)}
									>
										{t("cancel")}
									</Button>
									<Button
										data-orch-confirm-apply=""
										hierarchy="secondary"
										onClick={() => {
											const profile = confirm.profile;
											setConfirm(undefined);
											run(async (ctx) => {
												const result = await control.applyPreset({ profile }, ctx);
												await afterWrite(result, t("settingsAppliedPreset", profile));
											});
										}}
									>
										{t("settingsConfirmApplyButton", confirm.changes)}
									</Button>
								</div>
							</>
						) : (
							<>
								<RowHeading>{t("settingsConfirmResetTitle", confirm.label)}</RowHeading>
								<RowNote>{t("settingsConfirmResetLine")}</RowNote>
								<div style={{ display: "flex", gap: 8, marginTop: 10 }}>
									<Button
										data-orch-confirm-cancel=""
										hierarchy="tertiary"
										onClick={() => setConfirm(undefined)}
									>
										{t("cancel")}
									</Button>
									<Button
										data-orch-confirm-reset=""
										hierarchy="secondary"
										semantic="negative"
										onClick={() => {
											const target = confirm;
											setConfirm(undefined);
											run(async (ctx) => {
												const result = await control.reset(
													target.scope === "group"
														? { scope: "group", path: target.path }
														: { scope: "all" },
													ctx,
												);
												await afterWrite(result, t("settingsResetDone"));
											});
										}}
									>
										{t("settingsConfirmResetButton")}
									</Button>
								</div>
							</>
						)}
					</div>
				</dialog>
			) : null}
			{exportText !== undefined ? (
				<dialog
					open
					data-orch-export-box=""
					aria-modal="true"
					style={{
						position: "fixed",
						inset: 0,
						zIndex: 1000,
						background: "rgba(0,0,0,0.35)",
						display: "flex",
						alignItems: "center",
						justifyContent: "center",
					}}
				>
					<div
						style={{
							background: "var(--semantic-color-background-surface)",
							color: "var(--semantic-color-text-primary)",
							padding: 16,
							borderRadius: 8,
							maxWidth: "min(40rem, 90vw)",
						}}
					>
						<RowHeading>{t("settingsExportTitle")}</RowHeading>
						<RowNote>{t("settingsExportLine")}</RowNote>
						<textarea
							data-orch-export-text=""
							readOnly
							rows={12}
							style={{ width: "min(36rem, 80vw)", fontFamily: "monospace", fontSize: "0.85em" }}
							value={exportText}
						/>
						<div style={{ marginTop: 8 }}>
							<Button data-orch-export-close="" hierarchy="secondary" onClick={() => setExportText(undefined)}>
								{t("panelClose")}
							</Button>
						</div>
					</div>
				</dialog>
			) : null}
		</Stack>
	);
}
