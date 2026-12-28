import assert from "node:assert/strict";
import { it } from "node:test";
import {
	Classifiers,
	DEFAULT_TIMEOUT_MS,
	DecisionProviderKind,
	DecisionSettingsKind,
	MAX_TIMEOUT_MS,
	MIN_TIMEOUT_MS,
	ModelInput,
} from "../contract.ts";

it("declares the plugin's two kinds and the Classifiers remote with their names", () => {
	assert.equal(DecisionProviderKind.name, "apo.decision.provider");
	assert.equal(DecisionSettingsKind.name, "apo.decision.settings");
	assert.equal(Classifiers.name, "apo.decision.classifiers");
	assert.ok(DEFAULT_TIMEOUT_MS >= MIN_TIMEOUT_MS && DEFAULT_TIMEOUT_MS <= MAX_TIMEOUT_MS);
});

it("offers the model input schema the catalogs describe", () => {
	assert.ok(ModelInput !== undefined);
	assert.equal(DEFAULT_TIMEOUT_MS, 10_000);
	assert.equal(MIN_TIMEOUT_MS, 500);
	assert.equal(MAX_TIMEOUT_MS, 120_000);
});
