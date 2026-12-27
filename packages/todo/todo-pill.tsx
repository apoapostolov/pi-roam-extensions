// The todo pill, above the chat: a small pill in the window's title bar (declared from the session's composer, so it
// exists only while a session shows). Hovering or focusing it expands the pill into a panel of the session's tasks,
// animated from the pill's own rectangle; a click pins it for touch and keyboard, Escape closes it. No sidebar.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { createPortal, TaskAltIcon, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { TodoBoard, type TodoItem } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./todo.module.css";
import { TodoTasks } from "./todo-tasks.tsx";

/** What the pill reads of the board: its tasks. */
const READ = ["items"] as const;

/** How long the panel stays open after the pointer leaves the pill, to cross the gap onto the panel. */
const CLOSE_GRACE_MS = 140;

/**
 * The pill and its panel over `tasks`: collapsed to the count and the active label; hovered, focused or pinned it
 * expands into the task list. Nothing is drawn with no tasks left.
 */
export function TodoPillView({ tasks }: { readonly tasks: readonly TodoItem[] }) {
	const { t } = useMessages(messages);
	const panelId = useId();
	const anchor = useRef<HTMLButtonElement>(null);
	const panel = useRef<HTMLDivElement>(null);
	const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const [pinned, setPinned] = useState(false);
	const [over, setOver] = useState(false);
	const [focused, setFocused] = useState(false);
	const expanded = pinned || over || focused;
	const shown = tasks.filter((item) => item.status !== "deleted");
	const done = shown.filter((item) => item.status === "completed").length;
	const current = shown.find((item) => item.status === "in_progress");
	const now = current === undefined ? "" : current.activeForm !== "" ? current.activeForm : current.subject;

	const cancelClose = useCallback(() => {
		const timer = closeTimer.current;
		if (timer !== undefined) {
			clearTimeout(timer);
			closeTimer.current = undefined;
		}
	}, []);
	const holdOpen = useCallback(() => {
		cancelClose();
		setOver(true);
	}, [cancelClose]);
	const scheduleClose = useCallback(() => {
		cancelClose();
		closeTimer.current = setTimeout(() => {
			closeTimer.current = undefined;
			setOver(false);
		}, CLOSE_GRACE_MS);
	}, [cancelClose]);
	useEffect(
		() => () => {
			const timer = closeTimer.current;
			if (timer !== undefined) clearTimeout(timer);
		},
		[],
	);

	// The panel's geometry from the pill's: fixed at the pill's top and left (kept in the viewport), scaled from the
	// pill's rectangle when closed to its own when open, so the pill itself seems to expand into it.
	const place = useCallback(() => {
		const a = anchor.current;
		const p = panel.current;
		if (a === null || p === null) return;
		const rect = a.getBoundingClientRect();
		const width = p.offsetWidth;
		const height = p.offsetHeight;
		const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
		p.style.setProperty("--todo-left", `${left}px`);
		p.style.setProperty("--todo-top", `${rect.bottom + 6}px`);
		p.style.setProperty("--todo-sx", `${Math.max(0.05, rect.width / Math.max(1, width))}`);
		p.style.setProperty("--todo-sy", `${Math.max(0.05, rect.height / Math.max(1, height))}`);
	}, []);
	useLayoutEffect(() => {
		place();
	});
	useEffect(() => {
		const onResize = () => place();
		window.addEventListener("resize", onResize);
		return () => window.removeEventListener("resize", onResize);
	}, [place]);

	if (shown.length === 0) return null;
	return (
		<>
			<button
				ref={anchor}
				type="button"
				className={styles.pill}
				data-todo-pill=""
				data-open={expanded ? "" : undefined}
				aria-expanded={expanded}
				aria-controls={panelId}
				aria-label={t("chipLabel", done, shown.length, now)}
				onClick={() => {
					cancelClose();
					if (pinned) {
						setPinned(false);
						setOver(false);
						setFocused(false);
						anchor.current?.blur();
					} else {
						setPinned(true);
					}
				}}
				onFocus={() => {
					cancelClose();
					setFocused(true);
				}}
				onBlur={() => setFocused(false)}
				onPointerEnter={holdOpen}
				onPointerLeave={scheduleClose}
				onKeyDown={(event) => {
					if (event.key !== "Escape") return;
					setPinned(false);
					setOver(false);
					setFocused(false);
					anchor.current?.blur();
				}}
			>
				<TaskAltIcon />
				<span className={styles.pillCount}>{t("summary", done, shown.length)}</span>
				{now === "" ? null : <span className={styles.pillNow}>{now}</span>}
			</button>
			{createPortal(
				<section
					ref={panel}
					id={panelId}
					aria-label={t("panelTitle")}
					className={styles.panel}
					data-todo-panel=""
					data-open={expanded ? "" : undefined}
					onPointerEnter={holdOpen}
					onPointerLeave={scheduleClose}
				>
					<TodoTasks tasks={tasks} />
				</section>,
				document.body,
			)}
		</>
	);
}

/** The session's todo pill: nothing until the board is held or while it has no tasks. */
export function TodoPill({ session }: { readonly session: SessionId }) {
	const hold = useHeld(TodoBoard, { session }, READ);
	if (hold.kind !== "ready") return null;
	const tasks = hold.held.data.items;
	if (!tasks.some((task) => task.status !== "deleted")) return null;
	return <TodoPillView tasks={tasks} />;
}

/** The session's composer part: declares the pill in the window's title bar, above the chat, and draws nothing inline. */
export function TodoPillMount({ where }: ComposerButtonProps) {
	const session = where.session;
	if (session === undefined) return null;
	return (
		<TitleBarItem id="apo.todo.pill">
			<TodoPill session={session} />
		</TitleBarItem>
	);
}
