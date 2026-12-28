// Videos: look up a YouTube or Vimeo video's own facts (its name, who made it, its shape, a poster) through the
// site's oEmbed answer, so a video block can be filled in with real facts instead of guesses.

import { videoAt } from "./blocks.ts";
import { USER_AGENT } from "./photos-net.ts";

export const VIDEO_ASK: Readonly<Record<string, string>> = {
	youtube: "https://www.youtube.com/oembed",
	vimeo: "https://vimeo.com/api/oembed.json",
};
export const VIDEO_SITE: Readonly<Record<string, string>> = { youtube: "YouTube", vimeo: "Vimeo" };
export const VIDEO_TIMEOUT_MS = 4000;
const VIMEO_PICTURES = "https://i.vimeocdn.com/";

export type VideoFacts = { name: string; by: string; ratio: number; poster: string };
export type LookupOptions = { readonly fetchImpl?: typeof fetch; readonly signal?: AbortSignal };

type Row = Record<string, unknown>;
const rowOf = (value: unknown): Row => (value !== null && typeof value === "object" ? (value as Row) : {});
const strOf = (row: Row, key: string): string => (typeof row[key] === "string" ? (row[key] as string).trim() : "");
const numOf = (row: Row, key: string): number | null => {
	const value = row[key];
	return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
};

/** The oEmbed address for a video link (YouTube and Vimeo only; a file has no oEmbed), or null. */
export function oembedUrl(page: string): string | null {
	const link = videoAt(page);
	if (link === null || link.site === "file") return null;
	const base = VIDEO_ASK[link.site] ?? "";
	if (base === "") return null;
	const query = `?url=${encodeURIComponent(link.page)}&format=json`;
	return link.site === "vimeo" ? `${base + query}&width=1280` : base + query;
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

/** Asks the site about one video: its facts, or a sentence saying why there are none. */
export async function askVideo(page: string, options: LookupOptions = {}): Promise<VideoFacts | string> {
	const link = videoAt(page);
	if (link === null) return `Not a video link: ${page}`;
	if (link.site === "file") return "A file plays as it is: nothing to look up.";
	const url = oembedUrl(page);
	if (url === null) return `Not a video link: ${page}`;
	const site = VIDEO_SITE[link.site] ?? link.site;
	const doFetch = options.fetchImpl ?? fetch;
	const own = AbortSignal.timeout(VIDEO_TIMEOUT_MS);
	const signal = options.signal === undefined ? own : AbortSignal.any([options.signal, own]);
	try {
		const response = await doFetch(url, {
			headers: { Accept: "application/json", "User-Agent": USER_AGENT },
			signal,
		});
		if (response.status === 404 || response.status === 400) {
			return `${site} has no such video. Use only a link the person gave you or a search returned, never one guessed.`;
		}
		if (response.status === 401 || response.status === 403) {
			return `This video can't be played outside ${site} (its owner's choice): use a link block for it instead.`;
		}
		if (!response.ok) return `Couldn't look up the video on ${site} just now (HTTP ${response.status}).`;
		return factsFrom(await response.json(), link.site);
	} catch {
		return `Couldn't look up the video on ${site} just now (the site did not answer).`;
	}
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
		lines.push(typeof result === "string" ? result : factsText(page, result));
	}
	return lines.join("\n");
}
