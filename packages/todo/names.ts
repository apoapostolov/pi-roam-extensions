// The names the plugin installs its tools under: the tools kind's agent form and one tool per verb. Data only.

import { agentKind, agentTool } from "@earendil-works/pi-roam/v1";
import { TodoToolsKind } from "./contract.ts";

/** The tools' namespace: the todo tools kind's. */
export const TODO_TOOLS = agentKind(TodoToolsKind.name);

/** The prefix every todo tool's name starts with (`apo__todo__tools__`). */
export const TODO_TOOL_PREFIX = `${TODO_TOOLS}__`;

/** `create`: adds one task or a batch to the session's list. */
export const TODO_CREATE = agentTool(TodoToolsKind.name, "create");
/** `update`: changes a task's fields, status or dependencies. */
export const TODO_UPDATE = agentTool(TodoToolsKind.name, "update");
/** `reorder`: reorders every non-deleted task atomically. */
export const TODO_REORDER = agentTool(TodoToolsKind.name, "reorder");
/** `list`: lists the session's tasks, optionally filtered by status. */
export const TODO_LIST = agentTool(TodoToolsKind.name, "list");
/** `next`: reads the first ready task, important first then list order. */
export const TODO_NEXT = agentTool(TodoToolsKind.name, "next");
/** `get`: reads one task with its blockedBy and the ids it blocks. */
export const TODO_GET = agentTool(TodoToolsKind.name, "get");
/** `bulk`: changes status, reason, importance, delete or moves several tasks atomically. */
export const TODO_BULK = agentTool(TodoToolsKind.name, "bulk");
/** `cleanup`: removes completed tasks (or other closed statuses) from the list. */
export const TODO_CLEANUP = agentTool(TodoToolsKind.name, "cleanup");
/** `delete`: tombstones a task by id. */
export const TODO_DELETE = agentTool(TodoToolsKind.name, "delete");
/** `clear`: empties the session's list. */
export const TODO_CLEAR = agentTool(TodoToolsKind.name, "clear");
