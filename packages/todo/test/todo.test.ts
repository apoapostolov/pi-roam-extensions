// The todo list's pure rules: creating one task or a batch, the status machine, blockedBy validation and cycles,
// deleting as a tombstone, listing with filters, reading one task with what it blocks, and clearing.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { TodoListData } from "../contract.ts";
import { clearTasks, createTasks, deleteTask, EMPTY_LIST, getTask, listTasks, updateTask } from "../todo.ts";

function made(list: TodoListData, args: Parameters<typeof createTasks>[1]): TodoListData {
	const result = createTasks(list, args);
	if (!result.ok) throw new Error(result.message);
	return result.data;
}

function refusal(result: { readonly ok: true } | { readonly ok: false; readonly message: string }): string {
	if (result.ok) throw new Error("expected a refusal");
	return result.message;
}

it("creates one task as pending with the next id, and a batch of independent tasks together", () => {
	const one = createTasks(EMPTY_LIST, { subject: "  Write the parser  ", owner: "ann", activeForm: "writing" });
	assert.equal(one.ok, true);
	if (!one.ok) return;
	assert.deepEqual(one.created, [
		{
			id: 1,
			subject: "Write the parser",
			description: "",
			activeForm: "writing",
			status: "pending",
			blockedBy: [],
			owner: "ann",
			important: false,
		},
	]);
	assert.equal(one.data.nextId, 2);
	const batch = createTasks(one.data, {
		tasks: [{ subject: "Design" }, { subject: "Implement", blockedBy: [1] }, { subject: "Release", blockedBy: [1] }],
	});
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

it("refuses a create with neither or both shapes, a blank subject, an unknown dependency or a sibling", () => {
	assert.equal(refusal(createTasks(EMPTY_LIST, {})), "subject required for create");
	assert.match(refusal(createTasks(EMPTY_LIST, { subject: "A", tasks: [{ subject: "B" }] })), /not both/);
	assert.equal(refusal(createTasks(EMPTY_LIST, { tasks: [] })), "tasks[] must be non-empty");
	assert.equal(refusal(createTasks(EMPTY_LIST, { subject: "   " })), "subject required for create");
	assert.equal(
		refusal(createTasks(EMPTY_LIST, { tasks: [{ subject: "A" }], owner: "ann" })),
		"create with tasks[] takes description, activeForm, blockedBy and owner on each item, not at the top level",
	);
	assert.match(refusal(createTasks(EMPTY_LIST, { tasks: [{ subject: " " }] })), /tasks\[0\]: subject required/);
	assert.equal(refusal(createTasks(EMPTY_LIST, { subject: "A", blockedBy: [9] })), "blockedBy: #9 not found");
	assert.equal(
		refusal(createTasks(EMPTY_LIST, { tasks: [{ subject: "A" }, { subject: "B", blockedBy: [2] }] })),
		"blockedBy: #2 is another item in this batch; create the prerequisite first, then the dependent with blockedBy",
	);
});

it("refuses a dependency on a tombstone", () => {
	const list = made(EMPTY_LIST, { subject: "A" });
	const gone = deleteTask(list, 1);
	if (!gone.ok) throw new Error(gone.message);
	assert.equal(refusal(createTasks(gone.data, { subject: "B", blockedBy: [1] })), "blockedBy: #1 is deleted");
});

it("moves along the status machine and refuses completed back to in_progress", () => {
	let list = made(EMPTY_LIST, { subject: "A" });
	const toProgress = updateTask(list, { id: 1, status: "in_progress" });
	assert.equal(toProgress.ok, true);
	if (!toProgress.ok) return;
	assert.equal(toProgress.changed, true);
	assert.equal(toProgress.task.status, "in_progress");
	list = toProgress.data;
	const done = updateTask(list, { id: 1, status: "completed", description: "Done" });
	assert.equal(done.ok, true);
	if (!done.ok) return;
	assert.equal(done.task.status, "completed");
	assert.equal(done.task.description, "Done");
	list = done.data;
	assert.equal(
		refusal(updateTask(list, { id: 1, status: "in_progress" })),
		"illegal transition completed → in_progress",
	);
	const same = updateTask(list, { id: 1, status: "completed" });
	assert.equal(same.ok, true);
	if (same.ok) assert.equal(same.changed, false);
	const deleted = updateTask(list, { id: 1, status: "deleted" });
	assert.equal(deleted.ok, true);
	if (!deleted.ok) return;
	assert.equal(
		refusal(updateTask(deleted.data, { id: 1, status: "pending" })),
		"illegal transition deleted → pending",
	);
});

it("marks a task important and clears the mark", () => {
	const list = made(EMPTY_LIST, { subject: "A" });
	const marked = updateTask(list, { id: 1, important: true });
	assert.equal(marked.ok, true);
	if (!marked.ok) return;
	assert.equal(marked.changed, true);
	assert.equal(marked.task.important, true);
	assert.equal(marked.task.subject, "A");
	const same = updateTask(marked.data, { id: 1, important: true });
	assert.equal(same.ok, true);
	if (same.ok) assert.equal(same.changed, false);
	const cleared = updateTask(marked.data, { id: 1, important: false });
	assert.equal(cleared.ok, true);
	if (!cleared.ok) return;
	assert.equal(cleared.task.important, false);
	assert.equal(cleared.changed, true);
	assert.equal(list.items[0]?.important, false);
});

it("refuses an update with no field, an unknown id and a blank subject", () => {
	const list = made(EMPTY_LIST, { subject: "A" });
	assert.match(refusal(updateTask(list, { id: 1 })), /at least one mutable field/);
	assert.equal(refusal(updateTask(list, { id: 9, status: "completed" })), "#9 not found");
	assert.equal(refusal(updateTask(list, { id: 1, subject: "  " })), "subject can't be empty");
});

it("validates addBlockedBy and removeBlockedBy: unknown, tombstone, self and cycles", () => {
	let list = made(made(EMPTY_LIST, { subject: "A" }), { tasks: [{ subject: "B", blockedBy: [1] }] });
	assert.equal(refusal(updateTask(list, { id: 1, addBlockedBy: [9] })), "addBlockedBy: #9 not found");
	assert.equal(refusal(updateTask(list, { id: 1, addBlockedBy: [1] })), "cannot block #1 on itself");
	assert.equal(
		refusal(updateTask(list, { id: 1, addBlockedBy: [2] })),
		"addBlockedBy would create a cycle in the blockedBy graph",
	);
	const removed = updateTask(list, { id: 2, removeBlockedBy: [1] });
	assert.equal(removed.ok, true);
	if (!removed.ok) return;
	assert.deepEqual(removed.task.blockedBy, []);
	list = removed.data;
	const added = updateTask(list, { id: 1, addBlockedBy: [2] });
	assert.equal(added.ok, true);
	if (!added.ok) return;
	assert.deepEqual(added.task.blockedBy, [2]);
	const gone = deleteTask(added.data, 2);
	if (!gone.ok) throw new Error(gone.message);
	assert.equal(refusal(updateTask(gone.data, { id: 1, addBlockedBy: [2] })), "addBlockedBy: #2 is deleted");
});

it("deletes as a tombstone, hidden from list unless asked, and reads what a task blocks", () => {
	let list = made(made(EMPTY_LIST, { subject: "A" }), { tasks: [{ subject: "B", blockedBy: [1] }] });
	const gone = deleteTask(list, 2);
	assert.equal(gone.ok, true);
	if (!gone.ok) return;
	assert.equal(gone.task.status, "deleted");
	list = gone.data;
	assert.equal(refusal(deleteTask(list, 2)), "#2 is already deleted");
	assert.equal(refusal(deleteTask(list, 9)), "#9 not found");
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
