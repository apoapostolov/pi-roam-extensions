// The artifact choice card: 2 to 6 artifacts shown at the end of a reply (images as thumbnails, videos with Play,
// text documents with a preview, PDFs and other files opened in the File pane). Every tile has Download at the bottom
// right of its preview and, for images and text documents, Copy beside it. The person picks one primary (the rest stay
// as backups) or ranks up to `max` artifacts, rank 1 highest.

import { Button, IconButton } from "@earendil-works/elanor-react";
import { type Context, idOf, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Machine, type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import {
	CheckIcon,
	CloseIcon,
	DescriptionIcon,
	DownloadIcon,
	ErrorLine,
	ImageIcon,
	useAction,
	useHeld,
	useMessages,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { artifactKind, artifactTitle, baseName, composeAnswerText, pickArtifact, picksFromText } from "./artifacts.ts";
import styles from "./ask-next.module.css";
import type { Artifact, ArtifactsAnswer, ArtifactsInput } from "./contract.ts";
import { messages } from "./messages.ts";
import { SettledAnswer } from "./ui.tsx";

/** What the card's Files hold reads: nothing, its methods only. */
const NO_READ = [] as const;

/** The plain methods of the machine's Files a card calls. */
type FilesCalls = {
	download(
		args: { readonly path: string; readonly lasts?: "once" | "hour" | "day" },
		ctx: Context,
	): Promise<{ url: string }>;
	info(args: { readonly path: string }, ctx: Context): Promise<{ readonly size: number }>;
	read(
		args: { readonly path: string },
		ctx: Context,
	): Promise<{ readonly kind: "text"; readonly text: string } | { readonly kind: "download"; readonly size: number }>;
};

type ArtifactProps = RequestFormProps<ArtifactsInput, ArtifactsAnswer>;

/** The artifact card: the session's machine resolved, then the card itself. */
export function ArtifactsForm(props: ArtifactProps) {
	if (props.session === undefined) return <ArtifactsWithoutSession {...props} />;
	return <ArtifactsWithSession {...props} session={props.session} />;
}

/** In a place without one conversation: the workspace's This device. */
function ArtifactsWithoutSession(props: ArtifactProps) {
	const machine = useThisDevice(props.workspace);
	return <ArtifactsCard {...props} machine={machine} />;
}

/** In a conversation: where it works (its agent's location), else This device in its workspace. */
function ArtifactsWithSession(props: ArtifactProps & { readonly session: SessionId }) {
	const location = useConversationLocation(props.session, undefined);
	const device = useThisDevice(props.workspace);
	const machine = location.kind === "ready" && location.chosen ? location.chosen.machine : device;
	return <ArtifactsCard {...props} machine={machine} />;
}

/** This device's machine in `workspace`, when the person sees it there. */
function useThisDevice(workspace: WorkspaceId): MachineId | undefined {
	const devices = useThings(workspace, { kind: ThisDevice });
	if (devices.kind !== "ready") return undefined;
	const row = devices.rows.at(-1);
	if (row === undefined) return undefined;
	return idOf(Machine, row) as MachineId | undefined;
}

/** Copy glyph (Elanor's set has no copy icon). */
function CopyGlyph() {
	return (
		<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" focusable="false">
			<rect x="8" y="8" width="11" height="11" rx="2" />
			<path d="M16 8V7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h1" />
		</svg>
	);
}

/** Play glyph. */
function PlayGlyph() {
	return (
		<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
			<path d="M8 5.5v13l11-6.5-11-6.5Z" />
		</svg>
	);
}

/** A size in bytes as a short label. */
function sizeLabel(bytes: number): string {
	if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
	return `${bytes} B`;
}

type Viewer = {
	readonly index: number;
	readonly text?:
		| { readonly kind: "loading" }
		| { readonly kind: "ready"; readonly text: string }
		| { readonly kind: "failed" };
};

function ArtifactsCard({
	input,
	workspace,
	machine,
	...props
}: ArtifactProps & { readonly machine: MachineId | undefined }) {
	const { t } = useMessages(messages);
	const hold = useHeld(Files, machine === undefined ? undefined : { workspace, machine }, NO_READ);
	const files = hold.kind === "ready" ? (hold.held.plain as unknown as FilesCalls) : undefined;
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	const side = useSessionSide();
	const [picked, setPicked] = useState<number[]>(() => picksFromText(input, props.draft?.text ?? ""));
	const [urls, setUrls] = useState<Readonly<Record<string, string>>>({});
	const [sizes, setSizes] = useState<Readonly<Record<string, number>>>({});
	const [viewer, setViewer] = useState<Viewer | undefined>(undefined);
	const [copied, setCopied] = useState<string | undefined>(undefined);
	const [failedPath, setFailedPath] = useState<string | undefined>(undefined);
	const [actionError, setActionError] = useState<string | undefined>(undefined);
	const requested = useRef(new Set<string>());
	const askedSizes = useRef(new Set<string>());

	// Signed addresses for the images and videos' previews, and each artifact's size, once Files is held.
	useEffect(() => {
		if (files === undefined) return;
		for (const artifact of input.artifacts) {
			const kind = artifactKind(artifact.path);
			if (kind === "image" && !requested.current.has(artifact.path) && urls[artifact.path] === undefined) {
				requested.current.add(artifact.path);
				const path = artifact.path;
				void action
					.overlap(async (ctx) => (await files.download({ path, lasts: "hour" }, ctx)).url)
					.then((result) => {
						if (result.kind === "done") setUrls((before) => ({ ...before, [path]: result.value }));
					});
			}
			if (!askedSizes.current.has(artifact.path) && sizes[artifact.path] === undefined) {
				askedSizes.current.add(artifact.path);
				const path = artifact.path;
				void action
					.overlap(async (ctx) => (await files.info({ path }, ctx)).size)
					.then((result) => {
						if (result.kind === "done") setSizes((before) => ({ ...before, [path]: result.value }));
					});
			}
		}
	}, [files, action, input.artifacts, urls, sizes]);

	// Settled: the person's own answer stays as the record of what was sent.
	if (props.status !== "open") {
		if (props.mine === null || props.mine === undefined || props.mine.text === "") return null;
		return (
			<SettledAnswer attrs={{ "data-artifacts-settled": "" }} label={t("stepsYourChoice")} text={props.mine.text} />
		);
	}

	const canPick = props.canAnswer && !props.pending;
	const ranked = input.mode === "ranked";
	const choose = (index: number) => {
		if (!canPick) return;
		const next = pickArtifact(input, picked, index);
		setPicked(next);
		setFailedPath(undefined);
		props.setDraft({ text: composeAnswerText(input, next) });
	};
	const send = () => {
		if (!canPick || picked.length === 0) return;
		void props.answer({ text: composeAnswerText(input, picked) });
	};
	const download = (artifact: Artifact) => {
		if (files === undefined) return;
		setActionError(undefined);
		const path = artifact.path;
		void action
			.overlap(async (ctx) => {
				const { url } = await files.download({ path, lasts: "once" }, ctx);
				const link = document.createElement("a");
				link.href = url;
				link.download = baseName(path);
				link.click();
				return true;
			})
			.then((result) => {
				if (result.kind === "failed") setActionError(t("artifactsDownloadFailed"));
			});
	};
	const copy = (artifact: Artifact, kind: "text" | "image") => {
		if (files === undefined) return;
		setActionError(undefined);
		const path = artifact.path;
		void action
			.overlap(async (ctx) => {
				if (kind === "text") {
					const content = await files.read({ path }, ctx);
					if (content.kind !== "text") return false;
					await navigator.clipboard.writeText(content.text);
					return true;
				}
				let url = urls[path];
				if (url === undefined) {
					url = (await files.download({ path, lasts: "hour" }, ctx)).url;
					setUrls((before) => ({ ...before, [path]: url! }));
				}
				const response = await fetch(url);
				const blob = await response.blob();
				await navigator.clipboard.write([new ClipboardItem({ [blob.type || "image/png"]: blob })]);
				return true;
			})
			.then((result) => {
				if (result.kind === "done" && result.value) {
					setCopied(path);
					setFailedPath(undefined);
				} else {
					setCopied(undefined);
					setFailedPath(path);
				}
			});
	};
	const loadPreviewUrl = (path: string) => {
		if (files === undefined || urls[path] !== undefined) return;
		void action
			.overlap(async (ctx) => (await files.download({ path, lasts: "hour" }, ctx)).url)
			.then((result) => {
				if (result.kind === "done") setUrls((before) => ({ ...before, [path]: result.value }));
			});
	};
	const openInFiles = (artifact: Artifact) => {
		if (machine === undefined) return;
		if (side !== undefined) {
			side.open(FilePane, { machine, path: artifact.path }, { pending: true });
			return;
		}
		// Outside a session area: show the file's download in a new tab.
		if (files === undefined) return;
		const path = artifact.path;
		void action
			.overlap(async (ctx) => (await files.download({ path, lasts: "once" }, ctx)).url)
			.then((result) => {
				if (result.kind === "done") window.open(result.value, "_blank", "noopener,noreferrer");
			});
	};
	const open = (index: number) => {
		const artifact = input.artifacts[index];
		if (artifact === undefined) return;
		const kind = artifactKind(artifact.path);
		if (kind === "pdf" || kind === "file") {
			openInFiles(artifact);
			return;
		}
		if (kind === "image" || kind === "video") loadPreviewUrl(artifact.path);
		if (kind === "text") {
			setViewer({ index, text: { kind: "loading" } });
			if (files === undefined) {
				setViewer({ index, text: { kind: "failed" } });
				return;
			}
			const path = artifact.path;
			void action
				.overlap(async (ctx) => files.read({ path }, ctx))
				.then((result) => {
					if (result.kind === "done" && result.value.kind === "text") {
						setViewer({ index, text: { kind: "ready", text: result.value.text } });
					} else {
						setViewer({ index, text: { kind: "failed" } });
					}
				});
			return;
		}
		setViewer({ index });
	};
	const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
		if (!canPick || event.metaKey || event.ctrlKey || event.altKey) return;
		const target = event.target as HTMLElement | null;
		const tag = target?.tagName;
		if (tag === "INPUT" || tag === "TEXTAREA" || target?.isContentEditable === true) return;
		if (/^[1-9]$/.test(event.key)) {
			const index = Number(event.key) - 1;
			if (index < input.artifacts.length) {
				event.preventDefault();
				choose(index);
			}
			return;
		}
		if (event.key === "Enter" && tag !== "BUTTON" && tag !== "A") {
			event.preventDefault();
			send();
		}
	};
	const opened = viewer === undefined ? undefined : input.artifacts[viewer.index];
	const openKind = opened === undefined ? undefined : artifactKind(opened.path);
	const usedLabel = ranked ? t("artifactsUseCount", picked.length) : t("artifactsUse");
	const chosen = picked[0];
	const summary =
		chosen === undefined
			? ranked
				? t("artifactsHintRanked", input.max)
				: t("artifactsHintOne")
			: ranked
				? `Primary (rank 1): ${artifactTitle(input.artifacts[chosen]!)} · ${input.artifacts.length - 1} backups kept.`
				: `Primary: ${artifactTitle(input.artifacts[chosen]!)} · ${input.artifacts.length - 1} backups kept.`;

	return (
		<fieldset
			className={styles.root}
			data-artifacts-form=""
			onKeyDown={onKeyDown}
			aria-label={input.title === "" ? t("artifactsTitle") : input.title}
		>
			<legend className={styles.legend}>{input.title === "" ? t("artifactsTitle") : input.title}</legend>
			<p className={styles.hint}>{ranked ? t("artifactsHintRanked", input.max) : t("artifactsHintOne")}</p>
			<div className={styles.artifactsGrid} data-artifacts-grid="">
				{input.artifacts.map((artifact, index) => {
					const kind = artifactKind(artifact.path);
					const rank = picked.indexOf(index);
					const selected = rank >= 0;
					const copyable = kind === "image" || kind === "text";
					const size = sizes[artifact.path];
					const meta = size === undefined ? undefined : sizeLabel(size);
					const title = artifactTitle(artifact);
					const kindLabel =
						kind === "image"
							? t("artifactsKindImage")
							: kind === "video"
								? t("artifactsKindVideo")
								: kind === "text"
									? t("artifactsKindText")
									: kind === "pdf"
										? t("artifactsKindPdf")
										: t("artifactsKindFile");
					const previewUrl = urls[artifact.path];
					const status = ranked
						? rank >= 0
							? t("artifactsRank", rank + 1)
							: picked.length > 0
								? t("artifactsBackup")
								: undefined
						: rank === 0
							? t("artifactsPrimary")
							: picked.length > 0
								? t("artifactsBackup")
								: undefined;
					return (
						// biome-ignore lint/a11y/noStaticElementInteractions: the tile is a radio or checkbox with keyboard handling, holding its preview action buttons beside it
						// biome-ignore lint/a11y/useAriaPropsSupportedByRole: the tile is a radio or checkbox; role and aria-checked are set together
						<div
							key={artifact.path}
							className={styles.artifactTile}
							role={ranked ? "checkbox" : "radio"}
							aria-checked={selected}
							aria-label={`${title} — ${kindLabel}${status === undefined ? "" : ` — ${status}`}`}
							data-artifacts-option={index}
							data-selected={selected ? "" : undefined}
							data-kind={kind}
							tabIndex={canPick ? 0 : -1}
							onClick={() => choose(index)}
							onKeyDown={(event) => {
								if (event.key === "Enter" || event.key === " ") {
									event.preventDefault();
									choose(index);
								}
							}}
						>
							<div className={styles.artifactPreview}>
								{kind === "image" ? (
									previewUrl === undefined ? (
										<span className={styles.artifactPlaceholder}>
											<ImageIcon />
										</span>
									) : (
										<img className={styles.artifactShot} src={previewUrl} alt="" />
									)
								) : kind === "video" ? (
									<>
										{previewUrl === undefined ? (
											<span className={styles.artifactPlaceholder}>
												<PlayGlyph />
											</span>
										) : (
											<>
												<video
													className={styles.artifactShot}
													muted
													playsInline
													preload="metadata"
													src={previewUrl}
												/>
											</>
										)}
										<button
											type="button"
											className={styles.artifactPlay}
											aria-label={`${t("artifactsPlay")} ${title}`}
											data-artifact-play=""
											onClick={(event) => {
												event.stopPropagation();
												open(index);
											}}
										>
											<PlayGlyph />
										</button>
									</>
								) : (
									<span className={styles.artifactPlaceholder}>
										{kind === "text" || kind === "pdf" ? <DescriptionIcon /> : <DescriptionIcon />}
									</span>
								)}
								<span className={styles.artifactKind}>{kindLabel}</span>
								<span
									className={styles.artifactMark}
									aria-hidden="true"
									data-ranked={ranked && selected ? "" : undefined}
								>
									{selected ? ranked ? rank + 1 : <CheckIcon /> : null}
								</span>
								{status === undefined ? null : (
									<span className={styles.artifactStatus} data-artifact-status="">
										{status}
									</span>
								)}
								<span className={styles.artifactTools}>
									{copyable ? (
										<IconButton
											aria-label={
												copied === artifact.path
													? t("artifactsCopied")
													: kind === "image"
														? t("artifactsCopyImage")
														: t("artifactsCopyText")
											}
											className={styles.artifactTool}
											data-artifact-copy=""
											density="default"
											disabled={files === undefined}
											hierarchy="secondary"
											onClick={(event) => {
												event.stopPropagation();
												copy(artifact, kind);
											}}
											title={kind === "image" ? t("artifactsCopyImage") : t("artifactsCopyText")}
											type="button"
										>
											{copied === artifact.path ? <CheckIcon /> : <CopyGlyph />}
										</IconButton>
									) : null}
									<IconButton
										aria-label={t("artifactsDownload")}
										className={styles.artifactTool}
										data-artifact-download=""
										density="default"
										disabled={files === undefined}
										hierarchy="secondary"
										onClick={(event) => {
											event.stopPropagation();
											download(artifact);
										}}
										title={t("artifactsDownload")}
										type="button"
									>
										<DownloadIcon />
									</IconButton>
								</span>
							</div>
							<div className={styles.artifactBody}>
								<div className={styles.artifactNameRow}>
									<span className={styles.artifactName}>{title}</span>
									<Button
										density="compact"
										hierarchy="tertiary"
										aria-label={`${kind === "video" ? t("artifactsPlay") : t("artifactsOpen")} ${title}`}
										data-artifact-open=""
										onClick={(event) => {
											event.stopPropagation();
											open(index);
										}}
										type="button"
									>
										{kind === "video" ? t("artifactsPlay") : t("artifactsOpen")}
									</Button>
								</div>
								<span className={styles.artifactMeta}>
									{meta === undefined ? kindLabel : `${kindLabel} · ${meta}`}
								</span>
								{artifact.description === "" ? null : (
									<span className={styles.artifactDesc}>{artifact.description}</span>
								)}
								{failedPath === artifact.path ? <ErrorLine text={t("artifactsCopyFailed")} /> : null}
							</div>
						</div>
					);
				})}
			</div>
			{opened === undefined ? null : (
				<section className={styles.artifactViewer} data-artifact-viewer="">
					<header className={styles.artifactViewerHead}>
						<span className={styles.artifactViewerTitle}>{artifactTitle(opened)}</span>
						<div className={styles.artifactViewerActions}>
							<Button density="compact" hierarchy="tertiary" onClick={() => openInFiles(opened)} type="button">
								{t("artifactsOpenInFiles")}
							</Button>
							<IconButton
								aria-label={t("artifactsOpenInFiles")}
								onClick={() => setViewer(undefined)}
								type="button"
							>
								<CloseIcon />
							</IconButton>
						</div>
					</header>
					{openKind === "image" ? (
						urls[opened.path] === undefined ? (
							<p className={styles.hint}>{t("artifactsLoading")}</p>
						) : (
							<img className={styles.artifactFullImage} src={urls[opened.path]} alt={artifactTitle(opened)} />
						)
					) : openKind === "video" ? (
						urls[opened.path] === undefined ? (
							<p className={styles.hint}>{t("artifactsLoading")}</p>
						) : (
							<>
								{/* biome-ignore lint/a11y/useMediaCaption: a file's own video stream, played as it is */}
								<video className={styles.artifactVideo} controls autoPlay playsInline src={urls[opened.path]} />
							</>
						)
					) : viewer?.text?.kind === "ready" ? (
						<pre className={styles.artifactText}>
							{viewer.text.text === "" ? t("artifactsTextEmpty") : viewer.text.text}
						</pre>
					) : (
						<p className={styles.hint}>
							{viewer?.text?.kind === "failed" ? t("artifactsUnavailable") : t("artifactsLoading")}
						</p>
					)}
				</section>
			)}
			{props.failed ? <ErrorLine text={t("stepsFailed")} /> : null}
			{actionError === undefined ? null : <ErrorLine text={actionError} />}
			<div className={styles.actions}>
				<p className={styles.artifactSummary} data-artifacts-summary="">
					{summary}
				</p>
				<div className={styles.actionButtons}>
					<Button
						data-artifacts-dismiss=""
						disabled={props.pending}
						hierarchy="tertiary"
						onClick={() => void props.decline()}
						type="button"
					>
						{t("stepsNotNow")}
					</Button>
					<Button
						data-artifacts-send=""
						disabled={!canPick || picked.length === 0}
						onClick={send}
						pending={props.pending}
						type="button"
					>
						{usedLabel}
					</Button>
				</div>
			</div>
		</fieldset>
	);
}
