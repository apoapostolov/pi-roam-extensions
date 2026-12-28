// The preview route (`GET /x/apo.service/preview/<token>/...`, public: the token is the capability): proxies a
// request to the service listening on its machine's port and rewrites root-absolute URLs (HTML, CSS, JS and JSON)
// under the token's own prefix, so a browser anywhere reaches the dev server without a forward. A browser on the
// machine itself opens the service directly instead (`ServiceRun.direct`), and only a remote one comes here.
// WebSocket upgrades and streaming responses are not proxied: the page loads, hot reload stays off.

import { type Ctx, contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Http, type HttpRequest, type HttpResponse, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, type MachineHost, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { ServiceDetectors, type ServiceEntry } from "./contract.ts";
import type { ManagerDeps, Project, ServiceManager } from "./manager.ts";
import { PREVIEW_PATH } from "./paths.ts";
import { servicePlugin } from "./plugin.ts";

/** Serves the preview route on `host`: a grant token, then the service's own paths. */
export function servePreview(host: FacetHost<PiRoamPrincipal>, manager: ServiceManager, nodeDir: string): void {
	contribute(host, servicePlugin.id("preview"), (self) => {
		const things = self.get(Things, {});
		const keep = self.registry(MachineConnections);
		const detectors = self.registry(ServiceDetectors);
		const full: ManagerDeps = {
			nodeDir,
			things,
			keep: () => keep.value,
			detectors: () => detectors.value,
		};
		self.contribute(Http, {
			// The Pi page may frame the direct local service (This device) and the proxied preview (same origin).
			csp: { "frame-src": ["'self'", "http://127.0.0.1:*", "http://localhost:*"] },
			routes: {
				[`GET ${PREVIEW_PATH}/:token/*`]: {
					public: true,
					handler: (request, ctx) => preview(request, ctx, manager, full),
				},
				[`GET ${PREVIEW_PATH}/:token`]: {
					public: true,
					handler: (request, ctx) => preview(request, ctx, manager, full),
				},
			},
		});
	});
}

/** The path prefix a token's URLs live under (no trailing slash). */
function prefixOf(token: string): string {
	return `${PREVIEW_PATH}/${encodeURIComponent(token)}`;
}

/** Answers one proxied request: the token's grant, the service's port, the machine's fetch, rewritten responses. */
async function preview(
	request: HttpRequest,
	ctx: Ctx,
	manager: ServiceManager,
	deps: ManagerDeps,
): Promise<HttpResponse> {
	const token = request.params.token;
	const grant = token === undefined ? undefined : manager.grantOf(token);
	if (grant === undefined) return { kind: "error", status: 404, message: "service: no preview here" };
	if (token === undefined) return { kind: "error", status: 404 };
	const project: Project = { session: grant.session, machine: grant.machine, folder: grant.folder };
	if (manager.fileOf(grant.machine, grant.folder).kind === "loading") {
		try {
			await manager.refresh(deps, project, false, ctx);
		} catch {
			// A file that can't be read is answered below as no service.
		}
	}
	const entry = manager.entryOf(grant.machine, grant.folder, grant.id);
	if (entry === undefined) {
		return page(404, "This service is not in the project's service file any more.", request);
	}
	let host: MachineHost | undefined;
	try {
		host = await reachMachine(deps.things, deps.keep(), grant.session, grant.machine, ctx);
	} catch {
		host = undefined;
	}
	if (host === undefined) return page(404, "The service's machine can't be reached.", request);
	const rest = request.params["*"] ?? "";
	const upstreamPath = rest === "" ? "/" : `/${rest.split("/").map(encodeURIComponent).join("/")}`;
	const search = request.query.toString();
	const target = `http://127.0.0.1:${entry.port}${upstreamPath}${search === "" ? "" : `?${search}`}`;
	let upstream: Response;
	try {
		upstream = await host.fetch(target, {
			method: "GET",
			headers: { accept: request.headers.get("accept") ?? "*/*" },
			redirect: "manual",
			signal: ctx.abortSignal,
		});
	} catch {
		return page(502, `The service is not answering on port ${entry.port}. Start it in the Service panel.`, request);
	}
	const prefix = prefixOf(token);
	const base = `${prefix}/`;
	if (upstream.status >= 300 && upstream.status < 400) {
		const location = upstream.headers.get("location");
		if (location !== null) {
			const to = rewriteLocation(location, target, entry, base);
			if (to !== undefined) {
				const status =
					upstream.status === 303 ? 303 : upstream.status === 307 || upstream.status === 308 ? 307 : 302;
				return { kind: "redirect", to, status };
			}
		}
	}
	if (upstream.status >= 400) {
		try {
			await upstream.body?.cancel();
		} catch {
			// Nothing to cancel.
		}
		return { kind: "error", status: upstream.status };
	}
	const contentType = upstream.headers.get("content-type") ?? "application/octet-stream";
	const lower = contentType.toLowerCase();
	if (lower.includes("text/html")) {
		const html = await upstream.text();
		return {
			kind: "html",
			status: upstream.status >= 200 && upstream.status < 300 ? upstream.status : 200,
			body: rewriteHtml(html, prefix),
			headers: responseHeaders(request),
		};
	}
	if (isTextual(lower)) {
		const text = await upstream.text();
		const bytes = new TextEncoder().encode(rewriteUrls(text, prefix));
		return bytesResponse(bytes, contentType, responseHeaders(request));
	}
	const bytes = new Uint8Array(await upstream.arrayBuffer());
	return bytesResponse(bytes, contentType, responseHeaders(request));
}

/** Whether a content type is text whose URLs are rewritten. */
function isTextual(lower: string): boolean {
	return (
		lower.startsWith("text/") ||
		lower.includes("javascript") ||
		lower.includes("ecmascript") ||
		lower.includes("json") ||
		lower.includes("xml") ||
		lower.includes("svg") ||
		lower.includes("x-component") ||
		lower.includes("graphql")
	);
}

/** An upstream redirect's location, rewritten under the proxy prefix when it points at the service itself. */
function rewriteLocation(location: string, target: string, entry: ServiceEntry, base: string): string | undefined {
	let url: URL;
	try {
		url = new URL(location, target);
	} catch {
		return undefined;
	}
	if (url.origin === `http://127.0.0.1:${entry.port}`) {
		return `${base}${url.pathname.replace(/^\//, "")}${url.search}`;
	}
	if (location.startsWith("/") && !location.startsWith("//")) {
		return `${base}${location.slice(1)}`;
	}
	return url.href;
}

/**
 * The headers every proxied response carries: a policy that lets the framed app run, framed by Pi's own page, and a
 * sandbox without `allow-same-origin` so its scripts run in an opaque origin. Served from Pi's own origin otherwise,
 * the project's page could call Pi as the signed-in person. `Access-Control-Allow-Origin: *` and a cross-origin
 * resource policy keep module scripts, fetches and stylesheets working from that opaque origin (the token in the
 * path is the capability; no cookie is needed here, and Pi's own authenticated paths never send these headers).
 */
function responseHeaders(request: HttpRequest): Readonly<Record<string, string>> {
	const framers = ["'self'", ...(request.framer === undefined ? [] : [request.framer])];
	const csp = [
		"sandbox allow-scripts allow-forms allow-modals allow-popups allow-downloads allow-pointer-lock",
		"default-src 'self' data: blob: https: http:",
		"script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:",
		"style-src 'self' 'unsafe-inline' data: https: http:",
		"img-src 'self' data: blob: https: http:",
		"font-src 'self' data: https: http:",
		"connect-src 'self' ws: wss: http: https:",
		`frame-ancestors ${framers.join(" ")}`,
	].join("; ");
	return {
		"Content-Security-Policy": csp,
		"Cache-Control": "no-store",
		"Access-Control-Allow-Origin": "*",
		"Cross-Origin-Resource-Policy": "cross-origin",
		...(request.framer === undefined ? { "X-Frame-Options": "SAMEORIGIN" } : {}),
	};
}

/** A small HTML page in the frame saying why the preview isn't there. */
function page(status: number, message: string, request: HttpRequest): HttpResponse {
	const body = `<!doctype html><meta charset="utf-8"><title>Service</title><body style="font-family: system-ui, sans-serif; padding: 24px; color: #333;"><p>${escapeHtml(message)}</p></body>`;
	return { kind: "html", status, body, headers: responseHeaders(request) };
}

/** Message text escaped for HTML. */
function escapeHtml(text: string): string {
	return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** A bytes response over an in-memory buffer. */
function bytesResponse(bytes: Uint8Array, mime: string, headers: Readonly<Record<string, string>>): HttpResponse {
	return {
		kind: "bytes",
		mime,
		size: bytes.byteLength,
		read: async (offset, length) => bytes.subarray(offset, offset + length),
		headers,
	};
}

/** An HTML page with `<base>` injected and every root-absolute URL prefixed. */
export function rewriteHtml(html: string, prefix: string): string {
	const baseTag = `<base href="${prefix}/">`;
	let out = html;
	if (/<head[^>]*>/i.test(out)) out = out.replace(/<head[^>]*>/i, (match) => `${match}${baseTag}`);
	else if (/<html[^>]*>/i.test(out)) out = out.replace(/<html[^>]*>/i, (match) => `${match}<head>${baseTag}</head>`);
	else out = `${baseTag}${out}`;
	return rewriteUrls(out, prefix);
}

/** Root-absolute URLs in attribute values and quoted paths (HTML, JS and CSS) and unquoted `url(/...)` prefixed. */
export function rewriteUrls(text: string, prefix: string): string {
	const skip = prefix.startsWith("/") ? prefix.slice(1) : prefix;
	const already = (rest: string) =>
		rest.startsWith(`${skip}/`) || rest === skip || rest.startsWith(`${skip}?`) || rest.startsWith(`${skip}#`);
	// A quoted root-absolute path: the quote opens a value (not the closing quote of a self-closing tag's `/>` or a
	// word's end), the slash is followed by a path (not `//`, a lone `/` or nothing before the quote/closing `>`), and
	// the path does not already carry the prefix.
	const quoted = text.replace(
		/(?<![\w)\]}"'`.>])(["'`])\/(?![/"'`>])/g,
		(match, quote: string, offset: number, whole: string) => {
			const rest = whole.slice(offset + match.length);
			if (already(rest)) return match;
			return `${quote}${prefix}/`;
		},
	);
	return quoted.replace(/(url\(\s*)\/(?!\/)/g, (match, before: string, offset: number, whole: string) => {
		const rest = whole.slice(offset + match.length);
		if (already(rest)) return match;
		return `${before}${prefix}/`;
	});
}
