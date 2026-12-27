import assert from "node:assert/strict";
import { test } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import {
	migratePoolData,
	migratePoolDataV2,
	migratePoolDataV3,
	migratePoolDataV4,
	migratePoolDataV5,
} from "../store.ts";

/** A version 1 pool as the first release stored it: its keys had no renewal day. */
function v1Pool() {
	const at = (n: number): EpochMs => n as EpochMs;
	return {
		keys: [
			{
				id: "01a2b838-0b18-7665-86e1-18439f87fae7",
				label: "19th",
				hint: "QIf1",
				addedAt: at(10),
				checkedAt: at(20),
				state: "ok" as const,
				error: "",
				usage: {
					rolling: { percent: 9, status: "ok", resetsAt: at(100) },
					weekly: { percent: 81, status: "ok", resetsAt: at(200) },
					monthly: { percent: 52, status: "ok", resetsAt: at(300) },
				},
			},
			{
				id: "01a2b839-6696-7665-86e1-185ef31bb065",
				label: "3rd",
				hint: "IGH6",
				addedAt: at(11),
				checkedAt: at(21),
				state: "error" as const,
				error: "HTTP 429",
				usage: null,
			},
		],
		active: "01a2b838-0b18-7665-86e1-18439f87fae7",
		threshold: 5,
		checkedAt: at(30),
		rotatedAt: at(40),
		lastError: "",
	};
}

test("migrates a version 1 pool: every key gains a renewal day, unset, and nothing else changes", () => {
	const old = v1Pool();
	const now = migratePoolData(old);
	assert.equal(now.threshold, 5);
	assert.equal(now.active, old.active);
	assert.equal(now.rotatedAt, 40);
	assert.equal(now.keys.length, 2);
	assert.deepEqual(now.keys[0], { ...old.keys[0], renewDay: 0 });
	assert.deepEqual(now.keys[1], { ...old.keys[1], renewDay: 0 });
	// Pure: the old value is untouched and migrates the same again.
	assert.equal("renewDay" in old.keys[0], false);
	assert.deepEqual(migratePoolData(old), now);
});

test("migrates a version 2 pool: every key gains an empty account email, and nothing else changes", () => {
	const v2 = migratePoolData(v1Pool());
	const v3 = migratePoolDataV2(v2);
	assert.equal(v3.keys.length, 2);
	assert.deepEqual(v3.keys[0], { ...v2.keys[0], account: "" });
	assert.deepEqual(v3.keys[1], { ...v2.keys[1], account: "" });
	assert.equal(v3.threshold, 5);
	assert.equal(v3.active, v2.active);
	// Pure: version 2 is untouched.
	assert.equal("account" in v2.keys[0], false);
	assert.deepEqual(migratePoolDataV2(v2), v3);
});

test("migrates a version 3 pool: it gains the pill's default window thresholds and keeps everything else", () => {
	const v3 = migratePoolDataV2(migratePoolData(v1Pool()));
	const v4 = migratePoolDataV3(v3);
	assert.equal(v4.rollingBelow, 50);
	assert.equal(v4.weeklyBelow, 50);
	assert.deepEqual(v4.keys, v3.keys);
	assert.equal(v4.threshold, v3.threshold);
	assert.equal(v4.active, v3.active);
	// Pure: version 3 is untouched.
	assert.equal("rollingBelow" in v3, false);
	assert.deepEqual(migratePoolDataV3(v3), v4);
});

test("migrates a version 4 pool: it gains the default 10-minute check interval and keeps everything else", () => {
	const v4 = migratePoolDataV3(migratePoolDataV2(migratePoolData(v1Pool())));
	const v5 = migratePoolDataV4(v4);
	assert.equal(v5.intervalMin, 10);
	assert.equal(v5.threshold, v4.threshold);
	assert.equal(v5.rollingBelow, v4.rollingBelow);
	assert.equal(v5.weeklyBelow, v4.weeklyBelow);
	assert.deepEqual(v5.keys, v4.keys);
	// Pure: version 4 is untouched.
	assert.equal("intervalMin" in v4, false);
	assert.deepEqual(migratePoolDataV4(v4), v5);
});

test("migrates a version 5 pool: no manual choice, a 3-day hold and everything else kept", () => {
	const v5 = migratePoolDataV4(migratePoolDataV3(migratePoolDataV2(migratePoolData(v1Pool()))));
	const v6 = migratePoolDataV5(v5);
	assert.equal(v6.manualKey, "");
	assert.equal(v6.manualUntil, 0);
	assert.equal(v6.manualDays, 3);
	assert.equal(v6.intervalMin, 10);
	assert.deepEqual(v6.keys, v5.keys);
	// Pure: version 5 is untouched.
	assert.equal("manualKey" in v5, false);
	assert.deepEqual(migratePoolDataV5(v5), v6);
});

test("migrates an empty version 1 pool to an empty pool", () => {
	const at = (n: number): EpochMs => n as EpochMs;
	assert.deepEqual(
		migratePoolData({ keys: [], active: "", threshold: 15, checkedAt: at(0), rotatedAt: at(0), lastError: "" }),
		{
			keys: [],
			active: "",
			threshold: 15,
			checkedAt: 0,
			rotatedAt: 0,
			lastError: "",
		},
	);
});
