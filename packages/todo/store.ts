// The todo lists' server store: one row per session (`lists`, keyed by the session id) for the main conversation's
// list, and one row per conversation of a session (`threads`, keyed by the session id and the conversation key) for a
// subagent conversation's own list; each holds the tasks as JSON and the next id. The rules are `todo.ts`'s; every
// write runs in its own transaction on the row as stored, so two calls at once both hold. Rows go with their session
// (`forget`, a `SessionRemoved` cleanup).

import {
	and,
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
	opt,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	type Static,
	str,
	type Tx,
	union,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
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
	TAGS_MAX,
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
	TodoTag,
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

/** A task as version 4 of the lists table stored it: with tags, before the tree parent. */
export const TodoItemV4 = obj({
	id: TodoId,
	subject: str({ min: 1, max: 400 }),
	description: str({ max: 4000 }),
	activeForm: str({ max: 400 }),
	status: TodoStatus,
	blockedBy: arr(TodoId, { max: BATCH_MAX }),
	owner: str({ max: 120 }),
	important: bool(),
	tags: arr(TodoTag, { max: TAGS_MAX }),
	order: int({ min: 0, max: TASKS_MAX }),
	cancelReason: str({ max: 400 }),
	createdAt: EpochMs,
	updatedAt: EpochMs,
	completedAt: union([EpochMs, nul()]),
	cancelledAt: union([EpochMs, nul()]),
});
export type TodoItemV4 = Static<typeof TodoItemV4>;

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
export function migrateTodoItemsV4(old: readonly TodoItemV3[]): TodoItemV4[] {
	return old.map((item) => ({ ...item, tags: [] }));
}

/** Adds a null parent to every task a version 4 cell stored; existing roots keep their order. */
export function migrateTodoItemsV5(old: readonly TodoItemV4[]): TodoItem[] {
	return old.map((item) => ({ ...item, parentId: null }));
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

/** Turns any older stored task cell into the version 4 task shape. */
function tasksV4(old: unknown, from: number): TodoItemV4[] {
	const v2 = from < 2 ? migrateTodoItems(old as readonly TodoItemV1[]) : (old as unknown as readonly TodoItemV2[]);
	const v3 = from < 3 ? migrateTodoItemsV3(v2) : (old as unknown as readonly TodoItemV3[]);
	return from < 4 ? migrateTodoItemsV4(v3) : [...(old as unknown as readonly TodoItemV4[])];
}

/**
 * One row per session with tasks: its tasks (tombstones kept as JSON) and the next id. The key: the session.
 * Version 4 adds AI-judged tags with story-point weights; kept for the version 5 migration.
 */
export const ListsV4 = evolveTable(ListsV3, (t) =>
	t.json(
		"items",
		json(arr(TodoItemV4), {
			version: 4,
			migrate: (old, from) => tasksV4(old, from),
		}),
	),
);

/** One row per session with tasks: tasks now carry their tree parent; older cells migrate when read. */
export const Lists = evolveTable(ListsV4, (t) =>
	t.json(
		"items",
		json(arr(TodoItem), {
			version: 5,
			migrate: (old, from) => migrateTodoItemsV5(tasksV4(old, from)),
		}),
	),
);
/**
 * The thread lists at version 1, kept for the migration: one row per conversation of a session, with version 4
 * tasks and no tree parent yet.
 */
export const ThreadsV1 = todoPlugin.table("threads", {
	version: 1,
	columns: {
		session: SessionId,
		conversation: str<ConversationKey>(),
		items: json(arr(TodoItemV4), { version: 1 }),
		nextId: int(),
	},
	key: ["session", "conversation"],
});

/**
 * One row per conversation of a session with tasks of its own: a subagent conversation's todo list, holding its tasks
 * as Lists does (tombstones kept as JSON) and its next id. The key: the session and the conversation key.
 * Version 2 adds the tree parent to every stored task; version 1 cells migrate when read.
 */
export const Threads = evolveTable(ThreadsV1, (t) =>
	t.json(
		"items",
		json(arr(TodoItem), {
			version: 2,
			migrate: (old) => migrateTodoItemsV5(old as unknown as readonly TodoItemV4[]),
		}),
	),
);
/** Which list a store call names: the session's own (`conversation` none) or a conversation's thread list. */
const ListWhereFields = { session: SessionId, conversation: opt(ConversationKey) };

/**
 * The store's local contract: the live queries each list is read through, and every write by the session id and, for a
 * conversation's own list, its conversation key. Version 5 adds the thread lists (`threads`, and every write's
 * optional `conversation`); the session's own list is unchanged.
 */
export const TodoStore = todoPlugin.local("store", {
	version: 6,
	params: {},
	members: {
		/** The session's own list rows by session (`ofSession`: the key, one row or none). */
		lists: queries(TodoListData, { ofSession: obj({ session: SessionId }) }),
		/** Thread lists by [session, conversation] (`ofConversation`: the key, one row or none). */
		threads: queries(TodoListData, { ofConversation: obj({ session: SessionId, conversation: ConversationKey }) }),
		/** Creates one task or a batch, optionally inserted after/before another (`createTasks`). */
		create: method(obj({ ...ListWhereFields, ...CreateFields }), TodoCreated),
		/** Updates a task's fields, status, cancellation reason or dependencies (`updateTask`). */
		update: method(obj({ ...ListWhereFields, ...UpdateFields }), TodoUpdated),
		/** Tombstones a task (`deleteTask`); answers it. */
		remove: method(obj({ ...ListWhereFields, id: TodoId }), TodoRemoved),
		/** Empties the list and answers how many tasks it held (tombstones left out). */
		clear: method(obj(ListWhereFields), TodoCleared),
		/** The tasks the filter asks for (`listTasks`), in list order. */
		list: method(obj({ ...ListWhereFields, ...ListFields }), TodoListed),
		/** One task and the ids of the tasks it blocks (`getTask`). */
		get: method(obj({ ...ListWhereFields, id: TodoId }), TodoGot),
		/** Reorders every non-deleted task (`reorderTasks`); answers them and whether anything changed. */
		reorder: method(obj({ ...ListWhereFields, ...ReorderFields }), TodoReordered),
		/** Applies status, reason, importance, delete or move to a batch (`bulkTasks`). */
		bulk: method(obj({ ...ListWhereFields, ...BulkFields }), TodoBulkEdited),
		/** Removes completed (or named closed) tasks (`cleanupTasks`). */
		cleanup: method(obj({ ...ListWhereFields, ...CleanupFields }), TodoCleared),
		/** The first ready task, important first then list order (`nextTask`). */
		next: method(obj(ListWhereFields), TodoNext),
		/** Removes the session's own row and every thread list of the session; safe to repeat. */
		forget: method(obj({ session: SessionId }), nul()),
	},
});

/** One stored list's row, whichever table holds it. */
type RowShape = { readonly items: TodoItem[]; readonly nextId: number };

/** Which list a call names: the session's own (`conversation` none) or a conversation's thread list. */
type ListWhere = { readonly session: SessionId; readonly conversation?: ConversationKey | undefined };

/** The data one row holds, or the empty list for no row. */
function dataOf(row: RowShape | undefined): TodoListData {
	return row === undefined ? EMPTY_LIST : { items: row.items, nextId: row.nextId };
}

/** Serves `TodoStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(TodoStore, (_params, self) => {
		const lists = self.table(Lists);
		const threads = self.table(Threads);
		/** The row a call reads and writes: the session's own list, or a thread conversation's list of the session. */
		const cell = (tx: Tx, { session, conversation }: ListWhere) => {
			if (conversation === undefined) {
				return {
					read: () => tx.get(lists, { session }),
					write: ({ items, nextId }: TodoListData) => tx.put(lists, { session, items, nextId }),
					drop: () => tx.delete(lists, { session }),
				};
			}
			return {
				read: () => tx.get(threads, { session, conversation }),
				write: ({ items, nextId }: TodoListData) => tx.put(threads, { session, conversation, items, nextId }),
				drop: () => tx.delete(threads, { session, conversation }),
			};
		};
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
			threads: self.queries(
				threads,
				{ map: ({ items, nextId }) => ({ items, nextId }), reads: ["items", "nextId"] },
				{
					// The key: the session and the conversation fixed, one row or none.
					ofConversation: ({ session, conversation }: { session: SessionId; conversation: ConversationKey }) =>
						query(Threads).where((row) => and(eq(row.session, session), eq(row.conversation, conversation))),
				},
			),
			create: ({ session, conversation, ...args }, ctx) =>
				self.tx(async (tx) => {
					const row = cell(tx, { session, conversation });
					const result = createTasks(dataOf(await row.read()), args as CreateArgs, epochNow());
					if (!result.ok) throw invalid("args", `todo: ${result.message}`);
					row.write(result.data);
					return { tasks: result.created };
				}, ctx),
			update: ({ session, conversation, ...args }, ctx) =>
				self.tx(async (tx) => {
					const row = cell(tx, { session, conversation });
					const result = updateTask(dataOf(await row.read()), args as UpdateArgs, epochNow());
					if (!result.ok) throw invalid("args", `todo: ${result.message}`);
					if (result.changed) row.write(result.data);
					return { task: result.task, changed: result.changed };
				}, ctx),
			remove: ({ session, conversation, id }, ctx) =>
				self.tx(async (tx) => {
					const row = cell(tx, { session, conversation });
					const result = deleteTask(dataOf(await row.read()), id, epochNow());
					if (!result.ok) throw invalid("args", `todo: ${result.message}`);
					row.write(result.data);
					return { task: result.task };
				}, ctx),
			clear: ({ session, conversation }, ctx) =>
				self.tx(async (tx) => {
					const row = cell(tx, { session, conversation });
					const stored = await row.read();
					if (stored === undefined) return { cleared: 0 };
					const result = clearTasks(dataOf(stored));
					row.drop();
					return { cleared: result.cleared };
				}, ctx),
			list: ({ session, conversation, ...args }, ctx) =>
				self.tx(
					async (tx) => ({
						tasks: listTasks(dataOf(await cell(tx, { session, conversation }).read()), args as ListArgs),
					}),
					ctx,
				),
			get: ({ session, conversation, id }, ctx) =>
				self.tx(async (tx) => {
					const result = getTask(dataOf(await cell(tx, { session, conversation }).read()), id);
					if (!result.ok) throw invalid("args", `todo: ${result.message}`);
					return { task: result.task, blocks: result.blocks };
				}, ctx),
			reorder: ({ session, conversation, ...args }, ctx) =>
				self.tx(async (tx) => {
					const row = cell(tx, { session, conversation });
					const result = reorderTasks(dataOf(await row.read()), args.ids, epochNow());
					if (!result.ok) throw invalid("args", `todo: ${result.message}`);
					if (result.changed) row.write(result.data);
					return { tasks: result.tasks, changed: result.changed };
				}, ctx),
			bulk: ({ session, conversation, ...args }, ctx) =>
				self.tx(async (tx) => {
					const row = cell(tx, { session, conversation });
					const result = bulkTasks(dataOf(await row.read()), args as BulkArgs, epochNow());
					if (!result.ok) throw invalid("args", `todo: ${result.message}`);
					if (result.changed) row.write(result.data);
					return { tasks: result.tasks, changed: result.changed };
				}, ctx),
			cleanup: ({ session, conversation, ...args }, ctx) =>
				self.tx(async (tx) => {
					const row = cell(tx, { session, conversation });
					const stored = await row.read();
					const result = cleanupTasks(dataOf(stored), args as CleanupArgs, epochNow());
					if (!result.ok) throw invalid("args", `todo: ${result.message}`);
					if (stored !== undefined && result.cleared > 0) row.write(result.data);
					return { cleared: result.cleared };
				}, ctx),
			next: ({ session, conversation }, ctx) =>
				self.tx(async (tx) => nextTask(dataOf(await cell(tx, { session, conversation }).read())), ctx),
			forget: ({ session }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(lists, { session })) !== undefined) tx.delete(lists, { session });
					// The conversation keys' prefix: every thread list of the session in one statement.
					tx.deleteWhere(threads, (row) => eq(row.session, session));
					return null;
				}, ctx),
		};
	});
}

/** The context type `serveStore`'s methods take, for their callers. */
export type TodoContext = Ctx<PiRoamPrincipal>;
