// The full-screen picture viewer: a dark room the picture sits in, zoomed where the pointer is, dragged to
// move, closed by a click on the dark around it or by Escape.

import { IconButton, type ImageViewerItem } from "@earendil-works/elanor-react";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import {
	AddIcon,
	ArrowUpwardIcon,
	CloseIcon,
	createPortal,
	DownloadIcon,
	DrawIcon,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type EditHistory, Editor } from "./editor.tsx";
import { openImageMenu } from "./imagemenu.ts";
import { messages } from "./messages.ts";
import styles from "./viewer.module.css";

const MAX = 8;

type View = { scale: number; x: number; y: number };
const FIT: View = { scale: 1, x: 0, y: 0 };

export function Darkroom(props: {
	readonly items: readonly ImageViewerItem[];
	readonly index: number;
	readonly open: boolean;
	readonly onClose: () => void;
	readonly onIndex: (index: number) => void;
	readonly origin: RefObject<HTMLSpanElement | null>;
	readonly location: RefObject<MentionWhere>;
}) {
	const { items, index, open, onClose, onIndex, origin, location } = props;
	const { t } = useMessages(messages);
	const item = items[index];
	const [view, setView] = useState<View>(FIT);
	const [editing, setEditing] = useState(false);
	const [edits, setEdits] = useState<Record<string, EditHistory>>({});
	const stage = useRef<HTMLDivElement | null>(null);
	const dialog = useRef<HTMLDivElement | null>(null);
	const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
	const dragged = useRef(false);

	useEffect(() => setView(FIT), []);

	const zoomBy = useCallback((factor: number, at?: { x: number; y: number }) => {
		setView((v) => {
			const scale = Math.min(MAX, Math.max(1, v.scale * factor));
			if (scale === 1) return FIT;
			const rect = stage.current?.getBoundingClientRect();
			if (!rect) return { scale, x: v.x, y: v.y };
			const px = (at?.x ?? rect.left + rect.width / 2) - rect.left - rect.width / 2;
			const py = (at?.y ?? rect.top + rect.height / 2) - rect.top - rect.height / 2;
			const k = scale / v.scale;
			return { scale, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
		});
	}, []);

	useEffect(() => {
		if (!open) return;
		const onKey = (e: KeyboardEvent) => {
			if (
				editing &&
				(e.key !== "Escape" || (e.target instanceof Element && e.target.closest("[data-label-editor]")))
			)
				return;
			const keys: Record<string, () => void> = {
				Escape: onClose,
				ArrowLeft: () => onIndex(Math.max(0, index - 1)),
				ArrowRight: () => onIndex(Math.min(items.length - 1, index + 1)),
				"+": () => zoomBy(1.4),
				"=": () => zoomBy(1.4),
				"-": () => zoomBy(1 / 1.4),
				"0": () => setView(FIT),
			};
			const act = keys[e.key];
			if (!act) return;
			e.preventDefault();
			act();
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [open, index, items.length, onClose, onIndex, zoomBy, editing]);

	useEffect(() => {
		const el = stage.current;
		if (!el || !open || editing) return;
		const onWheel = (e: WheelEvent) => {
			e.preventDefault();
			zoomBy(Math.exp(-e.deltaY * 0.002), { x: e.clientX, y: e.clientY });
		};
		el.addEventListener("wheel", onWheel, { passive: false });
		return () => el.removeEventListener("wheel", onWheel);
	}, [open, zoomBy, editing]);

	// Rebind when the image or toolbar changes; transforms also move the image without resizing it.
	// biome-ignore lint/correctness/useExhaustiveDependencies: DOM nodes and transforms depend on these values.
	useLayoutEffect(() => {
		const root = dialog.current;
		const image = root?.querySelector<HTMLImageElement>('[role="application"] img');
		const bar = root?.querySelector<HTMLElement>("[data-floating-bar]");
		if (!open || !image || !bar) return;
		const position = () => {
			const bottom = (window.innerHeight - image.getBoundingClientRect().bottom - bar.offsetHeight) / 2;
			(bar.closest<HTMLElement>("[data-editor-controls]") ?? bar).style.setProperty(
				"--floating-bottom",
				`${Math.max(8, bottom)}px`,
			);
		};
		const observer = new ResizeObserver(position);
		observer.observe(image);
		observer.observe(bar);
		window.addEventListener("resize", position);
		image.addEventListener("load", position);
		position();
		return () => {
			observer.disconnect();
			window.removeEventListener("resize", position);
			image.removeEventListener("load", position);
		};
	}, [open, index, editing, view]);

	if (!open || !item) return null;

	const save = () => {
		const link = document.createElement("a");
		link.href = item.src;
		link.download = item.filename ?? "";
		link.click();
	};

	const copy = async () => {
		try {
			const res = await fetch(item.src);
			const blob = await res.blob();
			await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
		} catch {
			// ignore
		}
	};

	const copyToPrompt = async () => {
		await copy();
	};

	const many = items.length > 1;

	return createPortal(
		<div
			ref={dialog}
			role="dialog"
			data-inline-viewer=""
			aria-modal="true"
			onKeyDown={() => {}}
			style={{
				position: "fixed",
				inset: 0,
				zIndex: 1000,
				background: "rgba(0,0,0,0.85)",
				display: "flex",
				flexDirection: "column",
			}}
			onClick={(e) => {
				if (e.target === e.currentTarget && !dragged.current) onClose();
				dragged.current = false;
			}}
		>
			<div
				ref={stage}
				role="application"
				onKeyDown={() => {}}
				style={{
					flex: 1,
					minHeight: 0,
					overflow: "hidden",
					display: "flex",
					alignItems: "center",
					justifyContent: "center",
					cursor: view.scale > 1 ? "grab" : "zoom-out",
				}}
				onPointerDown={(e) => {
					if (editing || view.scale === 1) return;
					drag.current = { x: e.clientX - view.x, y: e.clientY - view.y, moved: false };
				}}
				onPointerMove={(e) => {
					const d = drag.current;
					if (!d) return;
					if (!d.moved) e.currentTarget.setPointerCapture(e.pointerId);
					d.moved = true;
					setView((v) => ({ ...v, x: e.clientX - d.x, y: e.clientY - d.y }));
				}}
				onPointerUp={() => {
					dragged.current = !!drag.current?.moved;
					drag.current = null;
				}}
			>
				{editing && item.width && item.height ? (
					<Editor
						key={item.src}
						picture={{ ...item, width: item.width, height: item.height }}
						origin={origin}
						location={location}
						onAttached={onClose}
						onExit={() => setEditing(false)}
						view={view}
						state={edits[item.src] ?? { history: [[]], position: 0 }}
						onChange={(state) => setEdits((before) => ({ ...before, [item.src]: state }))}
					/>
				) : (
					<img
						src={item.src}
						onContextMenu={(e) => {
							e.preventDefault();
							openImageMenu({ url: item.src, title: item.alt }, { x: e.clientX, y: e.clientY });
						}}
						alt={item.alt}
						draggable={false}
						style={{
							transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
							maxWidth: "90vw",
							maxHeight: "80vh",
							userSelect: "none",
						}}
						onDoubleClick={() => (view.scale > 1 ? setView(FIT) : zoomBy(Math.max(1.5, 2)))}
					/>
				)}
			</div>
			{!editing && (
				<div
					role="toolbar"
					aria-label={t("actions")}
					data-floating-bar=""
					data-mode="normal"
					className={`${styles.floatingBar} ${styles.viewerControls}`}
				>
					<IconButton
						type="button"
						density="default"
						hierarchy={editing ? "secondary" : "tertiary"}
						aria-label="Annotate"
						title="Annotate"
						aria-pressed={editing}
						onClick={() => setEditing(true)}
					>
						<DrawIcon />
					</IconButton>
					<IconButton
						type="button"
						density="default"
						hierarchy="tertiary"
						aria-label="Zoom out"
						title="Zoom out"
						onClick={() => zoomBy(1 / 1.4)}
						disabled={editing}
					>
						<svg viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true">
							<path d="M5 12h14" />
						</svg>
					</IconButton>
					<span>{Math.round(view.scale * 100)}%</span>
					<IconButton
						type="button"
						density="default"
						hierarchy="tertiary"
						aria-label="Zoom in"
						title="Zoom in"
						onClick={() => zoomBy(1.4)}
						disabled={editing}
					>
						<AddIcon />
					</IconButton>
					<IconButton
						type="button"
						density="default"
						hierarchy="tertiary"
						onClick={save}
						title={t("downloadOriginal")}
						aria-label={t("downloadOriginal")}
					>
						<DownloadIcon />
					</IconButton>
					<IconButton
						type="button"
						density="default"
						hierarchy="tertiary"
						onClick={copy}
						aria-label="Copy"
						title="Copy"
					>
						<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
							<rect x="8" y="8" width="13" height="13" rx="2" />
							<path d="M15 5V3H3v12h2" />
						</svg>
					</IconButton>
					<IconButton
						type="button"
						density="default"
						hierarchy="tertiary"
						onClick={copyToPrompt}
						aria-label="Copy to prompt"
						title="Copy to prompt"
					>
						<ArrowUpwardIcon />
					</IconButton>
					<IconButton
						type="button"
						density="default"
						hierarchy="tertiary"
						onClick={onClose}
						aria-label={t("close")}
						title={t("close")}
					>
						<CloseIcon />
					</IconButton>
				</div>
			)}
			{many && (
				<>
					<button
						type="button"
						style={{
							position: "absolute",
							left: 8,
							top: "50%",
							transform: "translateY(-50%)",
							fontSize: 32,
							background: "none",
							border: "none",
							color: "#fff",
							cursor: "pointer",
						}}
						onClick={() => onIndex(Math.max(0, index - 1))}
						aria-label={t("previous")}
					>
						‹
					</button>
					<button
						type="button"
						style={{
							position: "absolute",
							right: 8,
							top: "50%",
							transform: "translateY(-50%)",
							fontSize: 32,
							background: "none",
							border: "none",
							color: "#fff",
							cursor: "pointer",
						}}
						onClick={() => onIndex(Math.min(items.length - 1, index + 1))}
						aria-label={t("next")}
					>
						›
					</button>
				</>
			)}
		</div>,
		document.body,
	);
}
