// The orchestration state's shapes: pure data, no Pi Roam imports, shared by the graph engine, the file store, the
// context renderers and the tools. Everything here is JSON-serialisable and survives a restart.

/** The task lifecycle states (spec §6). */
export type TaskStatus =
	| "PENDING"
	| "READY"
	| "RUNNING"
	| "AWAITING_VALIDATION"
	| "COMPLETED"
	| "FAILED"
	| "BLOCKED"
	| "CANCELLED"
	| "SUPERSEDED";

/** Every task state, in the order docs and reports list them. */
export const TASK_STATUSES: readonly TaskStatus[] = [
	"PENDING",
	"READY",
	"RUNNING",
	"AWAITING_VALIDATION",
	"COMPLETED",
	"FAILED",
	"BLOCKED",
	"CANCELLED",
	"SUPERSEDED",
];

/** Terminal states: a task there is not scheduled again. */
export const TERMINAL_STATUSES: readonly TaskStatus[] = ["COMPLETED", "CANCELLED", "SUPERSEDED"];

/** Task priority; higher weighs more in scheduling, never a guarantee over dependencies. */
export type Priority = "low" | "normal" | "high" | "critical";
export const PRIORITIES: readonly Priority[] = ["low", "normal", "high", "critical"];

/** An independent verification's verdict (spec §19). */
export type ValidationOutcome = "PASS" | "PASS_WITH_WARNINGS" | "FAIL" | "INSUFFICIENT_EVIDENCE";
export const VALIDATION_OUTCOMES: readonly ValidationOutcome[] = [
	"PASS",
	"PASS_WITH_WARNINGS",
	"FAIL",
	"INSUFFICIENT_EVIDENCE",
];

/** Failure categories that steer recovery (spec §21). */
export type FailureCategory =
	| "transient"
	| "model_reasoning"
	| "invalid_specification"
	| "missing_dependency"
	| "resource_exhaustion"
	| "permission"
	| "validation"
	| "external_service"
	| "irrecoverable";

/** One checked required artifact. */
export type ArtifactCheck = { readonly path: string; readonly exists: boolean };

/** A verification of a task's result, recorded by `validate`. */
export type Verification = {
	readonly outcome: ValidationOutcome;
	readonly evidence: readonly string[];
	readonly validator: string;
	readonly notes: string;
	readonly at: number;
	readonly checkedArtifacts: readonly ArtifactCheck[];
};

/** The lease a running task holds on its agent; expiry makes it recoverable, never silently re-run. */
export type Lease = {
	readonly agent: string;
	readonly claimedAt: number;
	readonly expiresAt: number;
};

/** One node of the durable task graph. */
export type Task = {
	readonly id: string;
	readonly title: string;
	readonly objective: string;
	readonly status: TaskStatus;
	readonly priority: Priority;
	readonly dependencies: readonly string[];
	readonly assignedAgent: string | null;
	readonly attempts: number;
	readonly maxAttempts: number;
	readonly tokenBudget: number | null;
	readonly spentTokens: number;
	readonly acceptanceCriteria: readonly string[];
	readonly requiredArtifacts: readonly string[];
	readonly resultReference: string | null;
	readonly verification: Verification | null;
	readonly lease: Lease | null;
	readonly lastFailure: string | null;
	readonly failureCategory: FailureCategory | null;
	readonly correctiveFor: string | null;
	readonly invalidatedBy: string | null;
	readonly createdAt: number;
	readonly updatedAt: number;
};

/** What `addTask` takes for one new task. */
export type TaskInput = {
	readonly title: string;
	readonly objective: string;
	readonly priority?: Priority;
	readonly dependencies?: readonly string[];
	readonly maxAttempts?: number;
	readonly tokenBudget?: number | null;
	readonly acceptanceCriteria?: readonly string[];
	readonly requiredArtifacts?: readonly string[];
	readonly correctiveFor?: string | null;
};

/** The overall execution phase (persisted in state.json). */
export type ConductorPhase = "idle" | "executing" | "paused" | "budget_exhausted" | "complete";

/** The persistent orchestration state: objective, acceptance criteria, constraints and phase. */
export type StateRecord = {
	readonly version: 1;
	readonly phase: ConductorPhase;
	readonly objective: string;
	readonly acceptanceCriteria: readonly string[];
	readonly constraints: readonly string[];
	readonly createdAt: number;
	readonly updatedAt: number;
	readonly pausedReason: string | null;
};

/** A recursive partial, for a configuration patch (objects merge, arrays replace). */
export type DeepPartial<T> = T extends readonly (infer U)[]
	? readonly U[]
	: T extends object
		? { readonly [K in keyof T]?: DeepPartial<T[K]> }
		: T;

/** A partial configuration written over a base (init, configure, migration, presets). */
export type ConfigPatch = DeepPartial<Omit<ConductorConfigShape, "version">>;

/** What `init` takes to establish the state. */
export type InitInput = {
	readonly objective: string;
	readonly acceptanceCriteria?: readonly string[];
	readonly constraints?: readonly string[];
	readonly config?: ConfigPatch;
	readonly profile?: PresetName;
};

/** The named configuration bundles; any edited project is `custom`. */
export type PresetName = "economy" | "balanced" | "thorough";
/** A project's profile: one of the bundles, or `custom` once a value differs. */
export type ConfigPreset = PresetName | "custom";

/** How much independent verification a project may require (ordered off < optional < critical < high). */
export type VerifierRequirement = "off" | "optional" | "critical" | "high";

/** Model routing by work kind (spec §16): a `provider/modelId` reference string each, absent for the default. */
export type ModelRouting = {
	readonly light: string | null;
	readonly general: string | null;
	readonly reasoning: string | null;
	readonly verification: string | null;
	/** Explicit fallback when a routed model is not offered in the session. */
	readonly fallback: string | null;
	/** Per-priority overrides of the routing table. */
	readonly byPriority: Readonly<Record<Priority, string | null>>;
	/** Route to the reasoning model from this attempt number on (null: never). */
	readonly escalateAfterAttempt: number | null;
};

/** Planning defaults and guards for the task graph. */
export type PlanningConfig = {
	readonly defaultTaskPriority: Priority;
	readonly defaultTokenBudget: number | null;
	readonly maxTasksPerAdd: number;
	readonly maxTasksPerGraph: number | null;
	readonly maxOpenTasks: number | null;
	readonly requireAcceptanceCriteria: boolean;
	readonly requireRequiredArtifacts: boolean;
	readonly allowCancelledDependency: boolean;
};

/** Worktree isolation for delegated implementation tasks (experimental). */
export type WorktreeIsolationConfig = {
	readonly enabled: boolean;
	readonly branchPrefix: string;
	readonly requireIntegrationTask: boolean;
};

/** Scheduling, concurrency and leases. */
export type SchedulingConfig = {
	readonly maxConcurrentAgents: number;
	readonly leaseMinutes: number;
	readonly leaseRenewal: boolean;
	readonly useCriticalPath: boolean;
	readonly criticalPathWeight: number;
	readonly priorityOrder: readonly Priority[];
	readonly roleConcurrency: Readonly<Record<string, number>>;
	readonly worktreeIsolation: WorktreeIsolationConfig;
};

/** Compaction instructions and Durable's compaction policy overrides. */
export type ContextCompactionConfig = {
	readonly instructions: string;
	readonly preserveTopics: readonly string[];
	readonly keepRecentTokens: number | null;
	readonly reserveTokens: number | null;
	readonly backgroundTokens: number | null;
};

/** Which blocks the reinjected `conductor` prompt section renders. */
export type PromptBlocks = {
	readonly skill: boolean;
	readonly objective: boolean;
	readonly acceptanceCriteria: boolean;
	readonly constraints: boolean;
	readonly phase: boolean;
	readonly checkpoint: boolean;
	readonly counts: boolean;
	readonly tasks: boolean;
	readonly agents: boolean;
	readonly knowledge: boolean;
	readonly nextActions: boolean;
	readonly context: boolean;
};

/** Bounds and block switches of the reinjected prompt section. */
export type PromptConfig = {
	readonly maxChars: number;
	readonly maxOpenTasks: number;
	readonly maxAgents: number;
	readonly maxVerifiedKnowledge: number;
	readonly maxObjectiveChars: number;
	readonly blocks: PromptBlocks;
	readonly showAssumptionCount: boolean;
};

/** Per-model context overrides: `match` is a provider/modelId or a provider. */
export type ModelContextOverride = {
	readonly match: string;
	readonly contextWindow: number | null;
	readonly ceiling: number | null;
	readonly softRatio: number | null;
	readonly hardRatio: number | null;
};

/** Context-budget configuration (spec §11), compaction and prompt digest. */
export type ContextBudget = {
	readonly targetCeilingTokens: number;
	readonly reservedOutputTokens: number;
	readonly reinjectionTokens: number;
	readonly safetyMarginTokens: number;
	readonly softRatio: number;
	readonly hardRatio: number;
	readonly estimateCharsPerToken: number;
	readonly modelOverrides: readonly ModelContextOverride[];
	readonly compaction: ContextCompactionConfig;
	readonly prompt: PromptConfig;
};

/** One named delegation role template: defaults filled when `delegate.role` matches. */
export type RoleTemplate = {
	readonly role: string;
	readonly match: string;
	readonly instructions: string | null;
	readonly model: string | null;
	readonly tools: readonly string[] | null;
	readonly persistenceMode: "ephemeral" | "persistent" | null;
};

/** What the task context package includes and how much of each. */
export type DelegationPackageConfig = {
	readonly constraints: boolean;
	readonly decisions: number;
	readonly verifiedKnowledge: number;
	readonly dependencies: boolean;
	readonly requiredArtifacts: boolean;
	readonly resultContract: boolean;
	readonly entryLimitChars: number;
};

/** Delegation defaults, tool ceilings and role templates. */
export type DelegationConfig = {
	readonly defaultPersistenceMode: "ephemeral" | "persistent";
	readonly defaultContextMode: "fresh" | "fork";
	readonly waitByDefault: boolean;
	readonly autoArchiveEphemeral: boolean;
	readonly defaultTools: readonly string[] | null;
	readonly maxInstructionsChars: number;
	readonly contextPackage: DelegationPackageConfig;
	readonly roles: readonly RoleTemplate[];
};

/** One deterministic validation command run by `validate` (needs policy.allowValidationCommands). */
export type ValidationCommand = {
	readonly name: string;
	readonly command: string;
	readonly required: boolean;
	readonly timeoutMs: number;
};

/** Corrective work created when attempts run out on a rejected validation. */
export type CorrectiveTaskConfig = {
	readonly enabled: boolean;
	readonly maxAttempts: number;
	readonly priority: Priority;
};

/** Independent verification and deterministic checks. */
export type ValidationConfig = {
	readonly minEvidenceItems: number;
	readonly minEvidenceChars: number;
	readonly requireCriteriaForPass: boolean;
	readonly checkRequiredArtifacts: boolean;
	readonly independentVerifier: VerifierRequirement;
	readonly allowSelfValidation: boolean;
	readonly correctiveTask: CorrectiveTaskConfig;
	readonly commands: readonly ValidationCommand[];
	readonly commandTimeoutMs: number;
};

/** Resource and concurrency limits (spec §17); null means unlimited. */
export type Budgets = {
	readonly maxTotalTokens: number | null;
	readonly maxTaskTokens: number | null;
	readonly maxAgentTokens: number | null;
	readonly maxCostUsd: number | null;
	readonly maxExecutionMs: number | null;
	readonly maxCompactions: number | null;
	readonly maxAttempts: number;
	readonly maxDelegationDepth: number;
	readonly softWarningRatio: number;
	readonly onExhaustion: "suspend" | "finishCurrent";
	readonly suspendOnCostOverflow: boolean;
};

/** Which mutations write a checkpoint (compaction always writes one). */
export type CheckpointTriggers = {
	readonly taskCreated: boolean;
	readonly taskCompleted: boolean;
	readonly taskFailed: boolean;
	readonly delegation: boolean;
	readonly settingsChange: boolean;
};

/** Recovery, leases, checkpoints and the journal. */
export type RecoveryConfig = {
	readonly autoRecoverOnOpen: boolean;
	readonly leaseExpiryPolicy: "release" | "fail" | "keepBlocked";
	readonly interruptedCompaction: "countFailed" | "keepPending";
	readonly autoContinueAfterRecover: boolean;
	readonly checkpointOn: CheckpointTriggers;
	readonly maxCheckpoints: number;
	readonly periodicCheckpointMinutes: number | null;
	readonly journalRetentionDays: number | null;
	readonly journalLevel: "minimal" | "standard" | "verbose";
	readonly resultRetention: "keep" | "archiveAfterDays";
	readonly resultRetentionDays: number | null;
};

/** Knowledge content bounds, kinds and optional consolidation. */
export type KnowledgeConfig = {
	readonly maxContentChars: number;
	readonly kindsEnabled: readonly KnowledgeKind[];
	readonly showAssumptionsInPrompt: boolean;
	readonly consolidation: {
		readonly enabled: boolean;
		readonly everyNEntries: number;
		readonly model: string | null;
	};
};

/** Observability: pill, notices and panel defaults. */
export type ObservabilityConfig = {
	readonly showPill: boolean;
	readonly pillDetails: {
		readonly phase: boolean;
		readonly progress: boolean;
		readonly context: boolean;
		readonly budget: boolean;
	};
	readonly notifyOn: {
		readonly budgetWarning: boolean;
		readonly budgetExhausted: boolean;
		readonly taskFailed: boolean;
		readonly validationFailed: boolean;
		readonly compactionFailed: boolean;
		readonly objectiveComplete: boolean;
		readonly recoveryFindings: boolean;
	};
	readonly verboseToolCards: boolean;
	readonly journalInPanel: number;
};

/** The configuration file's whole shape, version 2 (`config.json`). */
export type ConductorConfigShape = {
	readonly version: 2;
	readonly preset: ConfigPreset;
	readonly storage: { readonly dir: string };
	readonly autoContinue: boolean;
	readonly planning: PlanningConfig;
	readonly scheduling: SchedulingConfig;
	readonly context: ContextBudget;
	readonly delegation: DelegationConfig;
	readonly modelRouting: ModelRouting;
	readonly validation: ValidationConfig;
	readonly budgets: Budgets;
	readonly recovery: RecoveryConfig;
	readonly knowledge: KnowledgeConfig;
	readonly observability: ObservabilityConfig;
};

/** Policy defaults for new orchestrations (place-level thing). */
export type PolicyDefaults = {
	profile: PresetName;
	maxConcurrentAgents: number;
	maxAttempts: number;
	targetCeilingTokens: number;
	compactionInstructions: string;
	preserveTopics: string[];
	modelRouting: Pick<ModelRouting, "light" | "general" | "reasoning" | "verification">;
	defaultPersistenceMode: "ephemeral" | "persistent";
	waitByDefault: boolean;
	independentVerifier: VerifierRequirement;
};

/** Policy caps and guardrails a project cannot exceed or loosen. */
export type PolicyCaps = {
	maxConcurrentAgents: number | null;
	maxAttempts: number | null;
	targetCeilingTokens: number | null;
	maxTotalTokens: number | null;
	maxTaskTokens: number | null;
	maxAgentTokens: number | null;
	maxExecutionMs: number | null;
	verificationCap: VerifierRequirement;
	allowDelegation: boolean;
	allowFork: boolean;
	allowValidationCommands: boolean;
	allowAgentConfig: boolean;
	forbiddenSubagentTools: string[];
	subagentToolCeiling: string[] | null;
	humanOnlyPaths: string[];
	allowedProfiles: PresetName[];
};

/** The place policy (Pi/places): defaults for new objectives, caps and guardrails. */
export type PolicyShape = {
	version: 1;
	defaults: PolicyDefaults;
	caps: PolicyCaps;
};

/** A knowledge entry (spec §23): verified, working assumption, open question or superseded. */
export type KnowledgeKind =
	| "architecture"
	| "domain"
	| "lesson"
	| "decision"
	| "constraint"
	| "assumption"
	| "question";
export type KnowledgeStatus = "verified" | "assumption" | "question" | "superseded";
export type KnowledgeEntry = {
	readonly id: string;
	readonly kind: KnowledgeKind;
	readonly status: KnowledgeStatus;
	readonly title: string;
	readonly content: string;
	readonly provenance: string;
	readonly at: number;
};

/** What `knowledge` takes to add one entry. */
export type KnowledgeInput = {
	readonly kind: KnowledgeKind;
	readonly status: KnowledgeStatus;
	readonly title: string;
	readonly content: string;
	readonly provenance?: string;
};

/** A subagent's status as the registry tracks it. */
export type AgentStatus = "spawned" | "running" | "idle" | "completed" | "failed" | "stopped" | "archived" | "unknown";

/** The structured result a delegated subagent returns (spec §9). */
export type AgentResult = {
	readonly task_id: string;
	readonly status: "completed" | "failed" | "partial";
	readonly summary: string;
	readonly artifacts: readonly string[];
	readonly validation_evidence: readonly string[];
	readonly unresolved_issues: readonly string[];
	readonly recommended_followups: readonly string[];
};

/** What the registry stores for one spawned agent. */
export type AgentRecord = {
	readonly name: string;
	readonly taskId: string;
	readonly role: string;
	readonly conversation: string | null;
	readonly model: string | null;
	readonly tools: "all" | readonly string[];
	readonly status: AgentStatus;
	readonly persistenceMode: "ephemeral" | "persistent";
	readonly startedAt: number;
	readonly updatedAt: number;
	readonly lastAnswer: string | null;
	readonly result: AgentResult | null;
	readonly error: string | null;
};

/** The registry of spawned agents (agents/registry.json). */
export type AgentRegistry = {
	readonly version: 1;
	readonly agents: readonly AgentRecord[];
};

/** Derived operational counters (spec §22). */
export type MetricsCounters = {
	tasks_created: number;
	tasks_completed: number;
	tasks_failed: number;
	tasks_retried: number;
	agents_spawned: number;
	agents_reused: number;
	compactions_completed: number;
	compactions_failed: number;
	validations_passed: number;
	validations_failed: number;
	recovery_count: number;
	invalidations: number;
};

/** A pending compaction, settled at the next observation of the context. */
export type PendingCompaction = {
	readonly checkpointId: string;
	readonly startedAt: number;
	readonly tokensBefore: number;
	readonly reason: string;
	/** The head marker before the compaction (`null`: none): the next view with another head proves the summary placed. */
	readonly headBefore: number | null;
	/** Who started it: the `compact` tool (already checkpointed) or an automatic compaction's hook. */
	readonly by: "tool" | "auto";
};

/** The persisted metrics file (metrics/metrics.json): counters, the journal's last sequence and compaction marks. */
export type MetricsRecord = {
	readonly version: 1;
	readonly lastSeq: number;
	readonly counters: MetricsCounters;
	readonly pendingCompaction: PendingCompaction | null;
	readonly lastCompaction: {
		readonly checkpointId: string;
		readonly at: number;
		readonly tokensBefore: number;
		readonly tokensAfter: number;
	} | null;
	readonly tokens: {
		readonly sessionInput: number;
		readonly sessionOutput: number;
		readonly sessionTotal: number;
		readonly sessionCost?: number;
		readonly lastObservedAt: number;
	};
	/** Whether a soft budget warning was already reported for the limits in force (reset when back under them). */
	readonly budgetWarned?: boolean;
};

/** One appended journal event (events/execution.jsonl). */
export type ConductorEvent = {
	readonly seq: number;
	readonly at: number;
	readonly type: string;
	readonly taskId?: string;
	readonly agent?: string;
	readonly checkpoint?: string;
	readonly data?: Readonly<Record<string, unknown>>;
};

/** A checkpoint snapshot: everything needed to resume (checkpoints/checkpoint-NNNN.json). */
export type Checkpoint = {
	readonly version: 1;
	readonly checkpointId: string;
	readonly seq: number;
	readonly createdAt: number;
	readonly note: string;
	readonly state: StateRecord;
	readonly config: ConductorConfigShape;
	readonly tasks: readonly Task[];
	readonly agents: readonly AgentRecord[];
	readonly metrics: MetricsRecord;
};

/** What `checkpoint` and `compact` answer. */
export type CheckpointSummary = {
	readonly checkpointId: string;
	readonly seq: number;
	readonly tasks: number;
	readonly at: number;
};
