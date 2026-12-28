// Typed /genui: the slash command the composer part intercepts (preset and scope words, any order; anything else
// is a message like any other).

import assert from "node:assert/strict";
import { it } from "node:test";
import { genuiCommandOf } from "../typed-command.ts";

it("reads /genui with an optional preset and scope word, in either order", () => {
	assert.deepEqual(genuiCommandOf("/genui"), { preset: undefined, scope: undefined });
	assert.deepEqual(genuiCommandOf("  /genui minimal  "), { preset: "minimal", scope: undefined });
	assert.deepEqual(genuiCommandOf("/genui standard project"), { preset: "standard", scope: "project" });
	assert.deepEqual(genuiCommandOf("/genui infographic session"), { preset: "infographic", scope: "session" });
	assert.deepEqual(genuiCommandOf("/GENUI Full"), { preset: "full", scope: undefined });
	assert.deepEqual(genuiCommandOf("/genui off project"), { preset: "off", scope: "project" });
});

it("leaves anything else alone: other text, unknown words, repeated words, other commands", () => {
	assert.equal(genuiCommandOf("draw me a chart /genui"), undefined);
	assert.equal(genuiCommandOf("please /genui"), undefined);
	assert.equal(genuiCommandOf("/genui fast"), undefined);
	assert.equal(genuiCommandOf("/genui minimal minimal"), undefined);
	assert.equal(genuiCommandOf("/genui project session"), undefined);
	assert.equal(genuiCommandOf("/genui minimal fast"), undefined);
	assert.equal(genuiCommandOf("/genui2"), undefined);
	assert.equal(genuiCommandOf("/genui/nope"), undefined);
	assert.equal(genuiCommandOf(""), undefined);
	assert.equal(genuiCommandOf("/compact"), undefined);
});
