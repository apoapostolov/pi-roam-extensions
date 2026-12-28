// Typed /todo commands: empty or "build" asks the agent to build the remaining plan as todos; "clear" clears
// completed tasks; anything else is left to the composer as typed.

import assert from "node:assert/strict";
import { it } from "node:test";
import { TODO_BUILD_PROMPT, todoCommandOf } from "../command.ts";

it("reads /todo and /todo build as build, and /todo clear as clear", () => {
	assert.deepEqual(todoCommandOf("/todo"), { kind: "build" });
	assert.deepEqual(todoCommandOf("  /todo  "), { kind: "build" });
	assert.deepEqual(todoCommandOf("/todo build"), { kind: "build" });
	assert.deepEqual(todoCommandOf("/TODO  BUILD"), { kind: "build" });
	assert.deepEqual(todoCommandOf("/todo clear"), { kind: "clear" });
	assert.deepEqual(todoCommandOf("  /todo CLEAR  "), { kind: "clear" });
	assert.deepEqual(todoCommandOf("/todo remove"), { kind: "remove" });
	assert.deepEqual(todoCommandOf("  /TODO  REMOVE  "), { kind: "remove" });
});

it("leaves anything else to the composer", () => {
	assert.equal(todoCommandOf(""), undefined);
	assert.equal(todoCommandOf("/todos"), undefined);
	assert.equal(todoCommandOf("/todo2"), undefined);
	assert.equal(todoCommandOf("/todo clear extra"), undefined);
	assert.equal(todoCommandOf("/todo remove extra"), undefined);
	assert.equal(todoCommandOf("/todo build clear"), undefined);
	assert.equal(todoCommandOf("/todo other"), undefined);
	assert.equal(todoCommandOf("please /todo"), undefined);
	assert.equal(todoCommandOf("/todo clear\nmore"), undefined);
});

it("asks the agent for the non-completed planned parts from the session context", () => {
	assert.match(TODO_BUILD_PROMPT, /context/);
	assert.match(TODO_BUILD_PROMPT, /not completed/);
	assert.match(TODO_BUILD_PROMPT, /planned parts/);
	assert.match(TODO_BUILD_PROMPT, /todo tools/);
});
