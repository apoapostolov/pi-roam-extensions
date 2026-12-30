// The engine against Voice Gate 1.5.0: test/parity-samples.json holds the five texts the port is checked on, and
// test/voice-gate-1.5.0.json is what the Python implementation's rules.lint and rules.gate_findings answered on
// them (no profile, no path), written by scripts/gen-from-voice-gate.py --parity. Words, every family's count, and
// each finding's rule, severity and message must match, so a change to a list, threshold or regex shows up here.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { findings, lint } from "../rules.ts";

type Samples = { readonly source: string; readonly samples: Record<string, string> };
type Fixture = {
	readonly source: string;
	readonly samples: Record<
		string,
		{
			readonly words: number;
			readonly context: string;
			readonly tells: Record<string, number>;
			readonly findings: (readonly [string, string, string])[];
		}
	>;
};

const SAMPLES = JSON.parse(readFileSync(new URL("./parity-samples.json", import.meta.url), "utf8")) as Samples;
const FIXTURE = JSON.parse(readFileSync(new URL("./voice-gate-1.5.0.json", import.meta.url), "utf8")) as Fixture;

it("carries the five samples and Voice Gate 1.5.0's answers for them", () => {
	assert.deepEqual(Object.keys(SAMPLES.samples).sort(), ["ai_tells", "clean", "docs_page", "em_dashes", "shape"]);
	assert.deepEqual(Object.keys(FIXTURE.samples).sort(), Object.keys(SAMPLES.samples).sort());
	assert.match(FIXTURE.source, /Voice Gate 1\.5\.0/);
});

for (const [name, text] of Object.entries(SAMPLES.samples)) {
	it(`matches Voice Gate 1.5.0 on ${name}`, () => {
		const expected = FIXTURE.samples[name];
		assert.ok(expected !== undefined, `the fixture answers for ${name}`);
		const result = lint(text);
		assert.equal(result.words, expected.words, "word count");
		assert.equal(result.context, expected.context, "register");
		for (const [key, count] of Object.entries(expected.tells)) {
			assert.equal(result.tells[key]?.count ?? -1, count, `family ${key}`);
		}
		const found = findings(result);
		assert.deepEqual(
			found.map((finding) => [finding.rule, finding.severity, finding.message]),
			expected.findings.map(([rule, severity, message]) => [rule, severity, message]),
		);
	});
}
