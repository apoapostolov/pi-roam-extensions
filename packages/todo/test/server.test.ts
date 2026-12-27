// The todo board's admission on the server: the owner and a participant in the session edit it, a viewer reads it
// without the editing methods, and someone with no role in the session is refused; the session's own worker edits it
// (proved through the tools in `harness.test.ts`).

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal, sessionOf, until } from "@earendil-works/pi-roam/v1";
import {
	owner,
	person,
	refused,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { TodoBoard, type TodoItem } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** What `principal` sees of the session's board: whether it has the editing methods, its tasks, and one create. */
async function boardAs(principal: PiRoamPrincipal, create?: string): Promise<{ canCreate: boolean; items: string[] }> {
	return t.host.root(
		async (ctx) => {
			const board = await ctx.get(TodoBoard, { session: sessionOf(h.workspace) });
			const createTask = board.create;
			if (create !== undefined && createTask !== undefined) await createTask({ subject: create }, ctx);
			const items = await until(
				board.items,
				(tasks: readonly TodoItem[]) => tasks.length >= 0,
				within("the board's items", ctx),
			);
			return { canCreate: createTask !== undefined, items: items.map((task) => task.subject) };
		},
		context,
		{ principal },
	);
}

it("lets the owner and a participant edit, a viewer read only, and refuses an outsider", async () => {
	const own = await owner(t, context);
	assert.equal((await boardAs(own, "From the owner")).canCreate, true);
	const vic = await person(t, { name: "Vic", in: [h.workspace], role: "viewer" }, context);
	const viewer = await boardAs(vic);
	assert.equal(viewer.canCreate, false);
	assert.deepEqual(viewer.items, ["From the owner"]);

	const pat = await person(t, { name: "Pat", in: [h.workspace], role: "participant" }, context);
	const participant = await boardAs(pat, "From a participant");
	assert.equal(participant.canCreate, true);
	assert.deepEqual((await boardAs(own)).items, ["From the owner", "From a participant"]);

	const out = await person(t, { name: "Out" }, context);
	await refused(
		t.host.root(
			async (ctx) => {
				await ctx.get(TodoBoard, { session: sessionOf(h.workspace) });
				return null;
			},
			context,
			{ principal: out },
		),
		"forbidden",
	);
});
