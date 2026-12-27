// The todo list's pure rules, over one list's stored data: create one task or a batch, update fields and status along
// the status machine, add or remove dependencies without cycles, delete as a tombstone, list, get and clear. Every
// function validates before it changes anything and answers either new data or the message of the refusal.

import type {
	CreateArgs,
	ListArgs,
	NewTask,
	TodoGot,
	TodoItem,
	TodoListData,
	TodoStatus,
	UpdateArgs,
} from "./contract.ts";
import { TASKS_MAX } from "./contract.ts";

/** A rule's answer: what it made or changed, or the message a refusal carries. */
export type TodoResult<T> = ({ readonly ok: true } & T) | { readonly ok: false; readonly message: string };

/** A list before anything was added. */
export const EMPTY_LIST: TodoListData = { items: [], nextId: 1 };

const STATUS_NEXT: Readonly<Record<TodoStatus, readonly TodoStatus[]>> = {
	pending: ["pending", "in_progress", "completed", "deleted"],
	in_progress: ["pending", "in_progress", "completed", "deleted"],
	completed: ["completed", "deleted"],
	deleted: ["deleted"],
};

function failed<T>(message: string): TodoResult<T> {
	return { ok: false, message };
}

function cleanList(ids: readonly number[]): number[] {
	return [...new Set(ids)].sort((a, b) => a - b);
}

/** The task `id` in `items`, or why it isn't there. */
function findTask(items: readonly TodoItem[], id: number): TodoResult<{ index: number; task: TodoItem }> {
	const index = items.findIndex((item) => item.id === id);
	if (index < 0) return failed(`#${id} not found`);
	return { ok: true, index, task: items[index]! };
}

/** Why `blockedBy` can't be used for a task being created in `list` (plus `siblings` in the same batch), or undefined. */
function blockedByProblem(
	list: TodoListData,
	blockedBy: readonly number[],
	siblings: ReadonlySet<number>,
	prefix: string,
): string | undefined {
	for (const id of blockedBy) {
		if (siblings.has(id)) {
			return `${prefix}#${id} is another item in this batch; create the prerequisite first, then the dependent with blockedBy`;
		}
		const found = list.items.find((item) => item.id === id);
		if (found === undefined) return `${prefix}#${id} not found`;
		if (found.status === "deleted") return `${prefix}#${id} is deleted`;
	}
	return undefined;
}

/** The task a new item makes, trimmed and pending. */
function newItem(id: number, raw: NewTask): TodoItem {
	return {
		id,
		subject: raw.subject.trim().slice(0, 400),
		description: (raw.description ?? "").trim().slice(0, 4000),
		activeForm: (raw.activeForm ?? "").trim().slice(0, 400),
		status: "pending",
		blockedBy: cleanList(raw.blockedBy ?? []),
		owner: (raw.owner ?? "").trim().slice(0, 120),
		important: false,
	};
}

/** Adds one task (`subject` and fields) or a batch (`tasks[]`), all pending; a bad item leaves the list unchanged. */
export function createTasks(
	list: TodoListData,
	args: CreateArgs,
): TodoResult<{ data: TodoListData; created: TodoItem[] }> {
	const hasSubject = args.subject !== undefined;
	const hasTasks = args.tasks !== undefined;
	if (!hasSubject && !hasTasks) return failed("subject required for create");
	if (hasSubject && hasTasks) return failed("create requires subject or tasks[], not both");
	let created: TodoItem[];
	if (hasTasks) {
		const tasks = args.tasks ?? [];
		if (tasks.length === 0) return failed("tasks[] must be non-empty");
		if (
			args.description !== undefined ||
			args.activeForm !== undefined ||
			args.owner !== undefined ||
			args.blockedBy !== undefined
		) {
			return failed(
				"create with tasks[] takes description, activeForm, blockedBy and owner on each item, not at the top level",
			);
		}
		if (list.items.length + tasks.length > TASKS_MAX) return failed(`a list holds at most ${TASKS_MAX} tasks`);
		const siblings = new Set(tasks.map((_, index) => list.nextId + index));
		for (const [index, task] of tasks.entries()) {
			const subject = task.subject.trim();
			if (subject === "") return failed(`tasks[${index}]: subject required for create`);
			const problem = blockedByProblem(list, task.blockedBy ?? [], siblings, "blockedBy: ");
			if (problem !== undefined) return failed(problem);
		}
		created = [];
		for (const task of tasks) {
			const id = list.nextId + created.length;
			created.push(newItem(id, task));
		}
	} else {
		const subject = (args.subject ?? "").trim();
		if (subject === "") return failed("subject required for create");
		const problem = blockedByProblem(list, args.blockedBy ?? [], new Set(), "blockedBy: ");
		if (problem !== undefined) return failed(problem);
		created = [
			newItem(list.nextId, {
				subject,
				...(args.description === undefined ? {} : { description: args.description }),
				...(args.activeForm === undefined ? {} : { activeForm: args.activeForm }),
				...(args.owner === undefined ? {} : { owner: args.owner }),
				...(args.blockedBy === undefined ? {} : { blockedBy: args.blockedBy }),
			}),
		];
	}
	if (list.items.length + created.length > TASKS_MAX) return failed(`a list holds at most ${TASKS_MAX} tasks`);
	return {
		ok: true,
		data: { items: [...list.items, ...created], nextId: list.nextId + created.length },
		created,
	};
}

/** Whether the blockedBy graph of `items` has a cycle (following blockedBy edges from any task). */
function hasCycle(items: readonly TodoItem[]): boolean {
	const graph = new Map(items.map((item) => [item.id, item.blockedBy]));
	const state = new Map<number, "visiting" | "done">();
	const visit = (id: number): boolean => {
		const now = state.get(id);
		if (now === "visiting") return true;
		if (now === "done") return false;
		state.set(id, "visiting");
		for (const next of graph.get(id) ?? []) {
			if (graph.has(next) && visit(next)) return true;
		}
		state.set(id, "done");
		return false;
	};
	for (const id of graph.keys()) {
		if (visit(id)) return true;
	}
	return false;
}

/** The task after applying `args`' fields, or why a field is refused. */
function patched(task: TodoItem, args: UpdateArgs, items: readonly TodoItem[]): TodoResult<{ task: TodoItem }> {
	const mutable =
		args.subject !== undefined ||
		args.description !== undefined ||
		args.activeForm !== undefined ||
		args.owner !== undefined ||
		args.status !== undefined ||
		args.important !== undefined ||
		args.addBlockedBy !== undefined ||
		args.removeBlockedBy !== undefined;
	if (!mutable) {
		return failed(
			"update requires at least one mutable field: subject, description, activeForm, owner, status, important, addBlockedBy, or removeBlockedBy",
		);
	}
	let next: TodoItem = { ...task };
	if (args.subject !== undefined) {
		const subject = args.subject.trim();
		if (subject === "") return failed("subject can't be empty");
		next = { ...next, subject: subject.slice(0, 400) };
	}
	if (args.description !== undefined) next = { ...next, description: args.description.trim().slice(0, 4000) };
	if (args.activeForm !== undefined) next = { ...next, activeForm: args.activeForm.trim().slice(0, 400) };
	if (args.owner !== undefined) next = { ...next, owner: args.owner.trim().slice(0, 120) };
	if (args.important !== undefined) next = { ...next, important: args.important };
	if (args.status !== undefined) {
		const from = task.status;
		const to = args.status;
		if (!STATUS_NEXT[from].includes(to)) return failed(`illegal transition ${from} → ${to}`);
		next = { ...next, status: to };
	}
	let blockedBy = [...task.blockedBy];
	for (const id of args.removeBlockedBy ?? []) blockedBy = blockedBy.filter((at) => at !== id);
	for (const id of args.addBlockedBy ?? []) {
		if (id === task.id) return failed(`cannot block #${id} on itself`);
		const dep = items.find((item) => item.id === id);
		if (dep === undefined) return failed(`addBlockedBy: #${id} not found`);
		if (dep.status === "deleted") return failed(`addBlockedBy: #${id} is deleted`);
		if (!blockedBy.includes(id)) blockedBy.push(id);
	}
	next = { ...next, blockedBy: cleanList(blockedBy) };
	if (args.addBlockedBy !== undefined && args.addBlockedBy.length > 0) {
		const graph = items.map((item) => (item.id === task.id ? next : item));
		if (hasCycle(graph)) return failed("addBlockedBy would create a cycle in the blockedBy graph");
	}
	return { ok: true, task: next };
}

/** Changes the fields and status `args` names on task `id`, as the status machine allows; answers whether it changed. */
export function updateTask(
	list: TodoListData,
	args: UpdateArgs,
): TodoResult<{ data: TodoListData; task: TodoItem; changed: boolean }> {
	const found = findTask(list.items, args.id);
	if (!found.ok) return found;
	const made = patched(found.task, args, list.items);
	if (!made.ok) return made;
	const changed = JSON.stringify(made.task) !== JSON.stringify(found.task);
	if (!changed) return { ok: true, data: list, task: found.task, changed: false };
	const items = list.items.map((item, index) => (index === found.index ? made.task : item));
	return { ok: true, data: { ...list, items }, task: made.task, changed: true };
}

/** Tombstones task `id`; a tombstone stays so historic blockedBy references resolve. */
export function deleteTask(list: TodoListData, id: number): TodoResult<{ data: TodoListData; task: TodoItem }> {
	const found = findTask(list.items, id);
	if (!found.ok) return found;
	if (found.task.status === "deleted") return failed(`#${id} is already deleted`);
	const task: TodoItem = { ...found.task, status: "deleted" };
	const items = list.items.map((item, index) => (index === found.index ? task : item));
	return { ok: true, data: { ...list, items }, task };
}

/** The tasks `args` asks for, in id order: hidden tombstones unless `includeDeleted`, one status when given. */
export function listTasks(list: TodoListData, args: ListArgs): TodoItem[] {
	return list.items
		.filter((item) => (args.status === undefined ? true : item.status === args.status))
		.filter((item) => (args.status === "deleted" || args.includeDeleted === true ? true : item.status !== "deleted"))
		.slice()
		.sort((a, b) => a.id - b.id);
}

/** One task by id, its blockedBy, and the ids of the tasks (not tombstones) it blocks. */
export function getTask(list: TodoListData, id: number): TodoResult<TodoGot> {
	const found = findTask(list.items, id);
	if (!found.ok) return found;
	const blocks = list.items
		.filter((item) => item.status !== "deleted" && item.blockedBy.includes(id))
		.map((item) => item.id);
	return { ok: true, task: found.task, blocks };
}

/** Empties the list (ids start again at 1) and answers how many tasks it held, tombstones left out. */
export function clearTasks(list: TodoListData): { data: TodoListData; cleared: number } {
	return { data: { items: [], nextId: 1 }, cleared: list.items.filter((item) => item.status !== "deleted").length };
}
