// The deterministic behavioral regression corpus' shared pieces: the frozen fixture file's shape, the outcome
// classification (policy_pass / incorrect_output / stale / orchestration_failure / invalid_environment) and the
// signal comparison the runner judges every scenario by. No network, no live models: every driver is a scripted
// provider, a fake sink or a pure function, frozen by `test/fixtures/eval/corpus.json`.

import { deepStrictEqual } from "node:assert";
import { readFileSync } from "node:fs";

/** How a scenario's observed outcome is classified. */
export type VerdictClass =
	| "policy_pass"
	| "incorrect_output"
	| "stale"
	| "orchestration_failure"
	| "invalid_environment";

/** What a fixture expects: the classification of the scenario's correct outcome and the exact signals observed. */
export type Expectation = {
	readonly classification: VerdictClass;
	readonly signals: Readonly<Record<string, unknown>>;
};

/** One frozen scenario: what it is, which driver runs it, its inputs and its oracle. */
export type Scenario = {
	readonly id: string;
	readonly family: string;
	readonly title: string;
	readonly driver: string;
	readonly inputs: Readonly<Record<string, unknown>>;
	readonly expect: Expectation;
};

/** The whole corpus file: its version, a summary oracle (counts) and the scenarios. */
export type Corpus = {
	readonly version: number;
	readonly description: string;
	readonly oracle: {
		readonly total: number;
		readonly families: Readonly<Record<string, number>>;
		readonly classifications: Readonly<Record<string, number>>;
	};
	readonly scenarios: readonly Scenario[];
};

/** What a driver observed. Defect fields are checked in a fixed order by `classifyOutcome`. */
export type Observation = {
	/** The signals the judge compares with the fixture's expectation. */
	readonly signals: Readonly<Record<string, unknown>>;
	/** Non-empty when a precondition of the scenario did not hold: the scenario is invalid, not a plugin failure. */
	readonly environment?: string;
	/** Non-empty when the orchestration transition the scenario expects did not happen. */
	readonly orchestrationFailure?: string;
	/** Non-empty when a value the plugin produced is wrong although the orchestration completed. */
	readonly incorrectOutput?: string;
	/** True when the scenario's correct outcome is stale evidence the plugin handled as stale. */
	readonly stale?: boolean;
};

/** A signal that differs between the fixture and the observation. */
export type SignalMismatch = {
	readonly name: string;
	readonly expected: unknown;
	readonly actual: unknown;
};

/** One scenario's judged result. */
export type ScenarioResult = {
	readonly scenario: Scenario;
	readonly classification: VerdictClass;
	readonly observation: Observation;
	readonly mismatches: readonly SignalMismatch[];
	/** Whether the observed classification and every signal match the frozen oracle. */
	readonly ok: boolean;
};

/** The whole run's report: the denominator and each classification's count, never only the passes. */
export type CorpusReport = {
	readonly total: number;
	readonly ok: number;
	readonly failed: readonly ScenarioResult[];
	readonly classifications: Readonly<Record<VerdictClass, number>>;
	readonly families: Readonly<Record<string, number>>;
	readonly results: readonly ScenarioResult[];
};

/**
 * Deterministically classifies one observation, in a fixed priority:
 * invalid environment → orchestration failure → incorrect output → stale → policy pass. A scenario whose expected
 * outcome is a stale result the plugin correctly refused is `stale`; a plugin that wrongly allowed it is an
 * orchestration failure (the driver sets the defect field).
 */
export function classifyOutcome(observation: Observation): VerdictClass {
	if (observation.environment !== undefined) return "invalid_environment";
	if (observation.orchestrationFailure !== undefined) return "orchestration_failure";
	if (observation.incorrectOutput !== undefined) return "incorrect_output";
	if (observation.stale === true) return "stale";
	return "policy_pass";
}

/** Signals present in `actual` whose value differs from `expected` (deep equality, own enumerable keys). */
export function signalMismatches(
	expected: Readonly<Record<string, unknown>>,
	actual: Readonly<Record<string, unknown>>,
): SignalMismatch[] {
	const mismatches: SignalMismatch[] = [];
	for (const name of Object.keys(expected)) {
		try {
			deepStrictEqual(actual[name], expected[name]);
		} catch {
			mismatches.push({ name, expected: expected[name], actual: actual[name] });
		}
	}
	return mismatches;
}

/** Judges one scenario's observation against its frozen fixture. */
export function judge(scenario: Scenario, observation: Observation): ScenarioResult {
	const classification = classifyOutcome(observation);
	const mismatches = signalMismatches(scenario.expect.signals, observation.signals);
	const ok =
		observation.environment === undefined &&
		classification === scenario.expect.classification &&
		mismatches.length === 0;
	return { scenario, classification, observation, mismatches, ok };
}

/** Runs `scenarios` through the drivers (by driver name), catches a thrown error as an invalid environment, and
 * reports the denominator and each classification's count. */
export async function runCorpus(
	corpus: Corpus,
	drivers: Readonly<Record<string, (inputs: Readonly<Record<string, unknown>>) => Promise<Observation>>>,
): Promise<CorpusReport> {
	const results: ScenarioResult[] = [];
	const classifications: Record<VerdictClass, number> = {
		policy_pass: 0,
		incorrect_output: 0,
		stale: 0,
		orchestration_failure: 0,
		invalid_environment: 0,
	};
	const families: Record<string, number> = {};
	for (const scenario of corpus.scenarios) {
		const driver = drivers[scenario.driver];
		let observation: Observation;
		if (driver === undefined) {
			observation = { signals: {}, environment: `no driver named ${scenario.driver}` };
		} else {
			try {
				observation = await driver(scenario.inputs);
			} catch (error) {
				observation = {
					signals: {},
					environment: `the driver threw: ${error instanceof Error ? error.message : String(error)}`,
				};
			}
		}
		const result = judge(scenario, observation);
		results.push(result);
		classifications[result.classification]++;
		families[scenario.family] = (families[scenario.family] ?? 0) + 1;
	}
	const failed = results.filter((result) => !result.ok);
	return {
		total: results.length,
		ok: results.length - failed.length,
		failed,
		classifications,
		families,
		results,
	};
}

/** Reads the frozen corpus file. */
export function loadCorpus(): Corpus {
	const url = new URL("./fixtures/eval/corpus.json", import.meta.url);
	return JSON.parse(readFileSync(url, "utf8")) as Corpus;
}
