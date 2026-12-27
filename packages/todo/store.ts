// The todo list's server store: one row per session (`lists`, keyed by the session id), holding the tasks as JSON and
// the next id. The rules are `todo.ts`'s; every write runs in its own transaction on the row as stored, so two calls
// at once both hold. Rows go with their session (`forget`, a `SessionRemoved` cleanup).

import {
	arr,
	type Ctx,
	eq,
	evolveTable,
	type FacetHost,
	int,
	invalid,
	json,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	type Static,
	str,
	type Tx,
} from "@earendil-works/pi-roam/v1";
import {
	BATCH_MAX,
	type CreateArgs,
	CreateFields,
	type ListArgs,
	ListFields,
	TodoCleared,
	TodoCreated,
	TodoGot,
	TodoId,
	TodoItem,
	TodoListData,
	TodoListed,
	TodoRemoved,
	TodoStatus,
	TodoUpdated,
	type UpdateArgs,
	UpdateFields,
} from "./contract.ts";
import { todoPlugin } from "./plugin.ts";
import { clearTasks, createTasks, deleteTask, EMPTY_LIST, getTask, listTasks, updateTask } from "./todo.ts";

/** A task as version 1 of the lists table stored it: without the important mark. */
export const TodoItemV1 = obj({
	id: TodoId,
	subject: str({ min: 1, max: 400 }),
	description: str({ max: 4000 }),
	activeForm: str({ max: 400 }),
	status: TodoStatus,
	blockedBy: arr(TodoId, { max: BATCH_MAX }),
	owner: str({ max: 120 }),
});
export type TodoItemV1 = Static<typeof TodoItemV1>;

/** The lists table at version 1, kept for the version 2 migration and its test. */
export const ListsV1 = todoPlugin.table("lists", {
	version: 1,
	columns: { session: SessionId, items: json(arr(TodoItemV1), { version: 1 }), nextId: int() },
	key: ["session"],
});

/** Adds `important: false` to every task a version 1 cell stored; pure, as `migrate` is. */
export function migrateTodoItems(old: readonly TodoItemV1[]): TodoItem[] {
	return old.map((item) => ({ ...item, important: false }));
}

/**
 * One row per session with tasks: its tasks (tombstones kept as JSON) and the next id. The key: the session.
 * Version 2 adds each task's `important` mark; a cell stored at version 1 migrates when read.
 */
export const Lists = evolveTable(ListsV1, (t) =>
	t.json(
		"items",
		json(arr(TodoItem), {
			version: 2,
			migrate: (old) => migrateTodoItems(old as unknown as readonly TodoItemV1[]),
		}),
	),
);

/** The store's local contract: the live query a session's list is read through, and every write by the session id. */
export const TodoStore = todoPlugin.local("store", {
	version: 2,
	params: {},
	members: {
		/** The list rows by session (`ofSession`: the key, one row or none). */
		lists: queries(TodoListData, { ofSession: obj({ session: SessionId }) }),
		/** Creates one task or a batch (`createTasks`); answers the tasks made. */
		create: method(obj({ session: SessionId, ...CreateFields }), TodoCreated),
		/** Updates a task's fields, status or dependencies (`updateTask`); answers it and whether it changed. */
		update: method(obj({ session: SessionId, ...UpdateFields }), TodoUpdated),
		/** Tombstones a task (`deleteTask`); answers it. */
		remove: method(obj({ session: SessionId, id: TodoId }), TodoRemoved),
		/** Empties the list and answers how many tasks it held (tombstones left out). */
		clear: method(obj({ session: SessionId }), TodoCleared),
		/** The tasks the filter asks for (`listTasks`), in id order. */
		list: method(obj({ session: SessionId, ...ListFields }), TodoListed),
		/** One task and the ids of the tasks it blocks (`getTask`). */
		get: method(obj({ session: SessionId, id: TodoId }), TodoGot),
		/** Removes the session's row; safe to repeat. */
		forget: method(obj({ session: SessionId }), nul()),
	},
});

type Row = { readonly session: SessionId; readonly items: TodoItem[]; readonly nextId: number };

/** The data one row holds, or the empty list for no row. */
function dataOf(row: Row | undefined): TodoListData {
	return row === undefined ? EMPTY_LIST : { items: row.items, nextId: row.nextId };
}

/** Serves `TodoStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(TodoStore, (_params, self) => {
		const lists = self.table(Lists);
		const read = (tx: Tx, session: SessionId): Promise<Row | undefined> => tx.get(lists, { session });
		return {
			lists: self.queries(
				lists,
				{ map: ({ items, nextId }) => ({ items, nextId }), reads: ["items", "nextId"] },
				{
					// The key: the session fixed, one row or none.
					ofSession: ({ session }: { session: SessionId }) =>
						query(Lists).where((row) => eq(row.session, session)),
				},
			),
			create: ({ session, ...args }, ctx) =>
				self.tx(async (tx) => {
					const result = createTasks(dataOf(await read(tx, session)), args as CreateArgs);
					if (!result.ok) throw invalid("args", `todo: ${result.message}`);
					tx.put(lists, { session, items: result.data.items, nextId: result.data.nextId });
					return { tasks: result.created };
				}, ctx),
			update: ({ session, ...args }, ctx) =>
				self.tx(async (tx) => {
					const result = updateTask(dataOf(await read(tx, session)), args as UpdateArgs);
					if (!result.ok) throw invalid("args", `todo: ${result.message}`);
					if (result.changed) tx.put(lists, { session, items: result.data.items, nextId: result.data.nextId });
					return { task: result.task, changed: result.changed };
				}, ctx),
			remove: ({ session, id }, ctx) =>
				self.tx(async (tx) => {
					const result = deleteTask(dataOf(await read(tx, session)), id);
					if (!result.ok) throw invalid("args", `todo: ${result.message}`);
					tx.put(lists, { session, items: result.data.items, nextId: result.data.nextId });
					return { task: result.task };
				}, ctx),
			clear: ({ session }, ctx) =>
				self.tx(async (tx) => {
					const row = await read(tx, session);
					if (row === undefined) return { cleared: 0 };
					const result = clearTasks(dataOf(row));
					tx.delete(lists, { session });
					return { cleared: result.cleared };
				}, ctx),
			list: ({ session, ...args }, ctx) =>
				self.tx(async (tx) => ({ tasks: listTasks(dataOf(await read(tx, session)), args as ListArgs) }), ctx),
			get: ({ session, id }, ctx) =>
				self.tx(async (tx) => {
					const result = getTask(dataOf(await read(tx, session)), id);
					if (!result.ok) throw invalid("args", `todo: ${result.message}`);
					return { task: result.task, blocks: result.blocks };
				}, ctx),
			forget: ({ session }, ctx) =>
				self.tx(async (tx) => {
					if ((await read(tx, session)) !== undefined) tx.delete(lists, { session });
					return null;
				}, ctx),
		};
	});
}

/** The context type `serveStore`'s methods take, for their callers. */
export type TodoContext = Ctx<PiRoamPrincipal>;
