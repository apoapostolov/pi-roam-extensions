// The todo pill, over the composer: a small Elanor chip centered above the field the person types in (declared from
// the session's composer, so it exists only while a session shows). It shows the list of the composer's conversation:
// the session's own list in the main conversation, and a subagent conversation's own list in its composer. Hovering or
// focusing it expands the pill into a panel above it, as wide as the composer; a click pins it for touch and keyboard,
// Escape or a press outside closes it.

import { Chip } from "@earendil-works/elanor-react";
import { type SessionId, uuidv7, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	createPortal,
	TaskAltIcon,
	useAction,
	useHeld,
	useMessages,
	usePageView,
} from "@earendil-works/pi-roam/v1/web";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type RefObject, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { TodoBoard, type TodoItem, type TodoStatus, TodoThreadBoard } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./todo.module.css";
import { todoProgress } from "./todo.ts";
import { TodoTasks } from "./todo-tasks.tsx";
import { useTodoSettings } from "./use-todo-settings.ts";

/** What the pill reads of the board: its tasks. */
const READ = ["items"] as const;

/** What the pill reads of the conversation it can send a priority to: nothing, only its Send methods. */
const NO_READ = [] as const;

/** How long the panel stays open after the pointer leaves the pill, to cross the gap onto the panel. */
const CLOSE_GRACE_MS = 140;

/** The gap between the pill and the composer below it, and between the panel and the pill, in pixels. */
const GAP = 6;

/** The least margin the panel and the pill keep from the viewport's sides, in pixels. */
const EDGE = 8;

/**
 * The composer panel the pill hangs over: the one around `marker`, the one in the nearest ancestor that holds only
 * that composer (the dock or side-panel container of a thread's composer), or the page's when no marker is given.
 */
function composerOf(marker?: RefObject<HTMLElement | null>): HTMLElement | undefined {
	const current = marker?.current;
	if (current != null && !current.isConnected) return undefined;
	if (current != null) {
		const own = current.closest<HTMLElement>("[data-composer]");
		if (own !== null) return own;
		let ancestor = current.parentElement;
		while (ancestor !== null) {
			const found = [...ancestor.querySelectorAll<HTMLElement>("[data-composer]")];
			if (found.length === 1) return found[0];
			if (found.length > 1) return undefined;
			ancestor = ancestor.parentElement;
		}
		return undefined;
	}
	return document.querySelector<HTMLElement>("[data-composer]") ?? undefined;
}

/**
 * The pill and its panel over `tasks`: collapsed to the count and the active label; hovered, focused or pinned it
 * expands into the task list. Nothing is drawn with no tasks left.
 */
export function TodoPillView({
	tasks,
	marker,
	busy,
	onImportant,
	onStatus,
	onCleanup,
	rowActions = true,
	projectManagement = false,
}: {
	readonly tasks: readonly TodoItem[];
	/** The hidden marker inside the composer's DOM: the composer around it is the pill's place. */
	readonly marker?: RefObject<HTMLElement | null>;
	/** Whether a board action is in flight; controls are disabled until it settles. */
	readonly busy?: boolean;
	/** Marks a task important or clears the mark; given, the rows draw the important button. */
	readonly onImportant?: (task: TodoItem) => void;
	/** Moves a task to another status; given, the rows draw status, cancel and reopen actions. */
	readonly onStatus?: (task: TodoItem, status: TodoStatus) => void;
	/** Clears completed tasks; given and there are completed tasks, the heading shows the cleanup action. */
	readonly onCleanup?: () => void;
	/** Whether the steer and status icon columns are drawn on task rows; on by default, off hides both. */
	readonly rowActions?: boolean;
	/** Whether Project Management is on: tags are drawn and story-point weights drive the progress bar. */
	readonly projectManagement?: boolean;
}) {
	const { t } = useMessages(messages);
	// Re-evaluate placement on page changes: the last session's composer may stay mounted but hidden while another
	// page shows, and the portal must not stay stuck above it.
	usePageView();
	const panelId = useId();
	const headingId = `${panelId}-heading`;
	const layer = useRef<HTMLDivElement>(null);
	const anchor = useRef<HTMLButtonElement>(null);
	const panel = useRef<HTMLElement>(null);
	const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const [pinned, setPinned] = useState(false);
	const [over, setOver] = useState(false);
	const [focused, setFocused] = useState(false);
	const expanded = pinned || over || focused;
	const shown = tasks.filter((item) => item.status !== "deleted");
	const done = shown.filter((item) => item.status === "completed").length;
	const progress = todoProgress(tasks, projectManagement);
	const current = shown.find((item) => item.status === "in_progress");
	const now = current === undefined ? "" : current.activeForm !== "" ? current.activeForm : current.subject;

	const cancelClose = useCallback(() => {
		const timer = closeTimer.current;
		if (timer !== undefined) {
			clearTimeout(timer);
			closeTimer.current = undefined;
		}
	}, []);
	const close = useCallback(() => {
		cancelClose();
		setPinned(false);
		setOver(false);
		setFocused(false);
	}, [cancelClose]);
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

	// Escape closes the panel from wherever the focus is, and a press outside the pill and the panel closes it too (a
	// pin is for touch and for a reader who moved the pointer away).
	useEffect(() => {
		if (!expanded) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || event.defaultPrevented) return;
			close();
		};
		const onPointerDown = (event: PointerEvent) => {
			const target = event.target instanceof Node ? event.target : null;
			if (target !== null && (anchor.current?.contains(target) || panel.current?.contains(target))) return;
			close();
		};
		window.addEventListener("keydown", onKeyDown);
		document.addEventListener("pointerdown", onPointerDown, true);
		return () => {
			window.removeEventListener("keydown", onKeyDown);
			document.removeEventListener("pointerdown", onPointerDown, true);
		};
	}, [expanded, close]);

	// The pill's place above the composer and the panel's above the pill, as wide as the composer: the pill centered
	// over the composer with GAP between them; the panel fixed above the pill, in the viewport and no taller than the
	// room above it. Closed, the panel is scaled from the pill's rectangle at its bottom centre, so it grows upward
	// out of the pill.
	const place = useCallback(() => {
		const composer = composerOf(marker);
		const root = layer.current;
		if (root === null) return;
		const hide = () => {
			if (root.hasAttribute("data-todo-placed")) root.removeAttribute("data-todo-placed");
			close();
		};
		const a = anchor.current;
		const p = panel.current;
		if (composer === undefined || a === null || p === null) {
			hide();
			return;
		}
		const rect = composer.getBoundingClientRect();
		const style = getComputedStyle(composer);
		if (
			rect.width <= 0 ||
			style.display === "none" ||
			style.visibility === "hidden" ||
			composer.closest("[inert]") !== null
		) {
			hide();
			return;
		}
		const width = Math.max(1, Math.min(rect.width, window.innerWidth - EDGE * 2));
		const left = Math.round(Math.max(EDGE, Math.min(rect.left, window.innerWidth - width - EDGE)));
		const center = Math.round(rect.left + rect.width / 2);
		const pillBottom = Math.round(window.innerHeight - rect.top + GAP);
		const pill = a.getBoundingClientRect();
		const pillWidth = Math.max(1, pill.width);
		const pillHeight = Math.max(1, pill.height);
		const panelBottom = pillBottom + pillHeight + GAP;
		const room = Math.max(160, window.innerHeight - panelBottom - EDGE);
		const origin = Math.min(width, Math.max(0, center - left));
		root.style.setProperty("--todo-pill-left", `${center}px`);
		root.style.setProperty("--todo-pill-bottom", `${pillBottom}px`);
		root.style.setProperty("--todo-left", `${left}px`);
		root.style.setProperty("--todo-width", `${width}px`);
		root.style.setProperty("--todo-bottom", `${panelBottom}px`);
		root.style.setProperty("--todo-max", `${room}px`);
		root.style.setProperty("--todo-origin", `${Math.round(origin)}px`);
		// Read the panel's height after its width and room are set (the read forces the layout they change).
		const height = Math.max(1, p.offsetHeight);
		root.style.setProperty("--todo-sx", `${Math.max(0.05, pillWidth / width)}`);
		root.style.setProperty("--todo-sy", `${Math.max(0.05, pillHeight / height)}`);
		root.dataset.todoPlaced = "";
	}, [marker, close]);
	useLayoutEffect(() => {
		place();
	});
	useEffect(() => {
		const composer = composerOf(marker);
		if (composer === undefined) return;
		const observer = new ResizeObserver(() => place());
		observer.observe(composer);
		// A modal screen over the coding app (Routines) marks the page under it inert without unmounting or hiding it;
		// watch that attribute so the portal above the page hides and comes back with the session screen.
		const inert = new MutationObserver(() => place());
		inert.observe(document.documentElement, {
			attributes: true,
			attributeFilter: ["inert"],
			subtree: true,
		});
		window.addEventListener("resize", place);
		window.visualViewport?.addEventListener("resize", place);
		return () => {
			observer.disconnect();
			inert.disconnect();
			window.removeEventListener("resize", place);
			window.visualViewport?.removeEventListener("resize", place);
		};
	}, [marker, place]);

	if (shown.length === 0) return null;
	return createPortal(
		// biome-ignore lint/a11y/noStaticElementInteractions: no control of its own; it closes when the focus leaves the pill and its panel.
		<div
			ref={layer}
			className={styles.layer}
			data-todo-layer=""
			onBlur={(event) => {
				const next = event.relatedTarget instanceof Node ? event.relatedTarget : null;
				if (next !== null && layer.current?.contains(next)) return;
				setFocused(false);
				if (next !== null) {
					setPinned(false);
					setOver(false);
				}
			}}
		>
			<Chip.Root
				ref={anchor}
				className={styles.pill}
				data-todo-pill=""
				data-open={expanded ? "" : undefined}
				aria-controls={panelId}
				aria-expanded={expanded}
				render={
					<button
						type="button"
						aria-label={t("chipLabel", done, shown.length, now)}
						onClick={() => {
							cancelClose();
							if (pinned) {
								setPinned(false);
								setFocused(false);
							} else {
								setPinned(true);
							}
						}}
						onFocus={() => {
							cancelClose();
							setFocused(true);
						}}
						onPointerEnter={holdOpen}
						onPointerLeave={scheduleClose}
					/>
				}
				variant="soft"
			>
				<Chip.Icon>
					<TaskAltIcon />
				</Chip.Icon>
				<Chip.Label className={styles.pillLabel}>
					<span className={styles.pillCount} data-todo-count="">
						{t("summary", done, shown.length)}
					</span>
					{now === "" ? null : (
						<span className={styles.pillNow} data-todo-now="">
							{now}
						</span>
					)}
					<span
						className={styles.pillProgress}
						data-todo-progress=""
						data-todo-progress-percent={progress.percent}
						data-todo-progress-done={progress.done}
						data-todo-progress-total={progress.total}
						role="progressbar"
						aria-label={t("progressLabel", progress.percent)}
						aria-valuemin={0}
						aria-valuemax={100}
						aria-valuenow={progress.percent}
					>
						<i style={{ inlineSize: `${progress.percent}%` }} />
					</span>
				</Chip.Label>
			</Chip.Root>
			<section
				ref={panel}
				id={panelId}
				aria-labelledby={headingId}
				className={styles.panel}
				data-todo-panel=""
				data-open={expanded ? "" : undefined}
				onPointerEnter={holdOpen}
				onPointerLeave={scheduleClose}
			>
				<TodoTasks
					tasks={tasks}
					headingId={headingId}
					busy={busy}
					onImportant={onImportant}
					onStatus={onStatus}
					onCleanup={onCleanup}
					rowActions={rowActions}
					projectManagement={projectManagement}
				/>
			</section>
		</div>,
		document.body,
	);
}

/**
 * Which list a composer's pill shows: the session's own list (`main`: the composer is the main conversation's, or no
 * conversation is named), a conversation's own thread list (`thread`), or none yet (`undefined`: the composer is in a
 * conversation and the session's main conversation is not known yet).
 */
export type PillList = { readonly kind: "main" } | { readonly kind: "thread"; readonly conversation: ConversationKey };

export function pillList(
	conversation: ConversationKey | undefined,
	main: ConversationKey | undefined,
): PillList | undefined {
	if (conversation === undefined) return { kind: "main" };
	if (main === undefined) return undefined;
	return conversation === main ? { kind: "main" } : { kind: "thread", conversation };
}

/**
 * The composer's todo pill: nothing until the board is held or while it has no tasks. It shows the list of the
 * composer's conversation: the session's own in the main conversation, a subagent conversation's own in its composer.
 * A press of a task's important button marks it important and sends that conversation's agent a priority message
 * (steered in if it is working).
 */
export function TodoPill({
	session,
	conversation,
	marker,
}: {
	readonly session: SessionId;
	/** The composer's conversation (`where.conversation`): its own list when it is not the session's main one. */
	readonly conversation?: ConversationKey | undefined;
	readonly marker?: RefObject<HTMLElement | null>;
}) {
	const mainHold = useMainConversation(session);
	const main = mainHold.kind === "ready" ? mainHold.main : undefined;
	const list = pillList(conversation, main);
	const mainList = list?.kind === "main";
	const thread = list?.kind === "thread" ? list.conversation : undefined;
	// Both holds are asked for; only the one of the list this composer shows is read (no list while either is loading).
	const mainBoard = useHeld(TodoBoard, mainList ? { session } : undefined, READ);
	const threadBoard = useHeld(
		TodoThreadBoard,
		thread === undefined ? undefined : { session, conversation: thread },
		READ,
	);
	// The list this composer shows: the thread's own when it has one, else the session's (loading until known).
	const hold = thread === undefined ? mainBoard : threadBoard;
	// The priority message goes to the conversation the person is writing in: the composer's, else the session's main.
	const agent = conversation ?? main;
	const feed = useHeld(AgentConversation, agent === undefined ? undefined : { session, conversation: agent }, NO_READ);
	const settings = useTodoSettings(session as unknown as WorkspaceId);
	const action = useAction();
	const { t } = useMessages(messages);
	const edit = hold.kind === "ready" ? hold.held.can.edit : undefined;
	const sender = feed.kind === "ready" ? feed.held.can.send : undefined;
	const onImportant = useCallback(
		(task: TodoItem) => {
			if (edit === undefined) return;
			const next = !task.important;
			void action.run(async (ctx) => {
				await edit.update({ id: task.id, important: next }, ctx);
				if (next && sender !== undefined) {
					await sender.submit(
						{
							parts: [t("priorityMessage", task.id, task.subject)],
							whenBusy: "steer",
							to: "agent",
							requestId: uuidv7(),
						},
						ctx,
					);
				}
			});
		},
		[action, edit, sender, t],
	);
	const onStatus = useCallback(
		(task: TodoItem, status: TodoStatus) => {
			if (edit === undefined) return;
			void action.run(async (ctx) => {
				await edit.update({ id: task.id, status }, ctx);
			});
		},
		[action, edit],
	);
	const onCleanup = useCallback(() => {
		if (edit === undefined) return;
		void action.run(async (ctx) => {
			await edit.cleanup({ statuses: ["completed"] }, ctx);
		});
	}, [action, edit]);
	if (hold.kind !== "ready") return null;
	const tasks = hold.held.data.items;
	if (!tasks.some((task) => task.status !== "deleted")) return null;
	return (
		<TodoPillView
			tasks={tasks}
			marker={marker}
			busy={action.pending}
			onImportant={edit === undefined ? undefined : onImportant}
			onStatus={edit === undefined ? undefined : onStatus}
			onCleanup={edit === undefined ? undefined : onCleanup}
			rowActions={settings?.rowActions !== false}
			projectManagement={settings?.projectManagement === true}
		/>
	);
}

/**
 * The session's composer part: a hidden marker in the composer's DOM (to find its composer) and the pill over it,
 * portalled onto the page.
 */
export function TodoPillMount({ where }: ComposerButtonProps) {
	const session = where.session;
	const marker = useRef<HTMLSpanElement>(null);
	if (session === undefined) return null;
	return (
		<>
			<span ref={marker} data-todo-mount="" hidden />
			<TodoPill session={session} conversation={where.conversation} marker={marker} />
		</>
	);
}
