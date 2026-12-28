// The todo list's pure rules, over one list's stored data: create one task or a batch (optionally inserted between
// existing tasks), update fields and status along the status machine, add or remove dependencies without cycles, delete
// as a tombstone, list, get, reorder, bulk change, next ready task and clear. Every function validates before it
// changes anything and answers either new data or the message of the refusal.

import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type {
	BulkArgs,
	CleanupArgs,
	CreateArgs,
	ListArgs,
	NewTask,
	TodoGot,
	TodoItem,
	TodoListData,
	TodoNext,
	TodoStatus,
	TodoTag,
	UpdateArgs,
} from "./contract.ts";
import { BATCH_MAX, TAG_NAME_MAX, TAG_WEIGHT_MAX, TAG_WEIGHT_MIN, TAGS_MAX, TASKS_MAX } from "./contract.ts";

/** A rule's answer: what it made or changed, or the message a refusal carries. */
export type TodoResult<T> = ({ readonly ok: true } & T) | { readonly ok: false; readonly message: string };

/** A list before anything was added. */
export const EMPTY_LIST: TodoListData = { items: [], nextId: 1 };

const STATUS_NEXT: Readonly<Record<TodoStatus, readonly TodoStatus[]>> = {
	pending: ["pending", "in_progress", "completed", "cancelled", "deleted"],
	in_progress: ["pending", "in_progress", "completed", "cancelled", "deleted"],
	completed: ["completed", "pending", "deleted"],
	cancelled: ["cancelled", "pending", "deleted"],
	deleted: ["deleted"],
};

function failed<T>(message: string): TodoResult<T> {
	return { ok: false, message };
}

function cleanList(ids: readonly number[]): number[] {
	return [...new Set(ids)].sort((a, b) => a - b);
}

/** The tasks in display order: by `order`, then id as a tie breaker. */
function ordered(items: readonly TodoItem[]): TodoItem[] {
	return [...items].sort((a, b) => a.order - b.order || a.id - b.id);
}

/** Rewrites tasks in display order so their `order` is dense from 0, without touching timestamps. */
function withOrders(items: readonly TodoItem[]): TodoItem[] {
	return items.map((item, index) => (item.order === index ? item : { ...item, order: index }));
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

/** Clean freeform tags: trimmed names, weights 1–13, no duplicate names (case-insensitively). */
function cleanTags(raw: readonly TodoTag[] | undefined): TodoResult<{ tags: TodoTag[] }> {
	if (raw === undefined) return { ok: true, tags: [] };
	if (raw.length > TAGS_MAX) return failed(`a task holds at most ${TAGS_MAX} tags`);
	const seen = new Set<string>();
	const tags: TodoTag[] = [];
	for (const [index, tag] of raw.entries()) {
		const name = (tag.name ?? "").trim();
		if (name === "") return failed(`tags[${index}]: name required`);
		if (name.length > TAG_NAME_MAX) return failed(`tags[${index}]: name is longer than ${TAG_NAME_MAX} characters`);
		const weight = tag.weight;
		if (!Number.isInteger(weight) || weight < TAG_WEIGHT_MIN || weight > TAG_WEIGHT_MAX) {
			return failed(`tag "${name}": weight must be an integer from ${TAG_WEIGHT_MIN} to ${TAG_WEIGHT_MAX}`);
		}
		const key = name.toLowerCase();
		if (seen.has(key)) return failed(`duplicate tag "${name}"`);
		seen.add(key);
		tags.push({ name, weight });
	}
	return { ok: true, tags };
}

/** The task a new item makes, trimmed and pending, with its creation timestamps. */
function newItem(id: number, raw: NewTask, now: EpochMs): TodoItem {
	return {
		id,
		subject: raw.subject.trim().slice(0, 400),
		description: (raw.description ?? "").trim().slice(0, 4000),
		activeForm: (raw.activeForm ?? "").trim().slice(0, 400),
		status: "pending",
		blockedBy: cleanList(raw.blockedBy ?? []),
		owner: (raw.owner ?? "").trim().slice(0, 120),
		important: false,
		tags: raw.tags === undefined ? [] : cleanTags(raw.tags).ok ? (raw.tags as TodoTag[]) : [],
		order: 0,
		cancelReason: "",
		createdAt: now,
		updatedAt: now,
		completedAt: null,
		cancelledAt: null,
	};
}

/** Where new tasks go: appended, or inserted before/after an existing non-deleted task. */
function insertionOf(
	sorted: readonly TodoItem[],
	args: { insertAfterId?: number; insertBeforeId?: number },
): TodoResult<{ index: number }> {
	if (args.insertAfterId !== undefined && args.insertBeforeId !== undefined) {
		return failed("create takes insertAfterId or insertBeforeId, not both");
	}
	if (args.insertAfterId !== undefined) {
		const at = sorted.findIndex((item) => item.id === args.insertAfterId);
		if (at < 0) return failed(`insertAfterId: #${args.insertAfterId} not found`);
		if (sorted[at]!.status === "deleted") return failed(`insertAfterId: #${args.insertAfterId} is deleted`);
		return { ok: true, index: at + 1 };
	}
	if (args.insertBeforeId !== undefined) {
		const at = sorted.findIndex((item) => item.id === args.insertBeforeId);
		if (at < 0) return failed(`insertBeforeId: #${args.insertBeforeId} not found`);
		if (sorted[at]!.status === "deleted") return failed(`insertBeforeId: #${args.insertBeforeId} is deleted`);
		return { ok: true, index: at };
	}
	return { ok: true, index: sorted.length };
}

/** Adds one task (`subject` and fields) or a batch (`tasks[]`), all pending; a bad item leaves the list unchanged. */
export function createTasks(
	list: TodoListData,
	args: CreateArgs,
	now: EpochMs = Date.now() as EpochMs,
): TodoResult<{ data: TodoListData; created: TodoItem[] }> {
	const hasSubject = args.subject !== undefined;
	const hasTasks = args.tasks !== undefined;
	if (!hasSubject && !hasTasks) return failed("subject required for create");
	if (hasSubject && hasTasks) return failed("create requires subject or tasks[], not both");
	let rawCreated: TodoItem[];
	if (hasTasks) {
		const tasks = args.tasks ?? [];
		if (tasks.length === 0) return failed("tasks[] must be non-empty");
		if (
			args.description !== undefined ||
			args.activeForm !== undefined ||
			args.owner !== undefined ||
			args.blockedBy !== undefined ||
			args.tags !== undefined
		) {
			return failed(
				"create with tasks[] takes description, activeForm, blockedBy, owner and tags on each item, not at the top level",
			);
		}
		if (list.items.length + tasks.length > TASKS_MAX) return failed(`a list holds at most ${TASKS_MAX} tasks`);
		const siblings = new Set(tasks.map((_, index) => list.nextId + index));
		const prepared: NewTask[] = [];
		for (const [index, task] of tasks.entries()) {
			const subject = task.subject.trim();
			if (subject === "") return failed(`tasks[${index}]: subject required for create`);
			const problem = blockedByProblem(list, task.blockedBy ?? [], siblings, "blockedBy: ");
			if (problem !== undefined) return failed(problem);
			const tags = cleanTags(task.tags);
			if (!tags.ok) return failed(`tasks[${index}]: ${tags.message}`);
			prepared.push({ ...task, tags: tags.tags });
		}
		rawCreated = [];
		for (const task of prepared) {
			const id = list.nextId + rawCreated.length;
			rawCreated.push(newItem(id, task, now));
		}
	} else {
		const subject = (args.subject ?? "").trim();
		if (subject === "") return failed("subject required for create");
		const problem = blockedByProblem(list, args.blockedBy ?? [], new Set(), "blockedBy: ");
		if (problem !== undefined) return failed(problem);
		const tags = cleanTags(args.tags);
		if (!tags.ok) return failed(tags.message);
		rawCreated = [
			newItem(
				list.nextId,
				{
					subject,
					...(args.description === undefined ? {} : { description: args.description }),
					...(args.activeForm === undefined ? {} : { activeForm: args.activeForm }),
					...(args.owner === undefined ? {} : { owner: args.owner }),
					...(args.blockedBy === undefined ? {} : { blockedBy: args.blockedBy }),
					tags: tags.tags,
				},
				now,
			),
		];
	}
	if (list.items.length + rawCreated.length > TASKS_MAX) return failed(`a list holds at most ${TASKS_MAX} tasks`);
	const sorted = ordered(list.items);
	const insertion = insertionOf(sorted, args);
	if (!insertion.ok) return insertion;
	const items = withOrders([...sorted.slice(0, insertion.index), ...rawCreated, ...sorted.slice(insertion.index)]);
	const createdIds = new Set(rawCreated.map((task) => task.id));
	return {
		ok: true,
		data: { items, nextId: list.nextId + rawCreated.length },
		created: items.filter((item) => createdIds.has(item.id)),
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
function patched(
	task: TodoItem,
	args: UpdateArgs,
	items: readonly TodoItem[],
	now: EpochMs,
): TodoResult<{ task: TodoItem }> {
	const mutable =
		args.subject !== undefined ||
		args.description !== undefined ||
		args.activeForm !== undefined ||
		args.owner !== undefined ||
		args.status !== undefined ||
		args.important !== undefined ||
		args.tags !== undefined ||
		args.cancelReason !== undefined ||
		args.addBlockedBy !== undefined ||
		args.removeBlockedBy !== undefined;
	if (!mutable) {
		return failed(
			"update requires at least one mutable field: subject, description, activeForm, owner, status, important, tags, cancelReason, addBlockedBy, or removeBlockedBy",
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
	if (args.tags !== undefined) {
		const tags = cleanTags(args.tags);
		if (!tags.ok) return failed(tags.message);
		next = { ...next, tags: tags.tags };
	}
	if (args.status !== undefined) {
		const from = task.status;
		const to = args.status;
		if (!STATUS_NEXT[from].includes(to)) return failed(`illegal transition ${from} → ${to}`);
		if (to !== from) {
			if (to === "completed") {
				next = { ...next, completedAt: now, cancelledAt: null, cancelReason: "" };
			} else if (to === "cancelled") {
				next = { ...next, cancelledAt: now, completedAt: null, cancelReason: "" };
			} else if (to === "pending" || to === "in_progress") {
				if (from === "completed") next = { ...next, completedAt: null };
				if (from === "cancelled") next = { ...next, cancelledAt: null, cancelReason: "" };
			}
		}
		next = { ...next, status: to };
	}
	if (args.cancelReason !== undefined) {
		if (next.status !== "cancelled") return failed("cancelReason requires status cancelled");
		next = { ...next, cancelReason: args.cancelReason.trim().slice(0, 400) };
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
	now: EpochMs = Date.now() as EpochMs,
): TodoResult<{ data: TodoListData; task: TodoItem; changed: boolean }> {
	const found = findTask(list.items, args.id);
	if (!found.ok) return found;
	const made = patched(found.task, args, list.items, now);
	if (!made.ok) return made;
	if (JSON.stringify(made.task) === JSON.stringify(found.task)) {
		return { ok: true, data: list, task: found.task, changed: false };
	}
	const task: TodoItem = { ...made.task, updatedAt: now };
	const items = list.items.map((item, index) => (index === found.index ? task : item));
	return { ok: true, data: { ...list, items }, task, changed: true };
}

/** Tombstones task `id`; a tombstone stays so historic blockedBy references resolve. */
export function deleteTask(
	list: TodoListData,
	id: number,
	now: EpochMs = Date.now() as EpochMs,
): TodoResult<{ data: TodoListData; task: TodoItem }> {
	const found = findTask(list.items, id);
	if (!found.ok) return found;
	if (found.task.status === "deleted") return failed(`#${id} is already deleted`);
	const task: TodoItem = { ...found.task, status: "deleted", updatedAt: now };
	const items = list.items.map((item, index) => (index === found.index ? task : item));
	return { ok: true, data: { ...list, items }, task };
}

/** Reorders every non-deleted task to exactly `ids` order, atomically; tombstones follow in their old order. */
export function reorderTasks(
	list: TodoListData,
	ids: readonly number[],
	now: EpochMs = Date.now() as EpochMs,
): TodoResult<{ data: TodoListData; tasks: TodoItem[]; changed: boolean }> {
	const seen = new Set<number>();
	for (const id of ids) {
		if (seen.has(id)) return failed(`reorder: duplicate id #${id}`);
		seen.add(id);
	}
	const sorted = ordered(list.items);
	const active = sorted.filter((item) => item.status !== "deleted");
	const byId = new Map(active.map((item) => [item.id, item]));
	for (const id of ids) {
		if (byId.has(id)) continue;
		const found = list.items.find((item) => item.id === id);
		return failed(found?.status === "deleted" ? `reorder: #${id} is deleted` : `reorder: #${id} not found`);
	}
	const missing = active.find((item) => !seen.has(item.id));
	if (missing !== undefined) {
		return failed(`reorder must list every non-deleted task: missing #${missing.id}`);
	}
	const nextActive = ids.map((id) => byId.get(id)!);
	const tombstones = sorted.filter((item) => item.status === "deleted");
	const beforeIds = sorted.map((item) => item.id);
	const raw = [...nextActive, ...tombstones];
	const afterIds = raw.map((item) => item.id);
	if (beforeIds.length === afterIds.length && beforeIds.every((id, index) => id === afterIds[index])) {
		return { ok: true, data: list, tasks: active, changed: false };
	}
	const items = raw.map((item, index) =>
		item.status === "deleted"
			? item.order === index
				? item
				: { ...item, order: index }
			: { ...item, order: index, updatedAt: now },
	);
	const tasks = items.filter((item) => item.status !== "deleted");
	return { ok: true, data: { ...list, items }, tasks, changed: true };
}

/** Moves a block of tasks before or after `targetId`; the tasks keep the order `ids` gives them. */
function moveBlock(
	list: TodoListData,
	ids: readonly number[],
	targetId: number,
	after: boolean,
	label: "insertAfterId" | "insertBeforeId",
	now: EpochMs,
): TodoResult<{ data: TodoListData; changed: boolean }> {
	const sorted = ordered(list.items);
	const active = sorted.filter((item) => item.status !== "deleted");
	const byId = new Map(active.map((item) => [item.id, item]));
	const target = byId.get(targetId);
	if (target === undefined) {
		const found = list.items.find((item) => item.id === targetId);
		return failed(
			found?.status === "deleted" ? `${label}: #${targetId} is deleted` : `${label}: #${targetId} not found`,
		);
	}
	const moving = new Set(ids);
	if (moving.has(targetId)) return failed(`cannot move a task relative to itself (#${targetId})`);
	const block = ids.map((id) => byId.get(id)!);
	const remaining = active.filter((item) => !moving.has(item.id));
	const targetIndex = remaining.findIndex((item) => item.id === targetId);
	const insertAt = after ? targetIndex + 1 : targetIndex;
	const nextActive = [...remaining.slice(0, insertAt), ...block, ...remaining.slice(insertAt)];
	const beforeIds = active.map((item) => item.id);
	if (nextActive.length === beforeIds.length && nextActive.every((item, index) => item.id === beforeIds[index])) {
		return { ok: true, data: list, changed: false };
	}
	const tombstones = sorted.filter((item) => item.status === "deleted");
	const raw = [...nextActive, ...tombstones];
	const items = raw.map((item, index) => {
		if (item.order === index) return item;
		return item.status !== "deleted" && moving.has(item.id)
			? { ...item, order: index, updatedAt: now }
			: { ...item, order: index };
	});
	return { ok: true, data: { ...list, items }, changed: true };
}

/** Applies a status, reason, importance, delete or move to a batch of tasks atomically. */
export function bulkTasks(
	list: TodoListData,
	args: BulkArgs,
	now: EpochMs = Date.now() as EpochMs,
): TodoResult<{ data: TodoListData; tasks: TodoItem[]; changed: boolean }> {
	const ids = args.ids;
	if (ids.length === 0) return failed("bulk requires at least one task id");
	if (ids.length > BATCH_MAX) return failed(`bulk accepts at most ${BATCH_MAX} tasks`);
	if (new Set(ids).size !== ids.length) return failed("bulk ids must be unique");
	const deletes = args.delete === true;
	const hasStatus = args.status !== undefined;
	const hasReason = args.cancelReason !== undefined;
	const hasImportant = args.important !== undefined;
	const hasAfter = args.insertAfterId !== undefined;
	const hasBefore = args.insertBeforeId !== undefined;
	if (hasAfter && hasBefore) return failed("bulk takes insertAfterId or insertBeforeId, not both");
	if (deletes) {
		if (hasStatus || hasReason || hasImportant || hasAfter || hasBefore) {
			return failed("bulk delete can't be combined with status, cancelReason, important or a move");
		}
	} else if (!hasStatus && !hasReason && !hasImportant && !hasAfter && !hasBefore) {
		return failed("bulk requires status, cancelReason, important, insertAfterId, insertBeforeId or delete");
	}
	for (const id of ids) {
		const task = list.items.find((item) => item.id === id);
		if (task === undefined) return failed(`#${id} not found`);
		if (task.status === "deleted") return failed(`#${id} is deleted`);
	}
	let working = list;
	let changed = false;
	if (deletes) {
		for (const id of ids) {
			const result = deleteTask(working, id, now);
			if (!result.ok) return result;
			working = result.data;
			changed = true;
		}
	} else {
		if (hasStatus || hasReason || hasImportant) {
			for (const id of ids) {
				const result = updateTask(
					working,
					{
						id,
						...(hasStatus ? { status: args.status } : {}),
						...(hasReason ? { cancelReason: args.cancelReason } : {}),
						...(hasImportant ? { important: args.important } : {}),
					},
					now,
				);
				if (!result.ok) return failed(result.message);
				working = result.data;
				if (result.changed) changed = true;
			}
		}
		if (hasAfter || hasBefore) {
			const result = moveBlock(
				working,
				ids,
				hasAfter ? (args.insertAfterId as number) : (args.insertBeforeId as number),
				hasAfter,
				hasAfter ? "insertAfterId" : "insertBeforeId",
				now,
			);
			if (!result.ok) return result;
			working = result.data;
			if (result.changed) changed = true;
		}
	}
	const tasks = ids.map((id) => working.items.find((item) => item.id === id)!);
	return { ok: true, data: working, tasks, changed };
}

/** The tasks `args` asks for, in list order: hidden tombstones unless `includeDeleted`, one status when given. */
export function listTasks(list: TodoListData, args: ListArgs): TodoItem[] {
	return ordered(list.items)
		.filter((item) => (args.status === undefined ? true : item.status === args.status))
		.filter((item) => (args.status === "deleted" || args.includeDeleted === true ? true : item.status !== "deleted"));
}

/** One task by id, its blockedBy, and the ids of the tasks (not tombstones) it blocks. */
export function getTask(list: TodoListData, id: number): TodoResult<TodoGot> {
	const found = findTask(list.items, id);
	if (!found.ok) return found;
	const blocks = ordered(list.items)
		.filter((item) => item.status !== "deleted" && item.blockedBy.includes(id))
		.map((item) => item.id);
	return { ok: true, task: found.task, blocks };
}

/** The first ready task (pending or in_progress, all blockers completed/cancelled/deleted), important first then list order. */
export function nextTask(list: TodoListData): TodoNext {
	const byId = new Map(list.items.map((item) => [item.id, item]));
	const ready = ordered(list.items).filter((item) => {
		if (item.status !== "pending" && item.status !== "in_progress") return false;
		return item.blockedBy.every((id) => {
			const blocker = byId.get(id);
			return (
				blocker === undefined ||
				blocker.status === "completed" ||
				blocker.status === "cancelled" ||
				blocker.status === "deleted"
			);
		});
	});
	ready.sort((a, b) => Number(b.important) - Number(a.important) || a.order - b.order || a.id - b.id);
	return { task: ready[0] ?? null };
}

/** Removes closed tasks (completed by default), strips them from remaining blockedBy arrays and keeps ids rising. */
export function cleanupTasks(
	list: TodoListData,
	args: CleanupArgs,
	now: EpochMs = Date.now() as EpochMs,
): TodoResult<{ data: TodoListData; cleared: number }> {
	const statuses = new Set(args.statuses ?? ["completed"]);
	if (statuses.size === 0)
		return failed("cleanup requires at least one closed status: completed, cancelled or deleted");
	const removed = new Set(list.items.filter((item) => statuses.has(item.status)).map((item) => item.id));
	if (removed.size === 0) return { ok: true, data: list, cleared: 0 };
	const remaining = ordered(list.items)
		.filter((item) => !removed.has(item.id))
		.map((item) => {
			const blockedBy = item.blockedBy.filter((id) => !removed.has(id));
			return blockedBy.length === item.blockedBy.length ? item : { ...item, blockedBy, updatedAt: now };
		});
	return {
		ok: true,
		data: { items: withOrders(remaining), nextId: list.nextId },
		cleared: removed.size,
	};
}

/** Empties the list (ids start again at 1) and answers how many tasks it held, tombstones left out. */
export function clearTasks(list: TodoListData): { data: TodoListData; cleared: number } {
	return { data: { items: [], nextId: 1 }, cleared: list.items.filter((item) => item.status !== "deleted").length };
}

/** A task's story-point weight from its tags: the highest tag weight, or 1 without tags. */
export function storyWeight(tags: readonly TodoTag[]): number {
	let weight = 1;
	for (const tag of tags) {
		if (tag.weight > weight) weight = tag.weight;
	}
	return weight;
}

/** Completion of active work (pending, in_progress, completed): weighted by tags when `weighted`, else normal. */
export function todoProgress(
	tasks: readonly TodoItem[],
	weighted: boolean,
): { done: number; total: number; percent: number } {
	let done = 0;
	let total = 0;
	for (const task of tasks) {
		if (task.status === "cancelled" || task.status === "deleted") continue;
		const weight = weighted ? storyWeight(task.tags) : 1;
		total += weight;
		if (task.status === "completed") done += weight;
	}
	return { done, total, percent: total === 0 ? 0 : Math.round((done / total) * 100) };
}
