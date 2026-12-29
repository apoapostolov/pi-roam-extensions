// The artifact choice card: 2 to 6 artifacts shown at the end of a reply (images as thumbnails, videos with a first
// frame and Play, text documents as a readable paper preview, PDFs as a document cover, ZIP archives with their files
// listed, audio with a waveform, other files with an extension card; PDFs, audio and other files open in the File
// pane). Clicking an image, or a video thumbnail outside its Play button, opens the darkroom overlay at 90% viewport.
// Every tile has Download at the bottom right of its preview and, for images and text documents, Copy beside it.
// The person picks one primary (the rest stay as backups) or ranks up to `max` artifacts, rank 1 highest.

import { Button, IconButton } from "@earendil-works/elanor-react";
import { type Context, idOf, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Machine, type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import {
	ArchiveIcon,
	CheckIcon,
	CloseIcon,
	createPortal,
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
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import {
	type ArtifactFlavor,
	artifactFlavor,
	artifactKind,
	artifactTitle,
	baseName,
	composeAnswerText,
	extensionOf,
	formatBytes,
	pickArtifact,
	picksFromText,
	previewExcerpt,
	type ZipEntry,
	zipEntries,
} from "./artifacts.ts";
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

/** Something loaded for a preview: while loading, once ready, or failed. */
type Loadable<T> =
	| { readonly kind: "loading" }
	| { readonly kind: "ready"; readonly value: T }
	| { readonly kind: "failed" };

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

/** Pause glyph. */
function PauseGlyph() {
	return (
		<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
			<rect x="6.5" y="5" width="4" height="14" rx="1" />
			<rect x="13.5" y="5" width="4" height="14" rx="1" />
		</svg>
	);
}

/** Film glyph, while a video's first frame loads or when it can't be shown. */
function FilmGlyph() {
	return (
		<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true" focusable="false">
			<rect x="3" y="5" width="18" height="14" rx="2.5" />
			<path d="M7 5v14M17 5v14M3 9h4M3 15h4M17 9h4M17 15h4" />
		</svg>
	);
}

/** A video's first frame, captured from a hidden video element; the film glyph until it arrives. */
function VideoFrame({ src, onDuration }: { readonly src: string; readonly onDuration: (seconds: number) => void }) {
	const [frame, setFrame] = useState<string>();
	const [failed, setFailed] = useState(false);
	const reportDuration = useRef(onDuration);
	reportDuration.current = onDuration;
	useEffect(() => {
		let cancelled = false;
		const video = document.createElement("video");
		video.muted = true;
		video.playsInline = true;
		video.preload = "auto";
		const capture = () => {
			if (cancelled) return;
			try {
				const width = video.videoWidth;
				const height = video.videoHeight;
				if (width === 0 || height === 0) {
					setFailed(true);
					return;
				}
				const canvas = document.createElement("canvas");
				const scaled = Math.min(width, 480);
				canvas.width = scaled;
				canvas.height = Math.round((scaled * height) / width);
				const context = canvas.getContext("2d");
				if (context === null) {
					setFailed(true);
					return;
				}
				context.drawImage(video, 0, 0, canvas.width, canvas.height);
				setFrame(canvas.toDataURL("image/jpeg", 0.76));
			} catch {
				setFailed(true);
			}
		};
		const onLoaded = () => {
			if (cancelled) return;
			if (Number.isFinite(video.duration)) reportDuration.current(video.duration);
			try {
				if (video.duration > 0.3) video.currentTime = Math.min(0.25, video.duration / 5);
				else capture();
			} catch {
				capture();
			}
		};
		video.addEventListener("loadeddata", onLoaded);
		video.addEventListener("seeked", capture);
		video.addEventListener("error", () => {
			if (!cancelled) setFailed(true);
		});
		video.src = src;
		video.load();
		return () => {
			cancelled = true;
			video.removeAttribute("src");
			video.load();
		};
	}, [src]);
	if (frame !== undefined) return <img className={styles.artifactShot} src={frame} alt="" data-artifact-frame="" />;
	return (
		<span className={styles.artifactFilmArt} data-failed={failed ? "" : undefined} aria-hidden="true">
			<FilmGlyph />
		</span>
	);
}

/** Seconds as `m:ss`. */
function durationLabel(seconds: number | undefined): string | undefined {
	if (seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return undefined;
	const total = Math.round(seconds);
	const minutes = Math.floor(total / 60);
	const rest = total % 60;
	return `${minutes}:${String(rest).padStart(2, "0")}`;
}

/** A text document's paper preview (the design test's sheet), with the top of the text written on it. */
function TextArt({
	title,
	flavor,
	ext,
	state,
	emptyLabel,
}: {
	readonly title: string;
	readonly flavor: ArtifactFlavor;
	readonly ext: string;
	readonly state: Loadable<string> | undefined;
	readonly emptyLabel: string;
}) {
	const badge = ext === "" ? "TXT" : ext.toUpperCase();
	const loading = state === undefined || state.kind === "loading";
	const failed = state?.kind === "failed";
	const text = state?.kind === "ready" ? state.value : "";
	const body = flavor === "prose" ? previewExcerpt(text) : text.trim().slice(0, 420);
	return (
		<div
			className={styles.artifactPaper}
			data-flavor={flavor}
			data-loading={loading ? "" : undefined}
			aria-hidden="true"
		>
			<span className={styles.artifactPaperKicker}>{badge}</span>
			<span className={styles.artifactPaperTitle}>{title}</span>
			{loading ? (
				<span className={styles.artifactPaperLines}>
					<span />
					<span />
					<span />
				</span>
			) : failed ? (
				<span className={styles.artifactPaperFail}>
					<DescriptionIcon />
				</span>
			) : (
				<span className={styles.artifactPaperText} data-prose={flavor === "prose" ? "" : undefined}>
					{body === "" ? emptyLabel : body}
				</span>
			)}
		</div>
	);
}

/** A PDF's cover preview (the design test's sheet): its badge, title and ruled lines. */
function PdfArt({ title }: { readonly title: string }) {
	return (
		<div className={styles.artifactPaper} data-flavor="pdf" aria-hidden="true">
			<span className={styles.artifactPaperKicker}>PDF</span>
			<span className={styles.artifactPaperTitle}>{title}</span>
			<span className={styles.artifactPaperLines} data-lines="4">
				<span />
				<span />
				<span />
				<span />
			</span>
		</div>
	);
}

/** A ZIP archive's preview: the centered archive glyph above the top of its file list. */
function ArchiveArt({
	ext,
	state,
	countLabel,
	moreLabel,
	archiveLabel,
}: {
	readonly ext: string;
	readonly state: Loadable<readonly ZipEntry[]> | undefined;
	readonly countLabel: (count: number) => string;
	readonly moreLabel: (count: number) => string;
	readonly archiveLabel: (ext: string) => string;
}) {
	if (state?.kind === "ready" && state.value.length > 0) {
		const entries = state.value;
		const shown = entries.slice(0, 2);
		return (
			<div className={styles.artifactArchiveArt} aria-hidden="true">
				<div className={styles.artifactArchiveEmblem}>
					<ArchiveIcon />
				</div>
				<div className={styles.artifactArchiveSide}>
					<span className={styles.artifactArchiveCount}>
						{`${archiveLabel(ext)} · ${countLabel(entries.length)}`}
					</span>
					<ul className={styles.artifactArchiveList}>
						{shown.map((entry) => (
							<li key={entry.name}>
								<span className={styles.artifactArchiveName}>{baseName(entry.name)}</span>
								<span className={styles.artifactArchiveSize}>{formatBytes(entry.size)}</span>
							</li>
						))}
					</ul>
					{entries.length > shown.length ? (
						<span className={styles.artifactArchiveMore}>{moreLabel(entries.length - shown.length)}</span>
					) : null}
				</div>
			</div>
		);
	}
	if (state?.kind === "ready" || state?.kind === "failed") {
		return (
			<div className={styles.artifactArchiveEmpty} aria-hidden="true">
				<div className={styles.artifactArchiveEmblem}>
					<ArchiveIcon />
				</div>
				<span>{archiveLabel(ext)}</span>
			</div>
		);
	}
	return (
		<div className={styles.artifactArchiveArt} data-loading="" aria-hidden="true">
			<div className={styles.artifactArchiveEmblem}>
				<ArchiveIcon />
			</div>
			<div className={styles.artifactArchiveSide}>
				<span className={styles.artifactArchiveCount}>{archiveLabel(ext)}</span>
				<span className={styles.artifactSkeleton}>
					<span />
					<span />
					<span />
				</span>
			</div>
		</div>
	);
}

/** An audio file's preview: the waveform centered with a Play button that plays it in place. */
function AudioArt({
	src,
	playLabel,
	pauseLabel,
}: {
	readonly src: string | undefined;
	readonly playLabel: string;
	readonly pauseLabel: string;
}) {
	const audioRef = useRef<HTMLAudioElement>(null);
	const [playing, setPlaying] = useState(false);
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		const audio = audioRef.current;
		setPlaying(false);
		setFailed(false);
		if (audio === null) return;
		const onPlay = () => setPlaying(true);
		const onStop = () => setPlaying(false);
		const onError = () => {
			setPlaying(false);
			setFailed(true);
		};
		audio.addEventListener("play", onPlay);
		audio.addEventListener("pause", onStop);
		audio.addEventListener("ended", onStop);
		audio.addEventListener("error", onError);
		return () => {
			audio.removeEventListener("play", onPlay);
			audio.removeEventListener("pause", onStop);
			audio.removeEventListener("ended", onStop);
			audio.removeEventListener("error", onError);
		};
	}, []);
	const toggle = () => {
		const audio = audioRef.current;
		if (audio === null || src === undefined) return;
		if (audio.paused) {
			void audio.play().catch(() => setFailed(true));
		} else {
			audio.pause();
		}
	};
	return (
		<div className={styles.artifactAudioArt}>
			{/* biome-ignore lint/a11y/useMediaCaption: an audio file played as it is */}
			<audio className={styles.artifactAudioHidden} ref={audioRef} preload="metadata" src={src} />
			<span className={styles.artifactWave} data-playing={playing ? "" : undefined} aria-hidden="true">
				{Array.from({ length: 30 }, (_, index) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: decorative fixed bars
					<i key={index} />
				))}
			</span>
			<button
				type="button"
				aria-label={playing ? pauseLabel : playLabel}
				className={styles.artifactWavePlay}
				data-artifact-audio-play=""
				disabled={src === undefined || failed}
				aria-pressed={playing}
				onClick={(event) => {
					event.stopPropagation();
					toggle();
				}}
				title={playing ? pauseLabel : playLabel}
			>
				{playing ? <PauseGlyph /> : <PlayGlyph />}
			</button>
		</div>
	);
}

/** Any other file's art: a file card with its extension. */
function OtherArt({ ext, label }: { readonly ext: string; readonly label: string }) {
	return (
		<div className={styles.artifactOtherArt} aria-hidden="true">
			<span className={styles.artifactOtherSheet}>
				<DescriptionIcon />
				<span className={styles.artifactExt}>{ext === "" ? label.toUpperCase() : ext.toUpperCase()}</span>
			</span>
		</div>
	);
}

type Darkroom = { readonly index: number };

/** The 90% fullscreen darkroom overlay for one image or video. A backdrop click, Escape or Close closes it. */
function ArtifactDarkroom({
	title,
	flavor,
	url,
	closeLabel,
	detailLabel,
	loadingLabel,
	onClose,
}: {
	readonly title: string;
	readonly flavor: "image" | "video";
	readonly url: string | undefined;
	readonly closeLabel: string;
	readonly detailLabel: string;
	readonly loadingLabel: string;
	readonly onClose: () => void;
}) {
	const closeRef = useRef<HTMLButtonElement>(null);
	const onCloseRef = useRef(onClose);
	onCloseRef.current = onClose;
	useEffect(() => {
		const previous = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
		closeRef.current?.focus();
		const onKey = (event: globalThis.KeyboardEvent) => {
			if (event.key === "Escape") {
				event.preventDefault();
				onCloseRef.current();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => {
			window.removeEventListener("keydown", onKey);
			previous?.focus();
		};
	}, []);
	return (
		// biome-ignore lint/a11y/useKeyWithClickEvents: the backdrop closes the detail view on click; Escape and the Close button do the same from the keyboard
		<div
			aria-label={detailLabel}
			aria-modal="true"
			className={styles.artifactDarkroom}
			data-artifact-darkroom-dialog=""
			data-flavor={flavor}
			role="dialog"
			onClick={(event) => {
				if (event.target === event.currentTarget) onClose();
			}}
		>
			{/* biome-ignore lint/a11y/noStaticElementInteractions: the panel only stops click bubbling so clicks on the media do not reach the backdrop close handler */}
			{/* biome-ignore lint/a11y/useKeyWithClickEvents: the panel does not itself act on clicks; Escape and the Close button close the dialog */}
			<div
				className={styles.artifactDarkroomPanel}
				data-artifact-darkroom-panel=""
				onClick={(event) => event.stopPropagation()}
			>
				<header className={styles.artifactDarkroomHead}>
					<span className={styles.artifactDarkroomTitle}>{title}</span>
					<IconButton
						ref={closeRef}
						aria-label={closeLabel}
						className={styles.artifactDarkroomClose}
						data-artifact-darkroom-close=""
						onClick={onClose}
						title={closeLabel}
						type="button"
					>
						<CloseIcon />
					</IconButton>
				</header>
				<div className={styles.artifactDarkroomBody} data-artifact-darkroom-media={flavor}>
					{url === undefined ? (
						<p className={styles.hint}>{loadingLabel}</p>
					) : flavor === "image" ? (
						<img alt={title} className={styles.artifactDarkroomMedia} src={url} />
					) : (
						// biome-ignore lint/a11y/useMediaCaption: a file's own video stream, played as it is
						<video
							className={styles.artifactDarkroomMedia}
							controls
							autoPlay
							playsInline
							preload="metadata"
							src={url}
						/>
					)}
				</div>
			</div>
		</div>
	);
}

type Viewer = { readonly index: number };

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
	const [texts, setTexts] = useState<Readonly<Record<string, Loadable<string>>>>({});
	const [archives, setArchives] = useState<Readonly<Record<string, Loadable<readonly ZipEntry[]>>>>({});
	const [durations, setDurations] = useState<Readonly<Record<string, number>>>({});
	const [viewer, setViewer] = useState<Viewer | undefined>(undefined);
	const [darkroom, setDarkroom] = useState<Darkroom | undefined>(undefined);
	const [copied, setCopied] = useState<string | undefined>(undefined);
	const [failedPath, setFailedPath] = useState<string | undefined>(undefined);
	const [actionError, setActionError] = useState<string | undefined>(undefined);
	const requestedUrls = useRef(new Set<string>());
	const requestedSizes = useRef(new Set<string>());
	const requestedTexts = useRef(new Set<string>());
	const requestedArchives = useRef(new Set<string>());

	const requestUrl = (path: string) => {
		if (files === undefined || requestedUrls.current.has(path)) return;
		requestedUrls.current.add(path);
		void action
			.overlap(async (ctx) => (await files.download({ path, lasts: "hour" }, ctx)).url)
			.then((result) => {
				if (result.kind === "done") setUrls((before) => ({ ...before, [path]: result.value }));
			});
	};
	const requestText = (path: string) => {
		if (files === undefined || requestedTexts.current.has(path)) return;
		requestedTexts.current.add(path);
		setTexts((before) => ({ ...before, [path]: { kind: "loading" } }));
		void action
			.overlap(async (ctx) => files.read({ path }, ctx))
			.then((result) => {
				if (result.kind === "done" && result.value.kind === "text") {
					const text = result.value.text;
					setTexts((before) => ({ ...before, [path]: { kind: "ready", value: text } }));
				} else {
					setTexts((before) => ({ ...before, [path]: { kind: "failed" } }));
				}
			});
	};
	const requestArchive = (path: string) => {
		if (files === undefined || requestedArchives.current.has(path)) return;
		requestedArchives.current.add(path);
		setArchives((before) => ({ ...before, [path]: { kind: "loading" } }));
		void action
			.overlap(async (ctx) => {
				const { url } = await files.download({ path, lasts: "hour" }, ctx);
				const response = await fetch(url);
				return zipEntries(new Uint8Array(await response.arrayBuffer()));
			})
			.then((result) => {
				if (result.kind === "done") {
					const entries = result.value;
					setArchives((before) => ({ ...before, [path]: { kind: "ready", value: entries } }));
				} else {
					setArchives((before) => ({ ...before, [path]: { kind: "failed" } }));
				}
			});
	};

	// Preview addresses, file sizes, text excerpts and ZIP listings, once Files is held.
	// biome-ignore lint/correctness/useExhaustiveDependencies: the request helpers guard each path with refs and follow Files' hold
	useEffect(() => {
		if (files === undefined) return;
		for (const artifact of input.artifacts) {
			const path = artifact.path;
			const kind = artifactKind(path);
			const flavor = artifactFlavor(path);
			if (
				(kind === "image" || kind === "video" || flavor === "audio") &&
				urls[path] === undefined &&
				!requestedUrls.current.has(path)
			) {
				requestUrl(path);
			}
			if (kind === "text" && texts[path] === undefined && !requestedTexts.current.has(path)) {
				requestText(path);
			}
			if (
				flavor === "archive" &&
				extensionOf(path) === "zip" &&
				archives[path] === undefined &&
				!requestedArchives.current.has(path)
			) {
				requestArchive(path);
			}
			if (sizes[path] === undefined && !requestedSizes.current.has(path)) {
				requestedSizes.current.add(path);
				void action
					.overlap(async (ctx) => (await files.info({ path }, ctx)).size)
					.then((result) => {
						if (result.kind === "done") setSizes((before) => ({ ...before, [path]: result.value }));
					});
			}
		}
	}, [files, action, input.artifacts, urls, sizes, texts, archives]);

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
					const cached = texts[path];
					let content: string | undefined = cached?.kind === "ready" ? cached.value : undefined;
					if (content === undefined) {
						const read = await files.read({ path }, ctx);
						if (read.kind === "text") content = read.text;
					}
					if (content === undefined) return false;
					await navigator.clipboard.writeText(content);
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
		const path = artifact.path;
		const flavor = artifactFlavor(path);
		if (flavor === "pdf" || flavor === "other") {
			openInFiles(artifact);
			return;
		}
		if (flavor === "image" || flavor === "video" || flavor === "audio") requestUrl(path);
		if (flavor === "prose" || flavor === "code") requestText(path);
		if (flavor === "archive") requestArchive(path);
		setViewer({ index });
	};
	const openDarkroom = (index: number) => {
		const artifact = input.artifacts[index];
		if (artifact === undefined) return;
		const flavor = artifactFlavor(artifact.path);
		if (flavor !== "image" && flavor !== "video") return;
		requestUrl(artifact.path);
		setViewer(undefined);
		setDarkroom({ index });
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
	const openedFlavor = opened === undefined ? undefined : artifactFlavor(opened.path);
	const darkroomOpened = darkroom === undefined ? undefined : input.artifacts[darkroom.index];
	const darkroomFlavor = darkroomOpened === undefined ? undefined : artifactFlavor(darkroomOpened.path);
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
					const path = artifact.path;
					const kind = artifactKind(path);
					const flavor = artifactFlavor(path);
					const ext = extensionOf(path);
					const rank = picked.indexOf(index);
					const selected = rank >= 0;
					const copyable = kind === "image" || kind === "text";
					const size = sizes[path];
					const meta = size === undefined ? undefined : formatBytes(size);
					const title = artifactTitle(artifact);
					const kindLabel =
						flavor === "image"
							? t("artifactsKindImage")
							: flavor === "video"
								? t("artifactsKindVideo")
								: flavor === "prose" || flavor === "code"
									? t("artifactsKindText")
									: flavor === "pdf"
										? t("artifactsKindPdf")
										: flavor === "archive"
											? t("artifactsKindArchive")
											: flavor === "audio"
												? t("artifactsKindAudio")
												: t("artifactsKindFile");
					const previewUrl = urls[path];
					const duration = durationLabel(durations[path]);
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
					let preview: ReactNode;
					if (kind === "image") {
						preview = (
							<button
								type="button"
								className={styles.artifactMediaButton}
								aria-label={t("artifactsOpenDetail", title)}
								data-artifact-darkroom={index}
								onClick={(event) => {
									event.stopPropagation();
									openDarkroom(index);
								}}
								title={t("artifactsOpenDetail", title)}
							>
								{previewUrl === undefined ? (
									<span className={styles.artifactPlaceholder}>
										<ImageIcon />
									</span>
								) : (
									<img className={styles.artifactShot} src={previewUrl} alt="" />
								)}
							</button>
						);
					} else if (kind === "video") {
						preview = (
							<>
								<button
									type="button"
									className={styles.artifactMediaButton}
									aria-label={t("artifactsOpenDetail", title)}
									data-artifact-darkroom={index}
									onClick={(event) => {
										event.stopPropagation();
										openDarkroom(index);
									}}
									title={t("artifactsOpenDetail", title)}
								>
									{previewUrl === undefined ? (
										<span className={styles.artifactFilmArt} aria-hidden="true">
											<FilmGlyph />
										</span>
									) : (
										<VideoFrame
											src={previewUrl}
											onDuration={(seconds) =>
												setDurations((before) =>
													before[path] === seconds ? before : { ...before, [path]: seconds },
												)
											}
										/>
									)}
								</button>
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
									<span>{`${t("artifactsPlay")}${duration === undefined ? "" : ` · ${duration}`}`}</span>
								</button>
							</>
						);
					} else if (flavor === "prose" || flavor === "code") {
						preview = (
							<TextArt
								emptyLabel={t("artifactsTextEmpty")}
								ext={ext}
								flavor={flavor}
								state={texts[path]}
								title={title}
							/>
						);
					} else if (flavor === "pdf") {
						preview = <PdfArt title={title} />;
					} else if (flavor === "archive") {
						preview = (
							<ArchiveArt
								archiveLabel={(value) => t("artifactsArchiveLabel", value)}
								countLabel={(count) => t("artifactsFilesCount", count)}
								ext={ext}
								moreLabel={(count) => t("artifactsMoreFiles", count)}
								state={archives[path]}
							/>
						);
					} else if (flavor === "audio") {
						preview = (
							<AudioArt
								pauseLabel={`${t("artifactsPause")} ${title}`}
								playLabel={`${t("artifactsPlay")} ${title}`}
								src={previewUrl}
							/>
						);
					} else {
						preview = <OtherArt ext={ext} label={kindLabel} />;
					}
					return (
						// biome-ignore lint/a11y/noStaticElementInteractions: the tile is a radio or checkbox with keyboard handling, holding its preview action buttons beside it
						// biome-ignore lint/a11y/useAriaPropsSupportedByRole: the tile is a radio or checkbox; role and aria-checked are set together
						<div
							key={path}
							className={styles.artifactTile}
							role={ranked ? "checkbox" : "radio"}
							aria-checked={selected}
							aria-label={`${title} — ${kindLabel}${status === undefined ? "" : ` — ${status}`}`}
							data-artifacts-option={index}
							data-selected={selected ? "" : undefined}
							data-kind={kind}
							data-flavor={flavor}
							tabIndex={canPick ? 0 : -1}
							onClick={() => choose(index)}
							onKeyDown={(event) => {
								if (event.target !== event.currentTarget) return;
								if (event.key === "Enter" || event.key === " ") {
									event.preventDefault();
									choose(index);
								}
							}}
						>
							<div className={styles.artifactPreview}>
								{preview}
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
												copied === path
													? t("artifactsCopied")
													: kind === "image"
														? t("artifactsCopyImage")
														: t("artifactsCopyText")
											}
											className={styles.artifactTool}
											data-artifact-copy=""
											density="compact"
											disabled={files === undefined}
											hierarchy="tertiary"
											onClick={(event) => {
												event.stopPropagation();
												copy(artifact, kind);
											}}
											title={kind === "image" ? t("artifactsCopyImage") : t("artifactsCopyText")}
											type="button"
										>
											{copied === path ? <CheckIcon /> : <CopyGlyph />}
										</IconButton>
									) : null}
									<IconButton
										aria-label={t("artifactsDownload")}
										className={styles.artifactTool}
										data-artifact-download=""
										density="compact"
										disabled={files === undefined}
										hierarchy="tertiary"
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
							<div className={styles.artifactBody} data-artifact-body="">
								<div className={styles.artifactNameRow}>
									<span className={styles.artifactName}>{title}</span>
									<Button
										density="compact"
										hierarchy="tertiary"
										aria-label={`${kind === "video" || flavor === "audio" ? t("artifactsPlay") : t("artifactsOpen")} ${title}`}
										data-artifact-open=""
										onClick={(event) => {
											event.stopPropagation();
											open(index);
										}}
										type="button"
									>
										{kind === "video" || flavor === "audio" ? t("artifactsPlay") : t("artifactsOpen")}
									</Button>
								</div>
								<span className={styles.artifactMeta}>
									{meta === undefined ? kindLabel : `${kindLabel} · ${meta}`}
								</span>
								{artifact.description === "" ? null : (
									<span className={styles.artifactDesc}>{artifact.description}</span>
								)}
								{failedPath === path ? <ErrorLine text={t("artifactsCopyFailed")} /> : null}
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
							<IconButton aria-label={t("artifactsClose")} onClick={() => setViewer(undefined)} type="button">
								<CloseIcon />
							</IconButton>
						</div>
					</header>
					{openedFlavor === "image" ? (
						urls[opened.path] === undefined ? (
							<p className={styles.hint}>{t("artifactsLoading")}</p>
						) : (
							<img className={styles.artifactFullImage} src={urls[opened.path]} alt={artifactTitle(opened)} />
						)
					) : openedFlavor === "video" ? (
						urls[opened.path] === undefined ? (
							<p className={styles.hint}>{t("artifactsLoading")}</p>
						) : (
							<>
								{/* biome-ignore lint/a11y/useMediaCaption: a file's own video stream, played as it is */}
								<video className={styles.artifactVideo} controls autoPlay playsInline src={urls[opened.path]} />
							</>
						)
					) : openedFlavor === "audio" ? (
						urls[opened.path] === undefined ? (
							<p className={styles.hint}>{t("artifactsLoading")}</p>
						) : (
							<>
								{/* biome-ignore lint/a11y/useMediaCaption: an audio file played as it is */}
								<audio className={styles.artifactAudioViewer} controls autoPlay src={urls[opened.path]} />
							</>
						)
					) : openedFlavor === "prose" || openedFlavor === "code" ? (
						(() => {
							const state = texts[opened.path];
							if (state?.kind === "ready") {
								return (
									<pre className={styles.artifactText} data-flavor={openedFlavor}>
										{state.value === "" ? t("artifactsTextEmpty") : state.value}
									</pre>
								);
							}
							return (
								<p className={styles.hint}>
									{state?.kind === "failed" ? t("artifactsUnavailable") : t("artifactsLoading")}
								</p>
							);
						})()
					) : openedFlavor === "archive" ? (
						(() => {
							const state = archives[opened.path];
							if (state?.kind === "ready" && state.value.length > 0) {
								return (
									<ul className={styles.artifactViewerArchive}>
										{state.value.map((entry) => (
											<li key={entry.name}>
												<span className={styles.artifactArchiveName}>{entry.name}</span>
												<span className={styles.artifactArchiveSize}>{formatBytes(entry.size)}</span>
											</li>
										))}
									</ul>
								);
							}
							return (
								<p className={styles.hint}>
									{state?.kind === "failed" || state?.kind === "ready"
										? t("artifactsUnavailable")
										: t("artifactsLoading")}
								</p>
							);
						})()
					) : null}
				</section>
			)}
			{darkroomOpened === undefined ||
			(darkroomFlavor !== "image" && darkroomFlavor !== "video") ||
			typeof document === "undefined"
				? null
				: createPortal(
						<ArtifactDarkroom
							closeLabel={t("artifactsClose")}
							detailLabel={t("artifactsDetail", artifactTitle(darkroomOpened))}
							flavor={darkroomFlavor}
							loadingLabel={t("artifactsLoading")}
							title={artifactTitle(darkroomOpened)}
							url={urls[darkroomOpened.path]}
							onClose={() => setDarkroom(undefined)}
						/>,
						document.body,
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
