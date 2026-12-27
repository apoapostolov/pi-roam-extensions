// The lists table's version 2: a cell stored before the important mark opens with `important: false` on each task, and
// nothing else in the cell changes. The old table and the old store object write the store; the current store reads it.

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
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { todoPlugin } from "../plugin.ts";
import { ListsV1, migrateTodoItems, serveStore, TodoItemV1, TodoStore } from "../store.ts";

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

it("migrates a version 1 task list: every task gains important: false and nothing else changes", () => {
	const old = [OLD_TASK];
	const now = migrateTodoItems(old);
	assert.deepEqual(now, [{ ...OLD_TASK, important: false }]);
	// Pure: the old value is untouched and migrates the same again.
	assert.equal("important" in old[0]!, false);
	assert.deepEqual(migrateTodoItems(old), now);
	assert.deepEqual(migrateTodoItems([]), []);
});

it("opens a version 1 store and reads its tasks with important: false", async () => {
	const path = join(await mkdtemp(join(tmpdir(), "todo-")), "store.db");
	const session = "01a2b90e-d3d6-72a0-88e0-f8f04b3221dc" as SessionId;
	await on(path, oldFacet, async (host) => {
		const old = await host.get(OldStore, {}, context);
		await old.put({ session, items: [OLD_TASK], nextId: 2 }, context);
	});
	await on(path, newFacet, async (host) => {
		const store = await host.get(TodoStore, {}, context);
		const listed = await store.list({ session }, context);
		assert.deepEqual(listed, { tasks: [{ ...OLD_TASK, important: false }] });
	});
});
