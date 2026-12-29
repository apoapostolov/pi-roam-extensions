// The Todo plugin's thread board remote (`apo.todo.thread-board`, version 2) as Project Orchestrator reads it.
//
// A local copy of the contract's declaration (kept in sync with packages/todo/contract.ts, the plugin that serves it):
// Project Orchestrator imports no runtime code from that workspace package, because the Chord bundler refuses an
// import that resolves through a workspace symlink to a file outside node_modules ("resolves outside the node_modules
// its package.json installs to"), and the plugin's source checkout has no physical copy of its siblings in its own
// node_modules. The name comes from `plugin("apo.todo")` so the contract is `apo.todo.thread-board` exactly as the Todo
// plugin serves it; the page tests run it against the real Todo contract fixture. Used for `items` only.

import {
	arr,
	bool,
	EpochMs,
	int,
	method,
	nul,
	obj,
	oneOf,
	opt,
	plugin,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";

const todoContractPlugin = plugin("apo.todo");

/** The statuses a task moves through; `deleted` is a tombstone kept so historic blockedBy references resolve. */
export const TodoStatus = oneOf("pending", "in_progress", "completed", "cancelled", "deleted");
export type TodoStatus = Static<typeof TodoStatus>;

/** A task id: one up from 1 per list, never reused (`nextId` rises). */
export const TodoId = int({ min: 1 });
export type TodoId = Static<typeof TodoId>;

/** The most tasks one list holds, and the most a create adds at once. */
export const TASKS_MAX = 500;
export const BATCH_MAX = 50;

/** The most tags one task carries, and the allowed story-point multiplier range for a tag (1 is normal). */
export const TAGS_MAX = 8;
export const TAG_NAME_MAX = 32;
export const TAG_WEIGHT_MIN = 1;
export const TAG_WEIGHT_MAX = 13;

/** One AI-judged tag: a freeform label and its story-point weight (a multiplier over a normal task, 1–13). */
export const TodoTag = obj({
	name: str({ min: 1, max: TAG_NAME_MAX }),
	weight: int({ min: TAG_WEIGHT_MIN, max: TAG_WEIGHT_MAX }),
});
export type TodoTag = Static<typeof TodoTag>;

/** One task: its subject, optional detail, present-continuous label, status, the ids it waits on, its owner,
 * whether a person marked it important (to be done before the rest of the list), the AI-judged tags with their
 * story-point weights, its dense list order, why it was cancelled, and when it was created, last updated, completed
 * or cancelled. */
export const TodoItem = obj({
	id: TodoId,
	parentId: union([TodoId, nul()]),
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
	parentId: opt(union([TodoId, nul()])),
	description: opt(str({ max: 4000 })),
	activeForm: opt(str({ max: 400 })),
	owner: opt(str({ max: 120 })),
	blockedBy: opt(arr(TodoId, { max: BATCH_MAX })),
	tags: opt(arr(TodoTag, { max: TAGS_MAX })),
};
export const NewTask = obj(NewTaskFields);
export type NewTask = Static<typeof NewTask>;

/** What a create takes: one task (`subject` and fields) or a batch (`tasks[]`), never both. */
export const CreateFields = {
	subject: opt(str({ min: 1, max: 400 })),
	parentId: opt(union([TodoId, nul()])),
	description: opt(str({ max: 4000 })),
	activeForm: opt(str({ max: 400 })),
	owner: opt(str({ max: 120 })),
	blockedBy: opt(arr(TodoId, { max: BATCH_MAX })),
	tags: opt(arr(TodoTag, { max: TAGS_MAX })),
	tasks: opt(arr(NewTask, { max: BATCH_MAX })),
	insertAfterId: opt(TodoId),
	insertBeforeId: opt(TodoId),
};
export const CreateArgs = obj(CreateFields);
export type CreateArgs = Static<typeof CreateArgs>;

/** What an update takes: the task's id and at least one field to change, each field changed only as named. */
export const UpdateFields = {
	id: TodoId,
	parentId: opt(union([TodoId, nul()])),
	insertAfterId: opt(TodoId),
	insertBeforeId: opt(TodoId),
	subject: opt(str({ min: 1, max: 400 })),
	description: opt(str({ max: 4000 })),
	activeForm: opt(str({ max: 400 })),
	owner: opt(str({ max: 120 })),
	status: opt(TodoStatus),
	important: opt(bool()),
	tags: opt(arr(TodoTag, { max: TAGS_MAX })),
	cancelReason: opt(str({ max: 400 })),
	addBlockedBy: opt(arr(TodoId, { max: BATCH_MAX })),
	removeBlockedBy: opt(arr(TodoId, { max: BATCH_MAX })),
};
export const UpdateArgs = obj(UpdateFields);
export type UpdateArgs = Static<typeof UpdateArgs>;

/** The closed statuses a cleanup may remove from the list. */
export const ClosedStatus = oneOf("completed", "cancelled", "deleted");
export type ClosedStatus = Static<typeof ClosedStatus>;

/** What a cleanup takes: which closed statuses to remove; defaults to completed tasks. */
export const CleanupFields = { statuses: opt(arr(ClosedStatus, { max: 3 })) };
export const CleanupArgs = obj(CleanupFields);
export type CleanupArgs = Static<typeof CleanupArgs>;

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

/** What a reorder takes: every non-deleted task id exactly once, in the order they should show. */
export const ReorderFields = { ids: arr(TodoId, { max: TASKS_MAX }) };
export const ReorderArgs = obj(ReorderFields);
export type ReorderArgs = Static<typeof ReorderArgs>;

/** What a next query takes: nothing. */
export const NextArgs = obj({});
export type NextArgs = Static<typeof NextArgs>;

/** What a bulk change takes: the tasks, and the status, reason, importance, delete or move to apply to all of them. */
export const BulkFields = {
	ids: arr(TodoId, { max: BATCH_MAX }),
	parentId: opt(union([TodoId, nul()])),
	status: opt(TodoStatus),
	cancelReason: opt(str({ max: 400 })),
	important: opt(bool()),
	insertAfterId: opt(TodoId),
	insertBeforeId: opt(TodoId),
	delete: opt(bool()),
};
export const BulkArgs = obj(BulkFields);
export type BulkArgs = Static<typeof BulkArgs>;

/** What a create answers: the tasks it made, in order. */
export const TodoCreated = obj({ tasks: arr(TodoItem) });
export type TodoCreated = Static<typeof TodoCreated>;

/** What an update answers: the task as it is now, and whether anything changed. */
export const TodoUpdated = obj({ task: TodoItem, changed: bool() });
export type TodoUpdated = Static<typeof TodoUpdated>;

/** What a delete answers: the task, now a tombstone. */
export const TodoRemoved = obj({ task: TodoItem });
export type TodoRemoved = Static<typeof TodoRemoved>;

/** What a clear or a cleanup answers: how many tasks it removed. */
export const TodoCleared = obj({ cleared: int({ min: 0 }) });
export type TodoCleared = Static<typeof TodoCleared>;

/** What a list answers: the tasks, in list order. */
export const TodoListed = obj({ tasks: arr(TodoItem) });
export type TodoListed = Static<typeof TodoListed>;

/** What a get answers: the task, its blockedBy, and the ids of the tasks it blocks. */
export const TodoGot = obj({ task: TodoItem, blocks: arr(TodoId) });
export type TodoGot = Static<typeof TodoGot>;

/** What a reorder answers: the non-deleted tasks in their new order, and whether anything moved. */
export const TodoReordered = obj({ tasks: arr(TodoItem), changed: bool() });
export type TodoReordered = Static<typeof TodoReordered>;

/** What a bulk change answers: the named tasks as they now are, and whether anything changed. */
export const TodoBulkEdited = obj({ tasks: arr(TodoItem), changed: bool() });
export type TodoBulkEdited = Static<typeof TodoBulkEdited>;

/** What a next query answers: the first ready task in important-first, list order, or null when none is ready. */
export const TodoNext = obj({ task: union([TodoItem, nul()]) });
export type TodoNext = Static<typeof TodoNext>;

/**
 * What both todo boards hold and offer: one list's tasks live (`items`), and the methods the agents' tools and the page
 * call. Its worker and server edit it; people at Participant or above may edit it, others read it.
 */
const BoardState = { items: arr(TodoItem) };

/** The methods both todo boards answer: the same ones, on the session's own list or on a conversation's thread list. */
const BoardMethods = {
	create: method(CreateArgs, TodoCreated),
	update: method(UpdateArgs, TodoUpdated),
	remove: method(TaskIdArgs, TodoRemoved),
	clear: method(obj({}), TodoCleared),
	list: method(ListArgs, TodoListed),
	get: method(TaskIdArgs, TodoGot),
	reorder: method(ReorderArgs, TodoReordered),
	bulk: method(BulkArgs, TodoBulkEdited),
	cleanup: method(CleanupArgs, TodoCleared),
	next: method(NextArgs, TodoNext),
};

/** What both todo boards' `edit` tick gives: every method of theirs. */
const BOARD_EDIT_GIVES = [
	"create",
	"update",
	"remove",
	"clear",
	"list",
	"get",
	"reorder",
	"bulk",
	"cleanup",
	"next",
] as const;

/** The ticks both todo boards declare. */
const BoardTicks = { edit: { gives: BOARD_EDIT_GIVES } };

/**
 * A conversation's own todo list (`apo.todo.thread-board`): one list per conversation of a session beside the main one
 * (a subagent's), with the same state, the same methods and the same `edit` tick as `TodoBoard`, admitted the same
 * way. The agents' todo tools hold it for a call made in that conversation, and the todo pill above its composer shows
 * it; the session's pages, the `/todo` command and the `TODO.md` handoff stay on `TodoBoard`.
 */
export const TodoThreadBoard = todoContractPlugin.remote("thread-board", {
	version: 2,
	params: { session: SessionId, conversation: ConversationKey },
	hostAddress: () => Server(),
	admission: obj({}),
	state: BoardState,
	methods: BoardMethods,
	ticks: BoardTicks,
});
