// A session's todo list as the panel counts it: how many tasks are done of how many, from the tasks the todo plugin
// (`apo.todo`) holds. Pure: the panel and the tests share it.

/** What the panel counts of a todo list: its completed tasks and the tasks there are. */
export type TodoTally = { readonly done: number; readonly total: number };

/** One task, as far as the panel looks at it: its status. */
export type TodoTask = { readonly status: string };

/**
 * `tasks` counted: completed of the tasks that are neither cancelled nor deleted (the todo plugin's own rule for its
 * pill); none when there is no task to count.
 */
export function todoTally(tasks: readonly TodoTask[]): TodoTally | undefined {
	let done = 0;
	let total = 0;
	for (const task of tasks) {
		if (task.status === "cancelled" || task.status === "deleted") continue;
		total += 1;
		if (task.status === "completed") done += 1;
	}
	return total === 0 ? undefined : { done, total };
}
