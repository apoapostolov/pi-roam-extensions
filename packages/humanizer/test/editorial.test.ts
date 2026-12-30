// The catalog and the reader checks the plan tool answers: 110 patterns numbered 1 to 110, each with a title and
// guidance, and the ten checks a mechanical rule cannot make.

import assert from "node:assert/strict";
import { it } from "node:test";
import { CATALOG } from "../catalog.ts";
import { PLAN_INSTRUCTION, REVIEW_CHECKS } from "../editorial.ts";

it("carries all 110 catalog patterns, numbered 1 to 110 in order", () => {
	assert.equal(CATALOG.length, 110);
	assert.deepEqual(
		CATALOG.map((pattern) => pattern.id),
		Array.from({ length: 110 }, (_, at) => at + 1),
	);
	assert.equal(CATALOG[0]?.title, "Significance inflation");
	for (const pattern of CATALOG) {
		assert.ok(pattern.title.length > 0, `pattern ${pattern.id} has a title`);
		assert.ok(pattern.guidance.length > 20, `pattern ${pattern.id} has guidance`);
	}
});

it("carries the ten reader checks and the one instruction that goes with them", () => {
	assert.deepEqual(Object.keys(REVIEW_CHECKS).sort(), [
		"claims",
		"completion",
		"delivery",
		"meaning",
		"movement",
		"narrative",
		"overcorrection",
		"preservation",
		"reader",
		"voice",
	]);
	for (const text of Object.values(REVIEW_CHECKS)) assert.ok(text.length > 40);
	assert.match(PLAN_INSTRUCTION, /lexical match alone does not authorize editing/);
});
