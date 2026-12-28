// The photo search over the network: Wikimedia Commons and Openverse always, Unsplash when an access key is set;
// every source asked in parallel under a short time budget, a source that fails left out (never the whole search),
// the results mixed by photos.ts and each photo checked to load — https only, a public address, an image, a few
// redirects at most.

import { lookup } from "node:dns/promises";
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

const ENDPOINTS: Readonly<Record<PhotoSource, string>> = {
	wikimedia: "https://commons.wikimedia.org/w/api.php",
	openverse: "https://api.openverse.org/v1/images/",
	unsplash: "https://api.unsplash.com/search/photos",
};

export type PhotoSearchOptions = {
	readonly limit?: number;
	readonly unsplashKey?: string;
	/** An Openverse OAuth app's client ID and secret (optional: without them Openverse is asked anonymously). */
	readonly openverseKey?: { readonly id: string; readonly secret: string };
	readonly fetchImpl?: typeof fetch;
	readonly signal?: AbortSignal;
};

/** `parent` aborted or the timeout ending, whichever first. */
function timeoutSignal(parent: AbortSignal | undefined, ms: number): AbortSignal {
	const own = AbortSignal.timeout(ms);
	return parent === undefined ? own : AbortSignal.any([parent, own]);
}

/** Whether an IP address is on the public internet: not loopback, private, link-local, carrier NAT, multicast or
 *  the cloud metadata address. An IPv4 address written as IPv6 (::ffff:a.b.c.d) is judged as the IPv4 one. */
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
		if (a === 192 && b === 0 && (octets[2] ?? 0) === 2) return false;
		if (a === 198 && (b === 18 || b === 19)) return false;
		if (a >= 224) return false;
		return true;
	}
	if (family === 6) {
		const lower = ip.toLowerCase();
		if (lower === "::" || lower === "::1") return false;
		const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
		if (mapped !== null) return isPublicAddress(mapped[1] ?? "");
		if (/^f[cd]/.test(lower)) return false;
		if (/^fe[89ab]/.test(lower)) return false;
		if (lower.startsWith("ff")) return false;
		return true;
	}
	return false;
}

/** Whether a URL may be fetched: https, with no credentials in it, and every address its host resolves to public. */
export async function safeToFetch(url: string): Promise<boolean> {
	let parts: URL;
	try {
		parts = new URL(url);
	} catch {
		return false;
	}
	if (parts.protocol !== "https:" || parts.username !== "" || parts.password !== "") return false;
	const host = parts.hostname.replace(/^\[|\]$/g, "");
	if (isIP(host) !== 0) return isPublicAddress(host);
	try {
		const answers = await lookup(host, { all: true });
		return answers.length > 0 && answers.every((answer) => isPublicAddress(answer.address));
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
		signal,
	});
	if (!response.ok) throw new Error(`photos: ${target.host} answered ${response.status}`);
	return response.json();
}

/** Openverse's OAuth2 token endpoint (the client_credentials grant: an app's client ID and secret). */
export const OPENVERSE_TOKEN_URL = "https://api.openverse.org/v1/auth_tokens/token/";

let openverseToken: { value: string; until: number } | null = null;

/** Forgets the cached Openverse token (tests, and after the saved credentials change). */
export function forgetOpenverseToken(): void {
	openverseToken = null;
}

/** A bearer token for Openverse from the saved app credentials, or "" when there are none or the exchange fails —
 *  the search then goes on anonymously. Kept until a minute before it expires. */
export async function openverseBearer(
	options: PhotoSearchOptions,
	fetchImpl: typeof fetch,
	signal: AbortSignal,
): Promise<string> {
	const id = (options.openverseKey?.id ?? "").trim();
	const secret = (options.openverseKey?.secret ?? "").trim();
	if (id === "" || secret === "") return "";
	if (openverseToken !== null && Date.now() < openverseToken.until) return openverseToken.value;
	try {
		const body = new URLSearchParams({ grant_type: "client_credentials", client_id: id, client_secret: secret });
		const response = await fetchImpl(OPENVERSE_TOKEN_URL, {
			method: "POST",
			headers: {
				"User-Agent": USER_AGENT,
				Accept: "application/json",
				"Content-Type": "application/x-www-form-urlencoded",
			},
			body: body.toString(),
			signal,
		});
		if (!response.ok) return "";
		const json = (await response.json()) as { access_token?: unknown; expires_in?: unknown };
		const token = typeof json.access_token === "string" ? json.access_token : "";
		if (token === "") return "";
		const seconds = typeof json.expires_in === "number" && Number.isFinite(json.expires_in) ? json.expires_in : 3600;
		openverseToken = { value: token, until: Date.now() + Math.max(30, seconds - 60) * 1000 };
		return token;
	} catch {
		return "";
	}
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
				await getJson(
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
		case "openverse": {
			const bearer = await openverseBearer(options, fetchImpl, signal);
			const headers: Record<string, string> = bearer === "" ? {} : { Authorization: `Bearer ${bearer}` };
			return parseOpenverse(
				await getJson(
					fetchImpl,
					ENDPOINTS.openverse,
					{ q: query, page_size: "20", mature: "false" },
					headers,
					signal,
				),
			);
		}
		case "unsplash": {
			const key = (options.unsplashKey ?? "").trim();
			if (key === "") return [];
			return parseUnsplash(
				await getJson(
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

/** Up to `limit` photos for `query` from every source that answers (Wikimedia Commons and Openverse always, Unsplash
 *  when an unsplash key is given), mixed and each checked to load. Never throws: no photos when nothing was found. */
export async function searchPhotos(query: string, options: PhotoSearchOptions = {}): Promise<FoundPhoto[]> {
	const text = query.trim();
	const limit = Math.max(1, Math.min(12, Math.trunc(options.limit ?? 8)));
	if (text === "") return [];
	const fetchImpl = options.fetchImpl ?? fetch;
	const sources: PhotoSource[] = ["wikimedia", "openverse"];
	if ((options.unsplashKey ?? "").trim() !== "") sources.push("unsplash");
	const settled = await Promise.allSettled(sources.map((source) => askSource(source, text, options, fetchImpl)));
	const found: FoundBySource = {};
	sources.forEach((source, at) => {
		const result = settled[at];
		if (result?.status === "fulfilled") found[source] = result.value;
	});
	const trusted = trustedUrls(found);
	const mixed = mixPhotos(text, found);
	const kept: FoundPhoto[] = [];
	for (let at = 0; at < mixed.length && kept.length < limit; at += 4) {
		const batch = mixed.slice(at, at + 4);
		const ok = await Promise.all(
			batch.map(async (photo) => {
				if (!photo.url.startsWith("https://") || isStockPreview(photo.url)) return false;
				return trusted.has(photo.url) || loadsAsImage(fetchImpl, photo.url, options.signal);
			}),
		);
		for (const [i, photo] of batch.entries()) {
			if (kept.length >= limit) break;
			if (ok[i] === true) kept.push(photo);
		}
	}
	return kept;
}
