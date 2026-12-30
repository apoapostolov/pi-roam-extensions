// The engine against Voice Gate 1.5.0: the fixture in voice-gate-1.5.0.json is what the Python implementation's
// rules.lint and rules.gate_findings answered on five samples (text, no profile, no path). Words, every family's
// count, and each finding's rule, severity and message must match, so a change to a list, threshold or regex in the
// port shows up here.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { findings, lint } from "../rules.ts";

type Fixture = {
	readonly source: string;
	readonly samples: Record<
		string,
		{
			readonly text: string;
			readonly words: number;
			readonly context: string;
			readonly tells: Record<string, number>;
			readonly findings: (readonly [string, string, string])[];
		}
	>;
};

const FIXTURE = JSON.parse(readFileSync(new URL("./voice-gate-1.5.0.json", import.meta.url), "utf8")) as Fixture;

it("carries the five samples of Voice Gate 1.5.0", () => {
	assert.deepEqual(Object.keys(FIXTURE.samples).sort(), ["ai_tells", "clean", "docs_page", "em_dashes", "shape"]);
	assert.match(FIXTURE.source, /Voice Gate 1\.5\.0/);
});

for (const [name, expected] of Object.entries(FIXTURE.samples)) {
	it(`matches Voice Gate 1.5.0 on ${name}`, () => {
		const result = lint(expected.text);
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
