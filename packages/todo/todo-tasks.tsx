// The todo list's content: the heading, the cleanup action, every task with its status glyph, present-continuous
// label of what is in progress, what it waits on, who owns it, the important mark and status actions. Drawn in the
// pill's expanding panel; one line per task (the subject and its sublines stay on it whenever their measured text
// fits beside the icons shown, moving the sublines under only when it does not), ellipsis instead of wrapping,
// Elanor's tokens only.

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

/** The natural rendered width of an element's text, even while its flex box is squeezed or positioned out of flow. */
function textWidth(el: Element | null): number {
	if (el === null) return 0;
	const range = document.createRange();
	range.selectNodeContents(el);
	return range.getBoundingClientRect().width;
}

/** The heading, cleanup action and the tasks in their stored order, tombstones left out. */
export function TodoTasks({
	tasks,
	headingId,
	busy = false,
	onImportant,
	onStatus,
	onCleanup,
	rowActions = true,
	projectManagement = false,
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
	/** Whether the steer and status icon columns are drawn; on by default, off hides both columns. */
	readonly rowActions?: boolean;
	/** Whether Project Management is on: leading tag pills are drawn; off hides them. */
	readonly projectManagement?: boolean;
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
	const important = rowActions ? onImportant : undefined;
	const statusAction = rowActions ? onStatus : undefined;

	// Subline placement uses the natural text widths beside the icons this row actually shows, so fewer icons leave
	// more room for the same subject and subline to stay on one line. Measured before paint and on resize.
	const sync = useCallback(() => {
		const root = list.current;
		if (root === null) return;
		for (const line of root.querySelectorAll<HTMLElement>("[data-todo-line]")) {
			const row = line.closest<HTMLElement>("[data-todo-item]");
			const subject = line.querySelector<HTMLElement>("[data-todo-subject]");
			const sublines = line.querySelector<HTMLElement>("[data-todo-sublines]");
			if (row === null || subject === null) continue;
			// Leading tag pills keep their natural size until the group would overflow; then collapse from the end
			// into a +N counter so the line stays one line and the subject gets the remaining width.
			const tags = line.querySelector<HTMLElement>("[data-todo-tags]");
			if (tags !== null) {
				const pills = [...tags.querySelectorAll<HTMLElement>("[data-todo-tag]")];
				const more = tags.querySelector<HTMLElement>("[data-todo-tag-more]");
				for (const pill of pills) {
					pill.hidden = false;
					pill.style.maxInlineSize = "";
				}
				if (more !== null) more.hidden = true;
				let visible = pills.length;
				let hiddenCount = 0;
				while (tags.scrollWidth > tags.clientWidth + 0.5 && visible > 1) {
					visible -= 1;
					pills[visible]!.hidden = true;
					hiddenCount = pills.length - visible;
					if (more !== null) {
						more.hidden = false;
						more.textContent = `+${hiddenCount}`;
					}
				}
				if (hiddenCount === 0 && more !== null) more.hidden = true;
				if (tags.scrollWidth > tags.clientWidth + 0.5) {
					const gap = Number.parseFloat(getComputedStyle(tags).columnGap) || 0;
					const extra = hiddenCount > 0 && more !== null ? more.getBoundingClientRect().width + gap : 0;
					const cap = `${Math.max(0, tags.clientWidth - extra)}px`;
					for (const pill of pills) if (!pill.hidden) pill.style.maxInlineSize = cap;
				}
			}
			const stacked = row.hasAttribute("data-todo-stack");
			if (sublines === null) {
				if (stacked) delete row.dataset.todoStack;
				continue;
			}
			if (line.clientWidth <= 0) continue;
			const id = line.querySelector<HTMLElement>("[data-todo-task-id]");
			const separator = line.querySelector<HTMLElement>("[data-todo-separator]");
			const gap = Number.parseFloat(getComputedStyle(line).columnGap) || 0;
			const tagsWidth = tags === null ? 0 : tags.getBoundingClientRect().width;
			const parts = [
				...(tagsWidth > 0 ? [tagsWidth] : []),
				...(id === null ? [] : [textWidth(id)]),
				textWidth(subject),
				textWidth(separator),
				textWidth(sublines),
			];
			const needed = parts.reduce((sum, width) => sum + width, 0) + gap * (parts.length - 1);
			const stack = needed > line.clientWidth + 0.5;
			if (stack && !stacked) row.dataset.todoStack = "";
			else if (!stack && stacked) delete row.dataset.todoStack;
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
			data-todo-actions={important === undefined ? undefined : ""}
			data-todo-status-actions={statusAction === undefined ? undefined : ""}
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
						const icons =
							(important !== undefined && !closed ? 1 : 0) + (statusAction === undefined ? 0 : closed ? 1 : 2);
						return (
							<li
								key={task.id}
								className={styles.task}
								data-todo-item={task.id}
								data-status={task.status}
								data-important={task.important ? "" : undefined}
								data-todo-icons={icons}
							>
								<span className={styles.glyph} data-status={task.status} aria-hidden="true">
									{task.status === "completed" ? <CheckIcon /> : null}
								</span>
								<span className={styles.taskLine} data-todo-line="">
									{projectManagement && task.tags.length > 0 ? (
										<span className={styles.tags} data-todo-tags="">
											{task.tags.map((tag, index) => (
												<span
													key={`${tag.name}-${index}`}
													className={styles.tag}
													data-todo-tag={tag.name}
													data-todo-tag-weight={tag.weight}
													title={`${tag.name} · ×${tag.weight}`}
												>
													{tag.name}
												</span>
											))}
											<span className={`${styles.tag} ${styles.tagMore}`} data-todo-tag-more="" hidden>
												+0
											</span>
										</span>
									) : null}
									{showIds ? (
										<span className={styles.taskId} data-todo-task-id={task.id}>
											#{task.id}
										</span>
									) : null}
									<span className={styles.subject} data-todo-subject="" data-done={closed ? "" : undefined}>
										{task.subject}
									</span>
									{hasSubline ? (
										<span className={styles.inlineSeparator} data-todo-separator="" aria-hidden="true">
											·
										</span>
									) : null}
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
								{important === undefined || closed ? null : (
									<span className={styles.steerCell}>
										<IconButton
											aria-label={t(task.important ? "priorityUnmark" : "priorityMark", task.subject)}
											title={t(task.important ? "priorityUnmark" : "priorityMark", task.subject)}
											aria-pressed={task.important}
											className={styles.steer}
											data-todo-important={task.important ? "true" : "false"}
											density="compact"
											disabled={busy}
											hierarchy="tertiary"
											onClick={() => important(task)}
										>
											<BoltIcon />
										</IconButton>
									</span>
								)}
								{statusAction === undefined ? null : (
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
												onClick={() => statusAction(task, "in_progress")}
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
												onClick={() => statusAction(task, "completed")}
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
												onClick={() => statusAction(task, "pending")}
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
												onClick={() => statusAction(task, "cancelled")}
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
