// The todo list's server store: one row per session (`lists`, keyed by the session id), holding the tasks as JSON and
// the next id. The rules are `todo.ts`'s; every write runs in its own transaction on the row as stored, so two calls
// at once both hold. Rows go with their session (`forget`, a `SessionRemoved` cleanup).

import {
	arr,
	bool,
	type Ctx,
	EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	int,
	invalid,
	json,
	method,
	nul,
	obj,
	oneOf,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	type Static,
	str,
	type Tx,
	union,
} from "@earendil-works/pi-roam/v1";
import {
	BATCH_MAX,
	type BulkArgs,
	BulkFields,
	type CleanupArgs,
	CleanupFields,
	type CreateArgs,
	CreateFields,
	type ListArgs,
	ListFields,
	ReorderFields,
	TASKS_MAX,
	TodoBulkEdited,
	TodoCleared,
	TodoCreated,
	TodoGot,
	TodoId,
	TodoItem,
	TodoListData,
	TodoListed,
	TodoNext,
	TodoRemoved,
	TodoReordered,
	TodoStatus,
	TodoUpdated,
	type UpdateArgs,
	UpdateFields,
} from "./contract.ts";
import { todoPlugin } from "./plugin.ts";
import {
	bulkTasks,
	cleanupTasks,
	clearTasks,
	createTasks,
	deleteTask,
	EMPTY_LIST,
	getTask,
	listTasks,
	nextTask,
	reorderTasks,
	updateTask,
} from "./todo.ts";

/** The statuses versions 1 and 2 stored: frozen without `cancelled` so their fingerprints stay as shipped. */
const LegacyStatus = oneOf("pending", "in_progress", "completed", "deleted");

/** A task as version 1 of the lists table stored it: without the important mark. */
export const TodoItemV1 = obj({
	id: TodoId,
	subject: str({ min: 1, max: 400 }),
	description: str({ max: 4000 }),
	activeForm: str({ max: 400 }),
	status: LegacyStatus,
	blockedBy: arr(TodoId, { max: BATCH_MAX }),
	owner: str({ max: 120 }),
});
export type TodoItemV1 = Static<typeof TodoItemV1>;

/** A task as version 2 of the lists table stored it: with the important mark, before ordering, cancellation and times. */
export const TodoItemV2 = obj({
	id: TodoId,
	subject: str({ min: 1, max: 400 }),
	description: str({ max: 4000 }),
	activeForm: str({ max: 400 }),
	status: LegacyStatus,
	blockedBy: arr(TodoId, { max: BATCH_MAX }),
	owner: str({ max: 120 }),
	important: bool(),
});
export type TodoItemV2 = Static<typeof TodoItemV2>;

/** A task as version 3 of the lists table stored it: with order, cancellation and timestamps, before tags. */
export const TodoItemV3 = obj({
	id: TodoId,
	subject: str({ min: 1, max: 400 }),
	description: str({ max: 4000 }),
	activeForm: str({ max: 400 }),
	status: TodoStatus,
	blockedBy: arr(TodoId, { max: BATCH_MAX }),
	owner: str({ max: 120 }),
	important: bool(),
	order: int({ min: 0, max: TASKS_MAX }),
	cancelReason: str({ max: 400 }),
	createdAt: EpochMs,
	updatedAt: EpochMs,
	completedAt: union([EpochMs, nul()]),
	cancelledAt: union([EpochMs, nul()]),
});
export type TodoItemV3 = Static<typeof TodoItemV3>;

/** The lists table at version 1, kept for the migrations and their tests. */
export const ListsV1 = todoPlugin.table("lists", {
	version: 1,
	columns: { session: SessionId, items: json(arr(TodoItemV1), { version: 1 }), nextId: int() },
	key: ["session"],
});

/** Adds `important: false` to every task a version 1 cell stored; pure, as `migrate` is. */
export function migrateTodoItems(old: readonly TodoItemV1[]): TodoItemV2[] {
	return old.map((item) => ({ ...item, important: false }));
}

/** The lists table at version 2: a cell's tasks carry their important mark; version 1 cells migrate when read. */
export const ListsV2 = evolveTable(ListsV1, (t) =>
	t.json(
		"items",
		json(arr(TodoItemV2), {
			version: 2,
			migrate: (old) => migrateTodoItems(old as unknown as readonly TodoItemV1[]),
		}),
	),
);

/**
 * Adds the dense list order, empty cancellation reason, creation/update times and null completion/cancellation times
 * to every task a version 2 cell stored. Existing tasks keep their stored order (array index 0, 1, ...).
 */
export function migrateTodoItemsV3(old: readonly TodoItemV2[]): TodoItemV3[] {
	return old.map((item, order) => ({
		...item,
		order,
		cancelReason: "",
		createdAt: 0 as EpochMs,
		updatedAt: 0 as EpochMs,
		completedAt: null,
		cancelledAt: null,
	}));
}

/** Adds an empty tags array to every task a version 3 cell stored. */
export function migrateTodoItemsV4(old: readonly TodoItemV3[]): TodoItem[] {
	return old.map((item) => ({ ...item, tags: [] }));
}

/**
 * The lists table at version 3: order, cancellation and timestamps, before tags. Kept for the version 4 migration.
 */
export const ListsV3 = evolveTable(ListsV2, (t) =>
	t.json(
		"items",
		json(arr(TodoItemV3), {
			version: 3,
			migrate: (old, from) => {
				let items = old as unknown as readonly TodoItemV2[];
				if (from < 2) items = migrateTodoItems(old as unknown as readonly TodoItemV1[]);
				return migrateTodoItemsV3(items);
			},
		}),
	),
);

/**
 * One row per session with tasks: its tasks (tombstones kept as JSON) and the next id. The key: the session.
 * Version 4 adds AI-judged tags with story-point weights; older cells migrate when read.
 */
export const Lists = evolveTable(ListsV3, (t) =>
	t.json(
		"items",
		json(arr(TodoItem), {
			version: 4,
			migrate: (old, from) => {
				const v2 =
					from < 2
						? migrateTodoItems(old as unknown as readonly TodoItemV1[])
						: (old as unknown as readonly TodoItemV2[]);
				const v3 = from < 3 ? migrateTodoItemsV3(v2) : (old as unknown as readonly TodoItemV3[]);
				return migrateTodoItemsV4(v3);
			},
		}),
	),
);

/** The store's local contract: the live query a session's list is read through, and every write by the session id. */
export const TodoStore = todoPlugin.local("store", {
	version: 4,
	params: {},
	members: {
		/** The list rows by session (`ofSession`: the key, one row or none). */
		lists: queries(TodoListData, { ofSession: obj({ session: SessionId }) }),
		/** Creates one task or a batch, optionally inserted after/before another (`createTasks`). */
		create: method(obj({ session: SessionId, ...CreateFields }), TodoCreated),
		/** Updates a task's fields, status, cancellation reason or dependencies (`updateTask`). */
		update: method(obj({ session: SessionId, ...UpdateFields }), TodoUpdated),
		/** Tombstones a task (`deleteTask`); answers it. */
		remove: method(obj({ session: SessionId, id: TodoId }), TodoRemoved),
		/** Empties the list and answers how many tasks it held (tombstones left out). */
		clear: method(obj({ session: SessionId }), TodoCleared),
		/** The tasks the filter asks for (`listTasks`), in list order. */
		list: method(obj({ session: SessionId, ...ListFields }), TodoListed),
		/** One task and the ids of the tasks it blocks (`getTask`). */
		get: method(obj({ session: SessionId, id: TodoId }), TodoGot),
		/** Reorders every non-deleted task (`reorderTasks`); answers them and whether anything changed. */
		reorder: method(obj({ session: SessionId, ...ReorderFields }), TodoReordered),
		/** Applies status, reason, importance, delete or move to a batch (`bulkTasks`). */
		bulk: method(obj({ session: SessionId, ...BulkFields }), TodoBulkEdited),
		/** Removes completed (or named closed) tasks (`cleanupTasks`). */
		cleanup: method(obj({ session: SessionId, ...CleanupFields }), TodoCleared),
		/** The first ready task, important first then list order (`nextTask`). */
		next: method(obj({ session: SessionId }), TodoNext),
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
					const result = createTasks(dataOf(await read(tx, session)), args as CreateArgs, epochNow());
					if (!result.ok) throw invalid("args", `todo: ${result.message}`);
					tx.put(lists, { session, items: result.data.items, nextId: result.data.nextId });
					return { tasks: result.created };
				}, ctx),
			update: ({ session, ...args }, ctx) =>
				self.tx(async (tx) => {
					const result = updateTask(dataOf(await read(tx, session)), args as UpdateArgs, epochNow());
					if (!result.ok) throw invalid("args", `todo: ${result.message}`);
					if (result.changed) tx.put(lists, { session, items: result.data.items, nextId: result.data.nextId });
					return { task: result.task, changed: result.changed };
				}, ctx),
			remove: ({ session, id }, ctx) =>
				self.tx(async (tx) => {
					const result = deleteTask(dataOf(await read(tx, session)), id, epochNow());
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
			reorder: ({ session, ...args }, ctx) =>
				self.tx(async (tx) => {
					const result = reorderTasks(dataOf(await read(tx, session)), args.ids, epochNow());
					if (!result.ok) throw invalid("args", `todo: ${result.message}`);
					if (result.changed) tx.put(lists, { session, items: result.data.items, nextId: result.data.nextId });
					return { tasks: result.tasks, changed: result.changed };
				}, ctx),
			bulk: ({ session, ...args }, ctx) =>
				self.tx(async (tx) => {
					const result = bulkTasks(dataOf(await read(tx, session)), args as BulkArgs, epochNow());
					if (!result.ok) throw invalid("args", `todo: ${result.message}`);
					if (result.changed) tx.put(lists, { session, items: result.data.items, nextId: result.data.nextId });
					return { tasks: result.tasks, changed: result.changed };
				}, ctx),
			cleanup: ({ session, ...args }, ctx) =>
				self.tx(async (tx) => {
					const row = await read(tx, session);
					const result = cleanupTasks(dataOf(row), args as CleanupArgs, epochNow());
					if (!result.ok) throw invalid("args", `todo: ${result.message}`);
					if (row !== undefined && result.cleared > 0) {
						tx.put(lists, { session, items: result.data.items, nextId: result.data.nextId });
					}
					return { cleared: result.cleared };
				}, ctx),
			next: ({ session }, ctx) => self.tx(async (tx) => nextTask(dataOf(await read(tx, session))), ctx),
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
