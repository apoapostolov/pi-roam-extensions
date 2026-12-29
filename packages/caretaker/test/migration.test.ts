// The settings value's version 2 migration: an older value keeps its automatic cleanup switch and age and gets Pi
// Roam's own send keys (Enter steers, Option/Alt+Enter queues); malformed old values migrate as the defaults, and a
// version 2 value keeps its send keys.

import assert from "node:assert/strict";
import { it } from "node:test";
import { migrateSettings } from "../server.ts";

it("migrates a version 1 value: the cleanup switch and age kept, Pi Roam's own send keys added", () => {
	assert.deepEqual(migrateSettings({ enabled: true, days: 60 }, 1), {
		enabled: true,
		days: 60,
		sendKeys: "default",
	});
	assert.deepEqual(migrateSettings({ enabled: false, days: 3 }, 1), {
		enabled: false,
		days: 3,
		sendKeys: "default",
	});
	// Malformed old values migrate as the defaults.
	assert.deepEqual(migrateSettings({}, 1), { enabled: false, days: 30, sendKeys: "default" });
	assert.deepEqual(migrateSettings({ enabled: "yes", days: 5 }, 1), { enabled: false, days: 30, sendKeys: "default" });
	assert.deepEqual(migrateSettings(null, 1), { enabled: false, days: 30, sendKeys: "default" });
});

it("keeps a version 2 value's send keys and migrates an unknown one to the default", () => {
	assert.deepEqual(migrateSettings({ enabled: true, days: 7, sendKeys: "swapped" }, 2), {
		enabled: true,
		days: 7,
		sendKeys: "swapped",
	});
	assert.deepEqual(migrateSettings({ enabled: false, days: 90, sendKeys: "default" }, 2), {
		enabled: false,
		days: 90,
		sendKeys: "default",
	});
	assert.deepEqual(migrateSettings({ enabled: true, days: 14, sendKeys: "else" }, 2), {
		enabled: true,
		days: 14,
		sendKeys: "default",
	});
});
