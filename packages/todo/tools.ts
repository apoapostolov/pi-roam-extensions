// The agents' todo tools (`apo__todo__tools__*`): each holds the todo board of the conversation it is called in (the
// session's `TodoBoard` for the main conversation, a `TodoThreadBoard` of its own for a subagent's) in its call scope
// and answers its structured result. The list's rules run on the server (`todo.ts`), so the tools only describe and
// forward.

import { type Ctx, forbidden, obj, type PiRoamPrincipal, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, type CodeModeTool, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import {
	BulkArgs,
	CleanupArgs,
	CreateArgs,
	ListArgs,
	NextArgs,
	ReorderArgs,
	TaskIdArgs,
	TodoBoard,
	TodoBulkEdited,
	TodoCleared,
	TodoCreated,
	TodoGot,
	TodoListed,
	TodoNext,
	TodoRemoved,
	TodoReordered,
	TodoThreadBoard,
	TodoUpdated,
	UpdateArgs,
} from "./contract.ts";
import {
	TODO_BULK,
	TODO_CLEANUP,
	TODO_CLEAR,
	TODO_CREATE,
	TODO_DELETE,
	TODO_GET,
	TODO_LIST,
	TODO_NEXT,
	TODO_REORDER,
	TODO_UPDATE,
} from "./names.ts";

/**
 * Which list a call made in a conversation edits: `undefined` for the session's own list (the main conversation, and
 * any session whose settings are not known yet), else the key of that conversation's own thread list.
 */
export type ThreadOf = (conversation: Parameters<typeof conversationKey>[0]) => ConversationKey | undefined;

/** The board a call holds: the session's own, or the thread list of `thread` when the calling conversation has one. */
async function boardOf(ctx: Ctx<PiRoamPrincipal>, session: SessionId, thread: ConversationKey | undefined) {
	return thread === undefined
		? ctx.get(TodoBoard, { session })
		: ctx.get(TodoThreadBoard, { session, conversation: thread });
}

/** The member of the board a tool calls, or a refusal when the grant gives none (a reader holds only the state). */
function needs<T>(member: T | undefined, what: string): T {
	if (member === undefined) throw forbidden(`todo: no ${what} on this session's board`);
	return member;
}

/** The todo tools for session `session`, in the order the switches list them; each call edits the list of the
 * conversation it is made in, as `threadOf` says. */
export function todoTools(session: SessionId, threadOf: ThreadOf): CodeModeTool[] {
	return [
		createTool(session, threadOf),
		updateTool(session, threadOf),
		reorderTool(session, threadOf),
		listTool(session, threadOf),
		nextTool(session, threadOf),
		getTool(session, threadOf),
		bulkTool(session, threadOf),
		cleanupTool(session, threadOf),
		deleteTool(session, threadOf),
		clearTool(session, threadOf),
	];
}

function createTool(session: SessionId, threadOf: ThreadOf) {
	return defineTool({
		name: TODO_CREATE,
		description:
			"Adds one task (`subject`, with optional `description`, `activeForm`, `owner`, `blockedBy` and `tags`) or several " +
			"tasks (`tasks[]`, each with those fields) to your conversation's todo list (the session's list in the main " +
			"conversation; a subagent has a list of its own), all pending. `tags` is a list of " +
			"`{ name, weight? }` freeform labels with an AI-judged story-point weight (1–13; default 1; e.g. epic 5, " +
			"feature 2, test 1, approval 1) and requires Project Management on in Todo Settings. Tasks append at the end " +
			"unless `insertAfterId` or `insertBeforeId` names an existing task: then the new task or batch is inserted " +
			"right there, shifting the rest (use this when a plan gains a step between existing steps). `blockedBy` names " +
			"existing task ids; batch items cannot name each other. Answers `{ tasks }` (the new tasks with their ids).",
		parameters: CreateArgs,
		structuredOutputSchema: TodoCreated,
		execute: async (args, api, context) =>
			answered(
				await chord(async (ctx) => {
					const board = await boardOf(ctx, session, threadOf(api.conversationId));
					return needs(board.create, "create")(args, ctx);
				}, context),
			),
	});
}

function updateTool(session: SessionId, threadOf: ThreadOf) {
	return defineTool({
		name: TODO_UPDATE,
		description:
			"Changes a task of your conversation's todo list by `id`: its `status` (pending, in_progress, completed, " +
			"cancelled, deleted; deleted is terminal, cancelled is skipped by next, and completed or cancelled can reopen " +
			"to pending), `subject`, `description`, `activeForm`, `owner`, `important` (true marks it to be done before " +
			"the rest of the list), `tags` (freeform `{ name, weight? }` labels with AI-judged story-point weights 1–13; " +
			"requires Project Management on in Todo Settings), `cancelReason` (only while cancelled), or adds/removes " +
			"`addBlockedBy`/`removeBlockedBy` ids " +
			"(no self-block, no cycle). At least one field besides `id`. Answers `{ task, changed }` with order, " +
			"cancellation reason and created/updated/completed/cancelled timestamps.",
		parameters: UpdateArgs,
		structuredOutputSchema: TodoUpdated,
		execute: async (args, api, context) =>
			answered(
				await chord(async (ctx) => {
					const board = await boardOf(ctx, session, threadOf(api.conversationId));
					return needs(board.update, "update")(args, ctx);
				}, context),
			),
	});
}

function reorderTool(session: SessionId, threadOf: ThreadOf) {
	return defineTool({
		name: TODO_REORDER,
		description:
			"Sets the order of every non-deleted task of your conversation's todo list atomically: `ids` must name each " +
			"of them exactly once, in the desired order. Tombstones stay hidden. Answers `{ tasks, changed }` (the " +
			"non-deleted tasks in their new order).",
		parameters: ReorderArgs,
		structuredOutputSchema: TodoReordered,
		execute: async (args, api, context) =>
			answered(
				await chord(async (ctx) => {
					const board = await boardOf(ctx, session, threadOf(api.conversationId));
					return needs(board.reorder, "reorder")(args, ctx);
				}, context),
			),
	});
}

function listTool(session: SessionId, threadOf: ThreadOf) {
	return defineTool({
		name: TODO_LIST,
		description:
			"Lists your conversation's todo tasks in list order (manual order), optionally only one `status`; deleted " +
			"tasks (tombstones) are hidden unless `includeDeleted` is true. Answers `{ tasks }`.",
		parameters: ListArgs,
		structuredOutputSchema: TodoListed,
		replay: "safe",
		execute: async (args, api, context) =>
			answered(
				await chord(async (ctx) => {
					const board = await boardOf(ctx, session, threadOf(api.conversationId));
					return needs(board.list, "list")(args, ctx);
				}, context),
			),
	});
}

function nextTool(session: SessionId, threadOf: ThreadOf) {
	return defineTool({
		name: TODO_NEXT,
		description:
			"Answers the next task to do of your conversation's todo list: among pending or in_progress tasks whose " +
			"blockedBy prerequisites are all completed, cancelled or deleted, the important ones first, then list order. " +
			"Cancelled and deleted tasks are never returned. Answers `{ task }` (null when nothing is ready).",
		parameters: NextArgs,
		structuredOutputSchema: TodoNext,
		replay: "safe",
		execute: async (_args, api, context) =>
			answered(
				await chord(async (ctx) => {
					const board = await boardOf(ctx, session, threadOf(api.conversationId));
					return needs(board.next, "next")({}, ctx);
				}, context),
			),
	});
}

function getTool(session: SessionId, threadOf: ThreadOf) {
	return defineTool({
		name: TODO_GET,
		description:
			"Reads one task of your conversation's todo list by `id` with its `blockedBy` and `blocks` (the ids of the " +
			"tasks that wait on it). Answers `{ task, blocks }`.",
		parameters: TaskIdArgs,
		structuredOutputSchema: TodoGot,
		replay: "safe",
		execute: async (args, api, context) =>
			answered(
				await chord(async (ctx) => {
					const board = await boardOf(ctx, session, threadOf(api.conversationId));
					return needs(board.get, "get")(args, ctx);
				}, context),
			),
	});
}

function bulkTool(session: SessionId, threadOf: ThreadOf) {
	return defineTool({
		name: TODO_BULK,
		description:
			"Changes several tasks of your conversation's todo list atomically by `ids` (unique, non-empty): `status`, " +
			"`cancelReason`, `important`, `delete: true` (tombstones, cannot combine with other changes), or moves the " +
			"whole block `insertAfterId`/`insertBeforeId` relative to an existing task. Use it when a person drops or " +
			"changes several points at once (for example cancel or delete #21 and #22 so they are skipped). Answers " +
			"`{ tasks, changed }`.",
		parameters: BulkArgs,
		structuredOutputSchema: TodoBulkEdited,
		execute: async (args, api, context) =>
			answered(
				await chord(async (ctx) => {
					const board = await boardOf(ctx, session, threadOf(api.conversationId));
					return needs(board.bulk, "bulk")(args, ctx);
				}, context),
			),
	});
}

function cleanupTool(session: SessionId, threadOf: ThreadOf) {
	return defineTool({
		name: TODO_CLEANUP,
		description:
			"Removes finished tasks from your conversation's todo list so long sessions stay small: `statuses` names " +
			"closed statuses to remove (completed, cancelled, deleted), defaulting to completed. Their ids are stripped " +
			"from the remaining tasks' blockedBy arrays; ids keep rising (never reused). Answers `{ cleared }` (how many " +
			"tasks were removed).",
		parameters: CleanupArgs,
		structuredOutputSchema: TodoCleared,
		execute: async (args, api, context) =>
			answered(
				await chord(async (ctx) => {
					const board = await boardOf(ctx, session, threadOf(api.conversationId));
					return needs(board.cleanup, "cleanup")(args, ctx);
				}, context),
			),
	});
}

function deleteTool(session: SessionId, threadOf: ThreadOf) {
	return defineTool({
		name: TODO_DELETE,
		description:
			"Deletes a task of your conversation's todo list by `id`: it stays as a tombstone (status deleted) so " +
			"historic blockedBy references resolve, and is hidden from `list` unless asked for. Deleted is terminal; use " +
			"cancel when the task may be reopened, and cleanup to remove tombstones. Answers `{ task }`.",
		parameters: TaskIdArgs,
		structuredOutputSchema: TodoRemoved,
		execute: async (args, api, context) =>
			answered(
				await chord(async (ctx) => {
					const board = await boardOf(ctx, session, threadOf(api.conversationId));
					return needs(board.remove, "remove")(args, ctx);
				}, context),
			),
	});
}

function clearTool(session: SessionId, threadOf: ThreadOf) {
	return defineTool({
		name: TODO_CLEAR,
		description:
			"Empties your conversation's todo list and starts ids again at 1. Answers `{ cleared }` (the tasks it held). " +
			"For removing only finished tasks, use cleanup instead.",
		parameters: obj({}),
		structuredOutputSchema: TodoCleared,
		execute: async (_args, api, context) =>
			answered(
				await chord(async (ctx) => {
					const board = await boardOf(ctx, session, threadOf(api.conversationId));
					return needs(board.clear, "clear")({}, ctx);
				}, context),
			),
	});
}
