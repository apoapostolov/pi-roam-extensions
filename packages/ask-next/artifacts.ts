// Pure helpers for the artifact choice: the tool's arguments to the request input, the kind of preview an artifact
// path asks for, and the answer text from the picks (one primary plus backups, or several ranked up to `max`).

import { isFullPath } from "@earendil-works/pi-roam/v1";
import { ARTIFACTS_MAX, ARTIFACTS_MIN, type Artifact, type ArtifactsInput } from "./contract.ts";

/** What the `artifacts` tool takes: 2 to 6 files on the session's machine, and how one picks among them. */
export type ArtifactsArgs = {
	readonly title?: string | undefined;
	readonly artifacts: readonly {
		readonly path: string;
		readonly title?: string | undefined;
		readonly description?: string | undefined;
	}[];
	readonly mode?: "one" | "ranked" | undefined;
	readonly max?: number | undefined;
};

/** What the tool's arguments became: the request's input, or why they are refused. */
export type ArtifactsParsed =
	| { readonly kind: "ok"; readonly input: ArtifactsInput }
	| { readonly kind: "refused"; readonly problem: string };

/** `artifacts({})` answers this text instead of asking. */
export const ARTIFACTS_USAGE =
	"artifacts({ artifacts, title?, mode?, max? })\n" +
	"artifacts: 2 to 6 entries `{ path, title?, description? }` — full paths of files on the session's machine.\n" +
	'mode: "one" (default) picks one primary artifact, the rest stay as backups; "ranked" picks up to max (2 to 6, ' +
	"default 3), the first rank 1 (primary) and the next ranks backups in order.\n" +
	'Waits for the person and returns `{ status: "resolved", text }` naming the primary and backups, or `{ status: "declined" | "closed" | "expired" }` when nobody chose.';

/** The file name in `path` (either system's separators). */
export function baseName(path: string): string {
	const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
	return cut >= 0 ? path.slice(cut + 1) : path;
}

/** The title an artifact is shown by: its own trimmed title, else its file name. */
export function artifactTitle(artifact: Artifact): string {
	const title = artifact.title.trim();
	return title !== "" ? title : baseName(artifact.path);
}

/** What kind of preview an artifact path asks for. */
export type ArtifactKind = "image" | "video" | "text" | "pdf" | "file";

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "svg"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "mov", "m4v", "ogv", "mkv"]);
const TEXT_EXTENSIONS = new Set([
	"md",
	"markdown",
	"txt",
	"text",
	"json",
	"csv",
	"tsv",
	"log",
	"yml",
	"yaml",
	"toml",
	"xml",
	"html",
	"htm",
	"css",
	"js",
	"jsx",
	"ts",
	"tsx",
	"py",
	"rb",
	"go",
	"rs",
	"sh",
	"zsh",
	"sql",
	"ini",
	"conf",
]);

/** The extension of `path`'s last name, lowercased; empty when there is none. */
export function extensionOf(path: string): string {
	const name = baseName(path);
	const dot = name.lastIndexOf(".");
	if (dot <= 0 || dot === name.length - 1) return "";
	return name.slice(dot + 1).toLowerCase();
}

/** The preview kind of `path` by its extension: image, video, text document, PDF, or any other file. */
export function artifactKind(path: string): ArtifactKind {
	const ext = extensionOf(path);
	if (IMAGE_EXTENSIONS.has(ext)) return "image";
	if (VIDEO_EXTENSIONS.has(ext)) return "video";
	if (TEXT_EXTENSIONS.has(ext)) return "text";
	if (ext === "pdf") return "pdf";
	return "file";
}

/** The finer look of an artifact's preview: prose or code text, PDF, archive, audio, or another file. */
export type ArtifactFlavor = "image" | "video" | "prose" | "code" | "pdf" | "archive" | "audio" | "other";

const PROSE_EXTENSIONS = new Set(["md", "markdown", "txt", "text", "log"]);
const ARCHIVE_EXTENSIONS = new Set(["zip", "rar", "7z", "tar", "gz", "bz2", "xz", "tgz"]);
const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "m4a", "flac", "ogg", "aac", "aiff"]);

/** The preview art an artifact path asks for. */
export function artifactFlavor(path: string): ArtifactFlavor {
	const kind = artifactKind(path);
	if (kind === "image" || kind === "video" || kind === "pdf") return kind;
	if (kind === "text") return PROSE_EXTENSIONS.has(extensionOf(path)) ? "prose" : "code";
	const ext = extensionOf(path);
	if (ARCHIVE_EXTENSIONS.has(ext)) return "archive";
	if (AUDIO_EXTENSIONS.has(ext)) return "audio";
	return "other";
}

/** A text document's excerpt for its thumbnail: markdown marks and runs of blank lines taken out, cut to `maxChars`. */
export function previewExcerpt(text: string, maxChars = 360): string {
	return text
		.replace(/^#{1,6}\s+/gm, "")
		.replace(/[*_`>]/g, "")
		.replace(/\n{3,}/g, "\n\n")
		.trim()
		.slice(0, maxChars);
}

/** One entry of a ZIP archive's table: its name and uncompressed size in bytes. */
export type ZipEntry = { readonly name: string; readonly size: number };

/** The files of `bytes` read as a ZIP archive from its central directory: names and sizes; none when unreadable. */
export function zipEntries(bytes: Uint8Array): ZipEntry[] {
	if (bytes.byteLength < 22) return [];
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let eocd = -1;
	for (let at = bytes.byteLength - 22; at >= Math.max(0, bytes.byteLength - 22 - 65535); at -= 1) {
		if (view.getUint32(at, true) === 0x06054b50) {
			eocd = at;
			break;
		}
	}
	if (eocd < 0) return [];
	const total = view.getUint16(eocd + 10, true);
	let offset = view.getUint32(eocd + 16, true);
	const decoder = new TextDecoder();
	const entries: ZipEntry[] = [];
	for (let index = 0; index < total && offset + 46 <= bytes.byteLength; index += 1) {
		if (view.getUint32(offset, true) !== 0x02014b50) break;
		const size = view.getUint32(offset + 24, true);
		const nameLength = view.getUint16(offset + 28, true);
		const extraLength = view.getUint16(offset + 30, true);
		const commentLength = view.getUint16(offset + 32, true);
		const nameEnd = Math.min(offset + 46 + nameLength, bytes.byteLength);
		const name = decoder.decode(bytes.subarray(offset + 46, nameEnd));
		if (name !== "" && !name.endsWith("/")) entries.push({ name, size });
		offset += 46 + nameLength + extraLength + commentLength;
	}
	return entries;
}

/** A byte count as a short label: B, KB or MB. */
export function formatBytes(bytes: number): string {
	if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
	return `${bytes} B`;
}

/** The artifact at `index` from user text: a trimmed path, a trimmed title and a trimmed description. */
function artifactOf(
	raw: ArtifactsArgs["artifacts"][number],
	index: number,
): { readonly kind: "ok"; readonly artifact: Artifact } | { readonly kind: "refused"; readonly problem: string } {
	const path = raw.path.trim();
	if (path === "") return { kind: "refused", problem: `artifact ${index + 1}: path is empty` };
	if (!isFullPath(path)) {
		return { kind: "refused", problem: `artifact ${index + 1}: path must be full (got "${path}")` };
	}
	return {
		kind: "ok",
		artifact: {
			path,
			title: (raw.title ?? "").trim().slice(0, 200),
			description: (raw.description ?? "").trim().slice(0, 600),
		},
	};
}

/**
 * The tool's arguments as the request's input. Artifacts keep their order; paths must be full and unique; mode "one"
 * takes one pick, mode "ranked" takes up to `max` (default 3, never more than the artifacts listed).
 */
export function toArtifactsInput(args: ArtifactsArgs): ArtifactsParsed {
	const raw = args.artifacts;
	if (!Array.isArray(raw)) return { kind: "refused", problem: "artifacts is missing" };
	if (raw.length < ARTIFACTS_MIN) {
		return { kind: "refused", problem: `offer at least ${ARTIFACTS_MIN} artifacts (got ${raw.length})` };
	}
	if (raw.length > ARTIFACTS_MAX) {
		return { kind: "refused", problem: `offer at most ${ARTIFACTS_MAX} artifacts (got ${raw.length})` };
	}
	const artifacts: Artifact[] = [];
	const seen = new Set<string>();
	for (let index = 0; index < raw.length; index += 1) {
		const parsed = artifactOf(raw[index]!, index);
		if (parsed.kind === "refused") return parsed;
		const { artifact } = parsed;
		if (seen.has(artifact.path)) {
			return { kind: "refused", problem: `artifact ${index + 1}: path repeats "${artifact.path}"` };
		}
		seen.add(artifact.path);
		artifacts.push(artifact);
	}
	const mode = args.mode ?? "one";
	if (mode !== "one" && mode !== "ranked") {
		return { kind: "refused", problem: `mode must be "one" or "ranked" (got "${String(mode)}")` };
	}
	let max = 1;
	if (mode === "ranked") {
		if (args.max !== undefined) {
			if (!Number.isInteger(args.max) || args.max < 2 || args.max > ARTIFACTS_MAX) {
				return { kind: "refused", problem: `max must be an integer from 2 to ${ARTIFACTS_MAX} (got ${args.max})` };
			}
			max = Math.min(args.max, artifacts.length);
		} else {
			max = Math.min(3, artifacts.length);
		}
	}
	return {
		kind: "ok",
		input: {
			title: (args.title ?? "").trim().slice(0, 120),
			artifacts,
			mode,
			max,
		},
	};
}

/** An artifact as an answer line: its shown title and its full path. */
export function artifactLine(artifact: Artifact): string {
	return `${artifactTitle(artifact)} (${artifact.path})`;
}

/**
 * The picks after picking `index`: the pick alone in one mode; in ranked mode its rank removed, else appended while
 * fewer than `input.max` ranks are picked.
 */
export function pickArtifact(input: ArtifactsInput, picked: readonly number[], index: number): number[] {
	if (index < 0 || index >= input.artifacts.length) return [...picked];
	if (input.mode === "one") return [index];
	if (picked.includes(index)) return picked.filter((at) => at !== index);
	if (picked.length >= input.max) return [...picked];
	return [...picked, index];
}

/**
 * The answer sent when `picked` is chosen: the primary artifact (rank 1 in ranked mode) and the backups kept, ranked
 * and unranked, each with its path. Empty when nothing is picked.
 */
export function composeAnswerText(input: ArtifactsInput, picked: readonly number[]): string {
	const chosen = picked.filter((index) => index >= 0 && index < input.artifacts.length);
	if (chosen.length === 0) return "";
	if (input.mode === "one") {
		const primary = chosen[0]!;
		const backups = input.artifacts.filter((_, index) => index !== primary);
		const lines = [`Primary artifact: ${artifactLine(input.artifacts[primary]!)}`];
		if (backups.length > 0) {
			lines.push(`Backups kept (${backups.length}):`);
			for (const backup of backups) lines.push(`- ${artifactLine(backup)}`);
		}
		return lines.join("\n");
	}
	const ranked = chosen.slice(0, input.max);
	const lines = [`Primary artifact (rank 1): ${artifactLine(input.artifacts[ranked[0]!]!)}`];
	if (ranked.length > 1) {
		lines.push("Ranked backups:");
		ranked.slice(1).forEach((index, at) => {
			lines.push(`${at + 2}. ${artifactLine(input.artifacts[index]!)}`);
		});
	}
	const rest = input.artifacts.filter((_, index) => !ranked.includes(index));
	if (rest.length > 0) {
		lines.push(`Unranked backups kept (${rest.length}):`);
		for (const backup of rest) lines.push(`- ${artifactLine(backup)}`);
	}
	return lines.join("\n");
}

/** The picks restored from a draft's text (each artifact whose path appears, in the order the text names them). */
export function picksFromText(input: ArtifactsInput, text: string): number[] {
	if (text.trim() === "") return [];
	const found: { readonly index: number; readonly at: number }[] = [];
	input.artifacts.forEach((artifact, index) => {
		const at = text.indexOf(`(${artifact.path})`);
		if (at >= 0) found.push({ index, at });
	});
	found.sort((a, b) => a.at - b.at);
	const picks = found.map((one) => one.index);
	return input.mode === "one" ? picks.slice(0, 1) : picks.slice(0, input.max);
}
