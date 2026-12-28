// The general settings value's version 3 migration: an older value keeps Markdown and Project Management and gains
// Row actions on; malformed old values migrate to Row actions on and both other switches off.

import assert from "node:assert/strict";
import { it } from "node:test";
import { migrateSettings } from "../server.ts";

it("migrates older settings values to add Row actions on and keep old switches", () => {
	assert.deepEqual(migrateSettings({ markdown: true }), {
		rowActions: true,
		markdown: true,
		projectManagement: false,
	});
	assert.deepEqual(migrateSettings({ markdown: false }), {
		rowActions: true,
		markdown: false,
		projectManagement: false,
	});
	assert.deepEqual(migrateSettings({ markdown: true, projectManagement: true }), {
		rowActions: true,
		markdown: true,
		projectManagement: true,
	});
	assert.deepEqual(migrateSettings({ markdown: true, projectManagement: true, rowActions: false }), {
		rowActions: false,
		markdown: true,
		projectManagement: true,
	});
	assert.deepEqual(migrateSettings({ old: true }), {
		rowActions: true,
		markdown: false,
		projectManagement: false,
	});
	assert.deepEqual(migrateSettings(null), {
		rowActions: true,
		markdown: false,
		projectManagement: false,
	});
});
