// The Service panel's preview route path and the capability URL a running service is previewed through.

import { servicePlugin } from "./plugin.ts";

/** The preview route's path: below it one grant token, then the paths the service's own HTML asks for. */
export const PREVIEW_PATH = servicePlugin.route("preview");

/** The URL a grant `token` is previewed at (a trailing slash: the HTML rewritten names it as its base). */
export function previewUrl(token: string): string {
	return `${PREVIEW_PATH}/${encodeURIComponent(token)}/`;
}
