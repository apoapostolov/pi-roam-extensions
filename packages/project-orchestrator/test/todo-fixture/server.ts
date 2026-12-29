// The todo plugin (`apo.todo`) in the page tests, stood in for: the real board contracts (`TodoBoard`, version 5, for
// the session's own list, and `TodoThreadBoard`, version 2, for each conversation's own, from
// `@apoapostolov/pi-roam-todo`) served with fixed lists. The thread board has seven tasks, three done; the session's
// board holds a different count (nine tasks, five done), so a row reading the session list instead of its own would
// show `5/9`, not `3/7`. No tools and no page of its own: the panel holds the boards as it holds the plugin's own.

import { TodoBoard, type TodoItem, type TodoStatus, TodoThreadBoard } from "@apoapostolov/pi-roam-todo/contract";
import { allow, constant, defineFacet, forbidden } from "@earendil-works/pi-roam/v1";

const AT = 1 as TodoItem["createdAt"];

/** One task of the list, every field the board's schema asks for. */
function task(id: number, status: TodoStatus): TodoItem {
	return {
		id,
		parentId: null,
		subject: `Task ${id}`,
		description: "",
		activeForm: "",
		status,
		blockedBy: [],
		owner: "",
		important: false,
		tags: [],
		order: id - 1,
		cancelReason: "",
		createdAt: AT,
		updatedAt: AT,
		completedAt: status === "completed" ? AT : null,
		cancelledAt: status === "cancelled" ? AT : null,
	};
}

/** Seven tasks three done: the chip reads 3/7. */
const TASKS: readonly TodoItem[] = [
	task(1, "completed"),
	task(2, "completed"),
	task(3, "completed"),
	task(4, "in_progress"),
	task(5, "pending"),
	task(6, "pending"),
	task(7, "pending"),
];

/** The session's own list: nine tasks, five done. Never shown on a thread's row. */
const SESSION_TASKS: readonly TodoItem[] = [
	task(1, "completed"),
	task(2, "completed"),
	task(3, "completed"),
	task(4, "completed"),
	task(5, "completed"),
	task(6, "in_progress"),
	task(7, "pending"),
	task(8, "pending"),
	task(9, "pending"),
];

/** Refused: the fixture reads only. */
async function readOnly(): Promise<never> {
	throw forbidden("todo fixture: the list is read-only");
}

/** A read-only board over `tasks`. */
const board = (tasks: readonly TodoItem[]) => () => ({
	items: constant([...tasks]),
	create: readOnly,
	update: readOnly,
	remove: readOnly,
	clear: readOnly,
	list: readOnly,
	get: readOnly,
	reorder: readOnly,
	bulk: readOnly,
	cleanup: readOnly,
	next: readOnly,
});

export default defineFacet((host) => {
	host.serve(TodoThreadBoard, board(TASKS), { admit: () => constant(allow({})) });
	host.serve(TodoBoard, board(SESSION_TASKS), { admit: () => constant(allow({})) });
});
