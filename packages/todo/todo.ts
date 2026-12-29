// The todo list's pure rules, over one list's stored data: tasks form an ordered tree (parentId + sibling order),
// created, updated, moved, reordered, bulk-changed, deleted and cleaned up. Every function validates before it changes
// anything and answers either new data or the message of the refusal.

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
import {
	BATCH_MAX,
	TAG_NAME_MAX,
	TAG_WEIGHT_MAX,
	TAG_WEIGHT_MIN,
	TAGS_MAX,
	TASKS_MAX,
	TREE_DEPTH_MAX,
} from "./contract.ts";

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

function parentOf(item: TodoItem): number | null {
	return item.parentId ?? null;
}

function byOrderId(a: TodoItem, b: TodoItem): number {
	return a.order - b.order || a.id - b.id;
}

function byDeletedThenOrder(a: TodoItem, b: TodoItem): number {
	return Number(a.status === "deleted") - Number(b.status === "deleted") || byOrderId(a, b);
}

/** All items in canonical tree order: depth-first pre-order from the roots, siblings by order then id. */
export function treeOrdered(items: readonly TodoItem[]): TodoItem[] {
	const ids = new Set(items.map((item) => item.id));
	const groups = new Map<number | null, TodoItem[]>();
	for (const item of items) {
		const raw = parentOf(item);
		const key = raw !== null && raw !== item.id && ids.has(raw) ? raw : null;
		const group = groups.get(key);
		if (group === undefined) groups.set(key, [item]);
		else group.push(item);
	}
	for (const group of groups.values()) group.sort(byDeletedThenOrder);
	const ordered: TodoItem[] = [];
	const seen = new Set<number>();
	const visit = (parent: number | null) => {
		for (const item of groups.get(parent) ?? []) {
			if (seen.has(item.id)) continue;
			seen.add(item.id);
			ordered.push(item);
			visit(item.id);
		}
	};
	visit(null);
	// Defensive: malformed cyclic data still lists every item rather than dropping some.
	for (const item of [...items].sort(byOrderId)) {
		if (seen.has(item.id)) continue;
		seen.add(item.id);
		ordered.push(item);
	}
	return ordered;
}

/** The old flat display order name, now canonical tree pre-order. */
function ordered(items: readonly TodoItem[]): TodoItem[] {
	return treeOrdered(items);
}

/** Rewrites one sibling group's dense order: active children first (in activeIds order when given), tombstones last. */
function orderSiblingGroup(
	items: readonly TodoItem[],
	parentId: number | null,
	activeIds?: readonly number[],
): TodoItem[] {
	const group = items.filter((item) => parentOf(item) === parentId);
	if (group.length === 0) return [...items];
	const active = group.filter((item) => item.status !== "deleted").sort(byOrderId);
	const deleted = group.filter((item) => item.status === "deleted").sort(byOrderId);
	let nextActive: TodoItem[];
	if (activeIds === undefined) {
		nextActive = active;
	} else {
		const byId = new Map(active.map((item) => [item.id, item]));
		const seen = new Set<number>();
		nextActive = [];
		for (const id of activeIds) {
			const item = byId.get(id);
			if (item === undefined || seen.has(id)) continue;
			seen.add(id);
			nextActive.push(item);
		}
		for (const item of active) if (!seen.has(item.id)) nextActive.push(item);
	}
	const final = [...nextActive, ...deleted];
	const orderById = new Map(final.map((item, index) => [item.id, index]));
	return items.map((item) => {
		if (parentOf(item) !== parentId) return item;
		const next = orderById.get(item.id);
		if (next === undefined || next === item.order) return item;
		return { ...item, order: next };
	});
}

/** Makes every sibling group dense (active first, tombstones last) without changing the active order. */
function reindexAllGroups(items: readonly TodoItem[]): TodoItem[] {
	let next = [...items];
	const parents = new Set(items.map(parentOf));
	for (const parent of parents) next = orderSiblingGroup(next, parent);
	return next;
}

/** Direct children by parent id (tombstones included), for subtree walks. */
function childrenMap(items: readonly TodoItem[]): Map<number, TodoItem[]> {
	const map = new Map<number, TodoItem[]>();
	for (const item of items) {
		if (item.parentId === null) continue;
		const group = map.get(item.parentId);
		if (group === undefined) map.set(item.parentId, [item]);
		else group.push(item);
	}
	return map;
}

/** Every descendant of `id`, tombstones included, in breadth-first order. */
function descendantsOf(items: readonly TodoItem[], id: number): TodoItem[] {
	const children = childrenMap(items);
	const out: TodoItem[] = [];
	const seen = new Set<number>([id]);
	const queue = [...(children.get(id) ?? [])];
	while (queue.length > 0) {
		const item = queue.shift()!;
		if (seen.has(item.id)) continue;
		seen.add(item.id);
		out.push(item);
		queue.push(...(children.get(item.id) ?? []));
	}
	return out;
}

/** Whether `id` is a descendant of `ancestorId`. */
function isDescendantOf(items: readonly TodoItem[], ancestorId: number, id: number): boolean {
	const byId = new Map(items.map((item) => [item.id, item]));
	const seen = new Set<number>();
	let current = byId.get(id);
	while (current !== undefined && current.parentId !== null && !seen.has(current.id)) {
		if (current.parentId === ancestorId) return true;
		seen.add(current.id);
		current = byId.get(current.parentId);
	}
	return false;
}

/** The depth of `id`: root 0, a child of a root 1, and so on. */
function depthOf(items: readonly TodoItem[], id: number): number {
	const byId = new Map(items.map((item) => [item.id, item]));
	const seen = new Set<number>();
	let depth = 0;
	let current = byId.get(id);
	while (current !== undefined && current.parentId !== null && !seen.has(current.id)) {
		seen.add(current.id);
		const parent = byId.get(current.parentId);
		if (parent === undefined) break;
		depth += 1;
		current = parent;
	}
	return depth;
}

/** The longest path below `id` in edges (0 for a leaf). */
function subtreeHeight(items: readonly TodoItem[], id: number): number {
	const children = childrenMap(items);
	const seen = new Set<number>();
	const walk = (at: number): number => {
		if (seen.has(at)) return 0;
		seen.add(at);
		let height = 0;
		for (const child of children.get(at) ?? []) height = Math.max(height, 1 + walk(child.id));
		seen.delete(at);
		return height;
	};
	return walk(id);
}

/** Why `parentId` cannot be the parent of a task (`selfId` when moving an existing task), or undefined. */
function parentProblem(items: readonly TodoItem[], parentId: number | null, selfId?: number): string | undefined {
	if (parentId === null) return undefined;
	const parent = items.find((item) => item.id === parentId);
	if (parent === undefined) return `parentId: #${parentId} not found`;
	if (parent.status === "deleted") return `parentId: #${parentId} is deleted`;
	if (selfId !== undefined) {
		if (parentId === selfId) return "a task cannot be its own parent";
		if (isDescendantOf(items, selfId, parentId)) return `parentId: #${parentId} is a descendant of #${selfId}`;
	}
	return undefined;
}

/** Why placing a task of subtree height `height` under `parentId` would pass the tree depth limit, or undefined. */
function depthProblem(items: readonly TodoItem[], parentId: number | null, height = 0): string | undefined {
	const depth = parentId === null ? 0 : depthOf(items, parentId) + 1;
	if (depth + height > TREE_DEPTH_MAX) return `parentId: tree depth exceeds ${TREE_DEPTH_MAX}`;
	return undefined;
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
function newItem(id: number, raw: NewTask, now: EpochMs, parentId: number | null): TodoItem {
	return {
		id,
		parentId,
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

type PreparedTask = { readonly task: NewTask; readonly parentId: number | null };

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
	const prepared: PreparedTask[] = [];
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
		for (const [index, task] of tasks.entries()) {
			const subject = task.subject.trim();
			if (subject === "") return failed(`tasks[${index}]: subject required for create`);
			const problem = blockedByProblem(list, task.blockedBy ?? [], siblings, "blockedBy: ");
			if (problem !== undefined) return failed(problem);
			const tags = cleanTags(task.tags);
			if (!tags.ok) return failed(`tasks[${index}]: ${tags.message}`);
			const parentId = task.parentId !== undefined ? task.parentId : (args.parentId ?? null);
			if (parentId !== null) {
				if (siblings.has(parentId)) {
					return failed(
						`tasks[${index}]: parentId: #${parentId} is another item in this batch; create the parent first, then the child with parentId`,
					);
				}
				const parentErr = parentProblem(list.items, parentId);
				if (parentErr !== undefined) return failed(`tasks[${index}]: ${parentErr}`);
				const depthErr = depthProblem(list.items, parentId, 0);
				if (depthErr !== undefined) return failed(`tasks[${index}]: ${depthErr}`);
			}
			prepared.push({ task: { ...task, tags: tags.tags }, parentId });
		}
	} else {
		const subject = (args.subject ?? "").trim();
		if (subject === "") return failed("subject required for create");
		const problem = blockedByProblem(list, args.blockedBy ?? [], new Set(), "blockedBy: ");
		if (problem !== undefined) return failed(problem);
		const tags = cleanTags(args.tags);
		if (!tags.ok) return failed(tags.message);
		const parentId = args.parentId ?? null;
		if (parentId !== null) {
			const parentErr = parentProblem(list.items, parentId);
			if (parentErr !== undefined) return failed(parentErr);
			const depthErr = depthProblem(list.items, parentId, 0);
			if (depthErr !== undefined) return failed(depthErr);
		}
		prepared.push({
			task: {
				subject,
				...(args.description === undefined ? {} : { description: args.description }),
				...(args.activeForm === undefined ? {} : { activeForm: args.activeForm }),
				...(args.owner === undefined ? {} : { owner: args.owner }),
				...(args.blockedBy === undefined ? {} : { blockedBy: args.blockedBy }),
				tags: tags.tags,
			},
			parentId,
		});
	}
	if (args.insertAfterId !== undefined && args.insertBeforeId !== undefined) {
		return failed("create takes insertAfterId or insertBeforeId, not both");
	}
	const rawCreated = prepared.map(({ task, parentId }, index) => newItem(list.nextId + index, task, now, parentId));
	let working = [...list.items, ...rawCreated];
	if (args.insertAfterId !== undefined || args.insertBeforeId !== undefined) {
		const after = args.insertAfterId !== undefined;
		const label = after ? "insertAfterId" : "insertBeforeId";
		const anchorId = after ? (args.insertAfterId as number) : (args.insertBeforeId as number);
		const anchor = list.items.find((item) => item.id === anchorId);
		if (anchor === undefined) return failed(`${label}: #${anchorId} not found`);
		if (anchor.status === "deleted") return failed(`${label}: #${anchorId} is deleted`);
		const parentId = parentOf(anchor);
		const mismatch = rawCreated.find((item) => parentOf(item) !== parentId);
		if (mismatch !== undefined) {
			return failed(
				`${label}: #${anchorId} is under another parent than the new ${rawCreated.length === 1 ? "task" : "tasks"}`,
			);
		}
		const targetActive = list.items
			.filter((item) => item.status !== "deleted" && parentOf(item) === parentId)
			.sort(byOrderId);
		const anchorAt = targetActive.findIndex((item) => item.id === anchorId);
		const insertAt = after ? anchorAt + 1 : anchorAt;
		const desired = targetActive.map((item) => item.id);
		desired.splice(insertAt, 0, ...rawCreated.map((item) => item.id));
		working = orderSiblingGroup(working, parentId, desired);
	} else {
		const parents = [...new Set(rawCreated.map(parentOf))];
		for (const parentId of parents) {
			const existing = list.items
				.filter((item) => item.status !== "deleted" && parentOf(item) === parentId)
				.sort(byOrderId)
				.map((item) => item.id);
			const added = rawCreated.filter((item) => parentOf(item) === parentId).map((item) => item.id);
			working = orderSiblingGroup(working, parentId, [...existing, ...added]);
		}
	}
	const items = treeOrdered(working);
	const byId = new Map(items.map((item) => [item.id, item]));
	return {
		ok: true,
		data: { items, nextId: list.nextId + rawCreated.length },
		created: rawCreated.map((item) => byId.get(item.id)!),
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
		args.parentId !== undefined ||
		args.insertAfterId !== undefined ||
		args.insertBeforeId !== undefined ||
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
			"update requires at least one mutable field: parentId, insertAfterId, insertBeforeId, subject, description, activeForm, owner, status, important, tags, cancelReason, addBlockedBy, or removeBlockedBy",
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

/** Marks a task and all its non-deleted descendants as deleted tombstone descendants. */
function cascadeDelete(items: readonly TodoItem[], id: number, now: EpochMs): TodoItem[] {
	const gone = new Set(descendantsOf(items, id).map((item) => item.id));
	return items.map((item) =>
		item.id !== id && gone.has(item.id) && item.status !== "deleted"
			? { ...item, status: "deleted", updatedAt: now, completedAt: null, cancelledAt: null, cancelReason: "" }
			: item,
	);
}

/** Changes the fields and status `args` names on task `id`, as the status machine allows; answers whether it changed. */
export function updateTask(
	list: TodoListData,
	args: UpdateArgs,
	now: EpochMs = Date.now() as EpochMs,
): TodoResult<{ data: TodoListData; task: TodoItem; changed: boolean }> {
	const found = findTask(list.items, args.id);
	if (!found.ok) return found;
	if (args.insertAfterId !== undefined && args.insertBeforeId !== undefined) {
		return failed("update takes insertAfterId or insertBeforeId, not both");
	}
	const made = patched(found.task, args, list.items, now);
	if (!made.ok) return made;
	const original = found.task;
	const targetParent = args.parentId !== undefined ? args.parentId : parentOf(original);
	const hasAnchor = args.insertAfterId !== undefined || args.insertBeforeId !== undefined;
	const moving = targetParent !== parentOf(original) || hasAnchor;
	if (moving) {
		if (original.status === "deleted") return failed(`#${original.id} is deleted`);
		const parentErr = parentProblem(list.items, targetParent, original.id);
		if (parentErr !== undefined) return failed(parentErr);
		const depthErr = depthProblem(list.items, targetParent, subtreeHeight(list.items, original.id));
		if (depthErr !== undefined) return failed(depthErr);
		if (hasAnchor) {
			const label = args.insertAfterId !== undefined ? "insertAfterId" : "insertBeforeId";
			const anchorId = args.insertAfterId !== undefined ? args.insertAfterId : (args.insertBeforeId as number);
			if (anchorId === original.id) return failed(`cannot move a task relative to itself (#${anchorId})`);
			const anchor = list.items.find((item) => item.id === anchorId);
			if (anchor === undefined) return failed(`${label}: #${anchorId} not found`);
			if (anchor.status === "deleted") return failed(`${label}: #${anchorId} is deleted`);
			if (parentOf(anchor) !== targetParent)
				return failed(`${label}: #${anchorId} is not under the destination parent`);
			if (isDescendantOf(list.items, original.id, anchorId)) {
				return failed(`cannot move a task relative to its own descendant (#${anchorId})`);
			}
		}
	}
	let working = list.items.map((item, index) =>
		index === found.index ? { ...made.task, parentId: targetParent } : item,
	);
	if (moving) {
		const beforeParent = parentOf(original);
		const targetActive = working
			.filter((item) => item.id !== original.id && item.status !== "deleted" && parentOf(item) === targetParent)
			.sort(byOrderId);
		let insertAt = targetActive.length;
		if (hasAnchor) {
			const anchorId = args.insertAfterId !== undefined ? args.insertAfterId : (args.insertBeforeId as number);
			const anchorAt = targetActive.findIndex((item) => item.id === anchorId);
			insertAt = args.insertAfterId !== undefined ? anchorAt + 1 : anchorAt;
		}
		const desired = targetActive.map((item) => item.id);
		desired.splice(insertAt, 0, original.id);
		working = orderSiblingGroup(working, targetParent, desired);
		if (beforeParent !== targetParent) working = orderSiblingGroup(working, beforeParent);
	}
	const beforeCascade = working.find((item) => item.id === original.id)!;
	const deleting = original.status !== "deleted" && beforeCascade.status === "deleted";
	const structural = moving || deleting;
	if (deleting) working = cascadeDelete(working, original.id, now);
	if (structural) {
		working = reindexAllGroups(working);
		working = treeOrdered(working);
	}
	const beforeJson = JSON.stringify(list.items);
	if (JSON.stringify(working) === beforeJson) {
		return { ok: true, data: list, task: original, changed: false };
	}
	const finalTask = { ...working.find((item) => item.id === original.id)!, updatedAt: now };
	const items = working.map((item) => (item.id === original.id ? finalTask : item));
	return { ok: true, data: { ...list, items }, task: finalTask, changed: true };
}

/** Tombstones task `id` and its whole non-deleted subtree; tombstones stay so historic blockedBy references resolve. */
export function deleteTask(
	list: TodoListData,
	id: number,
	now: EpochMs = Date.now() as EpochMs,
): TodoResult<{ data: TodoListData; task: TodoItem }> {
	const found = findTask(list.items, id);
	if (!found.ok) return found;
	if (found.task.status === "deleted") return failed(`#${id} is already deleted`);
	const working = cascadeDelete(list.items, id, now).map((item) =>
		item.id === id ? { ...item, status: "deleted" as const, updatedAt: now } : item,
	);
	const items = treeOrdered(reindexAllGroups(working));
	const task = items.find((item) => item.id === id)!;
	return { ok: true, data: { ...list, items }, task };
}

/** Whether `ids` is a valid tree pre-order of the active tasks: every parent before its children and subtrees together. */
function isTreePreorder(active: readonly TodoItem[], ids: readonly number[]): boolean {
	const activeIds = new Set(active.map((item) => item.id));
	const index = new Map(ids.map((id, at) => [id, at]));
	const groups = new Map<number | null, number[]>();
	for (const item of active) {
		const parent = item.parentId !== null && activeIds.has(item.parentId) ? item.parentId : null;
		const key = parent ?? null;
		const list = groups.get(key);
		if (list === undefined) groups.set(key, [item.id]);
		else list.push(item.id);
	}
	for (const siblings of groups.values()) siblings.sort((a, b) => (index.get(a) ?? 0) - (index.get(b) ?? 0));
	const expected: number[] = [];
	const seen = new Set<number>();
	const visit = (parent: number | null) => {
		for (const id of groups.get(parent) ?? []) {
			if (seen.has(id)) continue;
			seen.add(id);
			expected.push(id);
			visit(id);
		}
	};
	visit(null);
	if (expected.length !== ids.length) return false;
	return expected.every((id, at) => id === ids[at]);
}

/** Reorders every non-deleted task to `ids` tree pre-order atomically; tombstones follow in their sibling groups. */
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
	const beforeIds = active.map((item) => item.id);
	if (beforeIds.length === ids.length && beforeIds.every((id, at) => id === ids[at])) {
		return { ok: true, data: list, tasks: active, changed: false };
	}
	if (!isTreePreorder(active, ids)) {
		return failed("reorder must be a valid tree pre-order: each parent before its children, each subtree together");
	}
	const position = new Map(ids.map((id, at) => [id, at]));
	const parents = new Set(list.items.map(parentOf));
	let working = [...list.items];
	for (const parent of parents) {
		const group = working.filter((item) => parentOf(item) === parent);
		if (group.length === 0) continue;
		const groupActive = group
			.filter((item) => item.status !== "deleted")
			.sort((a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0));
		const groupDeleted = group.filter((item) => item.status === "deleted").sort(byOrderId);
		const orderById = new Map([...groupActive, ...groupDeleted].map((item, at) => [item.id, at]));
		working = working.map((item) => {
			if (parentOf(item) !== parent) return item;
			const order = orderById.get(item.id);
			if (order === undefined || order === item.order) return item;
			return { ...item, order };
		});
	}
	working = working.map((item) => (item.status === "deleted" ? item : { ...item, updatedAt: now }));
	const items = treeOrdered(working);
	const tasks = ids.map((id) => items.find((item) => item.id === id)!);
	return { ok: true, data: { ...list, items }, tasks, changed: true };
}

/** Moves a set of tasks (with their subtrees) under `targetParentId` and inserts the block at an anchor or the end. */
function moveSelected(
	items: readonly TodoItem[],
	ids: readonly number[],
	targetParentId: number | null,
	anchorId: number | undefined,
	after: boolean,
	now: EpochMs,
): TodoResult<{ items: TodoItem[]; changed: boolean }> {
	const selected = new Set(ids);
	for (const id of ids) {
		const task = items.find((item) => item.id === id);
		if (task === undefined) return failed(`#${id} not found`);
		if (task.status === "deleted") return failed(`#${id} is deleted`);
	}
	if (targetParentId !== null) {
		const parent = items.find((item) => item.id === targetParentId);
		if (parent === undefined) return failed(`parentId: #${targetParentId} not found`);
		if (parent.status === "deleted") return failed(`parentId: #${targetParentId} is deleted`);
		for (const id of ids) {
			if (id === targetParentId) return failed("a task cannot be its own parent");
			if (isDescendantOf(items, id, targetParentId)) {
				return failed(`parentId: #${targetParentId} is a descendant of #${id}`);
			}
			const depthErr = depthProblem(items, targetParentId, subtreeHeight(items, id));
			if (depthErr !== undefined) return failed(depthErr);
		}
	}
	for (const id of ids) {
		for (const other of ids) {
			if (id !== other && isDescendantOf(items, id, other)) {
				return failed("bulk move can't include both a task and its descendant");
			}
		}
	}
	let anchor: TodoItem | undefined;
	if (anchorId !== undefined) {
		const label = after ? "insertAfterId" : "insertBeforeId";
		anchor = items.find((item) => item.id === anchorId);
		if (anchor === undefined) return failed(`${label}: #${anchorId} not found`);
		if (anchor.status === "deleted") return failed(`${label}: #${anchorId} is deleted`);
		if (selected.has(anchorId)) return failed(`cannot move a task relative to itself (#${anchorId})`);
		if (parentOf(anchor) !== targetParentId)
			return failed(`${label}: #${anchorId} is not under the destination parent`);
	}
	const original = items;
	const workingParent = new Map(ids.map((id) => [id, items.find((item) => item.id === id)!]));
	let working = items.map((item) => (selected.has(item.id) ? { ...item, parentId: targetParentId } : item));
	const targetActive = working
		.filter((item) => item.status !== "deleted" && parentOf(item) === targetParentId && !selected.has(item.id))
		.sort(byOrderId);
	let insertAt = targetActive.length;
	if (anchor !== undefined) {
		const at = targetActive.findIndex((item) => item.id === anchor.id);
		insertAt = after ? at + 1 : at;
	}
	const desired = targetActive.map((item) => item.id);
	desired.splice(insertAt, 0, ...ids);
	working = orderSiblingGroup(working, targetParentId, desired);
	const oldParents = new Set([...workingParent.values()].map(parentOf).filter((parent) => parent !== targetParentId));
	for (const parent of oldParents) working = orderSiblingGroup(working, parent);
	working = treeOrdered(reindexAllGroups(working));
	if (JSON.stringify(working) === JSON.stringify(original)) return { ok: true, items: [...original], changed: false };
	const changed = ids.some((id) => {
		const before = workingParent.get(id)!;
		const next = working.find((item) => item.id === id)!;
		return parentOf(before) !== parentOf(next) || before.order !== next.order;
	});
	if (!changed) return { ok: true, items: [...original], changed: false };
	const stamped = working.map((item) => (selected.has(item.id) ? { ...item, updatedAt: now } : item));
	return { ok: true, items: stamped, changed: true };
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
	const hasParent = args.parentId !== undefined;
	if (hasAfter && hasBefore) return failed("bulk takes insertAfterId or insertBeforeId, not both");
	if (deletes) {
		if (hasStatus || hasReason || hasImportant || hasAfter || hasBefore || hasParent) {
			return failed("bulk delete can't be combined with status, cancelReason, important or a move");
		}
	} else if (!hasStatus && !hasReason && !hasImportant && !hasAfter && !hasBefore && !hasParent) {
		return failed("bulk requires status, cancelReason, important, insertAfterId, insertBeforeId, parentId or delete");
	}
	for (const id of ids) {
		const task = list.items.find((item) => item.id === id);
		if (task === undefined) return failed(`#${id} not found`);
		if (task.status === "deleted") return failed(`#${id} is deleted`);
	}
	const moving = hasAfter || hasBefore || hasParent;
	if (moving && hasStatus && args.status === "deleted") {
		return failed("bulk move can't be combined with status deleted");
	}
	let working = list;
	let changed = false;
	if (deletes) {
		for (const id of ids) {
			const current = working.items.find((item) => item.id === id);
			if (current === undefined || current.status === "deleted") continue;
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
		if (moving) {
			const selected = ids.map((id) => working.items.find((item) => item.id === id)!);
			let targetParent: number | null;
			if (hasParent) targetParent = args.parentId as number | null;
			else {
				targetParent = parentOf(selected[0]!);
				if (selected.some((task) => parentOf(task) !== targetParent)) {
					return failed("bulk move requires every task to share one parentId or a parentId to move them under");
				}
			}
			const moved = moveSelected(
				working.items,
				ids,
				targetParent,
				hasAfter ? args.insertAfterId : hasBefore ? args.insertBeforeId : undefined,
				hasAfter,
				now,
			);
			if (!moved.ok) return failed(moved.message);
			if (moved.changed) {
				working = { ...working, items: moved.items };
				changed = true;
			}
		}
	}
	const tasks = ids.map((id) => working.items.find((item) => item.id === id)!);
	return { ok: true, data: working, tasks, changed };
}

/** The tasks `args` asks for, in canonical tree pre-order: hidden tombstones unless includeDeleted, one status given. */
export function listTasks(list: TodoListData, args: ListArgs): TodoItem[] {
	return treeOrdered(list.items)
		.filter((item) => (args.status === undefined ? true : item.status === args.status))
		.filter((item) => (args.status === "deleted" || args.includeDeleted === true ? true : item.status !== "deleted"));
}

/** One task by id, its blockedBy, and the ids of the tasks (not tombstones) it blocks. */
export function getTask(list: TodoListData, id: number): TodoResult<TodoGot> {
	const found = findTask(list.items, id);
	if (!found.ok) return found;
	const blocks = treeOrdered(list.items)
		.filter((item) => item.status !== "deleted" && item.blockedBy.includes(id))
		.map((item) => item.id);
	return { ok: true, task: found.task, blocks };
}

/** The first ready task (pending or in_progress, all blockers completed/cancelled/deleted), important first then tree order. */
export function nextTask(list: TodoListData): TodoNext {
	const byId = new Map(list.items.map((item) => [item.id, item]));
	const orderedTasks = treeOrdered(list.items);
	const rank = new Map(orderedTasks.map((item, at) => [item.id, at]));
	const ready = orderedTasks.filter((item) => {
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
	ready.sort((a, b) => Number(b.important) - Number(a.important) || (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
	return { task: ready[0] ?? null };
}

/** Removes closed tasks (completed by default), reparenting surviving descendants and stripping blockedBy ids. */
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
	const byId = new Map(list.items.map((item) => [item.id, item]));
	const survivorParent = (item: TodoItem): number | null => {
		let parent = item.parentId;
		const seen = new Set<number>();
		while (parent !== null && !seen.has(parent)) {
			if (!removed.has(parent) && byId.has(parent)) return parent;
			seen.add(parent);
			parent = byId.get(parent)?.parentId ?? null;
		}
		return null;
	};
	const originalOrder = treeOrdered(list.items);
	const grouped = new Map<number | null, { active: TodoItem[]; deleted: TodoItem[] }>();
	for (const item of originalOrder) {
		if (removed.has(item.id)) continue;
		const parent = survivorParent(item);
		const bucket = grouped.get(parent) ?? { active: [], deleted: [] };
		if (item.status === "deleted") bucket.deleted.push(item);
		else bucket.active.push(item);
		grouped.set(parent, bucket);
	}
	const orderById = new Map<number, number>();
	for (const bucket of grouped.values()) {
		let at = 0;
		for (const item of [...bucket.active, ...bucket.deleted]) orderById.set(item.id, at++);
	}
	const items = list.items
		.filter((item) => !removed.has(item.id))
		.map((item) => {
			const parentId = survivorParent(item);
			const blockedBy = item.blockedBy.filter((id) => !removed.has(id));
			const order = orderById.get(item.id) ?? item.order;
			const parentChanged = (item.parentId ?? null) !== parentId;
			const blockedChanged = blockedBy.length !== item.blockedBy.length;
			if (!parentChanged && !blockedChanged && order === item.order) return item;
			return {
				...item,
				parentId,
				blockedBy,
				order,
				...(parentChanged || blockedChanged ? { updatedAt: now } : {}),
			};
		});
	const normalized = treeOrdered(items);
	return {
		ok: true,
		data: { items: normalized, nextId: list.nextId },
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

/** One visible task row in the panel: its depth in the tree and whether it has visible children. */
export interface TodoTreeRow {
	readonly task: TodoItem;
	readonly depth: number;
	readonly hasChildren: boolean;
}

/** The non-deleted tasks in canonical tree pre-order with their depth, for the panel. */
export function todoTree(tasks: readonly TodoItem[]): TodoTreeRow[] {
	const visible = tasks.filter((task) => task.status !== "deleted");
	const ids = new Set(visible.map((task) => task.id));
	const groups = new Map<number | null, TodoItem[]>();
	for (const task of visible) {
		const raw = task.parentId;
		const parent = raw !== null && ids.has(raw) ? raw : null;
		const group = groups.get(parent);
		if (group === undefined) groups.set(parent, [task]);
		else group.push(task);
	}
	for (const group of groups.values()) group.sort(byOrderId);
	const rows: TodoTreeRow[] = [];
	const seen = new Set<number>();
	const visit = (parent: number | null, depth: number) => {
		for (const task of groups.get(parent) ?? []) {
			if (seen.has(task.id)) continue;
			seen.add(task.id);
			const hasChildren = (groups.get(task.id) ?? []).length > 0;
			rows.push({ task, depth, hasChildren });
			visit(task.id, depth + 1);
		}
	};
	visit(null, 0);
	for (const task of visible) {
		if (seen.has(task.id)) continue;
		seen.add(task.id);
		rows.push({ task, depth: 0, hasChildren: false });
	}
	return rows;
}

/** Progress over all non-deleted descendants of `parentId` (the parent itself excluded). */
export function subtaskProgress(
	tasks: readonly TodoItem[],
	parentId: number,
	weighted: boolean,
): { done: number; total: number; percent: number } {
	const descendants = descendantsOf(tasks, parentId);
	let done = 0;
	let total = 0;
	for (const task of descendants) {
		if (task.status === "cancelled" || task.status === "deleted") continue;
		const weight = weighted ? storyWeight(task.tags) : 1;
		total += weight;
		if (task.status === "completed") done += weight;
	}
	return { done, total, percent: total === 0 ? 0 : Math.round((done / total) * 100) };
}
