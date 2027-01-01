// Drag to move: dragging a session row in the coding app's rail onto a project (or nested place), a session in
// another project, or the rail's own top level moves it there. The coding plugin draws the rail and its rows; this
// plugin contributes a header section that draws nothing and listens to the rail's own drag and drop:
//
// - The rail's rows are links (draggable by the browser) whose own drag already carries a mention for the composer.
//   This plugin adds its own drag type (`MOVE_DRAG_TYPE`, the session's id) and overrides the drag image with the row
//   as a lifted card, leaving the mention drag untouched: dropped on the composer it still becomes a mention chip;
//   dropped on the rail it moves the session.
// - A drop target is resolved from the DOM under the pointer: a place row is that place; a session row or a thing
//   row in a place is the place holding it (a session holds nothing); the rail's top level, the caretaker Sessions
//   heading and the blank rail below the tree are the root. A pointer over another plugin's section (Archive,
//   Projects, ...) is no target at all.
// - The move's own rules are the server's: `useMoveRead` holds the move's preview for the destination under the
//   pointer. Its refusal is shown in the badge as the server words it; while it loads the drop waits; when it says
//   something stays behind (inherited things, people, group uses, choices) a drop reviews the loss in a dialog
//   before moving. A valid drop runs the move through the parent's `Workspace` (`useMove`) and the kinds' default
//   follow-up options, as the Move dialog does.
// - Polish: a collapsed place springs open after a short dwell, the rail auto-scrolls near its edges while a drag is
//   live, already-where-it-is targets are refused locally (no request), the badge follows the pointer with the
//   destination and the reason it cannot go there, and every result is announced in a status chip.
//
// The overlay, its highlight, the badge, the confirmation dialog and the status toast are portaled to the body with
// pointer events off (the dialog excepted), so they never take a drop or a hover from the rail beneath them.

import { Button, Chip, Stack } from "@earendil-works/elanor-react";
import type { KindName, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	CheckRow,
	createPortal,
	ErrorIcon,
	useAction,
	useMessages,
	useMessageText,
	useNames,
	useWorkspace,
	WarningIcon,
} from "@earendil-works/pi-roam/v1/web";
import type { CodingRailSection, RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { useMove, useMoveRead } from "@earendil-works/pi-roam/v1/web/kit";
import {
	type CSSProperties,
	useCallback,
	useEffect,
	useEffectEvent,
	useId,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { MOVE_DRAG_TYPE } from "./contract.ts";
import styles from "./drag-to-move.module.css";
import { accepts, type DropDestination, judge, type PreviewSummary, type Verdict } from "./drop.ts";
import { messages } from "./messages.ts";
import { dragToMovePlugin } from "./plugin.ts";
import { skipsConfirm, useDragToMoveSettings } from "./use-settings.ts";

/** What a workspace read reads: its facts (name, kind, parent, presence). */
const INFO = ["info"] as const;

/** How near a rail edge (px) the pointer scrolls it while a drag is live. */
const SCROLL_EDGE = 44;
/** How much the rail scrolls each frame at the edge (px). */
const SCROLL_STEP = 12;
/** How long a collapsed place under the pointer waits before it springs open (ms). */
const EXPAND_MS = 550;

/** Where the drag came from: its session and the name its row showed. */
type Source = { readonly workspace: WorkspaceId; readonly name: string };

/** A point of the viewport. */
type Point = { readonly x: number; readonly y: number };

/** A rectangle of the viewport (a row's line, or the rail's scroll area for the root). */
type Rect = { readonly left: number; readonly top: number; readonly width: number; readonly height: number };

/**
 * A raw target from the DOM: a known destination workspace (place, session's parent, nested level or the root), or a
 * pinned session whose parent is read from its own facts (its pinned row carries no level).
 */
type RawTarget =
	| {
			readonly kind: "workspace";
			readonly workspace: WorkspaceId;
			readonly row: HTMLElement | null;
			readonly root: boolean;
			readonly leaf: boolean;
			readonly fallback: string;
	  }
	| {
			readonly kind: "session";
			readonly session: WorkspaceId;
			readonly row: HTMLElement | null;
			readonly fallback: string;
	  };

/** The hover state: the raw target, where the pointer is and where to draw its highlight. */
type Hover = { readonly raw: RawTarget; readonly point: Point; readonly rect: Rect };

/** The drop's phases: dragging, waiting for the preview once dropped, confirming what stays behind, moving. */
type Phase = "drag" | "reading" | "confirm" | "moving";

/** A status line and its tone. */
type Status = { readonly text: string; readonly tone: "positive" | "warning" | "negative" };

/** A workspace's display name in the rail: its own name read through the names, or a fallback. */
type Destination =
	| { readonly known: false; readonly fallback: string }
	| {
			readonly known: true;
			readonly workspace: WorkspaceId;
			readonly root: boolean;
			readonly leaf: boolean;
			readonly fallback: string;
	  };

type MoveRead = ReturnType<typeof useMoveRead>;
type ReadyRead = Extract<MoveRead, { kind: "ready" }>;
type Offer = ReadyRead["offers"][number];
type Report = ReadyRead["report"];

/** The rail's name of a row (its visible row name), or "". */
function nameOf(row: Element | null): string {
	if (row === null) return "";
	return row.querySelector("[data-coding-row-name]")?.textContent?.trim() ?? "";
}

/** The line of a row (the link's parent, one lined row), or the row itself when there is no link. */
function lineOf(row: Element | null): HTMLElement | null {
	if (row === null) return null;
	const link = row.querySelector("[data-coding-row]") ?? row.querySelector("a");
	return (link?.parentElement as HTMLElement | null | undefined) ?? (row as HTMLElement);
}

/** The place row below `root` for `workspace`, in the rail's tree. */
function placeRow(places: Element, workspace: WorkspaceId): HTMLElement | null {
	for (const row of places.querySelectorAll<HTMLElement>('li[data-coding-item-of="place"]')) {
		if (row.getAttribute("data-coding-item") === workspace) return row;
	}
	return null;
}

/** The scroll area of the rail that holds `element` (or `element` itself is). */
function scrollerOf(element: Element | null): HTMLElement | null {
	return element === null ? null : element.closest<HTMLElement>("[data-coding-rail-scroll]");
}

/** The caretaker Sessions heading (the root's sessions group), when one is drawn and visible. */
function caretakerAnchor(rail: HTMLElement): HTMLElement | null {
	for (const candidate of [
		rail.querySelector<HTMLElement>("[data-caretaker-sessions]"),
		rail.querySelector<HTMLElement>('[data-coding-section="apo.caretaker.sessions"]'),
	]) {
		if (candidate !== null && candidate.getBoundingClientRect().height > 0) return candidate;
	}
	return null;
}

/** The line of the row under a pointer (a place, a session or a thing), when there is one. */
function rowLineAt(target: Element): HTMLElement | null {
	const row = target.closest("li");
	return row === null ? null : lineOf(row);
}

/**
 * The root destination: the caretaker Sessions heading when one is drawn, else the anchor (the row or area under
 * the pointer), else the rail tree area; never the whole sidebar.
 */
function rootTarget(rail: HTMLElement, root: WorkspaceId, anchor?: HTMLElement | null): RawTarget {
	const row = anchor ?? caretakerAnchor(rail) ?? rail.querySelector<HTMLElement>("[data-coding-places]") ?? rail;
	return { kind: "workspace", workspace: root, row, root: true, leaf: false, fallback: "" };
}

/**
 * Resolves `target` inside the rail to what dropping there would do, or `null` where nothing is taken (another
 * plugin's section, the rail's top controls).
 */
function resolveRaw(target: Element, root: WorkspaceId): RawTarget | null {
	const rail = target.closest<HTMLElement>("[data-coding-rail]");
	if (rail === null) {
		// The blank area of the rail's own scroll box (below the tree): the root.
		const scroller = target.closest<HTMLElement>("[data-coding-rail-scroll]");
		if (scroller === null) return null;
		const inside = scroller.querySelector<HTMLElement>("[data-coding-rail]");
		return inside === null ? null : rootTarget(inside, root);
	}
	const places = target.closest<HTMLElement>("[data-coding-places]");
	if (places !== null) {
		const level = target.closest<HTMLElement>("[data-coding-level]");
		const levelWorkspace = level?.getAttribute("data-coding-level") as WorkspaceId | null | undefined;
		// A pointer on the places nav itself (between the label and the tree): the root.
		if (level === null || level === undefined || levelWorkspace === null || levelWorkspace === undefined) {
			return rootTarget(rail, root);
		}
		const row = target.closest<HTMLElement>("li[data-coding-item-of]");
		const direct = row !== null && row.closest("[data-coding-level]") === level;
		if (direct && row !== null) {
			const itemOf = row.getAttribute("data-coding-item-of");
			const own = row.getAttribute("data-coding-item") as WorkspaceId | null;
			if (own === null) return null;
			if (itemOf === "place") {
				return {
					kind: "workspace",
					workspace: own,
					row: lineOf(row),
					root: own === root,
					leaf: false,
					fallback: nameOf(row),
				};
			}
			// A session's row: dropping on it puts the moved session in the same place (its parent level).
			if (levelWorkspace === root) return rootTarget(rail, root, caretakerAnchor(rail) ?? lineOf(row));
			const parentRow = placeRow(places, levelWorkspace);
			return {
				kind: "workspace",
				workspace: levelWorkspace,
				row: lineOf(parentRow) ?? lineOf(row),
				root: false,
				leaf: false,
				fallback: nameOf(parentRow),
			};
		}
		// Inside a level's content that is not a direct workspace row: the level itself is the place it means
		// (a project's things, fold line, empty note; a session's own things are a leaf and refused).
		const owner = level.parentElement?.closest<HTMLElement>("li[data-coding-item-of]") ?? null;
		const leaf = owner?.getAttribute("data-coding-item-of") === "session";
		if (levelWorkspace === root) return rootTarget(rail, root, caretakerAnchor(rail) ?? rowLineAt(target));
		const ownerRow = owner ?? placeRow(places, levelWorkspace);
		return {
			kind: "workspace",
			workspace: levelWorkspace,
			row: lineOf(ownerRow),
			root: false,
			leaf,
			fallback: nameOf(ownerRow),
		};
	}
	// Pinned sessions: a pinned row's parent is read from its facts, not from the DOM.
	const pinned = target.closest<HTMLElement>("[data-coding-pinned]");
	if (pinned !== null) {
		const item = target.closest<HTMLElement>("li[data-coding-pinned-item]");
		const session = item?.getAttribute("data-coding-pinned-item") as WorkspaceId | null | undefined;
		if (item === null || item === undefined || session === null || session === undefined) return null;
		return { kind: "session", session, row: lineOf(item), fallback: nameOf(item) };
	}
	// The caretaker Sessions heading (the root's sessions): dropping on it, or anywhere in its section, is the root.
	const section = target.closest("[data-coding-section]");
	const caretaker = target.closest<HTMLElement>("[data-caretaker-sessions]");
	if (
		caretaker !== null ||
		target.closest("[data-caretaker-sessions-toggle]") !== null ||
		section?.getAttribute("data-coding-section") === "apo.caretaker.sessions"
	) {
		return rootTarget(rail, root, caretaker ?? (section as HTMLElement | null) ?? undefined);
	}
	// A section of another plugin (Archive, Projects, Routines, ...) takes no drop.
	if (section !== null) return null;
	// The rail's own top controls (New, Search) take none; the gaps of the browse area are the root.
	if (target.closest("[data-coding-rail-actions]") !== null) return null;
	if (target === rail || target.closest("[data-coding-browse]") !== null) {
		return rootTarget(rail, root);
	}
	return null;
}

/** The rectangle to highlight for a target: its row's line, or the scroll area for the root. */
function rectOf(raw: RawTarget): Rect | null {
	const element = raw.row;
	if (element === null || !element.isConnected) return null;
	const box = element.getBoundingClientRect();
	if (box.width <= 0 || box.height <= 0) return null;
	return { left: box.left, top: box.top, width: box.width, height: box.height };
}

/** Whether two raw targets name the same destination. */
function sameTarget(a: RawTarget, b: RawTarget): boolean {
	if (a.kind !== b.kind) return false;
	if (a.kind === "session" && b.kind === "session") return a.session === b.session && a.row === b.row;
	if (a.kind === "workspace" && b.kind === "workspace") {
		return a.workspace === b.workspace && a.row === b.row && a.root === b.root && a.leaf === b.leaf;
	}
	return false;
}

/** Makes the dragging row's ghost image: a lifted copy of the row (or a plain name pill when there is no line). */
function setGhostImage(data: DataTransfer, line: HTMLElement | null, name: string): void {
	const box = line?.getBoundingClientRect();
	const width = Math.max(140, Math.min(box?.width ?? 220, 320));
	const height = box?.height ?? 32;
	let ghost: HTMLElement;
	if (line !== null) {
		ghost = line.cloneNode(true) as HTMLElement;
		for (const control of ghost.querySelectorAll("button, input, textarea, select")) control.remove();
		for (const marked of ghost.querySelectorAll("[data-coding-row]")) {
			marked.removeAttribute("href");
			marked.removeAttribute("data-coding-row");
		}
	} else {
		ghost = document.createElement("div");
		ghost.textContent = name;
	}
	ghost.classList.add(styles.ghost);
	ghost.setAttribute("aria-hidden", "true");
	ghost.inert = true;
	ghost.removeAttribute("data-coding-row");
	ghost.dataset.dragMoveGhost = "";
	ghost.style.inlineSize = `${width}px`;
	ghost.style.blockSize = `${height}px`;
	document.body.append(ghost);
	data.setDragImage(ghost, Math.min(22, width / 2), Math.round(height / 2));
	window.setTimeout(() => ghost.remove(), 0);
}

/** The plugin's rail section: a header slot that draws nothing (its drag listening is on the document). */
export function DragToMove({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const skipConfirm = skipsConfirm(useDragToMoveSettings(root));
	const [source, setSource] = useState<Source | null>(null);
	const [status, setStatus] = useState<Status | null>(null);
	const statusTimer = useRef<number | undefined>(undefined);
	// Whether the engine owns the current drag's end; if a drag ends before it mounts, the section clears the source.
	const claimed = useRef(false);

	const announce = useCallback((text: string, tone: Status["tone"]) => {
		if (statusTimer.current !== undefined) window.clearTimeout(statusTimer.current);
		setStatus({ text, tone });
		statusTimer.current = window.setTimeout(() => {
			statusTimer.current = undefined;
			setStatus(null);
		}, 5200);
	}, []);

	useEffect(
		() => () => {
			if (statusTimer.current !== undefined) window.clearTimeout(statusTimer.current);
		},
		[],
	);

	useEffect(() => {
		const onStart = (event: DragEvent) => {
			const data = event.dataTransfer;
			const target = event.target instanceof Element ? event.target : null;
			if (data === null || data === undefined || target === null) return;
			const link = target.closest<HTMLElement>("a[data-coding-row]");
			if (link === null) return;
			if (link.closest("[data-coding-rail]") === null) return;
			const item = link.closest<HTMLElement>("li[data-coding-item-of], li[data-coding-pinned-item]");
			if (item === null) return;
			const pinned = item.hasAttribute("data-coding-pinned-item");
			if (!pinned && item.getAttribute("data-coding-item-of") !== "session") return;
			const workspace = (
				pinned ? item.getAttribute("data-coding-pinned-item") : item.getAttribute("data-coding-item")
			) as WorkspaceId | null;
			if (workspace === null || workspace === "") return;
			const name = nameOf(item) || workspace;
			data.setData(MOVE_DRAG_TYPE, workspace);
			// The row's own drag (a mention) sets "copy"; this drag moves when dropped on the rail and still copies
			// elsewhere (the composer reads the mention data, not the effect).
			if (!data.effectAllowed.includes("move")) data.effectAllowed = "copyMove";
			setGhostImage(data, lineOf(item), name);
			setSource({ workspace, name });
		};
		document.addEventListener("dragstart", onStart);
		return () => document.removeEventListener("dragstart", onStart);
	}, []);

	useEffect(() => {
		const onEnd = () => {
			// The engine, while mounted, owns the end; a drag that ended before it mounted is cleared here.
			queueMicrotask(() => {
				if (!claimed.current) setSource(null);
			});
		};
		document.addEventListener("dragend", onEnd, true);
		return () => document.removeEventListener("dragend", onEnd, true);
	}, []);

	return (
		<>
			{source === null ? null : (
				<DragSession
					claimed={claimed}
					key={source.workspace}
					name={source.name}
					onEnd={() => setSource(null)}
					onStatus={announce}
					root={root}
					sectionModel={model}
					skipConfirm={skipConfirm}
					workspace={source.workspace}
				/>
			)}
			{createPortal(
				<output aria-live="polite" className={styles.statusWrap} data-drag-move-live="">
					{status === null ? null : (
						<Chip.Root
							data-drag-move-status={status.tone}
							density="default"
							semantic={status.tone}
							variant="soft"
						>
							{status.tone === "positive" ? null : (
								<Chip.Icon>{status.tone === "negative" ? <ErrorIcon /> : <WarningIcon />}</Chip.Icon>
							)}
							<Chip.Label>{status.text}</Chip.Label>
						</Chip.Root>
					)}
				</output>,
				document.body,
			)}
		</>
	);
}

/**
 * The drag's session: its facts read (`useWorkspace`), then the engine that listens for the rest of the drag and
 * resolves drops.
 */
function DragSession({
	workspace,
	name,
	root,
	sectionModel,
	skipConfirm,
	claimed,
	onStatus,
	onEnd,
}: {
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly root: WorkspaceId;
	readonly sectionModel: RailModel;
	readonly skipConfirm: boolean;
	readonly claimed: { current: boolean };
	readonly onStatus: (text: string, tone: Status["tone"]) => void;
	readonly onEnd: () => void;
}) {
	const hold = useWorkspace(workspace, INFO);
	const info = hold.kind === "ready" ? hold.held.data.info : undefined;
	const parent = info?.parent ?? undefined;
	if (info === undefined || info.kind !== SessionWorkspace.name || parent === null || parent === undefined)
		return null;
	return (
		<DragEngine
			claimed={claimed}
			kind={info.kind}
			named={info.name === "" ? name : info.name}
			onEnd={onEnd}
			onStatus={onStatus}
			parent={parent}
			root={root}
			sectionModel={sectionModel}
			skipConfirm={skipConfirm}
			workspace={workspace}
		/>
	);
}

/** One drag in flight: the listeners, the destination under the pointer, its preview and the drop's dialogs. */
function DragEngine({
	workspace,
	named,
	parent,
	kind,
	root,
	sectionModel,
	skipConfirm,
	claimed,
	onStatus,
	onEnd,
}: {
	readonly workspace: WorkspaceId;
	readonly named: string;
	readonly parent: WorkspaceId;
	readonly kind: KindName;
	readonly root: WorkspaceId;
	readonly sectionModel: RailModel;
	readonly skipConfirm: boolean;
	readonly claimed: { current: boolean };
	readonly onStatus: (text: string, tone: Status["tone"]) => void;
	readonly onEnd: () => void;
}) {
	const { t } = useMessages(messages);
	const names = useNames();
	const text = useMessageText();
	const [hover, setHover] = useState<Hover | null>(null);
	const [dropped, setDropped] = useState<Hover | null>(null);
	const [phase, setPhase] = useState<Phase>("drag");
	const [confirmChosen, setConfirmChosen] = useState<readonly Offer[]>([]);
	const phaseRef = useRef<Phase>("drag");
	const hoverRef = useRef<Hover | null>(null);
	const droppedRef = useRef<Hover | null>(null);
	const confirmChosenRef = useRef<readonly Offer[]>([]);
	const pointRef = useRef<Point>({ x: 0, y: 0 });
	const expandTimer = useRef<number | undefined>(undefined);
	const expandTarget = useRef<WorkspaceId | undefined>(undefined);
	const scrollState = useRef<{ scroller: HTMLElement | null; dir: -1 | 0 | 1 }>({ scroller: null, dir: 0 });
	const ended = useRef(false);
	const moveStarted = useRef(false);

	const moved = useMemo(() => ({ moving: "workspace" as const, workspace, parent, kind }), [workspace, parent, kind]);
	const mover = useMove(moved);
	const action = useAction(mover.owner);

	useLayoutEffect(() => {
		claimed.current = true;
		return () => {
			claimed.current = false;
		};
	}, [claimed]);

	useEffect(() => {
		document.documentElement.dataset.dragMove = "";
		return () => {
			delete document.documentElement.dataset.dragMove;
		};
	}, []);

	confirmChosenRef.current = confirmChosen;
	droppedRef.current = dropped;
	phaseRef.current = phase;

	const finish = useCallback(
		(text: string | undefined, tone: Status["tone"]) => {
			if (ended.current) return;
			ended.current = true;
			if (text !== undefined) onStatus(text, tone);
			onEnd();
		},
		[onStatus, onEnd],
	);

	const active = dropped ?? hover;
	const raw = active?.raw ?? null;

	// A pinned row's destination is its parent, read from its own facts.
	const pinnedHold = useWorkspace(raw?.kind === "session" ? raw.session : undefined, INFO);
	const pinnedParent =
		raw?.kind === "session" && pinnedHold.kind === "ready"
			? (pinnedHold.held.data.info.parent ?? undefined)
			: undefined;

	const destination = useMemo<Destination | null>(() => {
		if (raw === null) return null;
		if (raw.kind === "workspace") {
			return {
				known: true,
				workspace: raw.workspace,
				root: raw.root,
				leaf: raw.leaf,
				fallback: raw.fallback,
			};
		}
		if (pinnedParent === undefined || pinnedParent === null) return { known: false, fallback: raw.fallback };
		return {
			known: true,
			workspace: pinnedParent,
			root: pinnedParent === root,
			leaf: false,
			fallback: raw.fallback,
		};
	}, [raw, pinnedParent, root]);

	const destId = destination?.known === true ? destination.workspace : undefined;
	const destHold = useWorkspace(destId, INFO);
	const destName =
		destHold.kind === "ready"
			? names.place(destHold.held.data.info.kind, destHold.held.data.info.name)
			: destination !== null
				? destination.fallback
				: (raw?.fallback ?? "");

	const destinationForRule: DropDestination | null = useMemo(() => {
		if (destination === null) return null;
		if (!destination.known) return { known: false };
		return { known: true, workspace: destination.workspace, leaf: destination.leaf, root: destination.root };
	}, [destination]);

	const basicValid =
		destination?.known === true &&
		!destination.leaf &&
		destination.workspace !== workspace &&
		destination.workspace !== parent;
	const previewTo = basicValid && destination.known ? destination.workspace : undefined;
	const read = useMoveRead(moved, previewTo);
	const preview = useMemo<PreviewSummary>(() => {
		switch (read.kind) {
			case "ready":
				return { kind: "ready", takesNothing: read.takesNothing };
			case "failed":
				return { kind: "failed", error: read.error };
			case "unavailable":
				return { kind: "unavailable", why: read.why };
			default:
				return { kind: "loading" };
		}
	}, [read]);
	const verdict = useMemo(
		() => judge({ workspace, parent }, destinationForRule, preview),
		[workspace, parent, destinationForRule, preview],
	);
	const verdictRef = useRef<Verdict>(verdict);
	verdictRef.current = verdict;
	const destinationRef = useRef<Destination | null>(destination);
	destinationRef.current = destination;

	const clearExpand = useCallback(() => {
		if (expandTimer.current !== undefined) {
			window.clearTimeout(expandTimer.current);
			expandTimer.current = undefined;
		}
		expandTarget.current = undefined;
	}, []);

	const scheduleExpand = useCallback(
		(rawTarget: RawTarget) => {
			// A collapsed place row under the pointer opens after a short dwell (spring-loaded folders).
			if (rawTarget.kind !== "workspace" || rawTarget.root || rawTarget.row === null) {
				clearExpand();
				return;
			}
			const fold = rawTarget.row.querySelector<HTMLElement>("[data-coding-fold]");
			if (fold === null || fold.getAttribute("aria-expanded") !== "false") {
				clearExpand();
				return;
			}
			if (expandTarget.current === rawTarget.workspace) return;
			clearExpand();
			expandTarget.current = rawTarget.workspace;
			expandTimer.current = window.setTimeout(() => {
				expandTimer.current = undefined;
				expandTarget.current = undefined;
				sectionModel.toggle(rawTarget.workspace, true);
			}, EXPAND_MS);
		},
		[clearExpand, sectionModel],
	);

	const updateHover = useCallback((next: Hover | null) => {
		hoverRef.current = next;
		setHover(next);
	}, []);

	const onOver = useEffectEvent((event: DragEvent) => {
		const data = event.dataTransfer;
		if (data === null || data === undefined || !Array.from(data.types).includes(MOVE_DRAG_TYPE)) return;
		if (phaseRef.current !== "drag") return;
		const element = event.target instanceof Element ? event.target : null;
		const point = { x: event.clientX, y: event.clientY };
		pointRef.current = point;
		const target = element === null ? null : resolveRaw(element, root);
		if (element === null || target === null) {
			// Outside the rail or over a section that takes nothing: let the drag go on to the composer, if it is there.
			if (hoverRef.current !== null) updateHover(null);
			scrollState.current = { scroller: null, dir: 0 };
			clearExpand();
			return;
		}
		const rect = rectOf(target);
		if (rect === null) {
			if (hoverRef.current !== null) updateHover(null);
			scrollState.current = { scroller: null, dir: 0 };
			clearExpand();
			return;
		}
		// The verdict is from this render or the frame before it; pending is accepted so a fast drop can wait. Where the
		// destination is already known to be itself, where it is, or a leaf, no frame is waited for at all.
		const same = hoverRef.current !== null && sameTarget(hoverRef.current.raw, target);
		const obviouslyRefused =
			target.kind === "workspace" && (target.leaf || target.workspace === workspace || target.workspace === parent);
		const currentVerdict: Verdict = obviouslyRefused
			? { kind: "invalid", reason: target.kind === "workspace" && target.leaf ? "leaf" : "already" }
			: same
				? verdictRef.current
				: { kind: "pending" };
		if (accepts(currentVerdict)) {
			event.preventDefault();
			if (data.dropEffect !== "move") data.dropEffect = "move";
		} else {
			data.dropEffect = "none";
		}
		updateHover({ raw: target, point, rect });
		scheduleExpand(target);
		// Auto-scroll: near the top or bottom of the rail's scroller, scroll one step per frame.
		const scroller = scrollerOf(element);
		if (scroller !== null) {
			const box = scroller.getBoundingClientRect();
			const dir = event.clientY < box.top + SCROLL_EDGE ? -1 : event.clientY > box.bottom - SCROLL_EDGE ? 1 : 0;
			scrollState.current = { scroller, dir };
		} else {
			scrollState.current = { scroller: null, dir: 0 };
		}
	});

	const onDrop = useEffectEvent((event: DragEvent) => {
		const data = event.dataTransfer;
		if (data === null || data === undefined || !Array.from(data.types).includes(MOVE_DRAG_TYPE)) return;
		if (phaseRef.current !== "drag") return;
		const element = event.target instanceof Element ? event.target : null;
		if (element === null) return;
		const target = resolveRaw(element, root);
		if (target === null) return; // not ours: a mention drop on the composer goes through
		const rect = rectOf(target);
		if (rect === null) return;
		event.preventDefault();
		event.stopPropagation();
		const point = { x: event.clientX, y: event.clientY };
		const frozen: Hover = { raw: target, point, rect };
		droppedRef.current = frozen;
		setDropped(frozen);
		pointRef.current = point;
		phaseRef.current = "reading";
		setPhase("reading");
		scrollState.current = { scroller: null, dir: 0 };
		clearExpand();
	});

	const onDragEnd = useEffectEvent(() => {
		if (phaseRef.current !== "drag") return;
		clearExpand();
		scrollState.current = { scroller: null, dir: 0 };
		finish(undefined, "positive");
	});

	const onLeaveWindow = useEffectEvent((event: DragEvent) => {
		if (event.relatedTarget !== null) return;
		if (phaseRef.current !== "drag") return;
		if (hoverRef.current !== null) updateHover(null);
		scrollState.current = { scroller: null, dir: 0 };
		clearExpand();
	});

	// The drag's listeners for its whole life, and the frame loop that scrolls near the rail's edges.
	useEffect(() => {
		const over = (event: DragEvent) => onOver(event);
		const drop = (event: DragEvent) => onDrop(event);
		const end = () => onDragEnd();
		const leave = (event: DragEvent) => onLeaveWindow(event);
		window.addEventListener("dragover", over);
		window.addEventListener("drop", drop);
		window.addEventListener("dragend", end);
		window.addEventListener("dragleave", leave);
		let frameId = 0;
		const frame = () => {
			const { scroller, dir } = scrollState.current;
			if (scroller !== null && dir !== 0 && phaseRef.current === "drag") {
				const before = scroller.scrollTop;
				scroller.scrollTop = before + dir * SCROLL_STEP;
				if (scroller.scrollTop !== before) {
					// Content moved under a still pointer: the target (and its highlight) moves with it.
					const pos = pointRef.current;
					const under = document.elementFromPoint(pos.x, pos.y);
					if (under !== null) {
						const target = resolveRaw(under, root);
						const rect = target === null ? null : rectOf(target);
						if (target !== null && rect !== null) {
							const previous = hoverRef.current;
							if (previous === null || !sameTarget(previous.raw, target) || previous.rect.top !== rect.top) {
								updateHover({ raw: target, point: pos, rect });
							}
						}
					}
				}
			}
			frameId = window.requestAnimationFrame(frame);
		};
		frameId = window.requestAnimationFrame(frame);
		return () => {
			window.removeEventListener("dragover", over);
			window.removeEventListener("drop", drop);
			window.removeEventListener("dragend", end);
			window.removeEventListener("dragleave", leave);
			window.cancelAnimationFrame(frameId);
			clearExpand();
		};
	}, [clearExpand, root, updateHover]);

	const invalidText = useCallback(
		(v: Extract<Verdict, { kind: "invalid" }>): string => {
			switch (v.reason) {
				case "same":
					return t("cannotItself");
				case "leaf":
					return t("cannotIntoSession");
				case "already":
					return destination?.known === true && destination.root ? t("alreadyRoot") : t("alreadyIn", destName);
				case "refused":
					return v.error ?? t("notAllowed");
			}
		},
		[destination, destName, t],
	);
	// Once dropped: wait for the preview (if still loading), refuse with its words, review a lossy move, or move.
	useEffect(() => {
		if (phase !== "reading" || dropped === null) return;
		if (verdict.kind === "pending") return;
		if (verdict.kind === "invalid") {
			finish(invalidText(verdict), "negative");
			return;
		}
		const offers = read.kind === "ready" ? read.offers.filter((offer) => offer.byDefault) : [];
		setConfirmChosen(offers);
		confirmChosenRef.current = offers;
		const review = verdict.warn && !skipConfirm;
		phaseRef.current = review ? "confirm" : "moving";
		setPhase(review ? "confirm" : "moving");
	}, [phase, dropped, verdict, read, skipConfirm, invalidText, finish]);

	// The move itself, once confirmed (or straight away when nothing stays behind).
	const runMove = useEffectEvent(async () => {
		const to = destinationRef.current;
		if (to === null || !to.known) {
			finish(t("cannotDrop"), "negative");
			return;
		}
		const target = to;
		const offers = confirmChosenRef.current;
		const warn = verdictRef.current.kind === "valid" && verdictRef.current.warn;
		const result = await action.run((ctx) => mover.move(target.workspace, ctx));
		if (result.kind !== "done") {
			const reason = result.kind === "failed" ? result.error : t("busy");
			finish(t("moveFailed", reason), "negative");
			return;
		}
		let offerError: string | undefined;
		for (const offer of offers) {
			const answer = await action.overlap(async (ctx) => {
				await offer.run(ctx);
			});
			if (answer.kind === "failed" && offerError === undefined) offerError = answer.error;
		}
		const movedText = target.root
			? t(warn ? "movedOutWarn" : "movedOut", named)
			: t(warn ? "movedWarn" : "moved", named, destName);
		finish(
			offerError === undefined ? movedText : t("movedWithProblem", movedText, offerError),
			offerError === undefined && !warn ? "positive" : "warning",
		);
	});

	useEffect(() => {
		if (phase !== "moving" || dropped === null || moveStarted.current) return;
		moveStarted.current = true;
		void runMove();
	}, [phase, dropped]);

	const cancelConfirm = useCallback(() => {
		finish(undefined, "positive");
	}, [finish]);

	const showOverlay = active !== null;
	const highlightVariant =
		verdict.kind === "valid"
			? verdict.warn
				? "warning"
				: "valid"
			: verdict.kind === "pending"
				? "pending"
				: "invalid";
	const moving = phase === "moving" || phase === "reading";
	const point = active?.point ?? { x: 0, y: 0 };
	const badgeLeft = Math.max(8, Math.min(point.x + 14, window.innerWidth - 300));
	const badgeTop = Math.max(8, Math.min(point.y + 18, window.innerHeight - 96));
	const highlightStyle: CSSProperties | undefined =
		active === null
			? undefined
			: {
					left: `${active.rect.left}px`,
					top: `${active.rect.top}px`,
					width: `${active.rect.width}px`,
					height: `${active.rect.height}px`,
				};
	const rootHighlight = active?.raw.kind === "workspace" && active.raw.root;
	const ready = read.kind === "ready" ? read : null;
	const destLabel = destination?.known === true && destination.root ? t("topLevel") : destName;

	const badgeText = (): string => {
		if (verdict.kind === "invalid") {
			if (verdict.reason === "refused") return t("cannotDrop");
			return invalidText(verdict);
		}
		const isRoot = destination?.known === true && destination.root;
		if (moving) return isRoot ? t("movingOut") : t("moving", destName);
		if (verdict.kind === "pending" && (destination === null || !destination.known)) return t("checkingMove");
		return isRoot ? t("moveOut") : t("moveTo", destName);
	};
	const badgeNoteText = (): string | undefined => {
		if (verdict.kind === "invalid" && verdict.reason === "refused" && verdict.error !== undefined)
			return verdict.error;
		if (verdict.kind === "valid" && verdict.warn) return t(skipConfirm ? "losesThingsDirect" : "losesThings");
		return undefined;
	};
	const lossLines = (report: Report): string[] => {
		const thingNames = new Map(report.things.map(({ thing, name }) => [thing, name]));
		const uses = report.groupUses.roles + report.groupUses.invites;
		const people = report.parties.map((row) => (row.unnamed ? t("anAgent") : row.name));
		const lines: string[] = [];
		if (report.things.length > 0) lines.push(t("lossThings", report.things.map((thing) => thing.name).join(", ")));
		if (report.unseenThings > 0) lines.push(t("lossUnseenThings", report.unseenThings));
		if (people.length > 0) lines.push(t("lossPeople", people.join(", ")));
		if (report.unseenParties > 0) lines.push(t("lossUnseenPeople", report.unseenParties));
		if (uses > 0) lines.push(t("lossGroups", uses));
		for (const choice of report.choices) {
			lines.push(
				t("lossChoices", choice.count, text(choice.what), thingNames.get(choice.thing) ?? t("lossUnseenThing")),
			);
		}
		if (report.archivedLeftOut) lines.push(t("lossArchived"));
		return lines;
	};

	const badgeMain = badgeText();
	const badgeNote = badgeNoteText();
	return createPortal(
		<>
			{showOverlay && active !== null && highlightStyle !== undefined ? (
				<div
					className={[
						styles.target,
						rootHighlight ? styles.targetRoot : "",
						highlightVariant === "valid"
							? styles.targetValid
							: highlightVariant === "warning"
								? styles.targetWarning
								: highlightVariant === "pending"
									? styles.targetPending
									: styles.targetInvalid,
					].join(" ")}
					data-drag-move-target={highlightVariant}
					style={highlightStyle}
				/>
			) : null}
			{showOverlay ? (
				<div
					className={styles.badge}
					data-drag-move-badge={highlightVariant}
					style={{ left: `${badgeLeft}px`, top: `${badgeTop}px` }}
				>
					<Chip.Root
						density="compact"
						semantic={
							highlightVariant === "invalid"
								? "negative"
								: highlightVariant === "warning"
									? "warning"
									: "neutral"
						}
						variant="soft"
					>
						{highlightVariant === "invalid" ? (
							<Chip.Icon>
								<ErrorIcon />
							</Chip.Icon>
						) : highlightVariant === "warning" ? (
							<Chip.Icon>
								<WarningIcon />
							</Chip.Icon>
						) : null}
						<Chip.Label>{badgeMain}</Chip.Label>
					</Chip.Root>
					{badgeNote === undefined ? null : <span className={styles.badgeNote}>{badgeNote}</span>}
				</div>
			) : null}
			{phase === "confirm" && ready !== null ? (
				<ConfirmLoss
					chosen={confirmChosen}
					lines={lossLines(ready.report)}
					onCancel={cancelConfirm}
					onChosen={(next) => {
						confirmChosenRef.current = next;
						setConfirmChosen(next);
					}}
					onMove={() => {
						phaseRef.current = "moving";
						setPhase("moving");
					}}
					offers={ready.offers}
					title={t("confirmTitle", named, destLabel)}
				/>
			) : null}
		</>,
		document.body,
	);
}

/** The confirmation dialog of a move that leaves things behind: the lines, the kinds' options and Move / Cancel. */
function ConfirmLoss({
	title,
	lines,
	offers,
	chosen,
	onChosen,
	onMove,
	onCancel,
}: {
	readonly title: string;
	readonly lines: readonly string[];
	readonly offers: readonly Offer[];
	readonly chosen: readonly Offer[];
	readonly onChosen: (chosen: readonly Offer[]) => void;
	readonly onMove: () => void;
	readonly onCancel: () => void;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const id = useId();
	const dialog = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		dialog.current?.querySelector<HTMLButtonElement>("[data-drag-move-cancel]")?.focus();
	}, []);
	useLayoutEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				event.preventDefault();
				onCancel();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [onCancel]);
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: a press on the dialog's backdrop cancels; Escape and the buttons do the same from the keyboard.
		// biome-ignore lint/a11y/useKeyWithClickEvents: Escape is handled on the window and the buttons have their own keys.
		<div
			className={styles.backdrop}
			data-drag-move-confirm=""
			onClick={(event) => {
				if (event.target === event.currentTarget) onCancel();
			}}
		>
			<div aria-labelledby={id} aria-modal="true" className={styles.dialog} ref={dialog} role="alertdialog">
				<h2 className={styles.dialogTitle} id={id}>
					{title}
				</h2>
				{lines.length === 0 ? null : (
					<>
						<p className={styles.dialogNote}>{t("confirmNote")}</p>
						<ul className={styles.losses}>
							{lines.map((line, index) => (
								<li key={`${index}:${line}`}>{line}</li>
							))}
						</ul>
					</>
				)}
				{offers.length === 0 ? null : (
					<div className={styles.offers}>
						<p className={styles.dialogNote}>{t("offerLabel")}</p>
						{offers.map((offer, index) => (
							<CheckRow
								checked={chosen.includes(offer)}
								data={{ "data-drag-move-offer": offer.label.key }}
								key={offer.label.key + String(index)}
								label={text(offer.label)}
								onChange={(on) => {
									const next = new Set(chosen);
									if (on) next.add(offer);
									else next.delete(offer);
									onChosen(offers.filter((each) => next.has(each)));
								}}
							/>
						))}
					</div>
				)}
				<Stack className={styles.dialogActions} direction="row" gap="small">
					<Button data-drag-move-cancel="" hierarchy="secondary" onClick={onCancel}>
						{t("cancel")}
					</Button>
					<Button data-drag-move-confirm-move="" hierarchy="primary" onClick={onMove}>
						{t("move")}
					</Button>
				</Stack>
			</div>
		</div>
	);
}

/** The rail's header section contribution: nothing draws in the rail; the drag lives on the document. */
export const dragSection: CodingRailSection = {
	slot: "header",
	part: dragToMovePlugin.id("drag"),
	order: 900,
	component: DragToMove,
};
