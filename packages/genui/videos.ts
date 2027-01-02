// Video metadata helpers; all requests go through scoped server connections.

import { videoAt } from "./blocks.ts";
import { VIDEO_VIMEO_URL, VIDEO_YOUTUBE_URL } from "./connection-contract.ts";

export const VIDEO_ASK: Readonly<Record<string, string>> = {
	youtube: VIDEO_YOUTUBE_URL,
	vimeo: VIDEO_VIMEO_URL,
};
export const VIDEO_UNAVAILABLE = "Video metadata is unavailable: check the video connections and device policy.";
/** Canonical public video URL sent in the query and judged as a separate policy fact. */
export function videoTarget(page: string): { site: "youtube" | "vimeo"; target: string } | null {
	let url: URL;
	try {
		url = new URL(page.trim());
	} catch {
		return null;
	}
	if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.port !== "") return null;
	const link = videoAt(page);
	if (link === null || link.site === "file") return null;
	if (link.site === "youtube") return { site: "youtube", target: `https://youtu.be/${link.id}` };
	// A Vimeo unlisted key is an access credential, not configuration to persist.
	if (link.key !== "" || link.id.length > 32) return null;
	return { site: "vimeo", target: `https://vimeo.com/${link.id}` };
}
const VIMEO_PICTURES = "https://i.vimeocdn.com/";

export type VideoFacts = { name: string; by: string; ratio: number; poster: string };
export type LookupOptions = { readonly video?: (target: string) => Promise<VideoFacts | string> };

type Row = Record<string, unknown>;
const rowOf = (value: unknown): Row => (value !== null && typeof value === "object" ? (value as Row) : {});
const strOf = (row: Row, key: string): string => (typeof row[key] === "string" ? (row[key] as string).trim() : "");
const numOf = (row: Row, key: string): number | null => {
	const value = row[key];
	return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
};

/** The oEmbed address for a video link (YouTube and Vimeo only; a file has no oEmbed), or null. */
export function oembedUrl(page: string): string | null {
	const link = videoTarget(page);
	if (link === null) return null;
	const url = new URL(VIDEO_ASK[link.site]!);
	url.searchParams.set("url", link.target);
	url.searchParams.set("format", "json");
	if (link.site === "vimeo") url.searchParams.set("width", "1280");
	return url.href;
}

/** The facts an oEmbed answer gives, trimmed to what a video block holds: name (100), by (60), ratio (0.4-2.6, rounded)
 *  and a poster only from Vimeo's own picture hosts. Missing or odd values are left at their defaults. */
export function factsFrom(json: unknown, site: string): VideoFacts {
	const row = rowOf(json);
	const name = strOf(row, "title").slice(0, 100);
	const by = strOf(row, "author_name").slice(0, 60);
	const width = numOf(row, "thumbnail_width");
	const height = numOf(row, "thumbnail_height");
	let ratio = site === "youtube" ? 1.7778 : 1.7778;
	if (width !== null && height !== null) {
		const raw = width / height;
		if (raw >= 0.4 && raw <= 2.6) ratio = Math.round(raw * 10000) / 10000;
	}
	const thumb = strOf(row, "thumbnail_url");
	const poster = site === "vimeo" && thumb.startsWith(VIMEO_PICTURES) ? thumb.slice(0, 500) : "";
	return { name, by, ratio, poster };
}

/** Metadata is only available through the scoped server lookup. */
export async function askVideo(page: string, options: LookupOptions = {}): Promise<VideoFacts | string> {
	const link = videoAt(page);
	if (link === null) return `Not a video link: ${page}`;
	if (link.site === "file") return "A file plays as it is: nothing to look up.";
	const target = videoTarget(page);
	if (target === null) return "This video link cannot be used for metadata lookup.";
	return options.video === undefined ? VIDEO_UNAVAILABLE : options.video(target.target);
}

/** One line of text for a video's facts. */
export function factsText(page: string, facts: VideoFacts): string {
	const parts = [facts.name === "" ? page : facts.name];
	if (facts.by !== "") parts.push(`by ${facts.by}`);
	parts.push(`ratio ${facts.ratio}`);
	if (facts.poster !== "") parts.push(`poster ${facts.poster}`);
	return parts.join(" · ");
}

/** Looks up every link given and answers each as one line of facts, or why it could not be looked up. */
export async function videosAnswer(pages: readonly string[], options: LookupOptions = {}): Promise<string> {
	if (pages.length === 0) return "Give at least one YouTube or Vimeo link.";
	const lines: string[] = [];
	for (const page of pages) {
		const result = await askVideo(page, options);
		lines.push(
			typeof result === "string"
				? result === `Not a video link: ${page}`
					? result
					: `${page}: ${result}`
				: factsText(page, result),
		);
	}
	return lines.join("\n");
}
