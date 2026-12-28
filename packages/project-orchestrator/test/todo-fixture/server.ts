// The todo plugin (`apo.todo`) in the page tests, stood in for: the real board contract (`TodoBoard`, version 4, from
// the published `@apoapostolov/pi-roam-todo`) served with a fixed list of seven tasks, three done. No tools and no
// page of its own: the panel holds the board as it holds the plugin's own.

import { TodoBoard, type TodoItem, type TodoStatus } from "@apoapostolov/pi-roam-todo/contract";
import { allow, constant, defineFacet, forbidden } from "@earendil-works/pi-roam/v1";

const AT = 1 as TodoItem["createdAt"];

/** One task of the list, every field the board's schema asks for. */
function task(id: number, status: TodoStatus): TodoItem {
	return {
		id,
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

/** Refused: the fixture reads only. */
async function readOnly(): Promise<never> {
	throw forbidden("todo fixture: the list is read-only");
}

export default defineFacet((host) => {
	host.serve(
		TodoBoard,
		() => ({
			items: constant([...TASKS]),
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
		}),
		{ admit: () => constant(allow({})) },
	);
});
