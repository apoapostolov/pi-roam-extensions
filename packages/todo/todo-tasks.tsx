// The todo list's content: the heading, the cleanup action, every task with its drag handle, status glyph, present-continuous
// label of what is in progress, what it waits on, who owns it, the important mark and status actions. Drawn in the
// pill's expanding panel; one line per task (the subject and its sublines share it, unless the subject is long enough
// for half a line), ellipsis instead of wrapping, Elanor's tokens only.

import { Button, IconButton } from "@earendil-works/elanor-react";
import {
	BoltIcon,
	CheckIcon,
	ChevronRightIcon,
	CloseIcon,
	MenuIcon,
	RestartAltIcon,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { type DragEvent, type KeyboardEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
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
	onReorder,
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
	/** Sets every non-deleted task's new id order; given, the rows can be dragged and reordered by keyboard. */
	readonly onReorder?: (ids: readonly number[]) => void;
	/** Clears completed tasks; given and there are completed tasks, the heading shows the cleanup action. */
	readonly onCleanup?: () => void;
}) {
	const { t } = useMessages(messages);
	const list = useRef<HTMLOListElement>(null);
	const dragId = useRef<number | null>(null);
	const [dragging, setDragging] = useState<number | null>(null);
	const shown = tasks.filter((item) => item.status !== "deleted");
	const ids = shown.map((task) => task.id);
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

	/** Reorders `moveId` before or after `targetId`, or one step when `step` is minimal. */
	const moveTask = useCallback(
		(moveId: number, targetId: number, after: boolean) => {
			if (onReorder === undefined || moveId === targetId) return;
			const from = ids.indexOf(moveId);
			const target = ids.indexOf(targetId);
			if (from < 0 || target < 0) return;
			const next = ids.filter((id) => id !== moveId);
			const at = next.indexOf(targetId);
			next.splice(after ? at + 1 : at, 0, moveId);
			if (next.every((id, index) => id === ids[index])) return;
			onReorder(next);
		},
		[ids, onReorder],
	);
	const stepTask = useCallback(
		(taskId: number, step: -1 | 1) => {
			if (onReorder === undefined) return;
			const at = ids.indexOf(taskId);
			const swap = at + step;
			if (at < 0 || swap < 0 || swap >= ids.length) return;
			const next = [...ids];
			next[at] = ids[swap]!;
			next[swap] = taskId;
			onReorder(next);
		},
		[ids, onReorder],
	);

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
			data-todo-reorder={onReorder === undefined ? undefined : ""}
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
								data-dragging={dragging === task.id ? "" : undefined}
								draggable={onReorder === undefined ? undefined : true}
								onDragStart={
									onReorder === undefined || busy
										? undefined
										: (event: DragEvent<HTMLLIElement>) => {
												dragId.current = task.id;
												setDragging(task.id);
												if (event.dataTransfer !== null) {
													event.dataTransfer.effectAllowed = "move";
													event.dataTransfer.setData("text/plain", String(task.id));
												}
											}
								}
								onDragOver={
									onReorder === undefined || busy
										? undefined
										: (event: DragEvent<HTMLLIElement>) => {
												if (dragId.current === null || dragId.current === task.id) return;
												event.preventDefault();
												if (event.dataTransfer !== null) event.dataTransfer.dropEffect = "move";
											}
								}
								onDrop={
									onReorder === undefined || busy
										? undefined
										: (event: DragEvent<HTMLLIElement>) => {
												event.preventDefault();
												const raw = dragId.current ?? Number(event.dataTransfer?.getData("text/plain"));
												const moved = Number.isInteger(raw) && raw > 0 ? raw : null;
												dragId.current = null;
												setDragging(null);
												if (moved === null || moved === task.id) return;
												const rect = event.currentTarget.getBoundingClientRect();
												moveTask(moved, task.id, event.clientY >= rect.top + rect.height / 2);
											}
								}
								onDragEnd={
									onReorder === undefined
										? undefined
										: () => {
												dragId.current = null;
												setDragging(null);
											}
								}
							>
								{onReorder === undefined ? null : (
									<span className={styles.dragCell}>
										<IconButton
											aria-label={t("reorderTask", task.subject)}
											className={styles.dragHandle}
											data-todo-reorder={task.id}
											density="compact"
											disabled={busy}
											hierarchy="tertiary"
											onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
												if (event.key === "ArrowUp") {
													event.preventDefault();
													stepTask(task.id, -1);
												} else if (event.key === "ArrowDown") {
													event.preventDefault();
													stepTask(task.id, 1);
												}
											}}
										>
											<MenuIcon />
										</IconButton>
									</span>
								)}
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
