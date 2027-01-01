// The pure drop rules: when a move is pending, invalid (and why), valid, or valid with a warning.

import assert from "node:assert/strict";
import { it } from "node:test";
import { accepts, type DropDestination, judge, type MoveSource, type PreviewSummary } from "../drop.ts";

const SOURCE: MoveSource = { workspace: "session-1", parent: "project-a" };
const READY: PreviewSummary = { kind: "ready", takesNothing: true };
const LOSSY: PreviewSummary = { kind: "ready", takesNothing: false };

function project(workspace: string): DropDestination {
	return { known: true, workspace, leaf: false, root: false };
}

it("is pending while the destination or its preview is not known yet", () => {
	assert.deepEqual(judge(SOURCE, null, READY), { kind: "pending" });
	assert.deepEqual(judge(SOURCE, { known: false }, READY), { kind: "pending" });
	assert.deepEqual(judge(SOURCE, project("project-b"), { kind: "loading" }), { kind: "pending" });
	assert.equal(
		accepts({ kind: "pending" }),
		true,
		"a pending drop is taken so the preview can answer before the move",
	);
});

it("refuses a leaf, itself and where it already lives before asking the preview", () => {
	assert.deepEqual(judge(SOURCE, { known: true, workspace: "session-2", leaf: true, root: false }, READY), {
		kind: "invalid",
		reason: "leaf",
	});
	assert.deepEqual(judge(SOURCE, project("session-1"), READY), { kind: "invalid", reason: "same" });
	assert.deepEqual(judge(SOURCE, project("project-a"), { kind: "loading" }), { kind: "invalid", reason: "already" });
	assert.equal(accepts({ kind: "invalid", reason: "already" }), false);
});

it("takes the preview's refusal in the server's words", () => {
	assert.deepEqual(judge(SOURCE, project("project-b"), { kind: "failed", error: "You need Move there." }), {
		kind: "invalid",
		reason: "refused",
		error: "You need Move there.",
	});
	assert.deepEqual(judge(SOURCE, project("project-b"), { kind: "unavailable", why: undefined }), {
		kind: "invalid",
		reason: "refused",
		error: undefined,
	});
});

it("accepts another project or the root, with a warning when the report says something stays behind", () => {
	assert.deepEqual(judge(SOURCE, project("project-b"), READY), { kind: "valid", warn: false });
	assert.deepEqual(judge(SOURCE, { known: true, workspace: "root", leaf: false, root: true }, READY), {
		kind: "valid",
		warn: false,
	});
	assert.deepEqual(judge(SOURCE, project("project-b"), LOSSY), { kind: "valid", warn: true });
	assert.equal(accepts({ kind: "valid", warn: false }), true);
});
