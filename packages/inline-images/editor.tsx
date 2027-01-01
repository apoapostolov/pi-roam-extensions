import { Button, Dropdown, IconButton } from "@earendil-works/elanor-react";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import {
	ArrowUpwardIcon,
	CloseIcon,
	DeleteIcon,
	DownloadIcon,
	DrawIcon,
	KeepIcon,
	RedoIcon,
	TitleIcon,
	UndoIcon,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useCallback, useEffect, useId, useRef, useState } from "react";
import type { Annotation, Mark } from "./annotation-types.ts";
import { flatten, type PictureItem, palette } from "./annotations.ts";
import { Layer, type Selection, type Tool } from "./layer.tsx";
import { messages } from "./messages.ts";
import { annotationSidecar, sidecarFits } from "./sidecar.ts";
import styles from "./viewer.module.css";

const IMAGE_MAX = 20 * 1024 * 1024;
const ATTACH_WAIT_MS = 8_000;

// A landed file mention, scoped to this draft and this unique filename, confirms the host accepted the image.
function waitForAttachment(target: Element, filenames: string[], signal: AbortSignal): Promise<boolean> {
	return new Promise((resolve) => {
		let timer: ReturnType<typeof setTimeout>;
		const finish = (found: boolean) => {
			observer.disconnect();
			clearTimeout(timer);
			signal.removeEventListener("abort", cancel);
			resolve(found);
		};
		const check = () => {
			const chips = target.querySelectorAll(
				'[data-message] [data-mention-type="pi.files.file"] [data-file-chip="said"]',
			);
			if (filenames.every((filename) => [...chips].some((chip) => chip.textContent === `@${filename}`)))
				finish(true);
		};
		const cancel = () => finish(false);
		const observer = new MutationObserver(check);
		observer.observe(target, { childList: true, subtree: true, characterData: true });
		timer = setTimeout(cancel, ATTACH_WAIT_MS);
		signal.addEventListener("abort", cancel, { once: true });
		if (signal.aborted) cancel();
		else check();
	});
}

const symbol = (shape: React.ReactNode) => (
	<svg viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none" strokeLinejoin="round" aria-hidden="true">
		{shape}
	</svg>
);
const tools: { name: Tool; label: string; icon: React.ReactNode }[] = [
	{ name: "select", label: "Select", icon: symbol(<path d="M4 3l16 10-8 1-4 7z" />) },
	{
		name: "area",
		label: "Select area",
		icon: symbol(<rect x="3" y="4" width="18" height="16" rx="1" strokeDasharray="4 3" />),
	},
	{ name: "pen", label: "Pen", icon: <DrawIcon /> },
	{ name: "highlighter", label: "Highlighter", icon: symbol(<path d="M5 14l10-11 6 6-11 10zM7 16l-4 4h6M3 22h18" />) },
	{ name: "arrow", label: "Arrow", icon: <ArrowUpwardIcon className={styles.arrow} /> },
	{ name: "rectangle", label: "Rectangle", icon: symbol(<rect x="3" y="5" width="18" height="14" rx="1" />) },
	{ name: "ellipse", label: "Ellipse", icon: symbol(<ellipse cx="12" cy="12" rx="10" ry="7" />) },
	{ name: "text", label: "Text", icon: <TitleIcon /> },
	{ name: "pin", label: "Pin", icon: <KeepIcon /> },
];

export type EditHistory = { history: Mark[][]; position: number };

export function Editor({
	picture,
	state,
	onChange,
	origin,
	location,
	onAttached,
	onExit,
	view,
}: {
	readonly picture: PictureItem;
	readonly state: EditHistory;
	readonly onChange: (state: EditHistory) => void;
	readonly origin: RefObject<HTMLSpanElement | null>;
	readonly location: RefObject<MentionWhere>;
	readonly onAttached: () => void;
	readonly onExit: () => void;
	readonly view: { scale: number; x: number; y: number };
}) {
	const { t } = useMessages(messages);
	const mounted = useRef<HTMLButtonElement>(null);
	const pending = useRef<AbortController>(undefined);
	useEffect(() => () => pending.current?.abort(), []);
	const [busy, setBusy] = useState(false);
	const [tool, setTool] = useState<Tool>("pen");
	const [color, setColor] = useState<keyof typeof palette>("red");
	const [selection, setSelection] = useState<Selection>();
	const cropSelected = !!selection && "area" in selection;
	const cropNotice = useId();
	const { history, position } = state;
	const [labelEdit, setLabelEdit] = useState<{ mark: Mark; creating: boolean; value: string }>();
	const labelInput = useRef<HTMLInputElement>(null);
	const labelButton = useRef<HTMLButtonElement>(null);
	const editingLabel = !!labelEdit;
	useEffect(() => {
		if (editingLabel) labelInput.current?.focus();
	}, [editingLabel]);
	const closeLabel = () => {
		setLabelEdit(undefined);
		requestAnimationFrame(() => {
			const button = labelButton.current;
			if (button && !button.disabled) button.focus();
			else button?.closest(`.${styles.editor}`)?.querySelector<HTMLCanvasElement>("canvas")?.focus();
		});
	};
	const editLabel = (mark: Mark, creating = false) => setLabelEdit({ mark, creating, value: mark.label ?? "" });
	const [error, setError] = useState("");
	const marks = history[position]!;
	const commit = useCallback(
		(next: Mark[]) => {
			onChange({ history: [...history.slice(0, position + 1), next], position: position + 1 });
		},
		[history, position, onChange],
	);
	useEffect(() => {
		if (!selection || !("id" in selection)) return;
		const onKey = (e: KeyboardEvent) => {
			if (
				e.key !== "Delete" ||
				(e.target instanceof Element && e.target.closest("input, textarea, [contenteditable=true]"))
			)
				return;
			e.preventDefault();
			commit(marks.filter((mark) => mark.id !== selection.id));
			setSelection(undefined);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [selection, marks, commit]);
	const add = (annotation: Annotation) => {
		const mark: Mark = { ...annotation, id: crypto.randomUUID(), layer: "user" };
		if (mark.type === "text" || mark.type === "pin") editLabel(mark, true);
		else commit([...marks, mark]);
	};

	const save = async (action: "download" | "attach") => {
		if (action === "attach" && cropSelected) {
			setError(t("attachCropUnavailable"));
			return;
		}
		const { workspace, session, conversation } = location.current;
		const marker = origin.current;
		const target = marker?.closest("[data-attach-drop]");
		// A refused nested drop can bubble to an outer conversation, so never dispatch into nested zones.
		if (
			action === "attach" &&
			(!session ||
				!conversation ||
				!marker?.isConnected ||
				!target ||
				target.parentElement?.closest("[data-attach-drop]"))
		) {
			setError(t("attachUnavailable"));
			return;
		}
		setBusy(true);
		try {
			setError("");
			const crop = selection && "area" in selection ? selection.area : undefined;
			const file = await flatten(picture, marks, crop);
			if (!mounted.current) return;
			if (action === "attach") {
				if (file.size > IMAGE_MAX) return setError(t("attachTooLarge"));
				if (
					location.current.workspace !== workspace ||
					location.current.session !== session ||
					location.current.conversation !== conversation ||
					!marker?.isConnected ||
					marker.closest("[data-attach-drop]") !== target ||
					!target?.isConnected ||
					target.parentElement?.closest("[data-attach-drop]")
				) {
					return setError(t("attachUnavailable"));
				}
				const filename = file.name.replace(/\.png$/i, `-${crypto.randomUUID()}.png`);
				const image = new File([file], filename, { type: "image/png" });
				const json = annotationSidecar(filename, { width: picture.width, height: picture.height }, marks);
				if (!sidecarFits(json)) return setError(t("sidecarTooLarge"));
				const sidecarName = filename.replace(/\.png$/i, ".annotations.json");
				const dataTransfer = new DataTransfer();
				dataTransfer.items.add(image);
				dataTransfer.items.add(new File([json], sidecarName, { type: "application/json" }));
				const abort = new AbortController();
				pending.current = abort;
				const confirmed = waitForAttachment(target, [filename, sidecarName], abort.signal);
				target.dispatchEvent(new DragEvent("drop", { dataTransfer, bubbles: true, cancelable: true }));
				if (!(await confirmed)) {
					if (mounted.current) setError(t("attachFailed"));
					return;
				}
				if (
					!mounted.current ||
					location.current.workspace !== workspace ||
					location.current.session !== session ||
					location.current.conversation !== conversation ||
					!marker.isConnected ||
					marker.closest("[data-attach-drop]") !== target ||
					!target.isConnected
				)
					return;
				onAttached();
				return;
			}
			const url = URL.createObjectURL(file);
			const link = document.createElement("a");
			link.href = url;
			link.download = file.name;
			link.click();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
		} catch {
			if (mounted.current) setError(t("exportFailed"));
		} finally {
			pending.current?.abort();
			pending.current = undefined;
			if (mounted.current) setBusy(false);
		}
	};
	return (
		<div className={styles.editor}>
			<div className={styles.editorControls} data-editor-controls="">
				{tool === "area" && (
					<output id={cropNotice} data-crop-notice="" className={styles.cropNotice}>
						{t("attachCropUnavailable")}
					</output>
				)}
				<div
					role="toolbar"
					inert={editingLabel || busy}
					aria-label="Annotation tools"
					data-floating-bar=""
					data-mode="annotate"
					className={`${styles.floatingBar} ${styles.toolbar}`}
				>
					<div className={styles.toolGroup}>
						<IconButton
							type="button"
							density="default"
							hierarchy="tertiary"
							aria-label="Exit annotation"
							title="Exit annotation"
							onClick={onExit}
						>
							<CloseIcon />
						</IconButton>
						{tools.map(({ name, label, icon }) => (
							<IconButton
								key={name}
								type="button"
								density="default"
								hierarchy={tool === name ? "secondary" : "tertiary"}
								aria-label={label}
								title={label}
								aria-pressed={tool === name}
								onClick={() => {
									setTool(name);
									setSelection(undefined);
								}}
							>
								{icon}
							</IconButton>
						))}
					</div>
					<div className={styles.toolGroup}>
						<Dropdown.Root<string>
							items={Object.keys(palette).map((value) => ({ value, label: value }))}
							value={color}
							onValueChange={(value) => {
								if (value) setColor(value as keyof typeof palette);
							}}
						>
							<Dropdown.Trigger
								className={styles.swatch}
								aria-label="Annotation color"
								title={`Color: ${color}`}
							>
								<span style={{ backgroundColor: palette[color] }} />
							</Dropdown.Trigger>
							<Dropdown.Portal>
								<Dropdown.Positioner className={styles.colorPopup}>
									<Dropdown.Popup>
										<Dropdown.List className={styles.colorGrid}>
											{Object.entries(palette).map(([value, shade]) => (
												<Dropdown.Item
													key={value}
													value={value}
													aria-label={value}
													className={styles.colorOption}
												>
													<span aria-hidden="true" style={{ backgroundColor: shade }} />
												</Dropdown.Item>
											))}
										</Dropdown.List>
									</Dropdown.Popup>
								</Dropdown.Positioner>
							</Dropdown.Portal>
						</Dropdown.Root>
						<IconButton
							type="button"
							density="default"
							hierarchy="tertiary"
							aria-label="Undo"
							title="Undo"
							disabled={position === 0}
							onClick={() => {
								onChange({ history, position: position - 1 });
								setSelection(undefined);
							}}
						>
							<UndoIcon />
						</IconButton>
						<IconButton
							type="button"
							density="default"
							hierarchy="tertiary"
							aria-label="Redo"
							title="Redo"
							disabled={position === history.length - 1}
							onClick={() => {
								onChange({ history, position: position + 1 });
								setSelection(undefined);
							}}
						>
							<RedoIcon />
						</IconButton>
						<IconButton
							ref={labelButton}
							type="button"
							density="default"
							hierarchy="tertiary"
							aria-label="Add or edit label"
							title="Add or edit label"
							disabled={!selection || !("id" in selection) || !!labelEdit}
							onClick={() => {
								const mark = selection && "id" in selection && marks.find((item) => item.id === selection.id);
								if (mark) editLabel(mark);
							}}
						>
							<TitleIcon />
						</IconButton>
						<IconButton
							type="button"
							density="default"
							hierarchy="tertiary"
							aria-label="Delete"
							title="Delete"
							disabled={marks.length === 0}
							onClick={() => {
								if (selection && "id" in selection) commit(marks.filter((mark) => mark.id !== selection.id));
								else if (marks.length) commit([]);
								setSelection(undefined);
							}}
						>
							<DeleteIcon />
						</IconButton>
						<IconButton
							ref={mounted}
							type="button"
							density="default"
							hierarchy="tertiary"
							aria-label="Download annotated PNG"
							title="Download annotated PNG"
							disabled={busy}
							onClick={() => void save("download")}
						>
							<DownloadIcon />
						</IconButton>
						<Button
							ref={mounted}
							type="button"
							density="default"
							hierarchy="secondary"
							iconStart={<ArrowUpwardIcon />}
							className={styles.sendToPrompt}
							aria-label="Send to Prompt"
							aria-describedby={cropSelected ? cropNotice : undefined}
							title="Send to Prompt"
							disabled={busy || marks.length === 0 || cropSelected}
							onClick={() => void save("attach")}
						>
							Send to Prompt
						</Button>
					</div>
					{error && (
						<span className={styles.error} role="alert">
							{error}
						</span>
					)}
				</div>
			</div>
			{labelEdit && (
				<form
					data-label-editor=""
					className={styles.labelEditor}
					onPointerDown={(event) => event.stopPropagation()}
					onKeyDown={(event) => {
						event.stopPropagation();
						if (event.key === "Escape") {
							event.preventDefault();
							closeLabel();
						}
					}}
					onSubmit={(event) => {
						event.preventDefault();
						if (labelEdit.mark.type === "text" && !labelEdit.value.trim()) return;
						const mark = { ...labelEdit.mark, label: labelEdit.value };
						if (labelEdit.creating) {
							commit([...marks, mark]);
							setSelection({ id: mark.id });
							setTool("select");
						} else if (labelEdit.value !== (labelEdit.mark.label ?? ""))
							commit(marks.map((item) => (item.id === mark.id ? mark : item)));
						closeLabel();
					}}
				>
					<label>
						Annotation label{" "}
						<input
							ref={labelInput}
							aria-label="Annotation label"
							maxLength={120}
							value={labelEdit.value}
							required={labelEdit.mark.type === "text"}
							onChange={(event) => setLabelEdit({ ...labelEdit, value: event.target.value })}
						/>
					</label>
					<button type="submit">Save label</button>
					<button type="button" onClick={closeLabel}>
						Cancel
					</button>
				</form>
			)}
			<div
				className={styles.editorImage}
				inert={editingLabel || busy}
				style={{
					position: "relative",
					width: `min(90vw, ${picture.width}px, calc(80vh * ${picture.width / picture.height}))`,
					aspectRatio: `${picture.width} / ${picture.height}`,
					flexShrink: 0,
					transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
				}}
			>
				<Layer
					picture={picture}
					marks={marks}
					editor={{
						tool,
						ink: { color },
						selection,
						select: setSelection,
						add,
						editLabel,
						replace: (mark) => commit(marks.map((item) => (item.id === mark.id ? mark : item))),
					}}
				/>
			</div>
		</div>
	);
}
