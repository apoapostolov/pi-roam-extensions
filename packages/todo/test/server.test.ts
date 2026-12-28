// The todo boards' admission on the server: the owner and a participant in the session edit it, a viewer reads it
// without the editing methods, and someone with no role in the session is refused; the same for a conversation's own
// thread board, whose list is the same state and methods apart from the session's. A removed session's lists go, its
// archived lists stay. (The session's own worker edits its board: proved through the tools in `harness.test.ts`.)

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	until,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	ids,
	owner,
	person,
	refused,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { TodoBoard, type TodoItem, TodoThreadBoard } from "../contract.ts";
import { TodoStore } from "../store.ts";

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

/** A conversation of the session that is not the main one (a subagent's own), by its key. */
const THREAD = ids.conversation("2");

/** What `principal` sees of `conversation`'s own board: whether it has the editing methods, its tasks, and one create. */
async function threadBoardAs(
	principal: PiRoamPrincipal,
	conversation: ConversationKey,
	create?: string,
): Promise<{ canCreate: boolean; items: string[] }> {
	return t.host.root(
		async (ctx) => {
			const board = await ctx.get(TodoThreadBoard, { session: sessionOf(h.workspace), conversation });
			const createTask = board.create;
			if (create !== undefined && createTask !== undefined) await createTask({ subject: create }, ctx);
			const items = await until(
				board.items,
				(tasks: readonly TodoItem[]) => tasks.length >= 0,
				within("the thread board's items", ctx),
			);
			return { canCreate: createTask !== undefined, items: items.map((task) => task.subject) };
		},
		context,
		{ principal },
	);
}

/** The subjects of the session's own list and of `conversation`'s own list, as the store holds them. */
async function listsOf(
	session: SessionId,
	conversation: ConversationKey,
): Promise<{ main: string[]; thread: string[] }> {
	return t.host.root(async (ctx) => {
		const store = await ctx.get(TodoStore, {});
		return {
			main: (await store.list({ session }, ctx)).tasks.map((task) => task.subject),
			thread: (await store.list({ session, conversation }, ctx)).tasks.map((task) => task.subject),
		};
	}, context);
}

/** Waits until `read` answers a value `want` takes (the removal's cleanup step runs after the workspace is gone). */
async function eventually<T>(read: () => Promise<T>, want: (value: T) => boolean): Promise<T> {
	const deadline = Date.now() + 10_000;
	for (;;) {
		const value = await read();
		if (want(value)) return value;
		if (Date.now() > deadline) assert.fail(`timed out; last ${JSON.stringify(value)}`);
		await new Promise((resolve) => setTimeout(resolve, 25));
	}
}

it("serves each conversation a thread board of its own, admitted like the session's", async () => {
	const own = await owner(t, context);
	assert.equal((await threadBoardAs(own, THREAD, "From the owner's thread")).canCreate, true);
	// The session's own board is another list: nothing of the thread's task is there.
	assert.deepEqual((await boardAs(own)).items, []);

	const vic = await person(t, { name: "Vic", in: [h.workspace], role: "viewer" }, context);
	const viewer = await threadBoardAs(vic, THREAD);
	assert.equal(viewer.canCreate, false);
	assert.deepEqual(viewer.items, ["From the owner's thread"]);

	const pat = await person(t, { name: "Pat", in: [h.workspace], role: "participant" }, context);
	const participant = await threadBoardAs(pat, THREAD, "From a participant's thread");
	assert.equal(participant.canCreate, true);
	assert.deepEqual(participant.items, ["From the owner's thread", "From a participant's thread"]);
	assert.deepEqual((await boardAs(own)).items, []);

	// Another conversation is another list.
	assert.deepEqual((await threadBoardAs(own, ids.conversation("3"))).items, []);

	const out = await person(t, { name: "Out" }, context);
	await refused(
		t.host.root(
			async (ctx) => {
				await ctx.get(TodoThreadBoard, { session: sessionOf(h.workspace), conversation: THREAD });
				return null;
			},
			context,
			{ principal: out },
		),
		"forbidden",
	);
});

it("keeps an archived session's lists and forgets its own list and every conversation's list once it is removed", async () => {
	const own = await owner(t, context);
	const things = await thingsStore(t.host, context);
	const second = await testHarness(t, { plugins: [ROOT] }, context);
	const client = await t.client(own, context);
	const fill = (session: SessionId) =>
		client.root(async (ctx) => {
			await (await ctx.get(TodoBoard, { session })).create!({ subject: "Main" }, ctx);
			await (await ctx.get(TodoThreadBoard, { session, conversation: THREAD })).create!({ subject: "Thread" }, ctx);
		}, context);
	try {
		await fill(h.session);
		await fill(second.session);
		assert.deepEqual(await listsOf(h.session, THREAD), { main: ["Main"], thread: ["Thread"] });
		assert.deepEqual(await listsOf(second.session, THREAD), { main: ["Main"], thread: ["Thread"] });

		// Archiving is not removing: the lists stay and come back with the session.
		await things.setArchived({ workspace: h.workspace, parent: things.pi, archived: true }, context);
		assert.deepEqual(await listsOf(h.session, THREAD), { main: ["Main"], thread: ["Thread"] });
		await things.setArchived({ workspace: h.workspace, parent: things.pi, archived: false }, context);
		assert.deepEqual(await listsOf(h.session, THREAD), { main: ["Main"], thread: ["Thread"] });

		// Removed for good: the session's own list and its thread lists go, and the other session's lists stay.
		await h.close(context);
		await things.removeWorkspace({ workspace: h.workspace, parent: things.pi }, context);
		assert.deepEqual(
			await eventually(
				() => listsOf(h.session, THREAD),
				(rows) => rows.main.length === 0 && rows.thread.length === 0,
			),
			{ main: [], thread: [] },
		);
		assert.deepEqual(await listsOf(second.session, THREAD), { main: ["Main"], thread: ["Thread"] });
	} finally {
		await second.close(context);
	}
});
