// The todo list's pure rules: creating one task or a batch (appended or inserted between tasks), the status machine
// with cancellation and reopen, blockedBy validation and cycles, deleting as a tombstone, ordering, bulk changes,
// cleanup of closed tasks, listing with filters, reading one task and the next ready task, and clearing.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { TodoItem, TodoListData } from "../contract.ts";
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
	storyWeight,
	subtaskProgress,
	todoProgress,
	todoTree,
	updateTask,
} from "../todo.ts";

const T0 = 1_000 as EpochMs;
const T1 = 2_000 as EpochMs;
const T2 = 3_000 as EpochMs;

function made(list: TodoListData, args: Parameters<typeof createTasks>[1], now = T0): TodoListData {
	const result = createTasks(list, args, now);
	if (!result.ok) throw new Error(result.message);
	return result.data;
}

function refusal(result: { readonly ok: true } | { readonly ok: false; readonly message: string }): string {
	if (result.ok) throw new Error("expected a refusal");
	return result.message;
}

function item(id: number, subject: string, extra: Partial<TodoItem> = {}): TodoItem {
	return {
		id,
		parentId: null,
		subject,
		description: "",
		activeForm: "",
		status: "pending",
		blockedBy: [],
		owner: "",
		important: false,
		tags: [],
		order: id - 1,
		cancelReason: "",
		createdAt: T0,
		updatedAt: T0,
		completedAt: null,
		cancelledAt: null,
		...extra,
	};
}

it("creates one task as pending with the next id, and a batch of independent tasks together", () => {
	const one = createTasks(EMPTY_LIST, { subject: "  Write the parser  ", owner: "ann", activeForm: "writing" }, T0);
	assert.equal(one.ok, true);
	if (!one.ok) return;
	assert.deepEqual(one.created, [item(1, "Write the parser", { owner: "ann", activeForm: "writing" })]);
	assert.equal(one.data.nextId, 2);
	const batch = createTasks(
		one.data,
		{
			tasks: [
				{ subject: "Design" },
				{ subject: "Implement", blockedBy: [1] },
				{ subject: "Release", blockedBy: [1] },
			],
		},
		T0,
	);
	assert.equal(batch.ok, true);
	if (!batch.ok) return;
	assert.deepEqual(
		batch.created.map((task) => [task.id, task.subject, task.blockedBy]),
		[
			[2, "Design", []],
			[3, "Implement", [1]],
			[4, "Release", [1]],
		],
	);
	assert.equal(batch.data.nextId, 5);
});

it("inserts a batch between existing tasks, shifts the rest and keeps ids rising", () => {
	const list = made(EMPTY_LIST, {
		tasks: [1, 2, 3, 4, 5, 6].map((n) => ({ subject: `Step ${n}` })),
	});
	const after = createTasks(
		list,
		{
			tasks: [{ subject: "Step 16" }, { subject: "Step 17" }, { subject: "Step 18" }],
			insertAfterId: 3,
		},
		T1,
	);
	assert.equal(after.ok, true);
	if (!after.ok) return;
	assert.deepEqual(
		after.created.map((task) => [task.id, task.order]),
		[
			[7, 3],
			[8, 4],
			[9, 5],
		],
	);
	assert.deepEqual(
		listTasks(after.data, {}).map((task) => task.id),
		[1, 2, 3, 7, 8, 9, 4, 5, 6],
	);
	assert.deepEqual(
		after.data.items.map((task) => task.order),
		[0, 1, 2, 3, 4, 5, 6, 7, 8],
	);
	assert.equal(after.data.items.find((task) => task.id === 4)?.updatedAt, T0, "existing rows keep their edit time");
	const before = createTasks(after.data, { subject: "Before one", insertBeforeId: 1 }, T1);
	assert.equal(before.ok, true);
	if (!before.ok) return;
	assert.deepEqual(
		listTasks(before.data, {})
			.slice(0, 2)
			.map((task) => task.subject),
		["Before one", "Step 1"],
	);
	assert.equal(before.created[0]?.id, 10);
});

it("refuses a create with neither or both shapes, bad positions, a blank subject, an unknown dependency or a sibling", () => {
	assert.equal(refusal(createTasks(EMPTY_LIST, {})), "subject required for create");
	assert.match(refusal(createTasks(EMPTY_LIST, { subject: "A", tasks: [{ subject: "B" }] })), /not both/);
	assert.equal(refusal(createTasks(EMPTY_LIST, { tasks: [] })), "tasks[] must be non-empty");
	assert.equal(refusal(createTasks(EMPTY_LIST, { subject: "   " })), "subject required for create");
	assert.equal(
		refusal(createTasks(EMPTY_LIST, { tasks: [{ subject: "A" }], owner: "ann" })),
		"create with tasks[] takes description, activeForm, blockedBy, owner and tags on each item, not at the top level",
	);
	assert.match(refusal(createTasks(EMPTY_LIST, { tasks: [{ subject: " " }] })), /tasks\[0\]: subject required/);
	assert.equal(refusal(createTasks(EMPTY_LIST, { subject: "A", blockedBy: [9] })), "blockedBy: #9 not found");
	assert.equal(
		refusal(createTasks(EMPTY_LIST, { tasks: [{ subject: "A" }, { subject: "B", blockedBy: [2] }] })),
		"blockedBy: #2 is another item in this batch; create the prerequisite first, then the dependent with blockedBy",
	);
	const list = made(EMPTY_LIST, { subject: "A" });
	assert.equal(
		refusal(createTasks(list, { subject: "B", insertAfterId: 1, insertBeforeId: 1 })),
		"create takes insertAfterId or insertBeforeId, not both",
	);
	assert.equal(refusal(createTasks(list, { subject: "B", insertAfterId: 9 })), "insertAfterId: #9 not found");
	const gone = deleteTask(list, 1, T1);
	if (!gone.ok) throw new Error(gone.message);
	assert.equal(refusal(createTasks(gone.data, { subject: "B", insertBeforeId: 1 })), "insertBeforeId: #1 is deleted");
});

it("refuses a dependency on a tombstone", () => {
	const list = made(EMPTY_LIST, { subject: "A" });
	const gone = deleteTask(list, 1, T1);
	if (!gone.ok) throw new Error(gone.message);
	assert.equal(refusal(createTasks(gone.data, { subject: "B", blockedBy: [1] })), "blockedBy: #1 is deleted");
});

it("moves along the status machine, timestamps completion and cancellation, and reopens to pending", () => {
	let list = made(EMPTY_LIST, { subject: "A" });
	let result = updateTask(list, { id: 1, status: "in_progress" }, T1);
	assert.equal(result.ok, true);
	if (!result.ok) return;
	assert.equal(result.changed, true);
	assert.equal(result.task.status, "in_progress");
	assert.equal(result.task.updatedAt, T1);
	assert.equal(result.task.completedAt, null);
	list = result.data;
	result = updateTask(list, { id: 1, status: "completed" }, T2);
	if (!result.ok) throw new Error(result.message);
	assert.equal(result.task.status, "completed");
	assert.equal(result.task.completedAt, T2);
	assert.equal(result.task.cancelledAt, null);
	assert.equal(result.task.updatedAt, T2);
	list = result.data;
	assert.equal(
		refusal(updateTask(list, { id: 1, status: "in_progress" }, T2)),
		"illegal transition completed → in_progress",
	);
	result = updateTask(list, { id: 1, status: "pending" }, T2);
	if (!result.ok) throw new Error(result.message);
	assert.equal(result.task.status, "pending");
	assert.equal(result.task.completedAt, null, "reopening clears the completion time");
	assert.equal(result.task.updatedAt, T2);
	list = result.data;
	result = updateTask(list, { id: 1, status: "cancelled", cancelReason: " dropped by the person " }, T2);
	if (!result.ok) throw new Error(result.message);
	assert.equal(result.task.status, "cancelled");
	assert.equal(result.task.cancelReason, "dropped by the person");
	assert.equal(result.task.cancelledAt, T2);
	assert.equal(result.task.completedAt, null);
	list = result.data;
	const same = updateTask(list, { id: 1, status: "cancelled" }, T2);
	assert.equal(same.ok, true);
	if (same.ok) assert.equal(same.changed, false);
	result = updateTask(list, { id: 1, cancelReason: "changed again" }, T2);
	if (!result.ok) throw new Error(result.message);
	assert.equal(result.task.cancelReason, "changed again");
	result = updateTask(result.data, { id: 1, status: "pending" }, T2);
	if (!result.ok) throw new Error(result.message);
	assert.equal(result.task.cancelledAt, null);
	assert.equal(result.task.cancelReason, "");
	result = updateTask(result.data, { id: 1, status: "deleted" }, T2);
	if (!result.ok) throw new Error(result.message);
	assert.equal(result.task.status, "deleted");
	assert.equal(
		refusal(updateTask(result.data, { id: 1, status: "pending" }, T2)),
		"illegal transition deleted → pending",
	);
	const pending = made(EMPTY_LIST, { subject: "B" });
	assert.equal(
		refusal(updateTask(pending, { id: 1, cancelReason: "not cancelled" }, T2)),
		"cancelReason requires status cancelled",
	);
});

it("marks a task important and clears the mark", () => {
	const list = made(EMPTY_LIST, { subject: "A" });
	const marked = updateTask(list, { id: 1, important: true }, T1);
	assert.equal(marked.ok, true);
	if (!marked.ok) return;
	assert.equal(marked.changed, true);
	assert.equal(marked.task.important, true);
	assert.equal(marked.task.subject, "A");
	const same = updateTask(marked.data, { id: 1, important: true }, T2);
	assert.equal(same.ok, true);
	if (same.ok) {
		assert.equal(same.changed, false);
		assert.equal(same.task.updatedAt, T1, "an unchanged update keeps updatedAt");
	}
	const cleared = updateTask(marked.data, { id: 1, important: false }, T2);
	assert.equal(cleared.ok, true);
	if (!cleared.ok) return;
	assert.equal(cleared.task.important, false);
	assert.equal(cleared.changed, true);
	assert.equal(list.items[0]?.important, false);
});

it("refuses an update with no field, an unknown id and a blank subject", () => {
	const list = made(EMPTY_LIST, { subject: "A" });
	assert.match(refusal(updateTask(list, { id: 1 }, T1)), /at least one mutable field/);
	assert.equal(refusal(updateTask(list, { id: 9, status: "completed" }, T1)), "#9 not found");
	assert.equal(refusal(updateTask(list, { id: 1, subject: "  " }, T1)), "subject can't be empty");
});

it("validates addBlockedBy and removeBlockedBy: unknown, tombstone, self and cycles", () => {
	let list = made(made(EMPTY_LIST, { subject: "A" }), { tasks: [{ subject: "B", blockedBy: [1] }] });
	assert.equal(refusal(updateTask(list, { id: 1, addBlockedBy: [9] }, T1)), "addBlockedBy: #9 not found");
	assert.equal(refusal(updateTask(list, { id: 1, addBlockedBy: [1] }, T1)), "cannot block #1 on itself");
	assert.equal(
		refusal(updateTask(list, { id: 1, addBlockedBy: [2] }, T1)),
		"addBlockedBy would create a cycle in the blockedBy graph",
	);
	const removed = updateTask(list, { id: 2, removeBlockedBy: [1] }, T1);
	assert.equal(removed.ok, true);
	if (!removed.ok) return;
	assert.deepEqual(removed.task.blockedBy, []);
	list = removed.data;
	const added = updateTask(list, { id: 1, addBlockedBy: [2] }, T1);
	assert.equal(added.ok, true);
	if (!added.ok) return;
	assert.deepEqual(added.task.blockedBy, [2]);
	const gone = deleteTask(added.data, 2, T1);
	if (!gone.ok) throw new Error(gone.message);
	assert.equal(refusal(updateTask(gone.data, { id: 1, addBlockedBy: [2] }, T1)), "addBlockedBy: #2 is deleted");
});

it("reorders every non-deleted task atomically and keeps tombstones hidden", () => {
	const list = made(made(EMPTY_LIST, { subject: "A" }), {
		tasks: [{ subject: "B" }, { subject: "C" }, { subject: "D" }],
	});
	const gone = deleteTask(list, 2, T0);
	if (!gone.ok) throw new Error(gone.message);
	const reordered = reorderTasks(gone.data, [4, 1, 3], T1);
	assert.equal(reordered.ok, true);
	if (!reordered.ok) return;
	assert.equal(reordered.changed, true);
	assert.deepEqual(
		reordered.tasks.map((task) => [task.id, task.order, task.updatedAt]),
		[
			[4, 0, T1],
			[1, 1, T1],
			[3, 2, T1],
		],
	);
	assert.deepEqual(
		listTasks(reordered.data, {}).map((task) => task.id),
		[4, 1, 3],
	);
	assert.deepEqual(
		listTasks(reordered.data, { includeDeleted: true }).map((task) => task.id),
		[4, 1, 3, 2],
	);
	const same = reorderTasks(reordered.data, [4, 1, 3], T2);
	assert.equal(same.ok, true);
	if (same.ok) assert.equal(same.changed, false);
	assert.equal(refusal(reorderTasks(gone.data, [4, 1, 3, 2], T1)), "reorder: #2 is deleted");
	assert.equal(refusal(reorderTasks(gone.data, [4, 1], T1)), "reorder must list every non-deleted task: missing #3");
	assert.equal(refusal(reorderTasks(gone.data, [4, 4, 1, 3], T1)), "reorder: duplicate id #4");
	assert.equal(refusal(reorderTasks(gone.data, [4, 1, 9, 3], T1)), "reorder: #9 not found");
});

it("updates, cancels, deletes and moves a batch atomically", () => {
	let list = made(EMPTY_LIST, {
		tasks: [{ subject: "A" }, { subject: "B" }, { subject: "C" }, { subject: "D" }, { subject: "E" }],
	});
	const cancelled = bulkTasks(list, { ids: [2, 3], status: "cancelled", cancelReason: "person dropped them" }, T1);
	assert.equal(cancelled.ok, true);
	if (!cancelled.ok) return;
	assert.equal(cancelled.changed, true);
	assert.deepEqual(
		cancelled.tasks.map((task) => [task.id, task.status, task.cancelReason, task.cancelledAt]),
		[
			[2, "cancelled", "person dropped them", T1],
			[3, "cancelled", "person dropped them", T1],
		],
	);
	list = cancelled.data;
	const deleted = bulkTasks(list, { ids: [2, 3], delete: true }, T2);
	assert.equal(deleted.ok, true);
	if (!deleted.ok) return;
	assert.deepEqual(
		deleted.tasks.map((task) => task.status),
		["deleted", "deleted"],
	);
	list = deleted.data;
	const moved = bulkTasks(list, { ids: [4, 5], insertBeforeId: 1 }, T2);
	assert.equal(moved.ok, true);
	if (!moved.ok) return;
	assert.deepEqual(
		moved.tasks.map((task) => task.id),
		[4, 5],
	);
	assert.deepEqual(
		listTasks(moved.data, {}).map((task) => task.id),
		[4, 5, 1],
	);
	list = moved.data;
	const important = bulkTasks(list, { ids: [4, 5], important: true }, T2);
	assert.equal(important.ok, true);
	if (!important.ok) return;
	assert.deepEqual(
		important.tasks.map((task) => task.important),
		[true, true],
	);
	list = important.data;
	const before = JSON.stringify(list);
	assert.equal(refusal(bulkTasks(list, { ids: [1, 99], important: false }, T2)), "#99 not found");
	assert.equal(JSON.stringify(list), before, "a failed bulk change leaves the list alone");
	assert.equal(
		refusal(bulkTasks(list, { ids: [1], delete: true, status: "cancelled" }, T2)),
		"bulk delete can't be combined with status, cancelReason, important or a move",
	);
	assert.equal(refusal(bulkTasks(list, { ids: [], important: false }, T2)), "bulk requires at least one task id");
	assert.equal(refusal(bulkTasks(list, { ids: [1, 1], important: false }, T2)), "bulk ids must be unique");
	assert.match(refusal(bulkTasks(list, { ids: [1] }, T2)), /bulk requires status/);
});

it("picks the next ready task important first then in list order, skipping cancelled and deleted work", () => {
	let list = made(EMPTY_LIST, { subject: "A" });
	list = made(list, { subject: "B", blockedBy: [1] });
	list = made(list, { subject: "C" });
	list = made(list, { subject: "D", blockedBy: [2] });
	assert.equal(nextTask(list).task?.id, 1);
	const marked = updateTask(list, { id: 3, important: true }, T1);
	if (!marked.ok) throw new Error(marked.message);
	list = marked.data;
	assert.equal(nextTask(list).task?.id, 3, "an important ready task comes before earlier list order");
	const cancelled = updateTask(list, { id: 3, status: "cancelled" }, T1);
	if (!cancelled.ok) throw new Error(cancelled.message);
	list = cancelled.data;
	assert.equal(nextTask(list).task?.id, 1, "cancelled tasks are skipped");
	const done = updateTask(list, { id: 1, status: "completed" }, T1);
	if (!done.ok) throw new Error(done.message);
	list = done.data;
	assert.equal(nextTask(list).task?.id, 2);
	const cancelledB = updateTask(list, { id: 2, status: "cancelled" }, T1);
	if (!cancelledB.ok) throw new Error(cancelledB.message);
	list = cancelledB.data;
	assert.equal(nextTask(list).task?.id, 4, "a cancelled prerequisite no longer blocks its dependent");
	const deleted = deleteTask(list, 4, T1);
	if (!deleted.ok) throw new Error(deleted.message);
	assert.equal(nextTask(deleted.data).task, null);
});

it("cleans up completed tasks, strips their blockedBy references and keeps ids rising", () => {
	let list = made(EMPTY_LIST, { subject: "A" });
	list = made(list, { tasks: [{ subject: "B" }, { subject: "C", blockedBy: [1] }, { subject: "D" }] });
	const done = updateTask(list, { id: 1, status: "completed" }, T1);
	if (!done.ok) throw new Error(done.message);
	list = done.data;
	const cleaned = cleanupTasks(list, {}, T2);
	assert.equal(cleaned.ok, true);
	if (!cleaned.ok) return;
	assert.equal(cleaned.cleared, 1);
	assert.deepEqual(
		cleaned.data.items.map((task) => task.id),
		[2, 3, 4],
	);
	assert.deepEqual(
		cleaned.data.items.map((task) => task.order),
		[0, 1, 2],
	);
	assert.deepEqual(cleaned.data.items.find((task) => task.id === 3)?.blockedBy, []);
	assert.equal(cleaned.data.items.find((task) => task.id === 3)?.updatedAt, T2);
	assert.equal(cleaned.data.nextId, 5);
	const created = createTasks(cleaned.data, { subject: "New" }, T2);
	if (!created.ok) throw new Error(created.message);
	assert.equal(created.created[0]?.id, 5, "cleanup never reuses ids");
	assert.equal(nextTask(cleaned.data).task?.id, 2);
	const cancelled = updateTask(list, { id: 2, status: "cancelled" }, T1);
	if (!cancelled.ok) throw new Error(cancelled.message);
	const removed = cleanupTasks(cancelled.data, {}, T2);
	if (!removed.ok) throw new Error(removed.message);
	assert.equal(removed.cleared, 1);
	const withoutCompleted = cleanupTasks(cancelled.data, {}, T2);
	if (!withoutCompleted.ok) throw new Error(withoutCompleted.message);
	const tombstones = cleanupTasks(withoutCompleted.data, { statuses: ["cancelled"] }, T2);
	if (!tombstones.ok) throw new Error(tombstones.message);
	assert.equal(tombstones.cleared, 1);
	assert.equal(
		refusal(cleanupTasks(list, { statuses: [] }, T2)),
		"cleanup requires at least one closed status: completed, cancelled or deleted",
	);
	const nothing = cleanupTasks(made(EMPTY_LIST, { subject: "Open" }), {}, T2);
	assert.equal(nothing.ok, true);
	if (nothing.ok) assert.equal(nothing.cleared, 0);
});

it("deletes as a tombstone, hidden from list unless asked, and reads what a task blocks", () => {
	let list = made(made(EMPTY_LIST, { subject: "A" }), { tasks: [{ subject: "B", blockedBy: [1] }] });
	const gone = deleteTask(list, 2, T1);
	assert.equal(gone.ok, true);
	if (!gone.ok) return;
	assert.equal(gone.task.status, "deleted");
	assert.equal(gone.task.updatedAt, T1);
	list = gone.data;
	assert.equal(refusal(deleteTask(list, 2, T1)), "#2 is already deleted");
	assert.equal(refusal(deleteTask(list, 9, T1)), "#9 not found");
	assert.deepEqual(
		listTasks(list, {}).map((task) => task.id),
		[1],
	);
	assert.deepEqual(
		listTasks(list, { includeDeleted: true }).map((task) => [task.id, task.status]),
		[
			[1, "pending"],
			[2, "deleted"],
		],
	);
	assert.deepEqual(
		listTasks(list, { status: "deleted" }).map((task) => task.id),
		[2],
	);
	const got = getTask(list, 1);
	assert.equal(got.ok, true);
	if (!got.ok) return;
	assert.deepEqual(got.blocks, [], "a deleted task blocks nothing");
});

it("reports the tasks that wait on one, and clears the list to start again at 1", () => {
	const list = made(made(EMPTY_LIST, { subject: "A" }), {
		tasks: [
			{ subject: "B", blockedBy: [1] },
			{ subject: "C", blockedBy: [1] },
		],
	});
	const got = getTask(list, 1);
	assert.equal(got.ok, true);
	if (got.ok) assert.deepEqual(got.blocks, [2, 3]);
	assert.equal(refusal(getTask(list, 9)), "#9 not found");
	const cleared = clearTasks(list);
	assert.equal(cleared.cleared, 3);
	assert.deepEqual(cleared.data, EMPTY_LIST);
	assert.equal(clearTasks(EMPTY_LIST).cleared, 0);
});

it("cleans, validates and updates freeform tags with their story-point weights", () => {
	const created = createTasks(
		EMPTY_LIST,
		{
			subject: "Epic",
			tags: [
				{ name: "epic", weight: 5 },
				{ name: " feature ", weight: 2 },
			],
		},
		T0,
	);
	assert.equal(created.ok, true);
	if (!created.ok) return;
	assert.deepEqual(created.created[0]?.tags, [
		{ name: "epic", weight: 5 },
		{ name: "feature", weight: 2 },
	]);
	assert.equal(
		refusal(createTasks(EMPTY_LIST, { subject: "X", tags: [{ name: " ", weight: 1 }] }, T0)),
		"tags[0]: name required",
	);
	assert.equal(
		refusal(createTasks(EMPTY_LIST, { subject: "X", tags: [{ name: "epic", weight: 0 }] }, T0)),
		'tag "epic": weight must be an integer from 1 to 13',
	);
	assert.equal(
		refusal(createTasks(EMPTY_LIST, { subject: "X", tags: [{ name: "epic", weight: 14 }] }, T0)),
		'tag "epic": weight must be an integer from 1 to 13',
	);
	assert.equal(
		refusal(
			createTasks(
				EMPTY_LIST,
				{
					subject: "X",
					tags: [
						{ name: "Epic", weight: 2 },
						{ name: "epic", weight: 5 },
					],
				},
				T0,
			),
		),
		'duplicate tag "epic"',
	);
	assert.equal(
		refusal(createTasks(EMPTY_LIST, { tasks: [{ subject: "Y" }], tags: [{ name: "epic", weight: 2 }] }, T0)),
		"create with tasks[] takes description, activeForm, blockedBy, owner and tags on each item, not at the top level",
	);
	const updated = updateTask(created.data, { id: 1, tags: [{ name: "epic", weight: 8 }] }, T1);
	assert.equal(updated.ok, true);
	if (updated.ok) assert.deepEqual(updated.task.tags, [{ name: "epic", weight: 8 }]);
	if (updated.ok) assert.equal(updated.changed, true);
	const cleared = updateTask(created.data, { id: 1, tags: [] }, T2);
	assert.equal(cleared.ok, true);
	if (cleared.ok) assert.deepEqual(cleared.task.tags, []);
});

it("weights story points by the highest tag weight and builds progress excluding cancelled work", () => {
	assert.equal(storyWeight([]), 1);
	assert.equal(
		storyWeight([
			{ name: "feature", weight: 2 },
			{ name: "epic", weight: 5 },
		]),
		5,
	);
	const tasks = [
		item(1, "Done", { status: "completed", tags: [{ name: "feature", weight: 2 }] }),
		item(2, "Epic", { status: "in_progress", tags: [{ name: "epic", weight: 5 }] }),
		item(3, "Small", { tags: [{ name: "test", weight: 1 }] }),
		item(4, "Dropped", { status: "cancelled", tags: [{ name: "epic", weight: 13 }] }),
		item(5, "Gone", { status: "deleted", tags: [{ name: "epic", weight: 8 }] }),
	];
	assert.deepEqual(todoProgress(tasks, true), { done: 2, total: 8, percent: 25 });
	assert.deepEqual(todoProgress(tasks, false), { done: 1, total: 3, percent: 33 });
	assert.deepEqual(todoProgress([], true), { done: 0, total: 0, percent: 0 });
	assert.deepEqual(todoProgress([item(1, "Dropped", { status: "cancelled" })], true), {
		done: 0,
		total: 0,
		percent: 0,
	});
});

it("nests subtasks under their parent, orders siblings locally and lists them in tree pre-order", () => {
	let list = made(EMPTY_LIST, { subject: "Root A" });
	list = made(list, { subject: "Root B" });
	list = made(list, { subject: "Child 1", parentId: 1 });
	list = made(list, { subject: "Child 2", parentId: 1 });
	list = made(list, { subject: "Grandchild", parentId: 3 });
	assert.deepEqual(
		listTasks(list, {}).map((task) => [task.id, task.parentId, task.order]),
		[
			[1, null, 0],
			[3, 1, 0],
			[5, 3, 0],
			[4, 1, 1],
			[2, null, 1],
		],
	);
	const inserted = createTasks(list, { subject: "Child 1.5", parentId: 1, insertAfterId: 3 }, T1);
	assert.equal(inserted.ok, true);
	if (!inserted.ok) return;
	assert.deepEqual(
		listTasks(inserted.data, {}).map((task) => task.id),
		[1, 3, 5, 6, 4, 2],
	);
	assert.deepEqual(
		listTasks(inserted.data, {})
			.filter((task) => task.parentId === 1)
			.map((task) => [task.id, task.order]),
		[
			[3, 0],
			[6, 1],
			[4, 2],
		],
	);
	const batch = createTasks(
		inserted.data,
		{ parentId: 2, tasks: [{ subject: "B child 1" }, { subject: "B child 2" }] },
		T2,
	);
	assert.equal(batch.ok, true);
	if (!batch.ok) return;
	assert.deepEqual(
		batch.created.map((task) => [task.id, task.parentId, task.order]),
		[
			[7, 2, 0],
			[8, 2, 1],
		],
	);
	assert.equal(refusal(createTasks(list, { subject: "Orphan", parentId: 9 })), "parentId: #9 not found");
	assert.equal(
		refusal(createTasks(list, { tasks: [{ subject: "A" }, { subject: "B", parentId: 6 }] })),
		"tasks[1]: parentId: #6 is another item in this batch; create the parent first, then the child with parentId",
	);
	assert.match(
		refusal(createTasks(list, { subject: "Wrong sibling", parentId: 1, insertAfterId: 2 })),
		/insertAfterId: #2 is under another parent/,
	);
});

it("enforces the tree depth limit", () => {
	let list = made(EMPTY_LIST, { subject: "Depth 0" });
	for (let depth = 1; depth <= 8; depth++) {
		const madeNext = createTasks(list, { subject: `Depth ${depth}`, parentId: depth }, T0);
		assert.equal(madeNext.ok, true, `depth ${depth} is allowed`);
		if (!madeNext.ok) return;
		list = madeNext.data;
	}
	assert.equal(refusal(createTasks(list, { subject: "Too deep", parentId: 9 }, T0)), "parentId: tree depth exceeds 8");
});

it("reparents a task with its subtree, anchors it among siblings and refuses cycles or bad anchors", () => {
	let list = made(EMPTY_LIST, { subject: "Root A" });
	list = made(list, { subject: "Root B" });
	list = made(list, { subject: "Child 1", parentId: 1 });
	list = made(list, { subject: "Child 2", parentId: 1 });
	list = made(list, { subject: "Grandchild", parentId: 3 });
	const moved = updateTask(list, { id: 3, parentId: 2 }, T1);
	assert.equal(moved.ok, true);
	if (!moved.ok) return;
	assert.equal(moved.changed, true);
	assert.deepEqual(
		listTasks(moved.data, {}).map((task) => [task.id, task.parentId, task.order]),
		[
			[1, null, 0],
			[4, 1, 0],
			[2, null, 1],
			[3, 2, 0],
			[5, 3, 0],
		],
	);
	const beforeSibling = updateTask(moved.data, { id: 4, parentId: 2, insertBeforeId: 3 }, T2);
	assert.equal(beforeSibling.ok, true);
	if (!beforeSibling.ok) return;
	assert.deepEqual(
		listTasks(beforeSibling.data, {})
			.filter((task) => task.parentId === 2)
			.map((task) => task.id),
		[4, 3],
	);
	const within = updateTask(beforeSibling.data, { id: 3, insertBeforeId: 4 }, T2);
	assert.equal(within.ok, true);
	if (!within.ok) return;
	assert.deepEqual(
		listTasks(within.data, {})
			.filter((task) => task.parentId === 2)
			.map((task) => task.id),
		[3, 4],
	);
	assert.equal(refusal(updateTask(list, { id: 1, parentId: 1 }, T1)), "a task cannot be its own parent");
	assert.equal(refusal(updateTask(list, { id: 1, parentId: 5 }, T1)), "parentId: #5 is a descendant of #1");
	assert.equal(
		refusal(updateTask(list, { id: 3, insertAfterId: 2 }, T1)),
		"insertAfterId: #2 is not under the destination parent",
	);
	assert.equal(
		refusal(updateTask(list, { id: 3, insertAfterId: 3 }, T1)),
		"cannot move a task relative to itself (#3)",
	);
	assert.equal(
		refusal(updateTask(list, { id: 3, insertAfterId: 4, insertBeforeId: 2 }, T1)),
		"update takes insertAfterId or insertBeforeId, not both",
	);
});

it("cascades deletion through a subtree and reparents surviving children on cleanup", () => {
	let list = made(EMPTY_LIST, { subject: "Root" });
	list = made(list, { subject: "Branch", parentId: 1 });
	list = made(list, { subject: "Leaf", parentId: 2 });
	list = made(list, { subject: "Sibling", parentId: 1 });
	const deleted = deleteTask(list, 2, T1);
	assert.equal(deleted.ok, true);
	if (!deleted.ok) return;
	assert.equal(deleted.task.status, "deleted");
	assert.deepEqual(
		listTasks(deleted.data, {}).map((task) => task.id),
		[1, 4],
	);
	assert.deepEqual(
		listTasks(deleted.data, { status: "deleted" }).map((task) => [task.id, task.parentId]),
		[
			[2, 1],
			[3, 2],
		],
	);
	assert.equal(refusal(deleteTask(deleted.data, 2, T1)), "#2 is already deleted");
	const statusList = made(made(EMPTY_LIST, { subject: "Status branch" }), {
		subject: "Status leaf",
		parentId: 1,
	});
	const statusDeleted = updateTask(statusList, { id: 1, status: "deleted" }, T1);
	assert.equal(statusDeleted.ok, true);
	if (statusDeleted.ok) {
		assert.deepEqual(listTasks(statusDeleted.data, {}), []);
		assert.deepEqual(
			listTasks(statusDeleted.data, { status: "deleted" }).map((task) => task.id),
			[1, 2],
		);
	}

	let cleanedList = made(EMPTY_LIST, { subject: "Root" });
	cleanedList = made(cleanedList, { subject: "Done parent", parentId: 1 });
	cleanedList = made(cleanedList, { subject: "Open child", parentId: 2 });
	cleanedList = made(cleanedList, { subject: "Done root" });
	const done = updateTask(cleanedList, { id: 2, status: "completed" }, T1);
	if (!done.ok) throw new Error(done.message);
	const doneRoot = updateTask(done.data, { id: 4, status: "completed" }, T1);
	if (!doneRoot.ok) throw new Error(doneRoot.message);
	const cleaned = cleanupTasks(doneRoot.data, {}, T2);
	assert.equal(cleaned.ok, true);
	if (!cleaned.ok) return;
	assert.equal(cleaned.cleared, 2);
	assert.deepEqual(
		listTasks(cleaned.data, {}).map((task) => [task.id, task.parentId, task.order]),
		[
			[1, null, 0],
			[3, 1, 0],
		],
	);
});

it("reorders only a valid tree pre-order and keeps sibling-local orders", () => {
	let list = made(EMPTY_LIST, { subject: "Root 1" });
	list = made(list, { subject: "Root 2" });
	list = made(list, { subject: "Child 1", parentId: 1 });
	list = made(list, { subject: "Child 2", parentId: 1 });
	list = made(list, { subject: "Grandchild", parentId: 3 });
	const reordered = reorderTasks(list, [2, 1, 4, 3, 5], T1);
	assert.equal(reordered.ok, true);
	if (!reordered.ok) return;
	assert.deepEqual(
		reordered.tasks.map((task) => [task.id, task.order]),
		[
			[2, 0],
			[1, 1],
			[4, 0],
			[3, 1],
			[5, 0],
		],
	);
	assert.deepEqual(
		listTasks(reordered.data, {}).map((task) => task.id),
		[2, 1, 4, 3, 5],
	);
	assert.match(refusal(reorderTasks(list, [1, 3, 4, 5, 2], T1)), /valid tree pre-order/);
});

it("picks next in tree pre-order and computes per-parent subtask progress", () => {
	let list = made(EMPTY_LIST, { subject: "Root 1" });
	list = made(list, { subject: "Root 2" });
	list = made(list, { subject: "Child 1", parentId: 1 });
	list = made(list, { subject: "Child 2", parentId: 1 });
	list = made(list, { subject: "Grandchild", parentId: 3 });
	assert.equal(nextTask(list).task?.id, 1);
	const rootDone = updateTask(list, { id: 1, status: "completed" }, T1);
	if (!rootDone.ok) throw new Error(rootDone.message);
	list = rootDone.data;
	assert.equal(nextTask(list).task?.id, 3, "children follow their parent in tree pre-order");
	const childDone = updateTask(list, { id: 3, status: "completed" }, T1);
	if (!childDone.ok) throw new Error(childDone.message);
	list = childDone.data;
	assert.equal(nextTask(list).task?.id, 5, "a grandchild comes before the next root");
	const marked = updateTask(list, { id: 2, important: true }, T1);
	if (!marked.ok) throw new Error(marked.message);
	assert.equal(nextTask(marked.data).task?.id, 2, "an important task comes before the tree order");
	const markedChild = updateTask(marked.data, { id: 4, important: true }, T1);
	if (!markedChild.ok) throw new Error(markedChild.message);
	assert.equal(
		nextTask(markedChild.data).task?.id,
		4,
		"important child is chosen before its non-important sibling/tree order",
	);
	assert.deepEqual(
		todoTree(list.items).map((row) => [row.task.id, row.depth, row.hasChildren]),
		[
			[1, 0, true],
			[3, 1, true],
			[5, 2, false],
			[4, 1, false],
			[2, 0, false],
		],
	);
	assert.deepEqual(subtaskProgress(list.items, 1, false), { done: 1, total: 3, percent: 33 });
	const weighted = updateTask(list, { id: 4, tags: [{ name: "feature", weight: 3 }] }, T1);
	if (!weighted.ok) throw new Error(weighted.message);
	assert.deepEqual(subtaskProgress(weighted.data.items, 1, true), { done: 1, total: 5, percent: 20 });
	assert.deepEqual(subtaskProgress(list.items, 4, false), { done: 0, total: 0, percent: 0 });
});

it("moves sibling subtrees and cascades bulk deletes", () => {
	let list = made(EMPTY_LIST, { subject: "Root" });
	list = made(list, { subject: "A", parentId: 1 });
	list = made(list, { subject: "B", parentId: 1 });
	list = made(list, { subject: "A child", parentId: 2 });
	const moved = bulkTasks(list, { ids: [3], parentId: 2 }, T1);
	assert.equal(moved.ok, true);
	if (!moved.ok) return;
	assert.deepEqual(
		listTasks(moved.data, {}).map((task) => [task.id, task.parentId]),
		[
			[1, null],
			[2, 1],
			[4, 2],
			[3, 2],
		],
	);
	const mixed = bulkTasks(moved.data, { ids: [2, 3], insertBeforeId: 1 }, T1);
	assert.match(refusal(mixed), /share one parentId/);
	const deleted = bulkTasks(moved.data, { ids: [2], delete: true }, T2);
	assert.equal(deleted.ok, true);
	if (!deleted.ok) return;
	assert.deepEqual(
		listTasks(deleted.data, {}).map((task) => task.id),
		[1],
	);
	assert.deepEqual(
		listTasks(deleted.data, { status: "deleted" }).map((task) => task.id),
		[2, 4, 3],
	);
});
