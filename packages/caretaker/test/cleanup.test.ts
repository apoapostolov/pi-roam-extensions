// The cleanup's pure rules: which archived rows are due (archived sessions only, at or past the chosen age) and how
// they group by the parent whose Move removes them.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { ArchivedRow, EpochMs, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DAY_MS, dueArchivedByParent, dueArchivedSessions } from "../cleanup.ts";

const NOW = 1_700_000_000_000;

function archived(
	workspace: string,
	parent: string,
	daysAgo: number,
	kind: string = SessionWorkspace.name,
): ArchivedRow {
	return {
		workspace: workspace as WorkspaceId,
		parent: parent as WorkspaceId,
		kind: kind as ArchivedRow["kind"],
		name: workspace,
		archivedAt: (NOW - daysAgo * DAY_MS) as EpochMs,
	};
}

it("takes archived sessions at or past the chosen age and nothing younger", () => {
	const rows = [
		archived("old", "pi", 60),
		archived("edge", "pi", 30),
		archived("young", "pi", 29),
		archived("project", "pi", 60, "pi.coding.project"),
	];
	assert.deepEqual(
		dueArchivedSessions(rows, 30, NOW).map((row) => row.workspace),
		["old", "edge"],
	);
	assert.deepEqual(
		dueArchivedSessions(rows, 90, NOW).map((row) => row.workspace),
		[],
	);
});

it("groups the due sessions by their parent, in the list's order", () => {
	const rows = [
		archived("one", "pi", 40),
		archived("two", "project", 50),
		archived("three", "pi", 31),
		archived("fresh", "pi", 3),
	];
	const groups = dueArchivedByParent(rows, 30, NOW);
	assert.deepEqual([...groups.keys()], ["pi", "project"]);
	assert.deepEqual(groups.get("pi" as WorkspaceId), ["one", "three"]);
	assert.deepEqual(groups.get("project" as WorkspaceId), ["two"]);
	assert.equal(dueArchivedByParent(rows, 30, NOW).size, 2);
});
