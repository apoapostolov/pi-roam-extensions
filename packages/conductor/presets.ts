// The named configuration bundles (presets) and turning a place policy into a new project's config: applying a preset,
// detecting which preset a config matches (or `custom`), listing the differences from a preset, and building the
// starting config of a new objective from the place policy, an optional profile and an explicit init patch. Pure.

import {
	configChanges,
	DEFAULT_CONFIG,
	DEFAULT_POLICY,
	mergeConfig,
	policyDefaultsOverrides,
	policyDefaultsPatch,
} from "./config.ts";
import type { ConductorConfigShape, ConfigPatch, ConfigPreset, PolicyShape, PresetName } from "./types.ts";

/** The preset names, in the order settings list them. */
export const PRESET_NAMES: readonly PresetName[] = ["economy", "balanced", "thorough"];

/**
 * What each preset sets. The Balanced bundle is exactly the built-in defaults; Economy and Thorough change the
 * agreement between cost, concurrency, verification and durability. Arrays (topics, roles, commands) are not touched
 * by presets; every value left out keeps the base it is applied to.
 */
export const PRESET_PATCHES: Readonly<Record<PresetName, ConfigPatch>> = {
	economy: {
		scheduling: { maxConcurrentAgents: 1 },
		budgets: { maxAttempts: 2 },
		context: {
			targetCeilingTokens: 150_000,
			softRatio: 0.8,
			hardRatio: 0.92,
			prompt: { maxOpenTasks: 6 },
		},
		delegation: { waitByDefault: true, defaultPersistenceMode: "ephemeral" },
		validation: {
			independentVerifier: "off",
			minEvidenceItems: 1,
			correctiveTask: { maxAttempts: 1 },
		},
		recovery: { maxCheckpoints: 10, checkpointOn: { taskCompleted: false } },
		observability: { notifyOn: { validationFailed: false } },
	},
	balanced: {
		scheduling: { maxConcurrentAgents: 3 },
		budgets: { maxAttempts: 3 },
		context: {
			targetCeilingTokens: 250_000,
			softRatio: 0.75,
			hardRatio: 0.9,
			prompt: { maxOpenTasks: 12 },
		},
		delegation: { waitByDefault: false, defaultPersistenceMode: "ephemeral" },
		validation: {
			independentVerifier: "off",
			minEvidenceItems: 1,
			correctiveTask: { maxAttempts: 2 },
		},
		recovery: { maxCheckpoints: 20, checkpointOn: { taskCompleted: true } },
		observability: { notifyOn: { validationFailed: false } },
	},
	thorough: {
		scheduling: { maxConcurrentAgents: 5 },
		budgets: { maxAttempts: 5 },
		context: {
			targetCeilingTokens: 300_000,
			softRatio: 0.65,
			hardRatio: 0.85,
			prompt: { maxOpenTasks: 20 },
		},
		delegation: { waitByDefault: false, defaultPersistenceMode: "persistent" },
		validation: {
			independentVerifier: "critical",
			minEvidenceItems: 2,
			correctiveTask: { maxAttempts: 3 },
		},
		recovery: { maxCheckpoints: 50, checkpointOn: { taskCompleted: true } },
		observability: { notifyOn: { validationFailed: true } },
	},
};

/** The patch of preset `name`. */
export function presetPatch(name: PresetName): ConfigPatch {
	return PRESET_PATCHES[name];
}

/** The leaves of a patch: JSON path → value (arrays are leaves; nested objects are walked). */
export function patchLeaves(patch: ConfigPatch, prefix = ""): { readonly path: string; readonly value: unknown }[] {
	const leaves: { path: string; value: unknown }[] = [];
	for (const [key, value] of Object.entries(patch)) {
		const path = prefix === "" ? key : `${prefix}.${key}`;
		if (value !== undefined && typeof value === "object" && value !== null && !Array.isArray(value)) {
			leaves.push(...patchLeaves(value as ConfigPatch, path));
		} else if (value !== undefined) {
			leaves.push({ path, value });
		}
	}
	return leaves;
}

/** Reads a dotted path of a config. */
export function valueAtPath(config: ConductorConfigShape, path: string): unknown {
	let current: unknown = config;
	for (const part of path.split(".")) {
		if (current === null || typeof current !== "object") return undefined;
		current = (current as Record<string, unknown>)[part];
	}
	return current;
}

/**
 * Applies preset `name` over `config` (leaving fields the bundle does not name untouched) and marks the result with
 * that preset. The caller may clamp it against a policy afterwards.
 */
export function applyPreset(config: ConductorConfigShape, name: PresetName): ConductorConfigShape {
	const merged = mergeConfig(config, PRESET_PATCHES[name]);
	return { ...merged, preset: name };
}

/** The complete configuration a preset stands for (the built-in defaults with its bundle applied). */
export function presetConfig(name: PresetName): ConductorConfigShape {
	return { ...mergeConfig(DEFAULT_CONFIG, PRESET_PATCHES[name]), preset: name };
}

/** A configuration with the preset label neutral, so profile comparisons look at values only. */
function valuesOnly(config: ConductorConfigShape): ConductorConfigShape {
	return { ...config, preset: "balanced" };
}

/** Which preset `config` matches exactly (every value, version ignored), or `custom` once any field differs. */
export function detectPreset(config: ConductorConfigShape): ConfigPreset {
	for (const name of ["balanced", "economy", "thorough"] as const) {
		if (configChanges(valuesOnly(presetConfig(name)), valuesOnly(config)).length === 0) return name;
	}
	return "custom";
}

/** One field where a config differs from a preset's bundle. */
export type PresetDifference = {
	readonly path: string;
	readonly requested: unknown;
	readonly preset: unknown;
};

/** Every field whose value `config` differs from what preset `name` stands for, in path order. */
export function diffFromPreset(config: ConductorConfigShape, name: PresetName): PresetDifference[] {
	return configChanges(valuesOnly(presetConfig(name)), valuesOnly(config)).map((change) => ({
		path: change.path,
		requested: change.after,
		preset: change.before,
	}));
}

/** Every difference from the Balanced bundle (empty when the config is Balanced). */
export function diffFromBalanced(config: ConductorConfigShape): PresetDifference[] {
	return diffFromPreset(config, "balanced");
}

/**
 * The starting configuration of a new objective from a place policy: the chosen profile's bundle (the explicit
 * `profile`, else the policy's default profile), the policy defaults the place actually changed from Pi's built-in
 * policy, then an explicit init patch on top. The stored `preset` is what the final values actually match.
 */
export function configForNewProject(
	policy: PolicyShape = DEFAULT_POLICY,
	patch: ConfigPatch = {},
	profile?: PresetName,
): ConductorConfigShape {
	const inherited = policy.defaults.profile;
	const chosen = profile ?? inherited;
	let config = applyPreset(DEFAULT_CONFIG, chosen);
	// Only defaults the place changed from built-ins override the chosen bundle (so a profile with untouched place
	// defaults keeps its own concurrency, attempts, ceiling, routing and verifier).
	const overrides = policyDefaultsOverrides(policy);
	if (Object.keys(overrides).length > 0) {
		config = mergeConfig(config, overrides);
		// When the caller chose another profile than the policy default, the policy's profile-specific defaults still
		// stand for fields the place customized; policyDefaultsOverrides already carries only those.
	}
	if (Object.keys(patch).length > 0) config = mergeConfig(config, patch);
	const detected = detectPreset(config);
	return { ...config, preset: detected };
}

/** The complete defaults patch of a policy (for settings forms and tests): all policy defaults as config paths. */
export function policyConfigPatch(policy: PolicyShape): ConfigPatch {
	return policyDefaultsPatch(policy);
}
