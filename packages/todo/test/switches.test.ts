// The todo switches value's version 2 migration: an older stored list keeps the switches it names that the kind still
// knows (including manage), drops names it no longer knows, and leaves the new switches on.

import assert from "node:assert/strict";
import { it } from "node:test";
import { migrateSwitches } from "../server.ts";

it("migrates an older store of switch names to the ten switches, dropping unknown names", () => {
	assert.deepEqual(migrateSwitches(["create", "manage"]), ["create", "manage"]);
	assert.deepEqual(migrateSwitches(["bulk", "bogus", "cleanup"]), ["bulk", "cleanup"]);
	assert.deepEqual(migrateSwitches(["create", "create"]), ["create"]);
	assert.deepEqual(migrateSwitches([]), []);
	assert.deepEqual(migrateSwitches({ old: true }), []);
	assert.deepEqual(migrateSwitches(null), []);
});
