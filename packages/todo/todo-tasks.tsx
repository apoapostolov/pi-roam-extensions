// The todo list's content: the heading, the cleanup action, every task with its status glyph, present-continuous
// label of what is in progress, what it waits on, who owns it, the important mark and status actions. Drawn in the
// pill's expanding panel; one line per task (the subject and its sublines share it, unless the subject is long enough
// for half a line), ellipsis instead of wrapping, Elanor's tokens only.

import { Button, IconButton } from "@earendil-works/elanor-react";
import {
	BoltIcon,
	CheckIcon,
	ChevronRightIcon,
	CloseIcon,
	RestartAltIcon,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { TodoItem, TodoStatus } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./todo.module.css";

/** The heading, cleanup action and the tasks in their stored order, tombstones left out. */
export function TodoTasks({
	tasks,
	headingId,
	busy = false,
	onImportant,
	onStatus,
	onCleanup,
}: {
	readonly tasks: readonly TodoItem[];
	/** The id the panel labels itself by; the heading carries it when given. */
	readonly headingId?: string;
	/** Whether a board action is in flight; controls are disabled until it settles. */
	readonly busy?: boolean;
	/** Marks `task` important (or clears the mark); given, the rows draw the important button. */
	readonly onImportant?: (task: TodoItem) => void;
	/** Moves `task` to `status`; given, the rows draw their status, cancel and reopen actions. */
	readonly onStatus?: (task: TodoItem, status: TodoStatus) => void;
	/** Clears completed tasks; given and there are completed tasks, the heading shows the cleanup action. */
	readonly onCleanup?: () => void;
}) {
	const { t } = useMessages(messages);
	const list = useRef<HTMLOListElement>(null);
	const shown = tasks.filter((item) => item.status !== "deleted");
	const showIds = shown.some((task) => task.blockedBy.length > 0);
	const status = (state: TodoStatus): string => {
		switch (state) {
			case "pending":
				return t("statusPending");
			case "in_progress":
				return t("statusInProgress");
			case "completed":
				return t("statusCompleted");
			case "cancelled":
				return t("statusCancelled");
			case "deleted":
				return t("statusDeleted");
		}
	};
	const done = shown.filter((item) => item.status === "completed").length;

	// A subject long enough for half the task's line pushes its sublines under it; shorter ones keep them after it.
	// Measured against the natural text width (`scrollWidth`), once before paint and again as the panel resizes.
	const sync = useCallback(() => {
		const root = list.current;
		if (root === null) return;
		for (const line of root.querySelectorAll<HTMLElement>("[data-todo-line]")) {
			const subject = line.querySelector<HTMLElement>("[data-todo-subject]");
			const row = line.closest<HTMLElement>("[data-todo-item]");
			if (subject === null || row === null) continue;
			const long = line.clientWidth > 0 && subject.scrollWidth >= line.clientWidth / 2;
			const stacked = row.hasAttribute("data-todo-stack");
			if (long && !stacked) row.dataset.todoStack = "";
			else if (!long && stacked) delete row.dataset.todoStack;
		}
	}, []);
	useLayoutEffect(() => {
		sync();
	});
	useEffect(() => {
		const root = list.current;
		if (root === null) return;
		const observer = new ResizeObserver(sync);
		observer.observe(root);
		return () => observer.disconnect();
	}, [sync]);

	return (
		<div
			className={styles.tasks}
			data-todo-tasks=""
			data-todo-actions={onImportant === undefined ? undefined : ""}
			data-todo-status-actions={onStatus === undefined ? undefined : ""}
			data-todo-busy={busy ? "" : undefined}
			aria-busy={busy || undefined}
		>
			<div className={styles.headingRow}>
				<h2 id={headingId} className={styles.heading} data-todo-heading="">
					{t("heading", done, shown.length)}
				</h2>
				{onCleanup === undefined || done === 0 ? null : (
					<Button
						className={styles.cleanup}
						density="compact"
						hierarchy="tertiary"
						data-todo-cleanup=""
						disabled={busy}
						onClick={onCleanup}
						type="button"
					>
						{t("cleanupCompleted", done)}
					</Button>
				)}
			</div>
			{shown.length === 0 ? (
				<span className={styles.empty} data-todo-empty="">
					{t("empty")}
				</span>
			) : (
				<ol ref={list} className={styles.list}>
					{shown.map((task) => {
						const now = task.status === "in_progress" ? task.activeForm : "";
						const meta = [
							...(task.status === "cancelled" && task.cancelReason !== ""
								? [t("cancelReason", task.cancelReason)]
								: []),
							...(task.blockedBy.length === 0
								? []
								: [t("blockedBy", task.blockedBy.map((id) => `#${id}`).join(", "))]),
							...(task.owner === "" ? [] : [t("owner", task.owner)]),
						].join(" · ");
						const hasSubline = now !== "" || meta !== "";
						const closed = task.status === "completed" || task.status === "cancelled";
						return (
							<li
								key={task.id}
								className={styles.task}
								data-todo-item={task.id}
								data-status={task.status}
								data-important={task.important ? "" : undefined}
							>
								<span className={styles.glyph} data-status={task.status} aria-hidden="true">
									{task.status === "completed" ? <CheckIcon /> : null}
								</span>
								<span className={styles.taskLine} data-todo-line="">
									{showIds ? (
										<span className={styles.taskId} data-todo-task-id={task.id}>
											#{task.id}
										</span>
									) : null}
									<span className={styles.subject} data-todo-subject="" data-done={closed ? "" : undefined}>
										{task.subject}
									</span>
									{hasSubline ? (
										<span className={styles.sublines} data-todo-sublines="">
											{now === "" ? null : <span data-todo-active="">{now}</span>}
											{now !== "" && meta !== "" ? (
												<span className={styles.separator} aria-hidden="true">
													·
												</span>
											) : null}
											{meta}
										</span>
									) : null}
								</span>
								{onImportant === undefined ? null : (
									<span className={styles.steerCell}>
										{closed ? null : (
											<IconButton
												aria-label={t(task.important ? "priorityUnmark" : "priorityMark", task.subject)}
												title={t(task.important ? "priorityUnmark" : "priorityMark", task.subject)}
												aria-pressed={task.important}
												className={styles.steer}
												data-todo-important={task.important ? "true" : "false"}
												density="compact"
												disabled={busy}
												hierarchy="tertiary"
												onClick={() => onImportant(task)}
											>
												<BoltIcon />
											</IconButton>
										)}
									</span>
								)}
								{onStatus === undefined ? null : (
									<span className={styles.actionsCell}>
										{task.status === "pending" ? (
											<IconButton
												aria-label={t("startTask", task.subject)}
												title={t("startTask", task.subject)}
												className={styles.action}
												data-todo-status-action="start"
												density="compact"
												disabled={busy}
												hierarchy="tertiary"
												onClick={() => onStatus(task, "in_progress")}
											>
												<ChevronRightIcon />
											</IconButton>
										) : null}
										{task.status === "in_progress" ? (
											<IconButton
												aria-label={t("completeTask", task.subject)}
												title={t("completeTask", task.subject)}
												className={styles.action}
												data-todo-status-action="complete"
												density="compact"
												disabled={busy}
												hierarchy="tertiary"
												onClick={() => onStatus(task, "completed")}
											>
												<CheckIcon />
											</IconButton>
										) : null}
										{closed ? (
											<IconButton
												aria-label={t("reopenTask", task.subject)}
												title={t("reopenTask", task.subject)}
												className={styles.action}
												data-todo-status-action="reopen"
												density="compact"
												disabled={busy}
												hierarchy="tertiary"
												onClick={() => onStatus(task, "pending")}
											>
												<RestartAltIcon />
											</IconButton>
										) : null}
										{task.status === "pending" || task.status === "in_progress" ? (
											<IconButton
												aria-label={t("cancelTask", task.subject)}
												title={t("cancelTask", task.subject)}
												className={styles.action}
												data-todo-status-action="cancel"
												density="compact"
												disabled={busy}
												hierarchy="tertiary"
												onClick={() => onStatus(task, "cancelled")}
											>
												<CloseIcon />
											</IconButton>
										) : null}
									</span>
								)}
								<span className={styles.status} data-status={task.status} data-todo-status="">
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
