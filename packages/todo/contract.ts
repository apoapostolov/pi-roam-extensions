// The todo tools kind (`apo.todo.tools`, one switch per tool, seeded in Pi), the session's todo list shape and the
// board object the agents' tools and the page hold (`apo.todo.board`). Data only: every facet imports it.

import {
	arr,
	bool,
	type IdOf,
	int,
	method,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { todoPlugin } from "./plugin.ts";

/** The plugin's message catalog, for translations. */
export { messages } from "./messages.ts";

/** The todo tools' switches, in the order Settings shows them: the last part of each tool's name. */
export const TODO_SWITCHES = ["create", "update", "list", "get", "delete", "clear"] as const;

/** The todo tools: one switch per tool; Use gives the agents those switched on. Seeded in Pi. */
export const TodoToolsKind = todoPlugin.thing("tools", toolSwitches(TODO_SWITCHES, "Todo"));

/** A todo tools thing's id. */
export type TodoToolsId = IdOf<typeof TodoToolsKind>;
export const TodoToolsId = str<TodoToolsId>();

/** The statuses a task moves through; `deleted` is a tombstone kept so historic blockedBy references resolve. */
export const TodoStatus = oneOf("pending", "in_progress", "completed", "deleted");
export type TodoStatus = Static<typeof TodoStatus>;

/** A task id: one up from 1 per list, never reused (`nextId` rises). */
export const TodoId = int({ min: 1 });
export type TodoId = Static<typeof TodoId>;

/** The most tasks one list holds, and the most a create adds at once. */
export const TASKS_MAX = 500;
export const BATCH_MAX = 50;

/** One task: its subject, optional detail, present-continuous label, status, the ids it waits on, its owner and
 * whether a person marked it important (to be done before the rest of the list). */
export const TodoItem = obj({
	id: TodoId,
	subject: str({ min: 1, max: 400 }),
	description: str({ max: 4000 }),
	activeForm: str({ max: 400 }),
	status: TodoStatus,
	blockedBy: arr(TodoId, { max: BATCH_MAX }),
	owner: str({ max: 120 }),
	important: bool(),
});
export type TodoItem = Static<typeof TodoItem>;

/** One list's stored data: its tasks (tombstones included) and its next id. */
export const TodoListData = obj({
	items: arr(TodoItem, { max: TASKS_MAX }),
	nextId: int({ min: 1 }),
});
export type TodoListData = Static<typeof TodoListData>;

/** The fields a new task carries besides its id and status. */
export const NewTaskFields = {
	subject: str({ min: 1, max: 400 }),
	description: opt(str({ max: 4000 })),
	activeForm: opt(str({ max: 400 })),
	owner: opt(str({ max: 120 })),
	blockedBy: opt(arr(TodoId, { max: BATCH_MAX })),
};
export const NewTask = obj(NewTaskFields);
export type NewTask = Static<typeof NewTask>;

/** What a create takes: one task (`subject` and fields) or a batch (`tasks[]`), never both. */
export const CreateFields = {
	subject: opt(str({ min: 1, max: 400 })),
	description: opt(str({ max: 4000 })),
	activeForm: opt(str({ max: 400 })),
	owner: opt(str({ max: 120 })),
	blockedBy: opt(arr(TodoId, { max: BATCH_MAX })),
	tasks: opt(arr(NewTask, { max: BATCH_MAX })),
};
export const CreateArgs = obj(CreateFields);
export type CreateArgs = Static<typeof CreateArgs>;

/** What an update takes: the task's id and at least one field to change, each field changed only as named. */
export const UpdateFields = {
	id: TodoId,
	subject: opt(str({ min: 1, max: 400 })),
	description: opt(str({ max: 4000 })),
	activeForm: opt(str({ max: 400 })),
	owner: opt(str({ max: 120 })),
	status: opt(TodoStatus),
	important: opt(bool()),
	addBlockedBy: opt(arr(TodoId, { max: BATCH_MAX })),
	removeBlockedBy: opt(arr(TodoId, { max: BATCH_MAX })),
};
export const UpdateArgs = obj(UpdateFields);
export type UpdateArgs = Static<typeof UpdateArgs>;

/** What a list takes: an optional status filter, and whether tombstones are included. */
export const ListFields = {
	status: opt(TodoStatus),
	includeDeleted: opt(bool()),
};
export const ListArgs = obj(ListFields);
export type ListArgs = Static<typeof ListArgs>;

/** What a get or a delete takes: the task's id. */
export const TaskIdArgs = obj({ id: TodoId });
export type TaskIdArgs = Static<typeof TaskIdArgs>;

/** What a create answers: the tasks it made, in order. */
export const TodoCreated = obj({ tasks: arr(TodoItem) });
export type TodoCreated = Static<typeof TodoCreated>;

/** What an update answers: the task as it is now, and whether anything changed. */
export const TodoUpdated = obj({ task: TodoItem, changed: bool() });
export type TodoUpdated = Static<typeof TodoUpdated>;

/** What a delete answers: the task, now a tombstone. */
export const TodoRemoved = obj({ task: TodoItem });
export type TodoRemoved = Static<typeof TodoRemoved>;

/** What a clear answers: how many tasks the list held. */
export const TodoCleared = obj({ cleared: int({ min: 0 }) });
export type TodoCleared = Static<typeof TodoCleared>;

/** What a list answers: the tasks, in id order. */
export const TodoListed = obj({ tasks: arr(TodoItem) });
export type TodoListed = Static<typeof TodoListed>;

/** What a get answers: the task, its blockedBy, and the ids of the tasks it blocks. */
export const TodoGot = obj({ task: TodoItem, blocks: arr(TodoId) });
export type TodoGot = Static<typeof TodoGot>;

/**
 * A session's todo list (`apo.todo.board`): its tasks live, for whoever is present in the session, and the methods
 * the agents' tools call. Its worker and server edit it; people at Participant or above may edit it, others read it.
 */
export const TodoBoard = todoPlugin.remote("board", {
	version: 2,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { items: arr(TodoItem) },
	methods: {
		create: method(CreateArgs, TodoCreated),
		update: method(UpdateArgs, TodoUpdated),
		remove: method(TaskIdArgs, TodoRemoved),
		clear: method(obj({}), TodoCleared),
		list: method(ListArgs, TodoListed),
		get: method(TaskIdArgs, TodoGot),
	},
	ticks: { edit: { gives: ["create", "update", "remove", "clear", "list", "get"] } },
});
