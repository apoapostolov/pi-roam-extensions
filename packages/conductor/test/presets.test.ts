// Presets, pure: each bundle applies the designed values and is detected back, any edit makes a project Custom, the
// diff lists what differs, and a new project's config comes from the place policy profile → changed policy defaults →
// explicit init patch with its preset labelled by what the final values actually match.

import assert from "node:assert/strict";
import { it } from "node:test";
import { DEFAULT_CONFIG, DEFAULT_POLICY, mergeConfig } from "../config.ts";
import {
	applyPreset,
	configForNewProject,
	detectPreset,
	diffFromBalanced,
	diffFromPreset,
	PRESET_NAMES,
	PRESET_PATCHES,
	presetPatch,
} from "../presets.ts";
import type { PolicyShape } from "../types.ts";

it("ships exactly the three bundles and each applies its designed key values", () => {
	assert.deepEqual(PRESET_NAMES, ["economy", "balanced", "thorough"]);
	assert.deepEqual(Object.keys(PRESET_PATCHES).sort(), ["balanced", "economy", "thorough"]);
	assert.deepEqual(presetPatch("thorough"), PRESET_PATCHES.thorough);

	const economy = applyPreset(DEFAULT_CONFIG, "economy");
	assert.equal(economy.preset, "economy");
	assert.equal(economy.scheduling.maxConcurrentAgents, 1);
	assert.equal(economy.budgets.maxAttempts, 2);
	assert.equal(economy.context.targetCeilingTokens, 150_000);
	assert.equal(economy.context.softRatio, 0.8);
	assert.equal(economy.context.hardRatio, 0.92);
	assert.equal(economy.context.prompt.maxOpenTasks, 6);
	assert.equal(economy.delegation.waitByDefault, true);
	assert.equal(economy.validation.independentVerifier, "off");
	assert.equal(economy.validation.correctiveTask.maxAttempts, 1);
	assert.equal(economy.recovery.maxCheckpoints, 10);
	assert.equal(economy.recovery.checkpointOn.taskCompleted, false);
	assert.equal(economy.observability.notifyOn.validationFailed, false);

	const balanced = applyPreset(DEFAULT_CONFIG, "balanced");
	assert.equal(balanced.preset, "balanced");
	assert.deepEqual(balanced, DEFAULT_CONFIG);

	const thorough = applyPreset(DEFAULT_CONFIG, "thorough");
	assert.equal(thorough.preset, "thorough");
	assert.equal(thorough.scheduling.maxConcurrentAgents, 5);
	assert.equal(thorough.budgets.maxAttempts, 5);
	assert.equal(thorough.context.targetCeilingTokens, 300_000);
	assert.equal(thorough.context.softRatio, 0.65);
	assert.equal(thorough.context.hardRatio, 0.85);
	assert.equal(thorough.context.prompt.maxOpenTasks, 20);
	assert.equal(thorough.delegation.defaultPersistenceMode, "persistent");
	assert.equal(thorough.validation.independentVerifier, "critical");
	assert.equal(thorough.validation.minEvidenceItems, 2);
	assert.equal(thorough.validation.correctiveTask.maxAttempts, 3);
	assert.equal(thorough.recovery.maxCheckpoints, 50);
	assert.equal(thorough.observability.notifyOn.validationFailed, true);
});

it("detects the matching preset and marks any changed value custom", () => {
	assert.equal(detectPreset(DEFAULT_CONFIG), "balanced");
	for (const name of PRESET_NAMES) assert.equal(detectPreset(applyPreset(DEFAULT_CONFIG, name)), name);
	const thorough = applyPreset(DEFAULT_CONFIG, "thorough");
	assert.equal(detectPreset(mergeConfig(thorough, { validation: { minEvidenceItems: 3 } })), "custom");
	assert.equal(detectPreset(mergeConfig(DEFAULT_CONFIG, { budgets: { maxAttempts: 4 } })), "custom");
	// Editing any field away from the preset's complete configuration makes it custom.
	const withExtra = mergeConfig(DEFAULT_CONFIG, {
		context: { compaction: { preserveTopics: ["objective"] } },
		validation: { commands: [{ name: "t", command: "true", required: true, timeoutMs: 5000 }] },
	});
	assert.equal(detectPreset(withExtra), "custom");
});

it("lists the fields that differ from a preset, ordered by path", () => {
	assert.deepEqual(diffFromBalanced(DEFAULT_CONFIG), []);
	const thorough = applyPreset(DEFAULT_CONFIG, "thorough");
	assert.deepEqual(diffFromBalanced(thorough), [
		{ path: "budgets.maxAttempts", requested: 5, preset: 3 },
		{ path: "context.hardRatio", requested: 0.85, preset: 0.9 },
		{ path: "context.prompt.maxOpenTasks", requested: 20, preset: 12 },
		{ path: "context.softRatio", requested: 0.65, preset: 0.75 },
		{ path: "context.targetCeilingTokens", requested: 300_000, preset: 250_000 },
		{ path: "delegation.defaultPersistenceMode", requested: "persistent", preset: "ephemeral" },
		{ path: "observability.notifyOn.validationFailed", requested: true, preset: false },
		{ path: "recovery.maxCheckpoints", requested: 50, preset: 20 },
		{ path: "scheduling.maxConcurrentAgents", requested: 5, preset: 3 },
		{ path: "validation.correctiveTask.maxAttempts", requested: 3, preset: 2 },
		{ path: "validation.independentVerifier", requested: "critical", preset: "off" },
		{ path: "validation.minEvidenceItems", requested: 2, preset: 1 },
	]);
	assert.deepEqual(
		diffFromPreset(DEFAULT_CONFIG, "thorough")
			.map((diff) => diff.path)
			.slice(0, 2),
		["budgets.maxAttempts", "context.hardRatio"],
	);
});

it("builds a new project from the policy profile, changed policy defaults and the init patch", () => {
	// Built-in policy: Balanced, every default unchanged → exactly the defaults.
	const plain = configForNewProject(DEFAULT_POLICY);
	assert.deepEqual(plain, DEFAULT_CONFIG);
	assert.equal(plain.preset, "balanced");

	// The policy's profile applies its bundle, with untouched place defaults not overriding it.
	const economyPolicy: PolicyShape = {
		...DEFAULT_POLICY,
		defaults: { ...DEFAULT_POLICY.defaults, profile: "economy" },
	};
	const economy = configForNewProject(economyPolicy);
	assert.equal(economy.preset, "economy");
	assert.equal(economy.scheduling.maxConcurrentAgents, 1, "the profile's concurrency stands");
	assert.equal(economy.budgets.maxAttempts, 2);
	assert.equal(economy.context.targetCeilingTokens, 150_000);

	// A place that changed a default overrides the bundle for that field only.
	const tuned: PolicyShape = {
		...DEFAULT_POLICY,
		defaults: {
			...DEFAULT_POLICY.defaults,
			profile: "economy",
			maxConcurrentAgents: 2,
			compactionInstructions: "Keep the failing test names.",
			preserveTopics: ["objective", "validation failures"],
			modelRouting: { light: "faux/faux-1", general: null, reasoning: "faux/faux-thinking", verification: null },
			waitByDefault: true,
			defaultPersistenceMode: "persistent",
		},
	};
	const fromTuned = configForNewProject(tuned);
	assert.equal(fromTuned.scheduling.maxConcurrentAgents, 2);
	assert.equal(fromTuned.budgets.maxAttempts, 2, "the economy bundle's attempts still stand");
	assert.equal(fromTuned.context.compaction.instructions, "Keep the failing test names.");
	assert.deepEqual(fromTuned.context.compaction.preserveTopics, ["objective", "validation failures"]);
	assert.equal(fromTuned.modelRouting.light, "faux/faux-1");
	assert.equal(fromTuned.modelRouting.reasoning, "faux/faux-thinking");
	assert.equal(fromTuned.delegation.waitByDefault, true);
	assert.equal(fromTuned.delegation.defaultPersistenceMode, "persistent");
	assert.equal(fromTuned.preset, "custom", "policy defaults changed values away from the bundle");

	// An explicit profile argument (from init) chooses another bundle over the policy's default profile.
	const thorough = configForNewProject(DEFAULT_POLICY, {}, "thorough");
	assert.equal(thorough.preset, "thorough");
	assert.equal(thorough.scheduling.maxConcurrentAgents, 5);

	// An explicit init patch wins last, and the preset label describes the final values.
	const patched = configForNewProject(DEFAULT_POLICY, {
		budgets: { maxTotalTokens: 50_000 },
		scheduling: { maxConcurrentAgents: 1 },
		context: { targetCeilingTokens: 150_000 },
	});
	assert.equal(patched.budgets.maxTotalTokens, 50_000);
	assert.equal(patched.scheduling.maxConcurrentAgents, 1);
	assert.equal(patched.preset, "custom", "the patch changed only some bundle fields");
	const thoroughShape = configForNewProject(DEFAULT_POLICY, {
		scheduling: { maxConcurrentAgents: 4 },
	});
	assert.equal(thoroughShape.preset, "custom");
	const economyFromPatch = configForNewProject(DEFAULT_POLICY, PRESET_PATCHES.economy as never);
	assert.equal(economyFromPatch.preset, "economy");
	assert.equal(economyFromPatch.scheduling.maxConcurrentAgents, 1);
});
