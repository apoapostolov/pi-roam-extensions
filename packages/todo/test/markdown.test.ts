// The checkbox markdown handoff document: order, checks, sublines, ids beside blockedBy references and the empty list.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { TodoItem } from "../contract.ts";
import { renderTodoMarkdown } from "../markdown.ts";

const TASK = (id: number, subject: string, extra: Partial<TodoItem> = {}): TodoItem => ({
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
	createdAt: 0 as TodoItem["createdAt"],
	updatedAt: 0 as TodoItem["createdAt"],
	completedAt: null,
	cancelledAt: null,
	...extra,
});

it("renders non-deleted tasks in order as checkbox markdown with their sublines", () => {
	const tasks = [
		TASK(4, "Dropped", { order: 3, status: "cancelled", cancelReason: "not needed" }),
		TASK(2, "Done", { order: 1, status: "completed", important: true }),
		TASK(5, "Gone", { order: 4, status: "deleted" }),
		TASK(1, "Open task", { order: 0, owner: "ann", description: "First line\nSecond line" }),
		TASK(3, "Working", {
			order: 2,
			status: "in_progress",
			activeForm: "wiring the markdown",
			blockedBy: [1],
		}),
	];
	assert.equal(
		renderTodoMarkdown(tasks),
		[
			"# Todos (1/4)",
			"",
			"- [ ] #1 Open task",
			"  - For ann",
			"  - Description: First line",
			"    Second line",
			"- [x] #2 Done",
			"  - Important",
			"- [ ] #3 Working",
			"  - In progress: wiring the markdown",
			"  - Blocked by #1",
			"- [ ] #4 Dropped",
			"  - Cancelled: not needed",
			"",
		].join("\n"),
	);
});

it("leaves ids out when nothing is blocked and writes a clear empty document", () => {
	assert.equal(
		renderTodoMarkdown([TASK(1, "  Plain\n subject  "), TASK(2, "Checked", { status: "completed" })]),
		["# Todos (1/2)", "", "- [ ] Plain subject", "- [x] Checked", ""].join("\n"),
	);
	assert.equal(renderTodoMarkdown([]), "# Todos (0/0)\n\nNo todos.\n");
});

it("shows tag names with their weights in the handoff when Project Management is on", () => {
	const tagged = [TASK(1, "Epic task", { tags: [{ name: "epic", weight: 5 }] })];
	const shown = ["# Todos (0/1)", "", "- [ ] Epic task", "  - Tags: epic (×5)", ""].join("\n");
	const plain = ["# Todos (0/1)", "", "- [ ] Epic task", ""].join("\n");
	assert.equal(renderTodoMarkdown(tagged, true), shown);
	assert.equal(renderTodoMarkdown(tagged, false), plain);
});

it("renders nested tasks in tree pre-order with nested checkboxes and indented metadata", () => {
	const nested = [
		TASK(1, "Root", { order: 0 }),
		TASK(5, "Other root", { order: 1 }),
		TASK(3, "First child", { parentId: 1, order: 0, owner: "ann" }),
		TASK(2, "Second child", { parentId: 1, order: 1, status: "completed" }),
		TASK(4, "Grandchild", { parentId: 3, order: 0, status: "in_progress", activeForm: "working" }),
	];
	assert.equal(
		renderTodoMarkdown(nested),
		[
			"# Todos (1/5)",
			"",
			"- [ ] Root",
			"  - [ ] First child",
			"    - For ann",
			"    - [ ] Grandchild",
			"      - In progress: working",
			"  - [x] Second child",
			"- [ ] Other root",
			"",
		].join("\n"),
	);
});
