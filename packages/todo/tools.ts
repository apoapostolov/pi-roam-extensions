// The agents' todo tools (`apo__todo__tools__*`): each calls the session's `TodoBoard` in its call scope and answers
// its structured result. The list's rules run on the server (`todo.ts`), so the tools only describe and forward.

import { forbidden, obj, type SessionId } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, type CodeModeTool, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import {
	CreateArgs,
	ListArgs,
	TaskIdArgs,
	TodoBoard,
	TodoCleared,
	TodoCreated,
	TodoGot,
	TodoListed,
	TodoRemoved,
	TodoUpdated,
	UpdateArgs,
} from "./contract.ts";
import { TODO_CLEAR, TODO_CREATE, TODO_DELETE, TODO_GET, TODO_LIST, TODO_UPDATE } from "./names.ts";

/** The member of the board a tool calls, or a refusal when the grant gives none (a reader holds only the state). */
function needs<T>(member: T | undefined, what: string): T {
	if (member === undefined) throw forbidden(`todo: no ${what} on this session's board`);
	return member;
}

/** The todo tools for session `session`, in the order the switches list them. */
export function todoTools(session: SessionId): CodeModeTool[] {
	return [
		createTool(session),
		updateTool(session),
		listTool(session),
		getTool(session),
		deleteTool(session),
		clearTool(session),
	];
}

function createTool(session: SessionId) {
	return defineTool({
		name: TODO_CREATE,
		description:
			"Adds one task (`subject`, with optional `description`, `activeForm`, `owner` and `blockedBy`) or several " +
			"independent tasks (`tasks[]`, each with those fields) to the session's todo list, all pending. " +
			"`blockedBy` names existing task ids; batch items cannot name each other. Answers `{ tasks }` (the new " +
			"tasks with their ids).",
		parameters: CreateArgs,
		structuredOutputSchema: TodoCreated,
		execute: async (args, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const board = await ctx.get(TodoBoard, { session });
					return needs(board.create, "create")(args, ctx);
				}, context),
			),
	});
}

function updateTool(session: SessionId) {
	return defineTool({
		name: TODO_UPDATE,
		description:
			"Changes a task of the session's todo list by `id`: its `status` (pending, in_progress, completed, deleted; " +
			"deleted is terminal and completed cannot go back to in_progress), `subject`, `description`, `activeForm`, " +
			"`owner`, `important` (true marks it to be done before the rest of the list), or adds/removes " +
			"`addBlockedBy`/`removeBlockedBy` ids (no self-block, no cycle). At least one field besides `id`. " +
			"Answers `{ task, changed }`.",
		parameters: UpdateArgs,
		structuredOutputSchema: TodoUpdated,
		execute: async (args, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const board = await ctx.get(TodoBoard, { session });
					return needs(board.update, "update")(args, ctx);
				}, context),
			),
	});
}

function listTool(session: SessionId) {
	return defineTool({
		name: TODO_LIST,
		description:
			"Lists the session's todo tasks in id order, optionally only one `status`; deleted tasks (tombstones) are " +
			"hidden unless `includeDeleted` is true. Answers `{ tasks }`.",
		parameters: ListArgs,
		structuredOutputSchema: TodoListed,
		replay: "safe",
		execute: async (args, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const board = await ctx.get(TodoBoard, { session });
					return needs(board.list, "list")(args, ctx);
				}, context),
			),
	});
}

function getTool(session: SessionId) {
	return defineTool({
		name: TODO_GET,
		description:
			"Reads one task of the session's todo list by `id` with its `blockedBy` and `blocks` (the ids of the tasks " +
			"that wait on it). Answers `{ task, blocks }`.",
		parameters: TaskIdArgs,
		structuredOutputSchema: TodoGot,
		replay: "safe",
		execute: async (args, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const board = await ctx.get(TodoBoard, { session });
					return needs(board.get, "get")(args, ctx);
				}, context),
			),
	});
}

function deleteTool(session: SessionId) {
	return defineTool({
		name: TODO_DELETE,
		description:
			"Deletes a task of the session's todo list by `id`: it stays as a tombstone (status deleted) so historic " +
			"blockedBy references resolve, and is hidden from `list` unless asked for. Answers `{ task }`.",
		parameters: TaskIdArgs,
		structuredOutputSchema: TodoRemoved,
		execute: async (args, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const board = await ctx.get(TodoBoard, { session });
					return needs(board.remove, "remove")(args, ctx);
				}, context),
			),
	});
}

function clearTool(session: SessionId) {
	return defineTool({
		name: TODO_CLEAR,
		description:
			"Empties the session's todo list and starts ids again at 1. Answers `{ cleared }` (the tasks it held).",
		parameters: obj({}),
		structuredOutputSchema: TodoCleared,
		execute: async (_args, _api, context) =>
			answered(
				await chord(async (ctx) => {
					const board = await ctx.get(TodoBoard, { session });
					return needs(board.clear, "clear")({}, ctx);
				}, context),
			),
	});
}
