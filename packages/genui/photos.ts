// Photo search, the pure parts: what each provider's answer means (Wikimedia Commons, Openverse, Unsplash), which
// photos come first (a named place puts Wikimedia first, a mood or a theme Unsplash first), and the checks that need
// no network: https only, no watermarked stock previews, each picture once.

import type { FoundPhoto } from "./contract.ts";

/** How long a caption or a credit line may be, as one plain line. */
export const MAX_CAPTION = 80;
export const MAX_CREDIT = 40;

/** A provider of the photo search. */
export type PhotoSource = "wikimedia" | "openverse" | "unsplash";

/** Each provider's answer: the photos it listed, in its own order. */
export type FoundBySource = Partial<Record<PhotoSource, readonly FoundPhoto[]>>;

const TAG = /<[^>]*>/g;
const BREAK = /<br\s*\/?>|<\/p>|<\/div>|<\/li>/gi;
const ENTITY = /&(#x?[0-9a-f]+|\w+);/gi;
const NAMED: Readonly<Record<string, string>> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: " ",
};

/** HTML-ish text unescaped: named entities, numeric ones and a few control characters. */
function unescapeHtml(text: string): string {
	return text.replace(ENTITY, (whole, body: string) => {
		const lower = body.toLowerCase();
		if (lower in NAMED) return NAMED[lower] ?? whole;
		if (!body.startsWith("#")) return whole;
		const code = lower.startsWith("#x") ? Number.parseInt(lower.slice(2), 16) : Number.parseInt(lower.slice(1), 10);
		return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
	});
}

/** Text that may hold HTML (Wikimedia's metadata, a credit line) as one plain line, cut at `limit`. */
export function plain(value: unknown, limit: number): string {
	if (typeof value !== "string") return "";
	const text = unescapeHtml(value.replace(BREAK, " ").replace(TAG, "")).replace(/\s+/g, " ").trim();
	if (text.length <= limit) return text;
	// Cut at a word's end when that keeps most of the line, else at the limit.
	const cut = text.slice(0, Math.max(1, limit - 1));
	const space = cut.lastIndexOf(" ");
	const kept = (space > limit / 2 ? cut.slice(0, space) : cut).trimEnd();
	return `${kept}…`;
}

/** A record of unknown fields, or undefined for anything else. */
function record(value: unknown): Record<string, unknown> | undefined {
	return typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}

/** The list at a path of keys of records, or [] when anything along the way isn't there. */
function items(data: unknown, ...path: string[]): unknown[] {
	let at: unknown = data;
	for (const key of path) at = record(at)?.[key];
	return Array.isArray(at) ? at : [];
}

const STOCK_PREVIEW_SITES = new Set([
	"dreamstime",
	"shutterstock",
	"alamy",
	"istockphoto",
	"gettyimages",
	"123rf",
	"depositphotos",
	"adobestock",
	"bigstock",
	"bigstockphoto",
	"vectorstock",
	"canstockphoto",
	"ftcdn",
]);
const ADOBE_STOCK = "stock.adobe.com";

/** Whether a picture sits on a stock-photo site that shows only watermarked previews (the full picture is sold). */
export function isStockPreview(url: string): boolean {
	let host: string;
	try {
		host = (new URL(url).hostname ?? "").toLowerCase();
	} catch {
		return false;
	}
	if (host === ADOBE_STOCK || host.endsWith(`.${ADOBE_STOCK}`)) return true;
	return host.split(".").some((part) => STOCK_PREVIEW_SITES.has(part));
}

/** What makes two photo URLs the same picture: a Wikimedia file's name (any thumbnail size), else host and path,
 *  lowercased, without the query. */
export function photoKey(url: string): string {
	let parts: URL;
	try {
		parts = new URL(url);
	} catch {
		return url.toLowerCase();
	}
	const host = parts.hostname.toLowerCase();
	const segments = parts.pathname.split("/").filter((seg) => seg !== "");
	if (host === "upload.wikimedia.org" || host === "thumb.wikimedia.org") {
		const at = segments.indexOf("thumb");
		if (at >= 0 && at <= segments.length - 2) return (segments[segments.length - 2] ?? "").toLowerCase();
		return (segments[segments.length - 1] ?? url).toLowerCase();
	}
	return `${host}${parts.pathname}`.toLowerCase();
}

const API_IMAGE_HOSTS: Readonly<Record<PhotoSource, ReadonlySet<string>>> = {
	wikimedia: new Set(["upload.wikimedia.org", "thumb.wikimedia.org"]),
	openverse: new Set(["upload.wikimedia.org", "thumb.wikimedia.org", "images.unsplash.com"]),
	unsplash: new Set(["images.unsplash.com"]),
};

/** Whether a photo is on an approved provider image host: HTTPS, no credentials or non-default port.
 * Openverse is an index, so only its results on the already-approved Wikimedia and Unsplash hosts are eligible. */
export function fromItsApi(source: PhotoSource, url: string): boolean {
	try {
		const parts = new URL(url);
		return (
			parts.protocol === "https:" &&
			parts.username === "" &&
			parts.password === "" &&
			parts.port === "" &&
			API_IMAGE_HOSTS[source].has(parts.hostname.toLowerCase())
		);
	} catch {
		return false;
	}
}

/** The photos of `found` that sit on their provider's own image host (see `fromItsApi`). */
export function trustedUrls(found: FoundBySource): Set<string> {
	const trusted = new Set<string>();
	for (const [source, photos] of Object.entries(found) as [PhotoSource, readonly FoundPhoto[]][]) {
		for (const photo of photos) if (fromItsApi(source, photo.url)) trusted.add(photo.url);
	}
	return trusted;
}

/** A photo from the search, or null without an https url. */
function candidate(url: unknown, caption: unknown, source: string, licence: string): FoundPhoto | null {
	if (typeof url !== "string" || !url.startsWith("https://")) return null;
	return { url, caption: plain(caption, MAX_CAPTION), source, licence };
}

/** A creator and where the picture is from: "Jane Doe, Wikimedia Commons"; just the place when the creator is unknown. */
function credit(creator: unknown, where: string): string {
	const who = plain(creator, MAX_CREDIT);
	return who === "" ? where : `${who}, ${where}`;
}

/** Wikimedia Commons' answer to a search (generator=search, prop=imageinfo): the 1280px thumb of each picture, in
 *  search order, credited to the artist with the licence. Anything that isn't a raster image is left out. */
export function parseWikimedia(data: unknown): FoundPhoto[] {
	const query = record(data)?.query;
	const raw = record(query)?.pages;
	const pages = (Array.isArray(raw) ? raw : Object.values(record(raw) ?? {}))
		.map(record)
		.filter((p): p is Record<string, unknown> => p !== undefined);
	const indexOf = (page: Record<string, unknown>) =>
		typeof page.index === "number" ? page.index : Number.MAX_SAFE_INTEGER;
	pages.sort((a, b) => indexOf(a) - indexOf(b));
	const found: FoundPhoto[] = [];
	for (const page of pages) {
		const info = record(items(page, "imageinfo")[0]) ?? {};
		const mime = typeof info.mime === "string" ? info.mime : "";
		if (!mime.startsWith("image/") || mime.includes("svg")) continue;
		const meta = record(info.extmetadata) ?? {};
		const field = (name: string): unknown => record(meta[name])?.value;
		const title = String(page.title ?? "")
			.replace(/^File:/, "")
			.replace(/\.[^.]*$/, "");
		const caption = plain(field("ImageDescription"), MAX_CAPTION) || plain(field("ObjectName"), MAX_CAPTION) || title;
		const photo = candidate(
			info.thumburl,
			caption,
			credit(field("Artist"), "Wikimedia Commons"),
			plain(field("LicenseShortName"), MAX_CREDIT),
		);
		if (photo !== null) found.push(photo);
	}
	return found;
}

/** Openverse's licence code and version as words: ("by-sa", "2.0") → "CC BY-SA 2.0"; ("cc0", "1.0") → "CC0 1.0". */
export function openverseLicence(code: unknown, version: unknown): string {
	const clean = String(code ?? "")
		.trim()
		.toLowerCase();
	if (clean === "") return "";
	const name = clean === "cc0" ? "CC0" : clean === "pdm" ? "Public Domain Mark" : `CC ${clean.toUpperCase()}`;
	return plain(`${name} ${String(version ?? "").trim()}`, MAX_CREDIT);
}

/** Openverse's answer to a search: openly licensed photos from Flickr and other providers, https only, credited to
 *  the creator with the provider and licence. */
export function parseOpenverse(data: unknown): FoundPhoto[] {
	const found: FoundPhoto[] = [];
	for (const item of items(data, "results")) {
		const photo = record(item);
		if (photo === undefined) continue;
		const type = typeof photo.filetype === "string" ? photo.filetype.toLowerCase() : "";
		let path = "";
		try {
			path = typeof photo.url === "string" ? new URL(photo.url).pathname.toLowerCase() : "";
		} catch {
			continue;
		}
		if (type === "" ? !/\.(?:jpe?g|png|gif|webp)$/.test(path) : !["jpg", "jpeg", "png", "gif", "webp"].includes(type))
			continue;
		const provider = plain(photo.provider ?? photo.source, 30);
		const where = provider === "" ? "Openverse" : `Openverse (${provider})`;
		const candidatePhoto = candidate(
			photo.url,
			photo.title,
			credit(photo.creator, where),
			openverseLicence(photo.license, photo.license_version),
		);
		if (candidatePhoto !== null) found.push(candidatePhoto);
	}
	return found;
}

/** Unsplash's answer to a search: the regular-size url, the alt description, credited to the photographer. */
export function parseUnsplash(data: unknown): FoundPhoto[] {
	const found: FoundPhoto[] = [];
	for (const item of items(data, "results")) {
		const photo = record(item);
		if (photo === undefined) continue;
		const urls = record(photo.urls);
		if (urls === undefined) continue;
		const user = record(photo.user);
		const who = plain(user?.name, MAX_CREDIT);
		const candidatePhoto = candidate(
			urls.regular,
			photo.alt_description ?? photo.description,
			who === "" ? "Unsplash" : `Photo by ${who} on Unsplash`,
			"Unsplash License",
		);
		if (candidatePhoto !== null) found.push(candidatePhoto);
	}
	return found;
}

const PLACE_ORDER: readonly PhotoSource[] = ["wikimedia", "openverse", "unsplash"];
const THEME_ORDER: readonly PhotoSource[] = ["unsplash", "openverse", "wikimedia"];
const PLACE_WORDS = new Set([
	"palace",
	"palaces",
	"fort",
	"forts",
	"beach",
	"beaches",
	"temple",
	"temples",
	"city",
	"cities",
	"museum",
	"museums",
	"lake",
	"lakes",
	"mountain",
	"mountains",
	"falls",
	"waterfall",
	"waterfalls",
	"dam",
	"dams",
	"island",
	"islands",
	"castle",
	"castles",
	"cathedral",
	"church",
	"mosque",
	"monastery",
	"monument",
	"bridge",
	"tower",
	"valley",
	"canyon",
	"harbour",
	"harbor",
	"village",
	"ruins",
]);
const WORD = /[^\W\d_]+/gu;

/** Whether a query names a place: a place word (palace, fort, beach, temple, city, museum, lake, mountain, …) or a
 *  proper noun (a capitalised word past the first, or the whole query). */
export function isPlaceLike(query: string): boolean {
	const words = query.match(WORD) ?? [];
	if (words.some((word) => PLACE_WORDS.has(word.toLowerCase()))) return true;
	if (words.length === 1) return /^\p{Lu}/u.test(words[0] ?? "");
	return words.slice(1).some((word) => /^\p{Lu}/u.test(word));
}

/** Every provider's candidates in one list: providers in order (a place puts Wikimedia first, a theme Unsplash),
 *  taken in turns so one big provider can't crowd the rest, each picture kept once (the first time it is seen). */
export function mixPhotos(query: string, found: FoundBySource): FoundPhoto[] {
	const order = isPlaceLike(query) ? PLACE_ORDER : THEME_ORDER;
	const queues = order.map((name) => (found[name] ?? []).filter((photo) => photo.url.startsWith("https://")));
	const mixed: FoundPhoto[] = [];
	const seen = new Set<string>();
	const longest = queues.reduce((most, queue) => Math.max(most, queue.length), 0);
	for (let turn = 0; turn < longest; turn++) {
		for (const queue of queues) {
			const photo = turn < queue.length ? queue[turn] : undefined;
			if (photo === undefined) continue;
			const key = photoKey(photo.url);
			if (seen.has(key)) continue;
			seen.add(key);
			mixed.push(photo);
		}
	}
	return mixed;
}

/** One photo as a line of text: "url | caption | source | licence" (no licence: the last part is left off). */
export function photoLine(photo: FoundPhoto): string {
	const parts = [photo.url, photo.caption, photo.source];
	return [...parts, ...(photo.licence === "" ? [] : [photo.licence])].join(" | ");
}

/** The photo as an `images` block keeps it: the licence joined to the credit with a dot. */
export function blockPhoto(photo: FoundPhoto): { url: string; caption: string; source: string } {
	const source =
		photo.licence === "" ? photo.source : [photo.source, photo.licence].filter((part) => part !== "").join(" · ");
	return { url: photo.url, caption: photo.caption, source };
}

/** What the find_photos tool answers: the photos, and the same list as lines of text to read. */
export function photoAnswer(query: string, photos: readonly FoundPhoto[]): { photos: FoundPhoto[]; text: string } {
	if (photos.length === 0) {
		return {
			photos: [],
			text: `No photos found for "${query}". Describe it in words instead, or use a url the person gave.`,
		};
	}
	const lines = photos.map(photoLine);
	const text =
		`Found ${photos.length} photos for "${query}" (url | caption | source | licence). Put these https urls in an ` +
		"images or image block with show; the caption and credit go in caption and source.\n" +
		lines.join("\n");
	return { photos: photos.map((photo) => ({ ...photo })), text };
}
