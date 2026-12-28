// Configuration version 2, pure: the default shape and every field's bounds, deep merging and validation across all
// groups, the version 1 → version 2 migration (a real old file's fields map to the new paths), newer-version refusal,
// and place-policy resolution with its full clamp report.

import assert from "node:assert/strict";
import { it } from "node:test";
import {
	ConfigVersionError,
	DEFAULT_CONFIG,
	DEFAULT_POLICY,
	mergeConfig,
	migrateConfig,
	policyDefaultsOverrides,
	policyDefaultsPatch,
	resolveConfig,
	resolvePatch,
	VERIFIER_ORDER,
	validateConfig,
	validatePolicy,
	verifierRank,
} from "../config.ts";
import type { ConductorConfigShape, ConfigPatch, PolicyShape } from "../types.ts";

/** A real version 1 config.json as the previous plugin wrote it (old defaults plus deliberate overrides). */
function v1(over: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		version: 1,
		budgets: {
			maxTotalTokens: 50_000,
			maxTaskTokens: null,
			maxAgentTokens: null,
			maxConcurrentAgents: 2,
			maxAttempts: 4,
			maxExecutionMs: null,
			maxDelegationDepth: 1,
		},
		context: {
			targetCeilingTokens: 180_000,
			reservedOutputTokens: 16_000,
			reinjectionTokens: 4_000,
			safetyMarginTokens: 8_000,
			softRatio: 0.7,
			hardRatio: 0.88,
		},
		modelRouting: { light: null, general: null, reasoning: "anthropic/claude", verification: null },
		leaseMs: 900_000,
		autoContinue: false,
		maxAgentsListed: 4,
		maxTasksInPrompt: 9,
		...over,
	};
}

it("ships a valid version 2 default for every group with the designed values", () => {
	assert.equal(DEFAULT_CONFIG.version, 2);
	assert.equal(DEFAULT_CONFIG.preset, "balanced");
	assert.deepEqual(DEFAULT_CONFIG.storage, { dir: ".conductor" });
	assert.equal(DEFAULT_CONFIG.autoContinue, true);
	assert.equal(DEFAULT_CONFIG.planning.defaultTaskPriority, "normal");
	assert.equal(DEFAULT_CONFIG.planning.maxTasksPerAdd, 50);
	assert.equal(DEFAULT_CONFIG.planning.maxTasksPerGraph, 200);
	assert.equal(DEFAULT_CONFIG.planning.requireAcceptanceCriteria, true);
	assert.equal(DEFAULT_CONFIG.scheduling.maxConcurrentAgents, 3);
	assert.equal(DEFAULT_CONFIG.scheduling.leaseMinutes, 30);
	assert.deepEqual(DEFAULT_CONFIG.scheduling.priorityOrder, ["critical", "high", "normal", "low"]);
	assert.deepEqual(DEFAULT_CONFIG.scheduling.worktreeIsolation, {
		enabled: false,
		branchPrefix: "conductor/",
		requireIntegrationTask: true,
	});
	assert.equal(DEFAULT_CONFIG.context.targetCeilingTokens, 250_000);
	assert.equal(DEFAULT_CONFIG.context.softRatio, 0.75);
	assert.equal(DEFAULT_CONFIG.context.hardRatio, 0.9);
	assert.equal(DEFAULT_CONFIG.context.estimateCharsPerToken, 4);
	assert.deepEqual(DEFAULT_CONFIG.context.compaction, {
		instructions: "",
		preserveTopics: [],
		keepRecentTokens: null,
		reserveTokens: null,
		backgroundTokens: null,
	});
	assert.equal(DEFAULT_CONFIG.context.prompt.maxChars, 5200);
	assert.equal(DEFAULT_CONFIG.context.prompt.maxOpenTasks, 12);
	assert.equal(DEFAULT_CONFIG.context.prompt.maxAgents, 8);
	assert.equal(DEFAULT_CONFIG.context.prompt.blocks.skill, true);
	assert.equal(DEFAULT_CONFIG.delegation.defaultPersistenceMode, "ephemeral");
	assert.equal(DEFAULT_CONFIG.delegation.contextPackage.decisions, 6);
	assert.equal(DEFAULT_CONFIG.delegation.roles.length, 0);
	assert.deepEqual(DEFAULT_CONFIG.modelRouting.byPriority, { low: null, normal: null, high: null, critical: null });
	assert.equal(DEFAULT_CONFIG.validation.independentVerifier, "off");
	assert.equal(DEFAULT_CONFIG.validation.correctiveTask.maxAttempts, 2);
	assert.deepEqual(DEFAULT_CONFIG.validation.commands, []);
	assert.deepEqual(DEFAULT_CONFIG.validation.commandTimeoutMs, 120_000);
	assert.equal(DEFAULT_CONFIG.budgets.maxAttempts, 3);
	assert.equal(DEFAULT_CONFIG.budgets.softWarningRatio, 0.8);
	assert.equal(DEFAULT_CONFIG.budgets.onExhaustion, "suspend");
	assert.equal(DEFAULT_CONFIG.recovery.journalLevel, "standard");
	assert.deepEqual(DEFAULT_CONFIG.recovery.checkpointOn, {
		taskCreated: false,
		taskCompleted: true,
		taskFailed: true,
		delegation: true,
		settingsChange: true,
	});
	assert.equal(DEFAULT_CONFIG.recovery.maxCheckpoints, 20);
	assert.deepEqual(DEFAULT_CONFIG.knowledge.kindsEnabled, [
		"architecture",
		"domain",
		"lesson",
		"decision",
		"constraint",
		"assumption",
		"question",
	]);
	assert.equal(DEFAULT_CONFIG.observability.notifyOn.budgetWarning, true);
	assert.equal(DEFAULT_CONFIG.observability.journalInPanel, 100);
	assert.doesNotThrow(() => validateConfig(DEFAULT_CONFIG));
});

it("deep-merges nested objects, replaces arrays and never overrides the version", () => {
	const merged = mergeConfig(DEFAULT_CONFIG, {
		planning: { maxTasksPerAdd: 10 },
		scheduling: { worktreeIsolation: { enabled: true } },
		context: { prompt: { maxOpenTasks: 20 }, compaction: { preserveTopics: ["objective"] } },
		delegation: {
			roles: [
				{ role: "reviewer", match: "review", instructions: null, model: null, tools: null, persistenceMode: null },
			],
		},
	});
	assert.equal(merged.version, 2);
	assert.equal(merged.planning.maxTasksPerAdd, 10);
	assert.equal(merged.planning.requireAcceptanceCriteria, true, "sibling defaults stay");
	assert.equal(merged.scheduling.worktreeIsolation.enabled, true);
	assert.equal(merged.scheduling.worktreeIsolation.branchPrefix, "conductor/", "nested object merges");
	assert.equal(merged.context.prompt.maxOpenTasks, 20);
	assert.equal(merged.context.prompt.maxChars, 5200);
	assert.deepEqual(merged.context.compaction.preserveTopics, ["objective"]);
	// A second merge replaces arrays rather than appending.
	const again = mergeConfig(merged, { context: { compaction: { preserveTopics: ["tasks"] } } });
	assert.deepEqual(again.context.compaction.preserveTopics, ["tasks"]);
	assert.equal(DEFAULT_CONFIG.context.prompt.maxOpenTasks, 12, "the default was not mutated");
});

it("refuses invalid values in every group and names the field", () => {
	const cases: { patch: ConfigPatch | Partial<ConductorConfigShape>; match: RegExp }[] = [
		{ patch: { preset: "extreme" as never }, match: /preset/ },
		{ patch: { storage: { dir: "elsewhere" } }, match: /storage\.dir is fixed/ },
		{ patch: { planning: { defaultTaskPriority: "urgent" as never } }, match: /planning\.defaultTaskPriority/ },
		{ patch: { planning: { maxTasksPerAdd: 0 } }, match: /planning\.maxTasksPerAdd/ },
		{ patch: { planning: { maxTasksPerGraph: 0 } }, match: /planning\.maxTasksPerGraph/ },
		{ patch: { scheduling: { maxConcurrentAgents: 0 } }, match: /scheduling\.maxConcurrentAgents/ },
		{ patch: { scheduling: { leaseMinutes: 0 } }, match: /scheduling\.leaseMinutes/ },
		{ patch: { scheduling: { leaseMinutes: 999 } }, match: /scheduling\.leaseMinutes/ },
		{ patch: { scheduling: { leaseMinutes: 0.0001 } }, match: /scheduling\.leaseMinutes/ },
		{ patch: { scheduling: { criticalPathWeight: 6 } }, match: /scheduling\.criticalPathWeight/ },
		{
			patch: { scheduling: { priorityOrder: ["high", "high", "normal", "low"] } },
			match: /priorityOrder must not repeat/,
		},
		{ patch: { scheduling: { priorityOrder: ["high", "normal", "low"] } }, match: /priorityOrder must list each/ },
		{ patch: { scheduling: { roleConcurrency: { reviewer: 0 } } }, match: /roleConcurrency\.reviewer/ },
		{ patch: { scheduling: { worktreeIsolation: { branchPrefix: "" } } }, match: /branchPrefix/ },
		{ patch: { context: { targetCeilingTokens: 0 } }, match: /targetCeilingTokens/ },
		{ patch: { context: { softRatio: 0.95, hardRatio: 0.5 } }, match: /hardRatio must be between softRatio/ },
		{ patch: { context: { softRatio: 1.2 } }, match: /softRatio must be between 0 and 1/ },
		{ patch: { context: { estimateCharsPerToken: 1 } }, match: /estimateCharsPerToken/ },
		{
			patch: {
				context: {
					modelOverrides: [{ match: "m", contextWindow: 100, ceiling: null, softRatio: 0.9, hardRatio: 0.5 }],
				},
			},
			match: /modelOverrides\[0\]\.hardRatio/,
		},
		{ patch: { context: { compaction: { preserveTopics: [""] } } }, match: /preserveTopics/ },
		{ patch: { context: { prompt: { maxChars: 1000 } } }, match: /prompt\.maxChars/ },
		{ patch: { context: { prompt: { maxOpenTasks: 2 } } }, match: /prompt\.maxOpenTasks/ },
		{ patch: { context: { prompt: { blocks: { skill: "yes" as never } } } }, match: /blocks\.skill/ },
		{ patch: { delegation: { defaultPersistenceMode: "forever" as never } }, match: /defaultPersistenceMode/ },
		{ patch: { delegation: { maxInstructionsChars: 100 } }, match: /maxInstructionsChars/ },
		{ patch: { delegation: { defaultTools: [""] } }, match: /defaultTools/ },
		{
			patch: {
				delegation: {
					roles: [{ role: "r", match: "r", instructions: null, model: "bad", tools: null, persistenceMode: null }],
				},
			},
			match: /roles\[0\]\.model/,
		},
		{ patch: { modelRouting: { light: "no-slash" } }, match: /modelRouting\.light/ },
		{ patch: { modelRouting: { byPriority: { urgent: null } as never } }, match: /modelRouting\.byPriority/ },
		{ patch: { modelRouting: { escalateAfterAttempt: 0 } }, match: /escalateAfterAttempt/ },
		{ patch: { validation: { minEvidenceItems: 0 } }, match: /minEvidenceItems/ },
		{ patch: { validation: { independentVerifier: "always" as never } }, match: /independentVerifier/ },
		{ patch: { validation: { correctiveTask: { maxAttempts: 0 } } }, match: /correctiveTask\.maxAttempts/ },
		{
			patch: { validation: { commands: [{ name: "tests", command: "npm test", required: true, timeoutMs: 100 }] } },
			match: /commands\[0\]\.timeoutMs/,
		},
		{ patch: { budgets: { maxTotalTokens: 0 } }, match: /maxTotalTokens/ },
		{ patch: { budgets: { maxCostUsd: 0 } }, match: /maxCostUsd/ },
		{ patch: { budgets: { maxAttempts: 0 } }, match: /maxAttempts/ },
		{ patch: { budgets: { softWarningRatio: 1 } }, match: /softWarningRatio/ },
		{ patch: { budgets: { onExhaustion: "hide" as never } }, match: /onExhaustion/ },
		{ patch: { recovery: { maxCheckpoints: 3 } }, match: /maxCheckpoints/ },
		{ patch: { recovery: { journalLevel: "loud" as never } }, match: /journalLevel/ },
		{
			patch: { recovery: { resultRetention: "archiveAfterDays", resultRetentionDays: null } },
			match: /resultRetentionDays must be set/,
		},
		{ patch: { knowledge: { maxContentChars: 100 } }, match: /knowledge\.maxContentChars/ },
		{ patch: { knowledge: { kindsEnabled: ["opinion" as never] } }, match: /kindsEnabled/ },
		{ patch: { knowledge: { kindsEnabled: [] } }, match: /kindsEnabled must be a non-empty/ },
		{ patch: { knowledge: { consolidation: { everyNEntries: 2 } } }, match: /everyNEntries/ },
		{ patch: { observability: { journalInPanel: 10 } }, match: /journalInPanel/ },
	];
	for (const { patch, match } of cases) {
		assert.throws(() => mergeConfig(DEFAULT_CONFIG, patch as ConfigPatch), match, JSON.stringify(patch));
	}
});

it("migrates a real version 1 config to version 2 field by field", () => {
	const before = JSON.stringify(v1());
	const migrated = migrateConfig(v1());
	assert.equal(migrated.migratedFrom, 1);
	const c = migrated.config;
	assert.equal(c.version, 2);
	assert.equal(c.scheduling.maxConcurrentAgents, 2);
	assert.equal(c.scheduling.leaseMinutes, 15);
	assert.equal(c.budgets.maxTotalTokens, 50_000);
	assert.equal(c.budgets.maxAttempts, 4);
	assert.equal(c.context.targetCeilingTokens, 180_000);
	assert.equal(c.context.softRatio, 0.7);
	assert.equal(c.context.hardRatio, 0.88);
	assert.equal(c.context.prompt.maxAgents, 4);
	assert.equal(c.context.prompt.maxOpenTasks, 9);
	assert.equal(c.modelRouting.reasoning, "anthropic/claude");
	assert.equal(c.modelRouting.fallback, null);
	assert.equal(c.autoContinue, false);
	// New fields fill from the defaults.
	assert.equal(c.planning.requireAcceptanceCriteria, true);
	assert.equal(c.delegation.defaultPersistenceMode, "ephemeral");
	assert.equal(c.recovery.maxCheckpoints, 20);
	assert.equal(c.preset, "custom", "values differing from Balanced are marked custom");
	assert.doesNotThrow(() => validateConfig(c));
	// The old version 1 defaults migrate exactly to the version 2 defaults.
	const oldDefaults = v1({
		budgets: {
			maxTotalTokens: null,
			maxTaskTokens: null,
			maxAgentTokens: null,
			maxConcurrentAgents: 3,
			maxAttempts: 3,
			maxExecutionMs: null,
			maxDelegationDepth: 1,
		},
		context: {
			targetCeilingTokens: 250_000,
			reservedOutputTokens: 16_000,
			reinjectionTokens: 4_000,
			safetyMarginTokens: 8_000,
			softRatio: 0.75,
			hardRatio: 0.9,
		},
		modelRouting: { light: null, general: null, reasoning: null, verification: null },
		leaseMs: 1_800_000,
		autoContinue: true,
		maxAgentsListed: 8,
		maxTasksInPrompt: 12,
	});
	const fromDefaults = migrateConfig(oldDefaults);
	assert.equal(fromDefaults.migratedFrom, 1);
	assert.equal(fromDefaults.config.preset, "balanced");
	assert.deepEqual(fromDefaults.config, DEFAULT_CONFIG);
	assert.equal(JSON.stringify(v1()), before, "migration never mutates the raw value");
});

it("accepts version 2 files as they are, filling missing fields from defaults", () => {
	const raw = { version: 2, preset: "balanced", planning: { maxTasksPerAdd: 7 } };
	const migrated = migrateConfig(raw);
	assert.equal(migrated.migratedFrom, null);
	assert.equal(migrated.config.version, 2);
	assert.equal(migrated.config.planning.maxTasksPerAdd, 7);
	assert.equal(migrated.config.scheduling.maxConcurrentAgents, 3);
	assert.doesNotThrow(() => validateConfig(migrated.config));
});

it("refuses a newer configuration version instead of touching it", () => {
	const raw = { ...DEFAULT_CONFIG, version: 3, preset: "thorough" };
	const before = JSON.stringify(raw);
	assert.throws(
		() => migrateConfig(raw),
		(error: unknown) => {
			assert.ok(error instanceof ConfigVersionError);
			assert.equal(error.version, 3);
			assert.match(error.message, /newer than this plugin supports \(2\)/);
			assert.match(error.message, /read-only/);
			return true;
		},
	);
	assert.equal(JSON.stringify(raw), before);
	assert.throws(() => migrateConfig("not an object"), /not a JSON object/);
	assert.throws(() => migrateConfig({ ...DEFAULT_CONFIG, version: 0 }), /positive integer/);
});

it("validates the place policy and its caps", () => {
	assert.doesNotThrow(() => validatePolicy(DEFAULT_POLICY));
	assert.throws(
		() => validatePolicy({ ...DEFAULT_POLICY, defaults: { ...DEFAULT_POLICY.defaults, maxConcurrentAgents: 0 } }),
		/maxConcurrentAgents/,
	);
	assert.throws(
		() => validatePolicy({ ...DEFAULT_POLICY, caps: { ...DEFAULT_POLICY.caps, allowedProfiles: [] } }),
		/allowedProfiles/,
	);
	assert.throws(
		() => validatePolicy({ ...DEFAULT_POLICY, caps: { ...DEFAULT_POLICY.caps, verificationCap: "always" as never } }),
		/verificationCap/,
	);
	assert.throws(
		() => validatePolicy({ ...DEFAULT_POLICY, caps: { ...DEFAULT_POLICY.caps, maxConcurrentAgents: 0 } }),
		/maxConcurrentAgents/,
	);
});

it("resolves a project against place policy caps, reporting every clamp with its path, requested, effective and cap", () => {
	const project = mergeConfig(DEFAULT_CONFIG, {
		preset: "thorough",
		scheduling: { maxConcurrentAgents: 5 },
		budgets: {
			maxAttempts: 5,
			maxTotalTokens: null,
			maxTaskTokens: 50_000,
			maxAgentTokens: 20_000,
			maxExecutionMs: 900_000,
		},
		context: { targetCeilingTokens: 400_000 },
		delegation: { defaultContextMode: "fork", defaultTools: ["read", "bash", "edit"] },
		validation: {
			independentVerifier: "high",
			commands: [{ name: "tests", command: "npm test", required: true, timeoutMs: 60_000 }],
		},
	});
	const policy: PolicyShape = {
		...DEFAULT_POLICY,
		caps: {
			...DEFAULT_POLICY.caps,
			maxConcurrentAgents: 2,
			maxAttempts: 2,
			targetCeilingTokens: 200_000,
			maxTotalTokens: 100_000,
			maxTaskTokens: 40_000,
			maxAgentTokens: 30_000,
			maxExecutionMs: 600_000,
			verificationCap: "critical",
			allowFork: false,
			allowValidationCommands: false,
			subagentToolCeiling: ["read", "edit"],
			allowedProfiles: ["balanced", "economy"],
		},
	};
	const { config, clamped } = resolveConfig(project, policy);
	assert.equal(config.scheduling.maxConcurrentAgents, 2);
	assert.equal(config.budgets.maxAttempts, 2);
	assert.equal(config.budgets.maxTotalTokens, 100_000, "an unlimited project budget becomes the cap");
	assert.equal(config.budgets.maxTaskTokens, 40_000);
	assert.equal(config.budgets.maxAgentTokens, 20_000, "a value already under the cap is left alone");
	assert.equal(config.budgets.maxExecutionMs, 600_000);
	assert.equal(config.context.targetCeilingTokens, 200_000);
	assert.equal(config.delegation.defaultContextMode, "fresh");
	assert.deepEqual(config.delegation.defaultTools, ["read", "edit"]);
	assert.equal(config.validation.independentVerifier, "critical");
	assert.deepEqual(config.validation.commands, []);
	assert.equal(config.preset, "custom");
	assert.deepEqual(
		clamped.map((entry) => entry.path),
		[
			"budgets.maxAttempts",
			"budgets.maxExecutionMs",
			"budgets.maxTaskTokens",
			"budgets.maxTotalTokens",
			"context.targetCeilingTokens",
			"delegation.defaultContextMode",
			"delegation.defaultTools",
			"preset",
			"scheduling.maxConcurrentAgents",
			"validation.commands",
			"validation.independentVerifier",
		],
	);
	for (const entry of clamped) {
		assert.ok(entry.why.length > 0, `${entry.path} has a reason`);
		assert.ok("cap" in entry);
	}
	const byPath = new Map(clamped.map((entry) => [entry.path, entry]));
	assert.deepEqual(byPath.get("budgets.maxTotalTokens"), {
		path: "budgets.maxTotalTokens",
		requested: null,
		effective: 100_000,
		cap: 100_000,
		why: "total token budget capped by place policy (100000)",
	});
	assert.deepEqual(byPath.get("validation.independentVerifier")?.requested, "high");
	assert.deepEqual(byPath.get("validation.independentVerifier")?.effective, "critical");
	assert.deepEqual(byPath.get("validation.independentVerifier")?.cap, "critical");
	// The original project value is not mutated.
	assert.equal(project.scheduling.maxConcurrentAgents, 5);
});

it("leaves a project inside the policy untouched and does not clamp what policy permits", () => {
	const project = mergeConfig(DEFAULT_CONFIG, {
		preset: "balanced",
		delegation: { defaultTools: null, defaultContextMode: "fork" },
		validation: {
			independentVerifier: "critical",
			commands: [{ name: "tests", command: "npm test", required: true, timeoutMs: 60_000 }],
		},
	});
	const policy: PolicyShape = {
		...DEFAULT_POLICY,
		caps: {
			...DEFAULT_POLICY.caps,
			allowFork: true,
			allowValidationCommands: true,
			verificationCap: "high",
			subagentToolCeiling: ["read", "edit"],
			allowedProfiles: ["balanced", "economy", "thorough"],
		},
	};
	const { config, clamped } = resolveConfig(project, policy);
	assert.deepEqual(
		clamped.map((entry) => entry.path),
		["delegation.defaultTools"],
		"null (all tools) becomes the ceiling",
	);
	assert.deepEqual(config.delegation.defaultTools, ["read", "edit"]);
	assert.equal(config.delegation.defaultContextMode, "fork");
	assert.equal(config.validation.independentVerifier, "critical");
	assert.equal(config.validation.commands.length, 1);
	assert.deepEqual(resolveConfig(DEFAULT_CONFIG, DEFAULT_POLICY).clamped, []);
	assert.deepEqual(resolveConfig(DEFAULT_CONFIG, DEFAULT_POLICY).config, DEFAULT_CONFIG);
});

it("orders verifier requirements and keeps explicit default profiles and patches", () => {
	assert.deepEqual(VERIFIER_ORDER, ["off", "optional", "critical", "high"]);
	assert.equal(verifierRank("off"), 0);
	assert.equal(verifierRank("high"), 3);
	const patch = policyDefaultsPatch(DEFAULT_POLICY);
	assert.equal(patch.preset, "balanced");
	assert.equal(patch.scheduling?.maxConcurrentAgents, 3);
	assert.equal(patch.context?.compaction?.instructions, "");
	assert.deepEqual(policyDefaultsOverrides(DEFAULT_POLICY), {});
	const custom: PolicyShape = {
		...DEFAULT_POLICY,
		defaults: {
			...DEFAULT_POLICY.defaults,
			profile: "economy",
			maxConcurrentAgents: 2,
			waitByDefault: true,
			modelRouting: { ...DEFAULT_POLICY.defaults.modelRouting, reasoning: "anthropic/claude" },
		},
	};
	const overrides = policyDefaultsOverrides(custom);
	assert.deepEqual(overrides, {
		scheduling: { maxConcurrentAgents: 2 },
		delegation: { waitByDefault: true },
		modelRouting: { reasoning: "anthropic/claude" },
	});
	const { config, effective, clamped } = resolvePatch(
		DEFAULT_CONFIG,
		{ scheduling: { maxConcurrentAgents: 9 } },
		{ ...DEFAULT_POLICY, caps: { ...DEFAULT_POLICY.caps, maxConcurrentAgents: 4 } },
	);
	assert.equal(config.scheduling.maxConcurrentAgents, 9);
	assert.equal(effective.scheduling.maxConcurrentAgents, 4);
	assert.equal(clamped.length, 1);
});
