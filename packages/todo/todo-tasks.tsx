// The todo list's content: the heading and every task with its status glyph, the present-continuous label of what is
// in progress, what it waits on and who owns it. Drawn in the pill's expanding panel; fine type, Elanor's tokens only.

import { CheckIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { TodoItem, TodoStatus } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./todo.module.css";

/** The heading and the tasks in their stored order, tombstones left out. */
export function TodoTasks({ tasks }: { readonly tasks: readonly TodoItem[] }) {
	const { t } = useMessages(messages);
	const shown = tasks.filter((item) => item.status !== "deleted");
	const status = (state: TodoStatus): string => {
		switch (state) {
			case "pending":
				return t("statusPending");
			case "in_progress":
				return t("statusInProgress");
			case "completed":
				return t("statusCompleted");
			case "deleted":
				return t("statusDeleted");
		}
	};
	const done = shown.filter((item) => item.status === "completed").length;
	return (
		<div className={styles.tasks} data-todo-tasks="">
			<span className={styles.heading} data-todo-heading="">
				{t("heading", done, shown.length)}
			</span>
			{shown.length === 0 ? (
				<span className={styles.empty} data-todo-empty="">
					{t("empty")}
				</span>
			) : (
				<ol className={styles.list}>
					{shown.map((task) => {
						const now = task.status === "in_progress" ? task.activeForm : "";
						return (
							<li key={task.id} className={styles.task} data-todo-item={task.id} data-status={task.status}>
								<span className={styles.glyph} data-status={task.status} aria-hidden="true">
									{task.status === "completed" ? <CheckIcon /> : null}
								</span>
								<span className={styles.taskBody}>
									<span className={styles.subject} data-done={task.status === "completed" ? "" : undefined}>
										{task.subject}
									</span>
									{now === "" ? null : <span className={styles.active}>{now}</span>}
									{task.blockedBy.length === 0 ? null : (
										<span className={styles.meta}>
											{t("blockedBy", task.blockedBy.map((id) => `#${id}`).join(", "))}
										</span>
									)}
									{task.owner === "" ? null : <span className={styles.meta}>{t("owner", task.owner)}</span>}
								</span>
								<span className={styles.status} data-status={task.status}>
									{status(task.status)}
								</span>
							</li>
						);
					})}
				</ol>
			)}
		</div>
	);
}
