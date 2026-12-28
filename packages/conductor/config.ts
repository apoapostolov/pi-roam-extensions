// Configuration version 2: the whole shape's defaults, deep merging, validation, the version 1 → version 2
// migration, place-policy defaults/caps and the effective resolution (project value clamped by place policy) with a
// full clamp report. Pure data and functions: no Pi Roam imports, no filesystem.

import {
	type ConductorConfigShape,
	type ConfigPatch,
	type ContextBudget,
	type DelegationConfig,
	type KnowledgeConfig,
	type KnowledgeKind,
	type ModelContextOverride,
	type ModelRouting,
	type ObservabilityConfig,
	type PlanningConfig,
	type PolicyCaps,
	type PolicyDefaults,
	type PolicyShape,
	PRIORITIES,
	type PresetName,
	type PromptBlocks,
	type RecoveryConfig,
	type RoleTemplate,
	type SchedulingConfig,
	type ValidationCommand,
	type ValidationConfig,
	type VerifierRequirement,
	type WorktreeIsolationConfig,
} from "./types.ts";

/** The default profile preset names, in the order settings show them. */
const PRESET_PROFILES: readonly PresetName[] = ["economy", "balanced", "thorough"];

/** The knowledge kinds enabled by default. */
const ALL_KNOWLEDGE_KINDS: readonly KnowledgeKind[] = [
	"architecture",
	"domain",
	"lesson",
	"decision",
	"constraint",
	"assumption",
	"question",
];

const defaultPromptBlocks: PromptBlocks = {
	skill: true,
	objective: true,
	acceptanceCriteria: true,
	constraints: true,
	phase: true,
	checkpoint: true,
	counts: true,
	tasks: true,
	agents: true,
	knowledge: true,
	nextActions: true,
	context: true,
};

const defaultPlanning: PlanningConfig = {
	defaultTaskPriority: "normal",
	defaultTokenBudget: null,
	maxTasksPerAdd: 50,
	maxTasksPerGraph: 200,
	maxOpenTasks: null,
	requireAcceptanceCriteria: true,
	requireRequiredArtifacts: false,
	allowCancelledDependency: false,
};

const defaultWorktree: WorktreeIsolationConfig = {
	enabled: false,
	branchPrefix: "conductor/",
	requireIntegrationTask: true,
};

const defaultScheduling: SchedulingConfig = {
	maxConcurrentAgents: 3,
	leaseMinutes: 30,
	leaseRenewal: true,
	useCriticalPath: true,
	criticalPathWeight: 1,
	priorityOrder: ["critical", "high", "normal", "low"],
	roleConcurrency: {},
	worktreeIsolation: defaultWorktree,
};

const defaultContext: ContextBudget = {
	targetCeilingTokens: 250_000,
	reservedOutputTokens: 16_000,
	reinjectionTokens: 4_000,
	safetyMarginTokens: 8_000,
	softRatio: 0.75,
	hardRatio: 0.9,
	estimateCharsPerToken: 4,
	modelOverrides: [],
	compaction: {
		instructions: "",
		preserveTopics: [],
		keepRecentTokens: null,
		reserveTokens: null,
		backgroundTokens: null,
	},
	prompt: {
		maxChars: 5200,
		maxOpenTasks: 12,
		maxAgents: 8,
		maxVerifiedKnowledge: 5,
		maxObjectiveChars: 360,
		blocks: defaultPromptBlocks,
		showAssumptionCount: false,
	},
};

const defaultDelegation: DelegationConfig = {
	defaultPersistenceMode: "ephemeral",
	defaultContextMode: "fresh",
	waitByDefault: false,
	autoArchiveEphemeral: true,
	defaultTools: null,
	maxInstructionsChars: 4000,
	contextPackage: {
		constraints: true,
		decisions: 6,
		verifiedKnowledge: 6,
		dependencies: true,
		requiredArtifacts: true,
		resultContract: true,
		entryLimitChars: 200,
	},
	roles: [],
};

const defaultModelRouting: ModelRouting = {
	light: null,
	general: null,
	reasoning: null,
	verification: null,
	fallback: null,
	byPriority: { low: null, normal: null, high: null, critical: null },
	escalateAfterAttempt: null,
};

const defaultValidation: ValidationConfig = {
	minEvidenceItems: 1,
	minEvidenceChars: 0,
	requireCriteriaForPass: true,
	checkRequiredArtifacts: true,
	independentVerifier: "off",
	allowSelfValidation: true,
	correctiveTask: { enabled: true, maxAttempts: 2, priority: "high" },
	commands: [],
	commandTimeoutMs: 120_000,
};

const defaultBudgets: ConductorConfigShape["budgets"] = {
	maxTotalTokens: null,
	maxTaskTokens: null,
	maxAgentTokens: null,
	maxCostUsd: null,
	maxExecutionMs: null,
	maxCompactions: null,
	maxAttempts: 3,
	maxDelegationDepth: 1,
	softWarningRatio: 0.8,
	onExhaustion: "suspend",
	suspendOnCostOverflow: true,
};

const defaultRecovery: RecoveryConfig = {
	autoRecoverOnOpen: false,
	leaseExpiryPolicy: "release",
	interruptedCompaction: "countFailed",
	autoContinueAfterRecover: true,
	checkpointOn: {
		taskCreated: false,
		taskCompleted: true,
		taskFailed: true,
		delegation: true,
		settingsChange: true,
	},
	maxCheckpoints: 20,
	periodicCheckpointMinutes: null,
	journalRetentionDays: null,
	journalLevel: "standard",
	resultRetention: "keep",
	resultRetentionDays: null,
};

const defaultKnowledge: KnowledgeConfig = {
	maxContentChars: 6000,
	kindsEnabled: ALL_KNOWLEDGE_KINDS,
	showAssumptionsInPrompt: false,
	consolidation: { enabled: false, everyNEntries: 25, model: null },
};

const defaultObservability: ObservabilityConfig = {
	showPill: true,
	pillDetails: { phase: true, progress: true, context: true, budget: false },
	notifyOn: {
		budgetWarning: true,
		budgetExhausted: true,
		taskFailed: true,
		validationFailed: false,
		compactionFailed: true,
		objectiveComplete: true,
		recoveryFindings: true,
	},
	verboseToolCards: false,
	journalInPanel: 100,
};

/** The default configuration (`init` writes it to `.conductor/config.json`). */
export const DEFAULT_CONFIG: ConductorConfigShape = {
	version: 2,
	preset: "balanced",
	storage: { dir: ".conductor" },
	autoContinue: true,
	planning: defaultPlanning,
	scheduling: defaultScheduling,
	context: defaultContext,
	delegation: defaultDelegation,
	modelRouting: defaultModelRouting,
	validation: defaultValidation,
	budgets: defaultBudgets,
	recovery: defaultRecovery,
	knowledge: defaultKnowledge,
	observability: defaultObservability,
};

/** The built-in place policy: Balanced defaults, no caps beyond the safety test guards it protects. */
export const DEFAULT_POLICY: PolicyShape = {
	version: 1,
	defaults: {
		profile: "balanced",
		maxConcurrentAgents: 3,
		maxAttempts: 3,
		targetCeilingTokens: 250_000,
		compactionInstructions: "",
		preserveTopics: [],
		modelRouting: { light: null, general: null, reasoning: null, verification: null },
		defaultPersistenceMode: "ephemeral",
		waitByDefault: false,
		independentVerifier: "off",
	},
	caps: {
		maxConcurrentAgents: null,
		maxAttempts: null,
		targetCeilingTokens: null,
		maxTotalTokens: null,
		maxTaskTokens: null,
		maxAgentTokens: null,
		maxExecutionMs: null,
		verificationCap: "high",
		allowDelegation: true,
		allowFork: true,
		allowValidationCommands: false,
		allowAgentConfig: true,
		forbiddenSubagentTools: [],
		subagentToolCeiling: null,
		humanOnlyPaths: ["budgets.*", "validation.*"],
		allowedProfiles: [...PRESET_PROFILES],
	},
};

/** Represents a `config.json` written by a newer plugin version than this one understands. */
export class ConfigVersionError extends Error {
	readonly version: number;
	constructor(version: number) {
		super(
			`The orchestration configuration is version ${version}, newer than this plugin supports (2). It was left untouched and is read-only; update the plugin to change it.`,
		);
		this.name = "ConfigVersionError";
		this.version = version;
	}
}

// ── Deep merge ────────────────────────────────────────────────────────────────────────────────────────────────────

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clone<T>(value: T): T {
	return JSON.parse(JSON.stringify(value)) as T;
}

function mergeValue(base: unknown, patch: unknown): unknown {
	if (patch === undefined) return clone(base);
	if (isPlainObject(base) && isPlainObject(patch)) {
		const out: Record<string, unknown> = { ...base };
		for (const [key, value] of Object.entries(patch)) {
			if (value === undefined) continue;
			out[key] = key in base ? mergeValue(base[key], value) : clone(value);
		}
		return out;
	}
	return clone(patch);
}

function fillConfig(patch: unknown): ConductorConfigShape {
	const merged = mergeValue(DEFAULT_CONFIG, patch) as ConductorConfigShape;
	return { ...merged, version: 2 };
}

/** Merges a partial configuration over `base`: nested objects merge, arrays and scalars replace, then validates. */
export function mergeConfig(base: ConductorConfigShape, patch: ConfigPatch): ConductorConfigShape {
	const merged = isPlainObject(patch) ? (mergeValue(base, patch) as ConductorConfigShape) : clone(base);
	const fixed: ConductorConfigShape = { ...merged, version: 2 };
	validateConfig(fixed);
	return fixed;
}

// ── Validation ────────────────────────────────────────────────────────────────────────────────────────────────────

function fail(message: string): never {
	throw new Error(message);
}

function checkObject(name: string, value: unknown): void {
	if (!isPlainObject(value)) fail(`Configuration ${name} must be an object.`);
}

function checkKnownKeys(name: string, value: Record<string, unknown>, allowed: readonly string[]): void {
	for (const key of Object.keys(value)) {
		if (!allowed.includes(key)) fail(`Configuration ${name} has an unknown field "${key}".`);
	}
}

function checkBool(name: string, value: unknown): void {
	if (typeof value !== "boolean") fail(`Configuration ${name} must be true or false.`);
}

function checkString(name: string, value: unknown, max = 2000, allowEmpty = false): void {
	if (typeof value !== "string") fail(`Configuration ${name} must be a string.`);
	if (!allowEmpty && value.trim() === "") fail(`Configuration ${name} cannot be empty.`);
	if (value.length > max) fail(`Configuration ${name} must be at most ${max} characters.`);
}

function checkInt(
	name: string,
	value: unknown,
	options: { readonly min?: number; readonly max?: number; readonly nullable?: boolean } = {},
): void {
	if (value === null && options.nullable === true) return;
	const min = options.min ?? 0;
	const max = options.max ?? Number.MAX_SAFE_INTEGER;
	if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
		const bound = options.max === undefined ? `at least ${min}` : `between ${min} and ${max}`;
		fail(`Configuration ${name} must be an integer ${bound}${options.nullable === true ? " or null" : ""}.`);
	}
}

function checkNumber(
	name: string,
	value: unknown,
	options: {
		readonly min?: number;
		readonly max?: number;
		readonly nullable?: boolean;
		readonly exclusiveMin?: boolean;
	} = {},
): void {
	if (value === null && options.nullable === true) return;
	const min = options.min ?? 0;
	const max = options.max ?? Number.MAX_SAFE_INTEGER;
	const okMin =
		options.exclusiveMin === true
			? typeof value === "number" && value > min
			: typeof value === "number" && value >= min;
	if (typeof value !== "number" || !Number.isFinite(value) || !okMin || value > max) {
		const lo = options.exclusiveMin === true ? `greater than ${min}` : `at least ${min}`;
		const bound = options.max === undefined ? `${lo}` : `${lo} and at most ${max}`;
		fail(`Configuration ${name} must be a number ${bound}${options.nullable === true ? " or null" : ""}.`);
	}
}

function checkEnum<T extends string>(name: string, value: unknown, options: readonly T[]): void {
	if (typeof value !== "string" || !(options as readonly string[]).includes(value)) {
		fail(`Configuration ${name} must be one of ${options.join(", ")}.`);
	}
}

function checkRatio(name: string, value: unknown, nullable = false): void {
	if (value === null && nullable) return;
	if (typeof value !== "number" || !(value > 0 && value < 1)) {
		fail(`Configuration ${name} must be between 0 and 1.`);
	}
}

/** Validates a model reference (`provider/modelId`), null meaning inherited or unset. */
function checkModelRef(name: string, value: unknown, nullable = true): void {
	if (value === null && nullable) return;
	if (typeof value !== "string" || value.length > 300 || !/^[^\s/]+\/\S+$/.test(value)) {
		fail(`Configuration ${name} must be a model reference "provider/modelId"${nullable ? " or null" : ""}.`);
	}
}

function checkStringArray(name: string, value: unknown, maxItems: number, maxLength = 200): void {
	if (!Array.isArray(value)) fail(`Configuration ${name} must be a list.`);
	if (value.length > maxItems) fail(`Configuration ${name} must hold at most ${maxItems} entries.`);
	for (const item of value) {
		if (typeof item !== "string" || item.trim() === "" || item.length > maxLength) {
			fail(`Configuration ${name} entries must be non-empty strings of at most ${maxLength} characters.`);
		}
	}
}

const VERIFIER_REQUIREMENTS: readonly VerifierRequirement[] = ["off", "optional", "critical", "high"];

function checkPromptBlocks(name: string, value: unknown): void {
	checkObject(name, value);
	for (const block of Object.keys(defaultPromptBlocks)) {
		checkBool(`${name}.${block}`, (value as Record<string, unknown>)[block]);
	}
}

function checkScheduling(config: ConductorConfigShape): void {
	checkObject("scheduling", config.scheduling);
	const s = config.scheduling;
	checkInt("scheduling.maxConcurrentAgents", s.maxConcurrentAgents, { min: 1, max: 64 });
	if (s.maxConcurrentAgents < 1) fail("Configuration scheduling.maxConcurrentAgents must be at least 1.");
	checkNumber("scheduling.leaseMinutes", s.leaseMinutes, { min: 0.001, max: 720 });
	checkBool("scheduling.leaseRenewal", s.leaseRenewal);
	checkBool("scheduling.useCriticalPath", s.useCriticalPath);
	checkInt("scheduling.criticalPathWeight", s.criticalPathWeight, { min: 0, max: 5 });
	if (!Array.isArray(s.priorityOrder) || s.priorityOrder.length !== PRIORITIES.length) {
		fail(`Configuration scheduling.priorityOrder must list each priority exactly once (${PRIORITIES.join(", ")}).`);
	}
	const seen = new Set<string>();
	for (const priority of s.priorityOrder) {
		checkEnum("scheduling.priorityOrder", priority, PRIORITIES);
		if (seen.has(priority)) fail("Configuration scheduling.priorityOrder must not repeat a priority.");
		seen.add(priority);
	}
	checkObject("scheduling.roleConcurrency", s.roleConcurrency);
	for (const [role, limit] of Object.entries(s.roleConcurrency)) {
		if (role.trim() === "" || role.length > 60)
			fail("Configuration scheduling.roleConcurrency roles must be non-empty names of at most 60 characters.");
		checkInt(`scheduling.roleConcurrency.${role}`, limit, { min: 1, max: 16 });
	}
	checkObject("scheduling.worktreeIsolation", s.worktreeIsolation);
	checkBool("scheduling.worktreeIsolation.enabled", s.worktreeIsolation.enabled);
	checkString("scheduling.worktreeIsolation.branchPrefix", s.worktreeIsolation.branchPrefix, 80);
	checkBool("scheduling.worktreeIsolation.requireIntegrationTask", s.worktreeIsolation.requireIntegrationTask);
}

function checkContext(config: ConductorConfigShape): void {
	checkObject("context", config.context);
	const c = config.context;
	checkInt("context.targetCeilingTokens", c.targetCeilingTokens, { min: 1 });
	checkInt("context.reservedOutputTokens", c.reservedOutputTokens, { min: 0 });
	checkInt("context.reinjectionTokens", c.reinjectionTokens, { min: 0 });
	checkInt("context.safetyMarginTokens", c.safetyMarginTokens, { min: 0 });
	checkRatio("context.softRatio", c.softRatio);
	checkRatio("context.hardRatio", c.hardRatio);
	if (!(c.hardRatio >= c.softRatio && c.hardRatio <= 1)) {
		fail("Configuration context.hardRatio must be between softRatio and 1.");
	}
	checkInt("context.estimateCharsPerToken", c.estimateCharsPerToken, { min: 2, max: 8 });
	if (!Array.isArray(c.modelOverrides)) fail("Configuration context.modelOverrides must be a list.");
	if (c.modelOverrides.length > 20) fail("Configuration context.modelOverrides must hold at most 20 entries.");
	c.modelOverrides.forEach((override: ModelContextOverride, index: number) => {
		const name = `context.modelOverrides[${index}]`;
		checkObject(name, override);
		checkString(`${name}.match`, override.match, 200);
		checkInt(`${name}.contextWindow`, override.contextWindow, { min: 1, nullable: true });
		checkInt(`${name}.ceiling`, override.ceiling, { min: 1, nullable: true });
		checkRatio(`${name}.softRatio`, override.softRatio, true);
		checkRatio(`${name}.hardRatio`, override.hardRatio, true);
		if (override.softRatio !== null && override.hardRatio !== null && override.hardRatio < override.softRatio) {
			fail(`Configuration ${name}.hardRatio must be between softRatio and 1.`);
		}
	});
	checkObject("context.compaction", c.compaction);
	checkString("context.compaction.instructions", c.compaction.instructions, 20_000, true);
	checkStringArray("context.compaction.preserveTopics", c.compaction.preserveTopics, 20, 200);
	checkInt("context.compaction.keepRecentTokens", c.compaction.keepRecentTokens, { min: 1, nullable: true });
	checkInt("context.compaction.reserveTokens", c.compaction.reserveTokens, { min: 0, nullable: true });
	checkInt("context.compaction.backgroundTokens", c.compaction.backgroundTokens, { min: 0, nullable: true });
	checkObject("context.prompt", c.prompt);
	checkInt("context.prompt.maxChars", c.prompt.maxChars, { min: 2000, max: 20_000 });
	checkInt("context.prompt.maxOpenTasks", c.prompt.maxOpenTasks, { min: 3, max: 50 });
	checkInt("context.prompt.maxAgents", c.prompt.maxAgents, { min: 0, max: 20 });
	checkInt("context.prompt.maxVerifiedKnowledge", c.prompt.maxVerifiedKnowledge, { min: 0, max: 20 });
	checkInt("context.prompt.maxObjectiveChars", c.prompt.maxObjectiveChars, { min: 120, max: 2000 });
	checkPromptBlocks("context.prompt.blocks", c.prompt.blocks);
	checkBool("context.prompt.showAssumptionCount", c.prompt.showAssumptionCount);
}

function checkDelegation(config: ConductorConfigShape): void {
	checkObject("delegation", config.delegation);
	const d = config.delegation;
	checkEnum("delegation.defaultPersistenceMode", d.defaultPersistenceMode, ["ephemeral", "persistent"]);
	checkEnum("delegation.defaultContextMode", d.defaultContextMode, ["fresh", "fork"]);
	checkBool("delegation.waitByDefault", d.waitByDefault);
	checkBool("delegation.autoArchiveEphemeral", d.autoArchiveEphemeral);
	if (d.defaultTools !== null) checkStringArray("delegation.defaultTools", d.defaultTools, 60);
	checkInt("delegation.maxInstructionsChars", d.maxInstructionsChars, { min: 200, max: 20_000 });
	checkObject("delegation.contextPackage", d.contextPackage);
	const p = d.contextPackage;
	checkBool("delegation.contextPackage.constraints", p.constraints);
	checkInt("delegation.contextPackage.decisions", p.decisions, { min: 0, max: 20 });
	checkInt("delegation.contextPackage.verifiedKnowledge", p.verifiedKnowledge, { min: 0, max: 20 });
	checkBool("delegation.contextPackage.dependencies", p.dependencies);
	checkBool("delegation.contextPackage.requiredArtifacts", p.requiredArtifacts);
	checkBool("delegation.contextPackage.resultContract", p.resultContract);
	checkInt("delegation.contextPackage.entryLimitChars", p.entryLimitChars, { min: 50, max: 2000 });
	if (!Array.isArray(d.roles)) fail("Configuration delegation.roles must be a list.");
	if (d.roles.length > 20) fail("Configuration delegation.roles must hold at most 20 templates.");
	d.roles.forEach((role: RoleTemplate, index: number) => {
		const name = `delegation.roles[${index}]`;
		checkObject(name, role);
		checkString(`${name}.role`, role.role, 60);
		checkString(`${name}.match`, role.match, 120);
		if (role.instructions !== null) checkString(`${name}.instructions`, role.instructions, 8000, true);
		checkModelRef(`${name}.model`, role.model);
		if (role.tools !== null) checkStringArray(`${name}.tools`, role.tools, 60);
		if (role.persistenceMode !== null)
			checkEnum(`${name}.persistenceMode`, role.persistenceMode, ["ephemeral", "persistent"]);
	});
}

function checkModelRouting(config: ConductorConfigShape): void {
	checkObject("modelRouting", config.modelRouting);
	const r = config.modelRouting;
	for (const field of ["light", "general", "reasoning", "verification", "fallback"] as const) {
		checkModelRef(`modelRouting.${field}`, r[field]);
	}
	checkObject("modelRouting.byPriority", r.byPriority);
	for (const [priority, value] of Object.entries(r.byPriority)) {
		checkEnum("modelRouting.byPriority", priority, PRIORITIES);
		checkModelRef(`modelRouting.byPriority.${priority}`, value);
	}
	checkInt("modelRouting.escalateAfterAttempt", r.escalateAfterAttempt, { min: 1, max: 20, nullable: true });
}

function checkValidation(config: ConductorConfigShape): void {
	checkObject("validation", config.validation);
	const v = config.validation;
	checkInt("validation.minEvidenceItems", v.minEvidenceItems, { min: 1, max: 20 });
	checkInt("validation.minEvidenceChars", v.minEvidenceChars, { min: 0, max: 200 });
	checkBool("validation.requireCriteriaForPass", v.requireCriteriaForPass);
	checkBool("validation.checkRequiredArtifacts", v.checkRequiredArtifacts);
	checkEnum("validation.independentVerifier", v.independentVerifier, VERIFIER_REQUIREMENTS);
	checkBool("validation.allowSelfValidation", v.allowSelfValidation);
	checkObject("validation.correctiveTask", v.correctiveTask);
	checkBool("validation.correctiveTask.enabled", v.correctiveTask.enabled);
	checkInt("validation.correctiveTask.maxAttempts", v.correctiveTask.maxAttempts, { min: 1, max: 10 });
	checkEnum("validation.correctiveTask.priority", v.correctiveTask.priority, PRIORITIES);
	if (!Array.isArray(v.commands)) fail("Configuration validation.commands must be a list.");
	if (v.commands.length > 20) fail("Configuration validation.commands must hold at most 20 commands.");
	v.commands.forEach((command: ValidationCommand, index: number) => {
		const name = `validation.commands[${index}]`;
		checkObject(name, command);
		checkString(`${name}.name`, command.name, 80);
		checkString(`${name}.command`, command.command, 1000);
		checkBool(`${name}.required`, command.required);
		checkInt(`${name}.timeoutMs`, command.timeoutMs, { min: 1000, max: 600_000 });
	});
	checkInt("validation.commandTimeoutMs", v.commandTimeoutMs, { min: 1000, max: 600_000 });
}

function checkBudgets(config: ConductorConfigShape): void {
	checkObject("budgets", config.budgets);
	const b = config.budgets;
	for (const field of ["maxTotalTokens", "maxTaskTokens", "maxAgentTokens", "maxCompactions"] as const) {
		checkInt(`budgets.${field}`, b[field], { min: 1, nullable: true });
	}
	checkNumber("budgets.maxCostUsd", b.maxCostUsd, { min: 0, max: 1_000_000, nullable: true, exclusiveMin: true });
	checkInt("budgets.maxExecutionMs", b.maxExecutionMs, { min: 0, nullable: true });
	checkInt("budgets.maxAttempts", b.maxAttempts, { min: 1, max: 20 });
	if (b.maxAttempts < 1) fail("Configuration budgets.maxAttempts must be at least 1.");
	checkInt("budgets.maxDelegationDepth", b.maxDelegationDepth, { min: 1, max: 10 });
	checkRatio("budgets.softWarningRatio", b.softWarningRatio);
	checkEnum("budgets.onExhaustion", b.onExhaustion, ["suspend", "finishCurrent"]);
	checkBool("budgets.suspendOnCostOverflow", b.suspendOnCostOverflow);
}

function checkRecovery(config: ConductorConfigShape): void {
	checkObject("recovery", config.recovery);
	const r = config.recovery;
	checkBool("recovery.autoRecoverOnOpen", r.autoRecoverOnOpen);
	checkEnum("recovery.leaseExpiryPolicy", r.leaseExpiryPolicy, ["release", "fail", "keepBlocked"]);
	checkEnum("recovery.interruptedCompaction", r.interruptedCompaction, ["countFailed", "keepPending"]);
	checkBool("recovery.autoContinueAfterRecover", r.autoContinueAfterRecover);
	checkObject("recovery.checkpointOn", r.checkpointOn);
	for (const key of ["taskCreated", "taskCompleted", "taskFailed", "delegation", "settingsChange"] as const) {
		checkBool(`recovery.checkpointOn.${key}`, r.checkpointOn[key]);
	}
	checkInt("recovery.maxCheckpoints", r.maxCheckpoints, { min: 5, max: 200 });
	checkInt("recovery.periodicCheckpointMinutes", r.periodicCheckpointMinutes, { min: 1, max: 10_080, nullable: true });
	checkInt("recovery.journalRetentionDays", r.journalRetentionDays, { min: 1, max: 3650, nullable: true });
	checkEnum("recovery.journalLevel", r.journalLevel, ["minimal", "standard", "verbose"]);
	checkEnum("recovery.resultRetention", r.resultRetention, ["keep", "archiveAfterDays"]);
	checkInt("recovery.resultRetentionDays", r.resultRetentionDays, { min: 1, max: 3650, nullable: true });
	if (r.resultRetention === "archiveAfterDays" && r.resultRetentionDays === null) {
		fail("Configuration recovery.resultRetentionDays must be set when recovery.resultRetention is archiveAfterDays.");
	}
}

function checkKnowledge(config: ConductorConfigShape): void {
	checkObject("knowledge", config.knowledge);
	const k = config.knowledge;
	checkInt("knowledge.maxContentChars", k.maxContentChars, { min: 200, max: 20_000 });
	if (!Array.isArray(k.kindsEnabled) || k.kindsEnabled.length === 0) {
		fail("Configuration knowledge.kindsEnabled must be a non-empty list of knowledge kinds.");
	}
	for (const kind of k.kindsEnabled) checkEnum("knowledge.kindsEnabled", kind, ALL_KNOWLEDGE_KINDS);
	if (new Set(k.kindsEnabled).size !== k.kindsEnabled.length)
		fail("Configuration knowledge.kindsEnabled must not repeat a kind.");
	checkBool("knowledge.showAssumptionsInPrompt", k.showAssumptionsInPrompt);
	checkObject("knowledge.consolidation", k.consolidation);
	checkBool("knowledge.consolidation.enabled", k.consolidation.enabled);
	checkInt("knowledge.consolidation.everyNEntries", k.consolidation.everyNEntries, { min: 5, max: 100 });
	checkModelRef("knowledge.consolidation.model", k.consolidation.model);
}

function checkObservability(config: ConductorConfigShape): void {
	checkObject("observability", config.observability);
	const o = config.observability;
	checkBool("observability.showPill", o.showPill);
	checkObject("observability.pillDetails", o.pillDetails);
	for (const key of ["phase", "progress", "context", "budget"] as const) {
		checkBool(`observability.pillDetails.${key}`, o.pillDetails[key]);
	}
	checkObject("observability.notifyOn", o.notifyOn);
	for (const key of [
		"budgetWarning",
		"budgetExhausted",
		"taskFailed",
		"validationFailed",
		"compactionFailed",
		"objectiveComplete",
		"recoveryFindings",
	] as const) {
		checkBool(`observability.notifyOn.${key}`, o.notifyOn[key]);
	}
	checkBool("observability.verboseToolCards", o.verboseToolCards);
	checkInt("observability.journalInPanel", o.journalInPanel, { min: 20, max: 500 });
}

/** Validates the whole configuration (version 2), throwing a plain Error whose message names the field. */
export function validateConfig(config: ConductorConfigShape): void {
	if (!isPlainObject(config)) fail("Configuration must be an object.");
	if (config.version !== 2) fail(`Configuration version must be 2 (got ${String(config.version)}).`);
	checkEnum("preset", config.preset, [...PRESET_PROFILES, "custom"] as const);
	checkObject("storage", config.storage);
	checkString("storage.dir", config.storage.dir, 200);
	if (config.storage.dir !== ".conductor") {
		fail("Configuration storage.dir is fixed to .conductor in this version.");
	}
	checkBool("autoContinue", config.autoContinue);
	checkObject("planning", config.planning);
	const p = config.planning;
	checkEnum("planning.defaultTaskPriority", p.defaultTaskPriority, PRIORITIES);
	checkInt("planning.defaultTokenBudget", p.defaultTokenBudget, { min: 1, nullable: true });
	checkInt("planning.maxTasksPerAdd", p.maxTasksPerAdd, { min: 1, max: 200 });
	checkInt("planning.maxTasksPerGraph", p.maxTasksPerGraph, { min: 1, nullable: true });
	checkInt("planning.maxOpenTasks", p.maxOpenTasks, { min: 1, nullable: true });
	checkBool("planning.requireAcceptanceCriteria", p.requireAcceptanceCriteria);
	checkBool("planning.requireRequiredArtifacts", p.requireRequiredArtifacts);
	checkBool("planning.allowCancelledDependency", p.allowCancelledDependency);
	checkScheduling(config);
	checkContext(config);
	checkDelegation(config);
	checkModelRouting(config);
	checkValidation(config);
	checkBudgets(config);
	checkRecovery(config);
	checkKnowledge(config);
	checkObservability(config);
}

/** Validates a place policy value (defaults and caps), throwing a plain Error naming the field. */
export function validatePolicy(policy: PolicyShape): void {
	checkObject("policy", policy);
	checkKnownKeys("policy", policy as unknown as Record<string, unknown>, ["version", "defaults", "caps"]);
	if (policy.version !== 1) fail("Policy version must be 1.");
	checkObject("policy.defaults", policy.defaults);
	const d = policy.defaults;
	checkKnownKeys("policy.defaults", d as unknown as Record<string, unknown>, [
		"profile",
		"maxConcurrentAgents",
		"maxAttempts",
		"targetCeilingTokens",
		"compactionInstructions",
		"preserveTopics",
		"modelRouting",
		"defaultPersistenceMode",
		"waitByDefault",
		"independentVerifier",
	]);
	checkEnum("policy.defaults.profile", d.profile, PRESET_PROFILES);
	checkInt("policy.defaults.maxConcurrentAgents", d.maxConcurrentAgents, { min: 1, max: 64 });
	checkInt("policy.defaults.maxAttempts", d.maxAttempts, { min: 1, max: 20 });
	checkInt("policy.defaults.targetCeilingTokens", d.targetCeilingTokens, { min: 1 });
	checkString("policy.defaults.compactionInstructions", d.compactionInstructions, 20_000, true);
	checkStringArray("policy.defaults.preserveTopics", d.preserveTopics, 20, 200);
	checkObject("policy.defaults.modelRouting", d.modelRouting);
	checkKnownKeys("policy.defaults.modelRouting", d.modelRouting as unknown as Record<string, unknown>, [
		"light",
		"general",
		"reasoning",
		"verification",
	]);
	for (const field of ["light", "general", "reasoning", "verification"] as const) {
		checkModelRef(`policy.defaults.modelRouting.${field}`, d.modelRouting[field]);
	}
	checkEnum("policy.defaults.defaultPersistenceMode", d.defaultPersistenceMode, ["ephemeral", "persistent"]);
	checkBool("policy.defaults.waitByDefault", d.waitByDefault);
	checkEnum("policy.defaults.independentVerifier", d.independentVerifier, VERIFIER_REQUIREMENTS);
	checkObject("policy.caps", policy.caps);
	const caps: PolicyCaps = policy.caps;
	checkKnownKeys("policy.caps", caps as unknown as Record<string, unknown>, [
		"maxConcurrentAgents",
		"maxAttempts",
		"targetCeilingTokens",
		"maxTotalTokens",
		"maxTaskTokens",
		"maxAgentTokens",
		"maxExecutionMs",
		"verificationCap",
		"allowDelegation",
		"allowFork",
		"allowValidationCommands",
		"allowAgentConfig",
		"forbiddenSubagentTools",
		"subagentToolCeiling",
		"humanOnlyPaths",
		"allowedProfiles",
	]);
	checkInt("policy.caps.maxConcurrentAgents", caps.maxConcurrentAgents, { min: 1, max: 64, nullable: true });
	checkInt("policy.caps.maxAttempts", caps.maxAttempts, { min: 1, max: 20, nullable: true });
	checkInt("policy.caps.targetCeilingTokens", caps.targetCeilingTokens, { min: 1, nullable: true });
	checkInt("policy.caps.maxTotalTokens", caps.maxTotalTokens, { min: 1, nullable: true });
	checkInt("policy.caps.maxTaskTokens", caps.maxTaskTokens, { min: 1, nullable: true });
	checkInt("policy.caps.maxAgentTokens", caps.maxAgentTokens, { min: 1, nullable: true });
	checkInt("policy.caps.maxExecutionMs", caps.maxExecutionMs, { min: 0, nullable: true });
	checkEnum("policy.caps.verificationCap", caps.verificationCap, VERIFIER_REQUIREMENTS);
	checkBool("policy.caps.allowDelegation", caps.allowDelegation);
	checkBool("policy.caps.allowFork", caps.allowFork);
	checkBool("policy.caps.allowValidationCommands", caps.allowValidationCommands);
	checkBool("policy.caps.allowAgentConfig", caps.allowAgentConfig);
	checkStringArray("policy.caps.forbiddenSubagentTools", caps.forbiddenSubagentTools, 100);
	if (caps.subagentToolCeiling !== null)
		checkStringArray("policy.caps.subagentToolCeiling", caps.subagentToolCeiling, 100);
	checkStringArray("policy.caps.humanOnlyPaths", caps.humanOnlyPaths, 50, 200);
	if (!Array.isArray(caps.allowedProfiles) || caps.allowedProfiles.length === 0) {
		fail("policy.caps.allowedProfiles must list at least one profile.");
	}
	for (const profile of caps.allowedProfiles) checkEnum("policy.caps.allowedProfiles", profile, PRESET_PROFILES);
}

/** Deep-merges a partial policy patch over `base`, validates the result and returns a fresh object. */
export function mergePolicy(base: PolicyShape, patch: unknown): PolicyShape {
	const merged = isPlainObject(patch) ? (mergeValue(base, patch) as PolicyShape) : clone(base);
	const next: PolicyShape = { ...merged, version: 1 };
	validatePolicy(next);
	return next;
}

/** Keeps only the named keys of a plain object (drops wrapper metadata and unknown fields). */
function pickKeys(value: unknown, keys: readonly string[]): Record<string, unknown> {
	if (!isPlainObject(value)) return {};
	const out: Record<string, unknown> = {};
	for (const key of keys) {
		if (key in value) out[key] = value[key];
	}
	return out;
}

/** The stored policy reduced to the known policy shape (unknown wrapper fields dropped before validation). */
function sanitizeStoredPolicy(stored: Record<string, unknown>): Record<string, unknown> {
	const defaults = isPlainObject(stored.defaults)
		? pickKeys(stored.defaults, [
				"profile",
				"maxConcurrentAgents",
				"maxAttempts",
				"targetCeilingTokens",
				"compactionInstructions",
				"preserveTopics",
				"modelRouting",
				"defaultPersistenceMode",
				"waitByDefault",
				"independentVerifier",
			])
		: {};
	if (isPlainObject(defaults.modelRouting)) {
		defaults.modelRouting = pickKeys(defaults.modelRouting, ["light", "general", "reasoning", "verification"]);
	}
	const caps = isPlainObject(stored.caps)
		? pickKeys(stored.caps, [
				"maxConcurrentAgents",
				"maxAttempts",
				"targetCeilingTokens",
				"maxTotalTokens",
				"maxTaskTokens",
				"maxAgentTokens",
				"maxExecutionMs",
				"verificationCap",
				"allowDelegation",
				"allowFork",
				"allowValidationCommands",
				"allowAgentConfig",
				"forbiddenSubagentTools",
				"subagentToolCeiling",
				"humanOnlyPaths",
				"allowedProfiles",
			])
		: {};
	const out: Record<string, unknown> = {};
	if ("version" in stored) out.version = stored.version;
	if ("defaults" in stored) out.defaults = defaults;
	if ("caps" in stored) out.caps = caps;
	return out;
}

/** Reads any stored policy value as a complete, validated policy (missing fields from the built-in defaults). */
export function normalizePolicy(stored: unknown): PolicyShape {
	if (!isPlainObject(stored)) return clone(DEFAULT_POLICY);
	const filled = mergeValue(DEFAULT_POLICY, sanitizeStoredPolicy(stored)) as PolicyShape;
	const next: PolicyShape = { ...filled, version: 1 };
	validatePolicy(next);
	return next;
}

/** A copy of a policy value (safe to keep or return). */
export function clonePolicy(policy: PolicyShape): PolicyShape {
	return clone(policy);
}

// ── Migration ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** Structural equality of two JSON values. */
export function sameData(a: unknown, b: unknown): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}

function withPresetFromData(config: ConductorConfigShape): ConductorConfigShape {
	const data = { ...config, preset: "balanced" as const };
	if (sameData(data, DEFAULT_CONFIG)) return { ...config, preset: "balanced" };
	return { ...config, preset: "custom" };
}

function migrateV1(raw: Record<string, unknown>): ConfigPatch {
	const patch: Record<string, unknown> = {};
	const budgets: Record<string, unknown> = {};
	const scheduling: Record<string, unknown> = {};
	const context: Record<string, unknown> = {};
	const prompt: Record<string, unknown> = {};
	if (isPlainObject(raw.budgets)) {
		const old = raw.budgets;
		for (const key of [
			"maxTotalTokens",
			"maxTaskTokens",
			"maxAgentTokens",
			"maxAttempts",
			"maxExecutionMs",
			"maxDelegationDepth",
		]) {
			if (old[key] !== undefined) budgets[key] = old[key];
		}
		if (old.maxConcurrentAgents !== undefined) scheduling.maxConcurrentAgents = old.maxConcurrentAgents;
	}
	if (isPlainObject(raw.context)) {
		const old = raw.context;
		for (const key of [
			"targetCeilingTokens",
			"reservedOutputTokens",
			"reinjectionTokens",
			"safetyMarginTokens",
			"softRatio",
			"hardRatio",
		]) {
			if (old[key] !== undefined) context[key] = old[key];
		}
	}
	if (isPlainObject(raw.modelRouting)) {
		const old = raw.modelRouting;
		const modelRouting: Record<string, unknown> = {};
		for (const key of ["light", "general", "reasoning", "verification"]) {
			if (old[key] !== undefined) modelRouting[key] = old[key];
		}
		if (Object.keys(modelRouting).length > 0) patch.modelRouting = modelRouting;
	}
	if (typeof raw.leaseMs === "number") scheduling.leaseMinutes = Math.max(0.001, Math.round(raw.leaseMs / 600) / 100);
	if (raw.autoContinue !== undefined) patch.autoContinue = raw.autoContinue;
	if (typeof raw.maxAgentsListed === "number") prompt.maxAgents = raw.maxAgentsListed;
	if (typeof raw.maxTasksInPrompt === "number") prompt.maxOpenTasks = raw.maxTasksInPrompt;
	if (Object.keys(prompt).length > 0) context.prompt = prompt;
	if (Object.keys(budgets).length > 0) patch.budgets = budgets;
	if (Object.keys(scheduling).length > 0) patch.scheduling = scheduling;
	if (Object.keys(context).length > 0) patch.context = context;
	return patch as ConfigPatch;
}

/**
 * Reads any stored config shape as version 2: a version 1 file is mapped field by field (leaseMs → leaseMinutes,
 * maxAgentsListed/maxTasksInPrompt → context.prompt, budgets.maxConcurrentAgents → scheduling), a version 2 file is
 * filled from defaults and validated. A file from a newer version throws `ConfigVersionError` and is never rewritten.
 */
export function migrateConfig(raw: unknown): { config: ConductorConfigShape; migratedFrom: number | null } {
	if (!isPlainObject(raw)) fail("Configuration file is not a JSON object.");
	const version = typeof raw.version === "number" ? raw.version : 1;
	if (!Number.isInteger(version) || version < 1) fail("Configuration version must be a positive integer.");
	if (version > 2) throw new ConfigVersionError(version);
	if (version === 2) {
		const { version: _version, ...rest } = raw;
		const filled = fillConfig(rest);
		validateConfig(filled);
		return { config: filled, migratedFrom: null };
	}
	const patch = migrateV1(raw);
	const filled = fillConfig(patch);
	const config = withPresetFromData(filled);
	validateConfig(config);
	return { config, migratedFrom: 1 };
}

// ── Changes between two configurations ───────────────────────────────────────────────────────────────────────────

/** One leaf whose value differs between two configurations. */
export type ConfigChange = {
	readonly path: string;
	readonly before: unknown;
	readonly after: unknown;
};

function collectLeaves(value: unknown, prefix: string, out: Map<string, unknown>): void {
	if (isPlainObject(value)) {
		const keys = Object.keys(value);
		if (keys.length === 0) out.set(prefix, {});
		for (const key of keys) {
			if (prefix === "" && key === "version") continue;
			collectLeaves(value[key], prefix === "" ? key : `${prefix}.${key}`, out);
		}
		return;
	}
	out.set(prefix, value);
}

/**
 * Every dotted field whose value differs between `before` and `after` (deep; arrays and scalars compare whole; the
 * `version` field is ignored). Sorted by path: what a settings change touched and what a journal event lists.
 */
export function configChanges(before: unknown, after: unknown): ConfigChange[] {
	const left = new Map<string, unknown>();
	const right = new Map<string, unknown>();
	collectLeaves(before, "", left);
	collectLeaves(after, "", right);
	const paths = new Set<string>([...left.keys(), ...right.keys()]);
	const changes: ConfigChange[] = [];
	for (const path of paths) {
		if (path === "") continue;
		const a = left.get(path);
		const b = right.get(path);
		if (sameData(a, b)) continue;
		changes.push({ path, before: a, after: b });
	}
	return changes.sort((x, y) => x.path.localeCompare(y.path));
}

/** A change list as `{ path: value }` records for the journal. */
export function changesRecord(changes: readonly ConfigChange[], side: "before" | "after"): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const change of changes) out[change.path] = change[side];
	return out;
}

// ── Policy resolution ─────────────────────────────────────────────────────────────────────────────────────────────

export const VERIFIER_ORDER: readonly VerifierRequirement[] = ["off", "optional", "critical", "high"];

/** The rank of a verifier requirement (off 0 … high 3), for clamping. */
export function verifierRank(value: VerifierRequirement): number {
	return VERIFIER_ORDER.indexOf(value);
}

/** What `resolveConfig` clamped, and why. */
export type ClampedField = {
	readonly path: string;
	readonly requested: unknown;
	readonly effective: unknown;
	readonly cap: unknown;
	readonly why: string;
};

/** The effective configuration after place policy caps, and every clamp applied. */
export type ResolvedConfig = {
	readonly config: ConductorConfigShape;
	readonly clamped: readonly ClampedField[];
};

function getIn(root: object, path: string): unknown {
	let current: unknown = root;
	for (const part of path.split(".")) {
		if (!isPlainObject(current)) return undefined;
		current = current[part];
	}
	return current;
}

function setIn(root: object, path: string, value: unknown): void {
	const parts = path.split(".");
	let current = root as Record<string, unknown>;
	for (let index = 0; index < parts.length - 1; index++) {
		const next = current[parts[index]!];
		if (!isPlainObject(next)) fail(`Cannot set ${path}: ${parts.slice(0, index + 1).join(".")} is not an object.`);
		current = next;
	}
	current[parts[parts.length - 1]!] = value;
}

/**
 * Resolves a project configuration against the place policy: fills defaults, then clamps every capped value. Returns
 * the effective configuration and the list of clamps (`path`, `requested`, `effective`, `cap`, `why`), sorted by path.
 * Guardrails not represented in config (allowDelegation, forbidden subagent tools, allowAgentConfig, human-only paths)
 * stay on the policy: callers check `policy.caps`.
 */
export function resolveConfig(config: ConductorConfigShape, policy: PolicyShape = DEFAULT_POLICY): ResolvedConfig {
	const effective = fillConfig(config);
	validateConfig(effective);
	const clamped: ClampedField[] = [];
	const caps = policy.caps;

	const clampNumber = (path: string, cap: number | null, why: string): void => {
		if (cap === null) return;
		const requested = getIn(effective, path) as number;
		const next = Math.min(requested, cap);
		if (next === requested) return;
		setIn(effective, path, next);
		clamped.push({ path, requested, effective: next, cap, why: `${why} (${cap})` });
	};
	const clampLimit = (path: string, cap: number | null, why: string): void => {
		if (cap === null) return;
		const requested = getIn(effective, path) as number | null;
		const next = requested === null ? cap : Math.min(requested, cap);
		if (next === requested) return;
		setIn(effective, path, next);
		clamped.push({ path, requested, effective: next, cap, why: `${why} (${cap})` });
	};
	const clampArray = (path: string, cap: unknown, why: string, apply: () => void): void => {
		const requested = getIn(effective, path);
		apply();
		const next = getIn(effective, path);
		if (sameData(next, requested)) return;
		clamped.push({ path, requested, effective: next, cap, why });
	};

	clampNumber(
		"scheduling.maxConcurrentAgents",
		caps.maxConcurrentAgents,
		"max concurrent agents capped by place policy",
	);
	clampNumber("budgets.maxAttempts", caps.maxAttempts, "attempts capped by place policy");
	clampNumber("context.targetCeilingTokens", caps.targetCeilingTokens, "context ceiling capped by place policy");
	clampLimit("budgets.maxTotalTokens", caps.maxTotalTokens, "total token budget capped by place policy");
	clampLimit("budgets.maxTaskTokens", caps.maxTaskTokens, "task token budget capped by place policy");
	clampLimit("budgets.maxAgentTokens", caps.maxAgentTokens, "agent token budget capped by place policy");
	clampLimit("budgets.maxExecutionMs", caps.maxExecutionMs, "execution time capped by place policy");

	if (effective.delegation.defaultContextMode === "fork" && !caps.allowFork) {
		clamped.push({
			path: "delegation.defaultContextMode",
			requested: "fork",
			effective: "fresh",
			cap: "fresh",
			why: "fork context is not allowed by place policy",
		});
		setIn(effective, "delegation.defaultContextMode", "fresh");
	}

	if (verifierRank(effective.validation.independentVerifier) > verifierRank(caps.verificationCap)) {
		clamped.push({
			path: "validation.independentVerifier",
			requested: effective.validation.independentVerifier,
			effective: caps.verificationCap,
			cap: caps.verificationCap,
			why: `independent verification is capped at ${caps.verificationCap} by place policy`,
		});
		setIn(effective, "validation.independentVerifier", caps.verificationCap);
	}

	if (!caps.allowValidationCommands && effective.validation.commands.length > 0) {
		clampArray("validation.commands", false, "validation commands are not allowed by place policy", () => {
			setIn(effective, "validation.commands", []);
		});
	}

	if (caps.subagentToolCeiling !== null) {
		const ceiling = caps.subagentToolCeiling;
		clampArray("delegation.defaultTools", ceiling, "subagent tools are limited by the place policy ceiling", () => {
			const requested = effective.delegation.defaultTools;
			const next = requested === null ? [...ceiling] : requested.filter((tool) => ceiling.includes(tool));
			setIn(effective, "delegation.defaultTools", next);
		});
	}

	if (effective.preset !== "custom" && !caps.allowedProfiles.includes(effective.preset)) {
		clamped.push({
			path: "preset",
			requested: effective.preset,
			effective: "custom",
			cap: [...caps.allowedProfiles],
			why: `profile ${effective.preset} is not allowed by place policy`,
		});
		setIn(effective, "preset", "custom");
	}

	clamped.sort((a, b) => a.path.localeCompare(b.path));
	return { config: effective, clamped };
}

/**
 * The configuration patch a place policy's defaults stand for (all defaults as config paths). A project made from a
 * policy usually uses `configForNewProject` (presets.ts), which applies only defaults the place changed from built-ins.
 */
export function policyDefaultsPatch(policy: PolicyShape): ConfigPatch {
	const d: PolicyDefaults = policy.defaults;
	return {
		preset: d.profile,
		scheduling: { maxConcurrentAgents: d.maxConcurrentAgents },
		budgets: { maxAttempts: d.maxAttempts },
		context: {
			targetCeilingTokens: d.targetCeilingTokens,
			compaction: { instructions: d.compactionInstructions, preserveTopics: [...d.preserveTopics] },
		},
		delegation: {
			defaultPersistenceMode: d.defaultPersistenceMode,
			waitByDefault: d.waitByDefault,
		},
		validation: { independentVerifier: d.independentVerifier },
		modelRouting: { ...d.modelRouting },
	};
}

/**
 * Only the default fields a place actually changed from the built-in policy, as a patch: a profile preset's own values
 * stay when the place did not override concurrency, attempts, ceiling, routing or verifier defaults.
 */
export function policyDefaultsOverrides(policy: PolicyShape): ConfigPatch {
	const d = policy.defaults;
	const base = DEFAULT_POLICY.defaults;
	const patch: Record<string, unknown> = {};
	const scheduling: Record<string, unknown> = {};
	if (d.maxConcurrentAgents !== base.maxConcurrentAgents) scheduling.maxConcurrentAgents = d.maxConcurrentAgents;
	if (Object.keys(scheduling).length > 0) patch.scheduling = scheduling;
	if (d.maxAttempts !== base.maxAttempts) patch.budgets = { maxAttempts: d.maxAttempts };
	const context: Record<string, unknown> = {};
	if (d.targetCeilingTokens !== base.targetCeilingTokens) context.targetCeilingTokens = d.targetCeilingTokens;
	const compaction: Record<string, unknown> = {};
	if (d.compactionInstructions !== base.compactionInstructions) compaction.instructions = d.compactionInstructions;
	if (!sameData(d.preserveTopics, base.preserveTopics)) compaction.preserveTopics = [...d.preserveTopics];
	if (Object.keys(compaction).length > 0) context.compaction = compaction;
	if (Object.keys(context).length > 0) patch.context = context;
	const delegation: Record<string, unknown> = {};
	if (d.defaultPersistenceMode !== base.defaultPersistenceMode)
		delegation.defaultPersistenceMode = d.defaultPersistenceMode;
	if (d.waitByDefault !== base.waitByDefault) delegation.waitByDefault = d.waitByDefault;
	if (Object.keys(delegation).length > 0) patch.delegation = delegation;
	if (d.independentVerifier !== base.independentVerifier)
		patch.validation = { independentVerifier: d.independentVerifier };
	const routing: Record<string, unknown> = {};
	for (const key of ["light", "general", "reasoning", "verification"] as const) {
		if (d.modelRouting[key] !== base.modelRouting[key]) routing[key] = d.modelRouting[key];
	}
	if (Object.keys(routing).length > 0) patch.modelRouting = routing;
	return patch as ConfigPatch;
}

/** Clamps a candidate configuration and answers both parts of the merge a UI diff wants. */
export function resolvePatch(
	base: ConductorConfigShape,
	patch: ConfigPatch,
	policy: PolicyShape = DEFAULT_POLICY,
): { config: ConductorConfigShape; effective: ConductorConfigShape; clamped: readonly ClampedField[] } {
	const config = mergeConfig(base, patch);
	const resolved = resolveConfig(config, policy);
	return { config, effective: resolved.config, clamped: resolved.clamped };
}
