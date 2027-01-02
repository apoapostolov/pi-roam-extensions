// The photo search over the network: Wikimedia Commons, and Unsplash when an access key is set;
// every source asked in parallel under a short time budget, a source that fails left out (never the whole search),
// the results mixed by photos.ts; only images on trusted provider hosts are returned, without probing image URLs.

import { isIP } from "node:net";
import type { FoundPhoto } from "./contract.ts";
import {
	type FoundBySource,
	isStockPreview,
	mixPhotos,
	type PhotoSource,
	parseOpenverse,
	parseUnsplash,
	parseWikimedia,
	trustedUrls,
} from "./photos.ts";

/** Wikimedia refuses a client that doesn't name itself: the User-Agent every request carries. */
export const USER_AGENT = "pi-roam-genui/0.3 (+https://github.com/apoapostolov/pi-roam-extensions)";
/** How long one source has for its whole search. */
export const SOURCE_TIMEOUT_MS = 6000;
/** How long one photo's load check has. */
export const CHECK_TIMEOUT_MS = 3000;
const MAX_REDIRECTS = 3;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

const ENDPOINTS = {
	wikimedia: "https://commons.wikimedia.org/w/api.php",
	unsplash: "https://api.unsplash.com/search/photos",
} as const;

export type PhotoSearchOptions = {
	readonly limit?: number;
	readonly unsplashKey?: string;
	/** An Openverse answer already fetched through its restricted connection. */
	readonly openverseAnswer?: unknown;
	readonly fetchImpl?: typeof fetch;
	/** A Wikimedia answer already fetched through the restricted connection. */
	readonly wikimediaAnswer?: unknown;
	/** An Unsplash answer already fetched through its restricted connection. */
	readonly unsplashAnswer?: unknown;
	readonly signal?: AbortSignal;
};

/** `parent` aborted or the timeout ending, whichever first. */
function timeoutSignal(parent: AbortSignal | undefined, ms: number): AbortSignal {
	const own = AbortSignal.timeout(ms);
	return parent === undefined ? own : AbortSignal.any([parent, own]);
}

/** Whether an IPv4 address is public, including IPv4-mapped IPv6 spellings. Other IPv6 addresses fail closed. */
export function isPublicAddress(ip: string): boolean {
	const family = isIP(ip);
	if (family === 4) {
		const octets = ip.split(".").map(Number);
		const [a = 0, b = 0] = octets;
		if (a === 0 || a === 10 || a === 127) return false;
		if (a === 169 && b === 254) return false;
		if (a === 172 && b >= 16 && b <= 31) return false;
		if (a === 192 && b === 168) return false;
		if (a === 100 && b >= 64 && b <= 127) return false;
		if (a === 192 && b === 0) return false;
		if (a === 192 && b === 88 && octets[2] === 99) return false;
		if (a === 198 && b === 51 && octets[2] === 100) return false;
		if (a === 203 && b === 0 && octets[2] === 113) return false;
		if (a === 198 && (b === 18 || b === 19)) return false;
		if (a >= 224) return false;
		return true;
	}
	if (family === 6) {
		if (ip.includes("%")) return false;
		// URL canonicalization expands dotted mapped IPv4 into hexadecimal words.
		const canonical = new URL(`https://[${ip}]/`).hostname.slice(1, -1);
		const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(canonical);
		if (mapped !== null) {
			const high = Number.parseInt(mapped[1] ?? "", 16);
			const low = Number.parseInt(mapped[2] ?? "", 16);
			return isPublicAddress(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`);
		}
		// Other IPv6 addresses are not used for load checks; fail closed on special ranges.
		return false;
	}
	return false;
}

/** Only public IPv4 literals on the default HTTPS port can be checked without a DNS rebinding race. */
export async function safeToFetch(url: string): Promise<boolean> {
	try {
		const parts = new URL(url);
		return (
			parts.protocol === "https:" &&
			parts.username === "" &&
			parts.password === "" &&
			parts.port === "" &&
			isIP(parts.hostname) === 4 &&
			isPublicAddress(parts.hostname)
		);
	} catch {
		return false;
	}
}

/** A JSON GET under `signal`; a non-2xx answer throws. */
async function getJson(
	fetchImpl: typeof fetch,
	url: string,
	params: Readonly<Record<string, string>>,
	headers: Readonly<Record<string, string>>,
	signal: AbortSignal,
): Promise<unknown> {
	const target = new URL(url);
	for (const [name, value] of Object.entries(params)) target.searchParams.set(name, value);
	const response = await fetchImpl(target, {
		headers: { "User-Agent": USER_AGENT, Accept: "application/json", ...headers },
		redirect: "error",
		signal,
	});
	if (!response.ok) throw new Error(`photos: ${target.host} answered ${response.status}`);
	return response.json();
}

/** One source's answer for `query`, parsed; throws when the source fails or runs out of time. */
async function askSource(
	source: PhotoSource,
	query: string,
	options: PhotoSearchOptions,
	fetchImpl: typeof fetch,
): Promise<FoundPhoto[]> {
	const signal = timeoutSignal(options.signal, SOURCE_TIMEOUT_MS);
	switch (source) {
		case "wikimedia":
			return parseWikimedia(
				"wikimediaAnswer" in options
					? options.wikimediaAnswer
					: await getJson(
							fetchImpl,
							ENDPOINTS.wikimedia,
							{
								action: "query",
								format: "json",
								formatversion: "2",
								generator: "search",
								gsrsearch: query,
								gsrnamespace: "6",
								gsrlimit: "12",
								prop: "imageinfo",
								iiprop: "url|extmetadata|mime",
								iiurlwidth: "1280",
							},
							{},
							signal,
						),
			);
		case "openverse":
			return parseOpenverse(options.openverseAnswer);

		case "unsplash": {
			const key = (options.unsplashKey ?? "").trim();
			if (key === "") return [];
			return parseUnsplash(
				"unsplashAnswer" in options
					? options.unsplashAnswer
					: await getJson(
							fetchImpl,
							ENDPOINTS.unsplash,
							{ query, per_page: "10" },
							{ Authorization: `Client-ID ${key}`, "Accept-Version": "v1" },
							signal,
						),
			);
		}
	}
}

/** Whether `url` loads as an image: every hop https on a public address, at most 3 redirects, a 200 (or 206) whose
 *  content type is an image. HEAD first; a 403 or 405 is asked again as a one-byte GET. */
export async function loadsAsImage(fetchImpl: typeof fetch, url: string, signal?: AbortSignal): Promise<boolean> {
	let at = url;
	for (let step = 0; step <= MAX_REDIRECTS; step++) {
		if (!(await safeToFetch(at))) return false;
		let response: Response;
		try {
			const headers = { "User-Agent": USER_AGENT };
			response = await fetchImpl(at, {
				method: "HEAD",
				redirect: "manual",
				headers,
				signal: timeoutSignal(signal, CHECK_TIMEOUT_MS),
			});
			if (response.status === 403 || response.status === 405) {
				response = await fetchImpl(at, {
					method: "GET",
					redirect: "manual",
					headers: { ...headers, Range: "bytes=0-0" },
					signal: timeoutSignal(signal, CHECK_TIMEOUT_MS),
				});
			}
		} catch {
			return false;
		}
		if (REDIRECTS.has(response.status)) {
			const location = response.headers.get("location");
			if (location === null || location === "") return false;
			try {
				at = new URL(location, at).href;
			} catch {
				return false;
			}
			continue;
		}
		const type = response.headers.get("content-type") ?? "";
		return (response.status === 200 || response.status === 206) && type.startsWith("image/");
	}
	return false;
}

/** Up to `limit` photos from the sources that answer, restricted to trusted provider image hosts. */
export async function searchPhotos(query: string, options: PhotoSearchOptions = {}): Promise<FoundPhoto[]> {
	const text = query.trim();
	const limit = Math.max(1, Math.min(12, Math.trunc(options.limit ?? 8)));
	if (text === "") return [];
	const fetchImpl = options.fetchImpl ?? fetch;
	// Openverse answers must already have passed the server connection policy.
	const sources: PhotoSource[] = ["wikimedia"];
	if ("openverseAnswer" in options && options.openverseAnswer !== undefined) sources.push("openverse");
	if ((options.unsplashKey ?? "").trim() !== "") sources.push("unsplash");
	const settled = await Promise.allSettled(sources.map((source) => askSource(source, text, options, fetchImpl)));
	const found: FoundBySource = {};
	sources.forEach((source, at) => {
		const result = settled[at];
		if (result?.status === "fulfilled") found[source] = result.value;
	});
	const trusted = trustedUrls(found);
	const mixed = mixPhotos(text, found);
	return mixed
		.filter((photo) => photo.url.startsWith("https://") && !isStockPreview(photo.url) && trusted.has(photo.url))
		.slice(0, limit);
}
