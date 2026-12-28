// The visual pointing card: show an image from the session's machine and let the person place a point, drag a box,
// draw a freehand lasso or outline a polygon. Marks carry comments, arrow keys nudge points, and crop mode saves a
// PNG crop for every mark through Files before sending normalized coordinates and natural dimensions.

import { Button, TextArea } from "@earendil-works/elanor-react";
import { type Context, idOf, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Machine, type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { ErrorLine, useAction, useHeld, useMessages, useThings } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	type CSSProperties,
	type KeyboardEvent,
	type PointerEvent as ReactPointerEvent,
	useEffect,
	useRef,
	useState,
} from "react";
import styles from "./ask-next.module.css";
import type { PointAnswer, PointCoord, PointCrop, PointInput, PointMark } from "./contract.ts";
import { messages } from "./messages.ts";
import { markBounds, normalizePoint, pointMarkColor, pointPixels, pointSummaryText } from "./point.ts";
import { SettledAnswer } from "./ui.tsx";

type Props = RequestFormProps<PointInput, PointAnswer>;
const NO_READ = [] as const;

type FilesCalls = {
	download(
		args: { readonly path: string; readonly lasts?: "once" | "hour" | "day" },
		ctx: Context,
	): Promise<{ url: string }>;
	attach(args: { readonly name: string }, ctx: Context): Promise<{ url: string; path: string }>;
};

function useThisDevice(workspace: WorkspaceId): MachineId | undefined {
	const devices = useThings(workspace, { kind: ThisDevice });
	if (devices.kind !== "ready") return undefined;
	const row = devices.rows.at(-1);
	if (row === undefined) return undefined;
	return idOf(Machine, row) as MachineId | undefined;
}

function PointWithoutSession(props: Props) {
	return <PointCard {...props} machine={useThisDevice(props.workspace)} />;
}

function PointWithSession(props: Props & { readonly session: SessionId }) {
	const location = useConversationLocation(props.session, undefined);
	const device = useThisDevice(props.workspace);
	const machine = location.kind === "ready" && location.chosen ? location.chosen.machine : device;
	return <PointCard {...props} machine={machine} />;
}

export function PointForm(props: Props) {
	if (props.session === undefined) return <PointWithoutSession {...props} />;
	return <PointWithSession {...props} session={props.session} />;
}

type BoxGesture = { readonly kind: "box"; readonly start: PointCoord; readonly current: PointCoord };
type LassoGesture = { readonly kind: "lasso"; readonly points: readonly PointCoord[] };

function cloneMark(mark: PointMark): PointMark {
	return {
		kind: mark.kind,
		points: mark.points.map((point) => ({ x: point.x, y: point.y })),
		...(mark.box === undefined ? {} : { box: { ...mark.box } }),
		comment: mark.comment ?? "",
	};
}

function initialMarks(input: PointInput, draft: PointAnswer | undefined): PointMark[] {
	if (draft === undefined || !Array.isArray(draft.marks)) return [];
	return draft.marks
		.filter((mark) => typeof mark === "object" && mark !== null && mark.kind === input.mode)
		.slice(0, input.maxMarks)
		.map(cloneMark);
}

function boxFromPoints(a: PointCoord, b: PointCoord) {
	const x = Math.min(a.x, b.x);
	const y = Math.min(a.y, b.y);
	return {
		x: Math.round(x * 10000) / 10000,
		y: Math.round(y * 10000) / 10000,
		width: Math.round(Math.abs(b.x - a.x) * 10000) / 10000,
		height: Math.round(Math.abs(b.y - a.y) * 10000) / 10000,
	};
}

function PointsOverlay({
	mark,
	width,
	height,
}: {
	readonly mark: PointMark;
	readonly width: number;
	readonly height: number;
}) {
	const scale = (point: PointCoord) => pointPixels(point, width, height);
	if (mark.kind === "box" && mark.box !== undefined) {
		const topLeft = scale({ x: mark.box.x, y: mark.box.y });
		return (
			<rect
				className={styles.pointShape}
				height={mark.box.height * height}
				vectorEffect="non-scaling-stroke"
				width={mark.box.width * width}
				x={topLeft.x}
				y={topLeft.y}
			/>
		);
	}
	if (mark.kind === "point") {
		const point = mark.points[0];
		if (point === undefined) return null;
		const at = scale(point);
		return <circle className={styles.pointShape} cx={at.x} cy={at.y} r={7} vectorEffect="non-scaling-stroke" />;
	}
	if (mark.points.length < 2) return null;
	return (
		<polygon
			className={styles.pointShape}
			points={mark.points.map((point) => `${scale(point).x},${scale(point).y}`).join(" ")}
			vectorEffect="non-scaling-stroke"
		/>
	);
}

function markCoordText(mark: PointMark): string {
	if (mark.kind === "box" && mark.box !== undefined) {
		return `${Math.round(mark.box.x * 100)}%, ${Math.round(mark.box.y * 100)}% · ${Math.round(mark.box.width * 100)}% × ${Math.round(mark.box.height * 100)}%`;
	}
	if (mark.kind === "point") {
		const point = mark.points[0];
		return point === undefined ? "" : `${Math.round(point.x * 100)}%, ${Math.round(point.y * 100)}%`;
	}
	return `${mark.points.length} points`;
}

function cropRect(
	mark: PointMark,
	width: number,
	height: number,
): { x: number; y: number; width: number; height: number } {
	if (mark.kind === "box" && mark.box !== undefined) {
		const sx = Math.max(0, Math.min(width - 1, Math.round(mark.box.x * width)));
		const sy = Math.max(0, Math.min(height - 1, Math.round(mark.box.y * height)));
		const sw = Math.max(1, Math.min(width - sx, Math.round(mark.box.width * width)));
		const sh = Math.max(1, Math.min(height - sy, Math.round(mark.box.height * height)));
		return { x: sx, y: sy, width: sw, height: sh };
	}
	const bounds = markBounds(mark);
	if (mark.kind === "point") {
		const point = mark.points[0] ?? { x: 0.5, y: 0.5 };
		const size = Math.max(8, Math.round(Math.min(width, height) * 0.12));
		const x = Math.max(0, Math.min(width - 1, Math.round(point.x * width - size / 2)));
		const y = Math.max(0, Math.min(height - 1, Math.round(point.y * height - size / 2)));
		return { x, y, width: Math.max(1, Math.min(size, width - x)), height: Math.max(1, Math.min(size, height - y)) };
	}
	const pad = 4;
	const sx = Math.max(0, Math.round(bounds.x * width) - pad);
	const sy = Math.max(0, Math.round(bounds.y * height) - pad);
	const ex = Math.min(width, Math.round((bounds.x + bounds.width) * width) + pad);
	const ey = Math.min(height, Math.round((bounds.y + bounds.height) * height) + pad);
	return { x: sx, y: sy, width: Math.max(1, ex - sx), height: Math.max(1, ey - sy) };
}

function PointCard({
	workspace,
	input,
	draft,
	setDraft,
	status,
	canAnswer,
	pending,
	failed,
	answer,
	mine,
	machine,
}: Props & { readonly machine: MachineId | undefined }) {
	const { t } = useMessages(messages);
	const [marks, setMarks] = useState<PointMark[]>(() => initialMarks(input, draft));
	const [selected, setSelected] = useState(0);
	const [boxGesture, setBoxGesture] = useState<BoxGesture | null>(null);
	const [lassoSegment, setLassoGesture] = useState<LassoGesture | null>(null);
	const [polygonDraft, setPolygonDraft] = useState<PointCoord[]>([]);
	const [url, setUrl] = useState("");
	const [failedImage, setFailedImage] = useState(false);
	const [natural, setNatural] = useState<{ width: number; height: number } | undefined>(undefined);
	const [error, setError] = useState("");
	const [working, setWorking] = useState(false);
	const requested = useRef(false);
	const imgRef = useRef<HTMLImageElement | null>(null);
	const surfaceRef = useRef<HTMLButtonElement | null>(null);
	const hold = useHeld(Files, machine === undefined ? undefined : { workspace, machine }, NO_READ);
	const files = hold.kind === "ready" ? (hold.held.plain as unknown as FilesCalls) : undefined;
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);

	useEffect(() => {
		if (files === undefined || requested.current) return;
		requested.current = true;
		void action
			.overlap(async (ctx) => (await files.download({ path: input.image.path, lasts: "hour" }, ctx)).url)
			.then((result) => {
				if (result.kind === "done") setUrl(result.value);
				else setFailedImage(true);
			});
	}, [files, action, input.image.path]);

	if (status !== "open") {
		let text = "";
		if (typeof mine === "object" && mine !== null && !Array.isArray(mine)) {
			try {
				text = pointSummaryText(input, mine as PointAnswer);
			} catch {
				text = "";
			}
		}
		return <SettledAnswer attrs={{ "data-point-settled": "" }} label={t("pointSettled")} text={text} />;
	}

	const disabled = !canAnswer || pending || working;
	const loaded = natural !== undefined && !failedImage;
	const canDraw = !disabled && loaded;
	const maxed = marks.length >= input.maxMarks;

	const saveDraftMarks = (next: PointMark[]) => {
		if (setDraft) setDraft({ marks: next.map(cloneMark), crops: [] });
	};
	const setNextMarks = (next: PointMark[], select = next.length - 1) => {
		setMarks(next);
		setSelected(Math.max(0, Math.min(next.length - 1, select)));
		saveDraftMarks(next);
		setError("");
	};
	const addMark = (mark: PointMark) => {
		if (!canDraw) return;
		if (maxed) {
			if (input.maxMarks === 1) {
				setNextMarks([mark], 0);
			} else {
				setError(t("pointMaxMarks"));
			}
			return;
		}
		setNextMarks([...marks, mark]);
	};
	const pointFromEvent = (event: ReactPointerEvent<HTMLButtonElement>): PointCoord => {
		const rect = event.currentTarget.getBoundingClientRect();
		const x = rect.width <= 0 ? 0 : (event.clientX - rect.left) / rect.width;
		const y = rect.height <= 0 ? 0 : (event.clientY - rect.top) / rect.height;
		return normalizePoint(x, y);
	};
	const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
		if (!canDraw) return;
		event.preventDefault();
		surfaceRef.current?.focus();
		const point = pointFromEvent(event);
		if (input.mode === "point") {
			addMark({ kind: "point", points: [point], comment: "" });
		} else if (input.mode === "box") {
			if (maxed && input.maxMarks > 1) {
				setError(t("pointMaxMarks"));
				return;
			}
			event.currentTarget.setPointerCapture(event.pointerId);
			setBoxGesture({ kind: "box", start: point, current: point });
		} else if (input.mode === "lasso") {
			if (maxed && input.maxMarks > 1) {
				setError(t("pointMaxMarks"));
				return;
			}
			event.currentTarget.setPointerCapture(event.pointerId);
			setLassoGesture({ kind: "lasso", points: [point] });
		} else if (input.mode === "polygon") {
			if (maxed && input.maxMarks > 1) {
				setError(t("pointMaxMarks"));
				return;
			}
			setPolygonDraft((before) => [...before, point]);
			setError("");
		}
	};
	const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
		if (!canDraw) return;
		if (boxGesture !== null) {
			const point = pointFromEvent(event);
			setBoxGesture({ ...boxGesture, current: point });
		} else if (lassoSegment !== null) {
			const point = pointFromEvent(event);
			const last = lassoSegment.points.at(-1);
			if (last === undefined || Math.hypot(point.x - last.x, point.y - last.y) >= 0.004) {
				setLassoGesture({ kind: "lasso", points: [...lassoSegment.points, point] });
			}
		}
	};
	const finishBox = () => {
		if (boxGesture === null) return;
		const box = boxFromPoints(boxGesture.start, boxGesture.current);
		setBoxGesture(null);
		if (box.width < 0.005 || box.height < 0.005) return;
		addMark({ kind: "box", points: [], box, comment: "" });
	};
	const finishLasso = () => {
		if (lassoSegment === null) return;
		const points = [...lassoSegment.points];
		setLassoGesture(null);
		if (points.length < 3) return;
		addMark({ kind: "lasso", points, comment: "" });
	};
	const onPointerUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
		if (event.currentTarget.hasPointerCapture(event.pointerId)) {
			event.currentTarget.releasePointerCapture(event.pointerId);
		}
		if (boxGesture !== null) finishBox();
		else if (lassoSegment !== null) finishLasso();
	};
	const finishPolygon = () => {
		if (polygonDraft.length < 3) return;
		if (maxed && input.maxMarks > 1) {
			setError(t("pointMaxMarks"));
			return;
		}
		const points = polygonDraft;
		setPolygonDraft([]);
		addMark({ kind: "polygon", points, comment: "" });
	};
	const setComment = (index: number, comment: string) => {
		const next = marks.map((mark, at) => (at === index ? { ...mark, comment } : mark));
		setMarks(next);
		saveDraftMarks(next);
	};
	const removeMark = (index: number) => {
		const next = marks.filter((_, at) => at !== index);
		setNextMarks(next, Math.max(0, index - 1));
	};
	const undoMark = () => {
		if (marks.length === 0) return;
		setNextMarks(marks.slice(0, -1), marks.length - 2);
	};
	const clearAll = () => {
		setNextMarks([], 0);
		setPolygonDraft([]);
		setBoxGesture(null);
		setLassoGesture(null);
	};
	const nudge = (dx: number, dy: number) => {
		const mark = marks[selected];
		if (mark === undefined || mark.kind !== "point") return;
		const point = mark.points[0];
		if (point === undefined) return;
		const moved = normalizePoint(point.x + dx, point.y + dy);
		const next = marks.map((one, at) => (at === selected ? { ...one, points: [moved] } : one));
		setNextMarks(next, selected);
	};
	const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
		const target = event.target as HTMLElement | null;
		if (target !== null && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
		if (event.key === "Escape") {
			setPolygonDraft([]);
			setBoxGesture(null);
			setLassoGesture(null);
			return;
		}
		if (event.key === "Enter" && polygonDraft.length >= 3) {
			event.preventDefault();
			finishPolygon();
			return;
		}
		if (marks[selected]?.kind !== "point") return;
		const delta = event.shiftKey ? 0.05 : 0.01;
		if (event.key === "ArrowLeft") {
			event.preventDefault();
			nudge(-delta, 0);
		} else if (event.key === "ArrowRight") {
			event.preventDefault();
			nudge(delta, 0);
		} else if (event.key === "ArrowUp") {
			event.preventDefault();
			nudge(0, -delta);
		} else if (event.key === "ArrowDown") {
			event.preventDefault();
			nudge(0, delta);
		}
	};

	const uploadCrop = async (img: HTMLImageElement, mark: PointMark, index: number): Promise<PointCrop> => {
		if (files === undefined) throw new Error("files unavailable");
		const width = natural?.width ?? img.naturalWidth;
		const height = natural?.height ?? img.naturalHeight;
		const rect = cropRect(mark, width, height);
		const maxSide = 2048;
		const scale = Math.min(1, maxSide / Math.max(rect.width, rect.height));
		const outWidth = Math.max(1, Math.round(rect.width * scale));
		const outHeight = Math.max(1, Math.round(rect.height * scale));
		const canvas = document.createElement("canvas");
		canvas.width = outWidth;
		canvas.height = outHeight;
		const context = canvas.getContext("2d");
		if (context === null) throw new Error("canvas unavailable");
		context.drawImage(img, rect.x, rect.y, rect.width, rect.height, 0, 0, outWidth, outHeight);
		const blob = await new Promise<Blob>((resolve, reject) => {
			canvas.toBlob((value) => (value === null ? reject(new Error("crop failed")) : resolve(value)), "image/png");
		});
		const attached = await action.overlap(
			async (ctx) => await files.attach({ name: `point-crop-${index + 1}.png` }, ctx),
		);
		if (attached.kind !== "done") throw new Error("attach failed");
		const response = await fetch(attached.value.url, { method: "PUT", body: blob });
		if (!response.ok) throw new Error("upload failed");
		return { mark: index, path: attached.value.path, width: outWidth, height: outHeight };
	};

	const submit = () => {
		if (disabled || marks.length === 0 || !loaded) {
			if (marks.length === 0) setError(t("pointNoMarks"));
			return;
		}
		if (input.crop && files === undefined) {
			setError(t("pointFilesUnavailable"));
			return;
		}
		const trimmed = marks.map((mark) => ({ ...mark, comment: mark.comment.trim() }));
		const payload: PointAnswer = {
			marks: trimmed,
			crops: [],
			...(natural === undefined ? {} : { naturalWidth: natural.width, naturalHeight: natural.height }),
		};
		if (!input.crop) {
			setError("");
			void Promise.resolve(answer(payload)).catch(() => setError(t("pointFailed")));
			return;
		}
		const img = imgRef.current;
		if (img === null) {
			setError(t("pointImageUnavailable"));
			return;
		}
		setWorking(true);
		setError("");
		void (async () => {
			try {
				const crops: PointCrop[] = [];
				for (let index = 0; index < trimmed.length; index++) {
					crops.push(await uploadCrop(img, trimmed[index]!, index));
				}
				await answer({ ...payload, crops });
			} catch {
				setError(t("pointCropFailed"));
			} finally {
				setWorking(false);
			}
		})();
	};

	const hint =
		input.mode === "point"
			? t("pointHintPoint")
			: input.mode === "box"
				? t("pointHintBox")
				: input.mode === "lasso"
					? t("pointHintLasso")
					: t("pointHintPolygon");
	const width = natural?.width ?? 1;
	const height = natural?.height ?? 1;
	const draftBox = boxGesture === null ? undefined : boxFromPoints(boxGesture.start, boxGesture.current);
	const draftPoints = lassoSegment?.points ?? polygonDraft;

	return (
		<fieldset className={styles.root} data-point-form="" aria-label={input.title} onKeyDown={onKeyDown} tabIndex={-1}>
			<legend className={styles.legend}>{input.title}</legend>
			{input.question === "" ? null : <p className={styles.hint}>{input.question}</p>}
			<span className={styles.artifactsStatusLine} data-point-mode={input.mode}>
				{input.image.label}
			</span>
			<p className={styles.hint}>{hint}</p>
			{failedImage ? (
				<div className={styles.pointPlaceholder} data-point-unavailable="">
					{t("pointImageUnavailable")}
				</div>
			) : url === "" ? (
				<div className={styles.pointPlaceholder} data-point-loading="">
					{t("pointLoadingImage")}
				</div>
			) : (
				<div className={styles.pointSurface} data-point-surface="">
					<img
						ref={imgRef}
						alt={input.image.label}
						className={styles.pointImage}
						draggable={false}
						onError={() => setFailedImage(true)}
						onLoad={(event) => {
							const image = event.currentTarget;
							setNatural({ width: image.naturalWidth, height: image.naturalHeight });
						}}
						src={url}
					/>
					{loaded ? (
						<button
							ref={surfaceRef}
							aria-label={hint}
							className={styles.pointOverlayWrap}
							data-point-overlay=""
							onPointerCancel={onPointerUp}
							onPointerDown={onPointerDown}
							onPointerMove={onPointerMove}
							onPointerUp={onPointerUp}
							type="button"
						>
							<svg
								aria-hidden="true"
								className={styles.pointOverlay}
								preserveAspectRatio="none"
								viewBox={`0 0 ${width} ${height}`}
							>
								{marks.map((mark, index) => {
									return (
										<g
											// biome-ignore lint/suspicious/noArrayIndexKey: marks are ordered and removed by index
											key={index}
											data-point-shape={index}
											data-selected={index === selected ? "" : undefined}
											style={{ "--point-mark-color": pointMarkColor(index) } as CSSProperties}
										>
											<PointsOverlay mark={mark} width={width} height={height} />
										</g>
									);
								})}
								{draftBox === undefined ? null : (
									<rect
										className={styles.pointDraftShape}
										height={draftBox.height * height}
										vectorEffect="non-scaling-stroke"
										width={draftBox.width * width}
										x={draftBox.x * width}
										y={draftBox.y * height}
									/>
								)}
								{draftPoints.length >= 2 ? (
									<polyline
										className={styles.pointDraftShape}
										points={draftPoints.map((point) => `${point.x * width},${point.y * height}`).join(" ")}
										vectorEffect="non-scaling-stroke"
									/>
								) : null}
								{input.mode === "polygon"
									? polygonDraft.map((point, index) => (
											<circle
												// biome-ignore lint/suspicious/noArrayIndexKey: polygon vertices are positional
												key={index}
												className={styles.pointDraftShape}
												cx={point.x * width}
												cy={point.y * height}
												r={4}
												vectorEffect="non-scaling-stroke"
											/>
										))
									: null}
							</svg>
						</button>
					) : null}
				</div>
			)}
			{input.mode === "polygon" && polygonDraft.length > 0 ? (
				<div className={styles.actionButtons}>
					<Button
						data-point-clear-draft=""
						disabled={disabled}
						hierarchy="tertiary"
						onClick={() => setPolygonDraft([])}
						type="button"
					>
						{t("pointClearDraft")}
					</Button>
					<Button
						data-point-finish=""
						disabled={disabled || polygonDraft.length < 3}
						onClick={finishPolygon}
						type="button"
					>
						{t("pointFinishPolygon")}
					</Button>
				</div>
			) : null}
			<div className={styles.pointToolbar}>
				<span className={styles.hint} data-point-count="">
					{t("pointMarkCount", marks.length)}
				</span>
				<div className={styles.actionButtons}>
					<Button
						data-point-undo=""
						disabled={disabled || marks.length === 0}
						hierarchy="tertiary"
						onClick={undoMark}
						type="button"
					>
						{t("pointUndo")}
					</Button>
					<Button
						data-point-clear-all=""
						disabled={disabled || marks.length === 0}
						hierarchy="tertiary"
						onClick={clearAll}
						type="button"
					>
						{t("pointClearAll")}
					</Button>
				</div>
			</div>
			{marks.length === 0 ? null : (
				<ul className={styles.pointMarkList} data-point-marks="">
					{marks.map((mark, index) => (
						<li
							// biome-ignore lint/suspicious/noArrayIndexKey: marks are ordered and removed by index
							key={index}
							className={styles.pointMarkRow}
							data-point-mark={index}
							data-selected={index === selected ? "" : undefined}
							style={{ "--point-mark-color": pointMarkColor(index) } as CSSProperties}
						>
							<div className={styles.pointMarkHead}>
								<button
									aria-label={t("pointSelectMark", index + 1)}
									aria-pressed={index === selected}
									className={styles.pointMarkSelect}
									data-point-select={index}
									onClick={() => setSelected(index)}
									type="button"
								>
									<span className={styles.pointMarkNumber}>{index + 1}</span>
									<span>
										{mark.kind === "point"
											? t("pointMarkPoint")
											: mark.kind === "box"
												? t("pointMarkBox")
												: mark.kind === "lasso"
													? t("pointMarkLasso")
													: t("pointMarkPolygon")}
									</span>
								</button>
								<span className={styles.pointMarkMeta}>{markCoordText(mark)}</span>
								<Button
									aria-label={t("pointRemoveMark", index + 1)}
									data-point-remove={index}
									disabled={disabled}
									hierarchy="tertiary"
									onClick={() => removeMark(index)}
									type="button"
								>
									{t("pointRemove")}
								</Button>
							</div>
							<TextArea
								aria-label={t("pointMarkComment", index + 1)}
								className={`${styles.otherInput} ${styles.pointCommentInput}`}
								data-point-comment={index}
								disabled={disabled}
								onValueChange={(text) => setComment(index, text)}
								placeholder={t("pointMarkCommentPlaceholder")}
								rows={1}
								value={mark.comment}
							/>
						</li>
					))}
				</ul>
			)}
			{input.crop ? (
				<p className={styles.hint} data-point-crop-hint="">
					{working ? t("pointCropWorking") : t("pointCropHint")}
				</p>
			) : null}
			{failed || error !== "" ? <ErrorLine text={error !== "" ? error : t("pointFailed")} /> : null}
			<div className={styles.actions}>
				<p className={styles.artifactSummary}>{t("pointMarkCount", marks.length)}</p>
				<div className={styles.actionButtons}>
					<Button
						data-point-submit=""
						disabled={disabled || marks.length === 0 || !loaded || (input.crop && files === undefined)}
						onClick={submit}
						type="button"
					>
						{working ? t("pointCropWorking") : t("pointSubmit")}
					</Button>
				</div>
			</div>
		</fieldset>
	);
}
