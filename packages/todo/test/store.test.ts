// The lists table's versions 2 and 3: a cell stored before the important mark opens with important: false; a cell
// stored before order, cancellation and timestamps opens with dense order and empty/null new fields; nothing else
// changes. The old tables and old store objects write the store; the current store reads it. And the thread lists: a
// conversation's own row, apart from the session's list, forgotten with the session.

import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	arr,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	int,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	Server,
	SessionId,
	sqliteBackend,
	str,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { todoPlugin } from "../plugin.ts";
import {
	ListsV1,
	ListsV2,
	ListsV3,
	ListsV4,
	migrateTodoItems,
	migrateTodoItemsV3,
	migrateTodoItemsV4,
	migrateTodoItemsV5,
	serveStore,
	ThreadsV1,
	TodoItemV1,
	TodoItemV2,
	TodoItemV3,
	TodoItemV4,
	TodoStore,
} from "../store.ts";

/** The store object at version 1: it writes a row of the version 1 table and nothing else. */
const OldStore = todoPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		put: method(obj({ session: SessionId, items: arr(TodoItemV1), nextId: int() })),
	},
});

const oldFacet = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const rows = self.table(ListsV1);
		return {
			put: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, row);
					return null;
				}, ctx),
		};
	});
});

/** The store object at version 2: it writes a row of the version 2 table and nothing else. */
const OldStoreV2 = todoPlugin.local("store", {
	version: 2,
	params: {},
	members: {
		put: method(obj({ session: SessionId, items: arr(TodoItemV2), nextId: int() })),
	},
});

const oldFacetV2 = defineFacet((host) => {
	host.serve(OldStoreV2, (_params, self) => {
		const rows = self.table(ListsV2);
		return {
			put: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, row);
					return null;
				}, ctx),
		};
	});
});

/** The store object at version 3: it writes a row of the version 3 table and nothing else. */
const OldStoreV3 = todoPlugin.local("store", {
	version: 3,
	params: {},
	members: {
		put: method(obj({ session: SessionId, items: arr(TodoItemV3), nextId: int() })),
	},
});

const oldFacetV3 = defineFacet((host) => {
	host.serve(OldStoreV3, (_params, self) => {
		const rows = self.table(ListsV3);
		return {
			put: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, row);
					return null;
				}, ctx),
		};
	});
});

/** The store object at version 4: it writes a row of the version 4 table and nothing else. */
const OldStoreV4 = todoPlugin.local("store", {
	version: 4,
	params: {},
	members: {
		put: method(obj({ session: SessionId, items: arr(TodoItemV4), nextId: int() })),
	},
});

const oldFacetV4 = defineFacet((host) => {
	host.serve(OldStoreV4, (_params, self) => {
		const rows = self.table(ListsV4);
		return {
			put: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, row);
					return null;
				}, ctx),
		};
	});
});

/** The old thread store at version 5: it writes a row of the version 1 thread table and nothing else. */
const OldThreadStore = todoPlugin.local("store", {
	version: 5,
	params: {},
	members: {
		put: method(
			obj({ session: SessionId, conversation: str<ConversationKey>(), items: arr(TodoItemV4), nextId: int() }),
		),
	},
});

const oldThreadFacet = defineFacet((host) => {
	host.serve(OldThreadStore, (_params, self) => {
		const rows = self.table(ThreadsV1);
		return {
			put: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, row);
					return null;
				}, ctx),
		};
	});
});

const newFacet = defineFacet((host) => {
	serveStore(host);
});

/** A host on the store file at `path` with `facet` loaded, for `work`; closed after it. */
async function on(path: string, facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(String(error.kind)),
	});
	try {
		await host.load([{ name: "apo.todo", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}

const OLD_TASK: TodoItemV1 = {
	id: 1,
	subject: "Stored before the important mark",
	description: "detail",
	activeForm: "carrying on",
	status: "in_progress",
	blockedBy: [],
	owner: "ann",
};

const OLD_TASK_V2: TodoItemV2 = {
	...OLD_TASK,
	important: false,
};

const MIGRATED_TASK = {
	...OLD_TASK_V2,
	order: 0,
	cancelReason: "",
	createdAt: 0 as TodoItemV3["createdAt"],
	updatedAt: 0 as TodoItemV3["createdAt"],
	completedAt: null,
	cancelledAt: null,
};

const TAGGED_TASK: TodoItemV4 = { ...MIGRATED_TASK, tags: [] };
const CURRENT_TASK = { ...TAGGED_TASK, parentId: null };

it("migrates a version 1 task list: every task gains important: false and nothing else changes", () => {
	const old = [OLD_TASK];
	const now = migrateTodoItems(old);
	assert.deepEqual(now, [{ ...OLD_TASK, important: false }]);
	// Pure: the old value is untouched and migrates the same again.
	assert.equal("important" in old[0]!, false);
	assert.deepEqual(migrateTodoItems(old), now);
	assert.deepEqual(migrateTodoItems([]), []);
});

it("migrates a version 2 task list: dense order, empty cancellation and null timestamps, nothing else", () => {
	const second: TodoItemV2 = { ...OLD_TASK_V2, id: 2, subject: "Second", important: true, status: "completed" };
	const old = [OLD_TASK_V2, second];
	const now = migrateTodoItemsV3(old);
	assert.deepEqual(now, [
		MIGRATED_TASK,
		{
			...second,
			order: 1,
			cancelReason: "",
			createdAt: 0,
			updatedAt: 0,
			completedAt: null,
			cancelledAt: null,
		},
	]);
	assert.equal("order" in old[0]!, false);
	assert.deepEqual(migrateTodoItemsV3(old), now);
	assert.deepEqual(migrateTodoItemsV3([]), []);
});

it("opens a version 1 store and reads its tasks migrated through versions 2 and 3", async () => {
	const path = join(await mkdtemp(join(tmpdir(), "todo-")), "store.db");
	const session = "01a2b90e-d3d6-72a0-88e0-f8f04b3221dc" as SessionId;
	await on(path, oldFacet, async (host) => {
		const old = await host.get(OldStore, {}, context);
		await old.put({ session, items: [OLD_TASK], nextId: 2 }, context);
	});
	await on(path, newFacet, async (host) => {
		const store = await host.get(TodoStore, {}, context);
		const listed = await store.list({ session }, context);
		assert.deepEqual(listed, { tasks: [CURRENT_TASK] });
	});
});

it("opens a version 2 store and reads its tasks with v3 fields, then keeps ids and cleanup working", async () => {
	const path = join(await mkdtemp(join(tmpdir(), "todo-")), "store.db");
	const session = "01a2b90e-d3d6-72a0-88e0-f8f04b3221dc" as SessionId;
	const second: TodoItemV2 = { ...OLD_TASK_V2, id: 2, subject: "Done already", important: true, status: "completed" };
	await on(path, oldFacetV2, async (host) => {
		const old = await host.get(OldStoreV2, {}, context);
		await old.put({ session, items: [OLD_TASK_V2, second], nextId: 3 }, context);
	});
	await on(path, newFacet, async (host) => {
		const store = await host.get(TodoStore, {}, context);
		const listed = await store.list({ session }, context);
		assert.deepEqual(
			listed.tasks.map((task) => [task.id, task.order, task.important]),
			[
				[1, 0, false],
				[2, 1, true],
			],
		);
		const cleaned = await store.cleanup({ session, statuses: ["completed"] }, context);
		assert.deepEqual(cleaned, { cleared: 1 });
		const empty = await store.list({ session }, context);
		assert.deepEqual(
			empty.tasks.map((task) => task.id),
			[1],
		);
		const made = await store.create({ session, subject: "After cleanup" }, context);
		assert.equal(made.tasks[0]?.id, 3, "cleanup keeps nextId rising");
	});
	await on(path, newFacet, async (host) => {
		const store = await host.get(TodoStore, {}, context);
		const listed = await store.list({ session }, context);
		assert.deepEqual(
			listed.tasks.map((task) => [task.id, task.order]),
			[
				[1, 0],
				[3, 1],
			],
		);
	});
});

it("migrates a version 3 task list: every task gains an empty tags list and nothing else", () => {
	const old: TodoItemV3 = MIGRATED_TASK;
	const now = migrateTodoItemsV4([old]);
	assert.deepEqual(now, [{ ...old, tags: [] }]);
	assert.equal("tags" in old, false);
	assert.deepEqual(migrateTodoItemsV4([old]), now);
	assert.deepEqual(migrateTodoItemsV4([]), []);
});

it("opens a version 3 store and reads its tasks with tags: []", async () => {
	const path = join(await mkdtemp(join(tmpdir(), "todo-")), "store.db");
	const session = "01a2b90e-d3d6-72a0-88e0-f8f04b3221dc" as SessionId;
	await on(path, oldFacetV3, async (host) => {
		const old = await host.get(OldStoreV3, {}, context);
		await old.put({ session, items: [MIGRATED_TASK], nextId: 2 }, context);
	});
	await on(path, newFacet, async (host) => {
		const store = await host.get(TodoStore, {}, context);
		const listed = await store.list({ session }, context);
		assert.deepEqual(listed, { tasks: [CURRENT_TASK] });
	});
});

it("keeps each conversation's list in a row of its own and forgets them all with the session", async () => {
	const path = join(await mkdtemp(join(tmpdir(), "todo-")), "store.db");
	const session = "01a2b90e-d3d6-72a0-88e0-f8f04b3221dc" as SessionId;
	const other = "01a2b90e-d3d6-72a0-88e0-f8f04b3221de" as SessionId;
	const one = ids.conversation("2");
	const two = ids.conversation("3");
	await on(path, newFacet, async (host) => {
		const store = await host.get(TodoStore, {}, context);
		await store.create({ session, subject: "Main" }, context);
		const first = await store.create({ session, conversation: one, subject: "Thread one" }, context);
		assert.deepEqual(
			first.tasks.map((task) => [task.id, task.subject]),
			[[1, "Thread one"]],
			"a conversation's list starts at id 1 of its own",
		);
		await store.create({ session, conversation: two, subject: "Thread two" }, context);
		await store.create({ session: other, conversation: one, subject: "Another session's thread" }, context);

		// Each list reads, updates and cleans up on its own; the session's own row and its other rows are untouched.
		assert.deepEqual(
			(await store.list({ session }, context)).tasks.map((task) => task.subject),
			["Main"],
		);
		assert.deepEqual(
			(await store.list({ session, conversation: one }, context)).tasks.map((task) => task.subject),
			["Thread one"],
		);
		assert.equal((await store.next({ session, conversation: two }, context)).task?.subject, "Thread two");
		const updated = await store.update({ session, conversation: one, id: 1, status: "completed" }, context);
		assert.equal(updated.task.status, "completed");
		assert.equal(updated.changed, true);
		assert.equal(
			(await store.list({ session }, context)).tasks[0]?.status,
			"pending",
			"the session's own task did not change",
		);
		assert.deepEqual(await store.cleanup({ session, conversation: one, statuses: ["completed"] }, context), {
			cleared: 1,
		});
		assert.deepEqual((await store.list({ session, conversation: one }, context)).tasks, []);
		assert.equal(
			(await store.create({ session, conversation: one, subject: "After cleanup" }, context)).tasks[0]?.id,
			2,
			"cleanup keeps the conversation's own ids rising",
		);
		assert.deepEqual(await store.clear({ session, conversation: two }, context), { cleared: 1 });
		assert.deepEqual((await store.list({ session }, context)).tasks.length, 1);
		assert.deepEqual(
			(await store.list({ session: other, conversation: one }, context)).tasks.map((task) => task.subject),
			["Another session's thread"],
		);

		// forget takes the session's own row and every thread list of the session; another session's rows stay.
		await store.forget({ session }, context);
		assert.deepEqual((await store.list({ session }, context)).tasks, []);
		assert.deepEqual((await store.list({ session, conversation: one }, context)).tasks, []);
		assert.deepEqual((await store.list({ session, conversation: two }, context)).tasks, []);
		assert.deepEqual(
			(await store.list({ session: other, conversation: one }, context)).tasks.map((task) => task.subject),
			["Another session's thread"],
		);
		assert.equal((await store.create({ session, conversation: two, subject: "Fresh" }, context)).tasks[0]?.id, 1);
	});
});

it("migrates a version 4 task list: every task gains parentId null and keeps its order", () => {
	const old: TodoItemV4 = { ...TAGGED_TASK, order: 2 };
	const migrated = migrateTodoItemsV5([old]);
	assert.deepEqual(migrated, [{ ...old, parentId: null }]);
	assert.equal("parentId" in old, false);
	assert.deepEqual(migrateTodoItemsV5([]), []);
});

it("opens a version 4 store and reads its tasks with parentId null, then creates a child", async () => {
	const path = join(await mkdtemp(join(tmpdir(), "todo-")), "store.db");
	const session = "01a2b90e-d3d6-72a0-88e0-f8f04b3221dc" as SessionId;
	await on(path, oldFacetV4, async (host) => {
		const old = await host.get(OldStoreV4, {}, context);
		await old.put({ session, items: [TAGGED_TASK], nextId: 2 }, context);
	});
	await on(path, newFacet, async (host) => {
		const store = await host.get(TodoStore, {}, context);
		assert.deepEqual(await store.list({ session }, context), { tasks: [CURRENT_TASK] });
		const child = await store.create({ session, subject: "Child", parentId: 1 }, context);
		assert.equal(child.tasks[0]?.parentId, 1);
		const listed = await store.list({ session }, context);
		assert.deepEqual(
			listed.tasks.map((task) => [task.id, task.parentId, task.order]),
			[
				[1, null, 0],
				[2, 1, 0],
			],
		);
	});
});

it("opens a version 1 thread store and reads its tasks with parentId null", async () => {
	const path = join(await mkdtemp(join(tmpdir(), "todo-")), "store.db");
	const session = "01a2b90e-d3d6-72a0-88e0-f8f04b3221dc" as SessionId;
	const conversation = ids.conversation("2");
	await on(path, oldThreadFacet, async (host) => {
		const old = await host.get(OldThreadStore, {}, context);
		await old.put({ session, conversation, items: [TAGGED_TASK], nextId: 2 }, context);
	});
	await on(path, newFacet, async (host) => {
		const store = await host.get(TodoStore, {}, context);
		assert.deepEqual(await store.list({ session, conversation }, context), { tasks: [CURRENT_TASK] });
	});
});
