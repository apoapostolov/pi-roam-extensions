// The full-screen picture viewer: a dark room the picture sits in, zoomed where the pointer is, dragged to
// move, closed by a click on the dark around it or by Escape.

import type { ImageViewerItem } from "@earendil-works/elanor-react";
import { DownloadIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useRef, useState } from "react";
import { openImageMenu } from "./imagemenu.ts";
import { messages } from "./messages.ts";

const MAX = 8;

type View = { scale: number; x: number; y: number };
const FIT: View = { scale: 1, x: 0, y: 0 };

export function Darkroom(props: {
	readonly items: readonly ImageViewerItem[];
	readonly index: number;
	readonly open: boolean;
	readonly onClose: () => void;
	readonly onIndex: (index: number) => void;
}) {
	const { items, index, open, onClose, onIndex } = props;
	const { t } = useMessages(messages);
	const item = items[index];
	const [view, setView] = useState<View>(FIT);
	const stage = useRef<HTMLDivElement | null>(null);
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
	}, [open, index, items.length, onClose, onIndex, zoomBy]);

	useEffect(() => {
		const el = stage.current;
		if (!el || !open) return;
		const onWheel = (e: WheelEvent) => {
			e.preventDefault();
			zoomBy(Math.exp(-e.deltaY * 0.002), { x: e.clientX, y: e.clientY });
		};
		el.addEventListener("wheel", onWheel, { passive: false });
		return () => el.removeEventListener("wheel", onWheel);
	}, [open, zoomBy]);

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

	return (
		<div
			role="dialog"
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
			<div style={{ display: "flex", alignItems: "center", gap: 8, padding: 12, color: "#fff" }}>
				<strong>{item.alt}</strong>
				{many && (
					<span>
						{index + 1} / {items.length}
					</span>
				)}
				<span style={{ flex: 1 }} />
				<button type="button" onClick={() => zoomBy(1 / 1.4)}>
					−
				</button>
				<span>{Math.round(view.scale * 100)}%</span>
				<button type="button" onClick={() => zoomBy(1.4)}>
					+
				</button>
				<button type="button" onClick={save} title={t("download")}>
					<DownloadIcon />
				</button>
				<button type="button" onClick={copy}>
					{t("download") === "Download" ? "Copy" : "Kopieren"}
				</button>
				<button type="button" onClick={copyToPrompt}>
					Prompt
				</button>
				<button type="button" onClick={onClose} aria-label={t("close")}>
					×
				</button>
			</div>
			<div
				ref={stage}
				role="application"
				onKeyDown={() => {}}
				style={{
					flex: 1,
					overflow: "hidden",
					display: "flex",
					alignItems: "center",
					justifyContent: "center",
					cursor: view.scale > 1 ? "grab" : "zoom-out",
				}}
				onPointerDown={(e) => {
					if (view.scale === 1) return;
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
			</div>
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
		</div>
	);
}
