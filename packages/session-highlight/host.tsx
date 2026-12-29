// The page-lifetime host: it keeps an adopted stylesheet with a rule set per highlighted session row in the coding
// rail (the page's content policy takes no style element), and draws the highlight dialog when the row menu opens it. The rail paints each session's name
// in `[data-coding-row="<session>"] [data-coding-row-name]`; the session's name (what auto rules match) is read from
// those rows as the rail draws and renames them.

import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import {
	type HighlightRule,
	HighlightRulesPreference,
	type HighlightSessions,
	HighlightSessionsPreference,
} from "./contract.ts";
import { HighlightDialogHost } from "./dialog.tsx";
import { styleFor } from "./rules.ts";
import { buildStyleSheet, type PaintedStyle } from "./style.ts";

/** The session rows' names by their workspace id, as the coding rail currently draws them. */
export function readSessionNames(root: ParentNode = document): ReadonlyMap<string, string> {
	const names = new Map<string, string>();
	for (const row of root.querySelectorAll<HTMLElement>("[data-coding-row]")) {
		const session = row.getAttribute("data-coding-row");
		if (session === null || session === "") continue;
		const name = row.querySelector("[data-coding-row-name]")?.textContent?.replace(/\s+/g, " ").trim();
		if (name !== undefined && name !== "") names.set(session, name);
	}
	return names;
}

function sameNames(a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>): boolean {
	if (a.size !== b.size) return false;
	for (const [session, name] of a) if (b.get(session) !== name) return false;
	return true;
}

/**
 * The rail's session names as React state: read once at mount, then re-read (at most every 40 ms) whenever the
 * document changes. A change that leaves the names as they were keeps the same map, so nothing draws again.
 */
export function useSessionNames(): ReadonlyMap<string, string> {
	const [names, setNames] = useState<ReadonlyMap<string, string>>(() => readSessionNames());
	useEffect(() => {
		const refresh = () => {
			const next = readSessionNames();
			setNames((kept) => (sameNames(kept, next) ? kept : next));
		};
		refresh();
		let scheduled = false;
		const schedule = () => {
			if (scheduled) return;
			scheduled = true;
			// setTimeout, not requestAnimationFrame: a backgrounded window still settles its rows.
			window.setTimeout(() => {
				scheduled = false;
				refresh();
			}, 40);
		};
		const observer = new MutationObserver(schedule);
		observer.observe(document.body, { characterData: true, childList: true, subtree: true });
		return () => observer.disconnect();
	}, []);
	return names;
}

/**
 * Adopts the generated stylesheet for as long as the component shows: the page's content policy takes no style element,
 * so it goes through `document.adoptedStyleSheets` (as Caretaker's rail rules do).
 */
export function useSessionStyleSheet(css: string): void {
	useLayoutEffect(() => {
		const sheet = new CSSStyleSheet();
		sheet.replaceSync(css);
		document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
		return () => {
			document.adoptedStyleSheets = document.adoptedStyleSheets.filter((each) => each !== sheet);
		};
	}, [css]);
}

/** The style rules for every rail session with a look: manual highlight first, else its first matching auto rule. */
export function highlightStylesOf(
	names: ReadonlyMap<string, string>,
	sessions: HighlightSessions,
	rules: readonly HighlightRule[],
): readonly PaintedStyle[] {
	const painted: PaintedStyle[] = [];
	for (const [session, name] of names) {
		const style = styleFor(session, name, sessions, rules);
		if (style !== undefined) painted.push({ session, style });
	}
	return painted;
}

/** Injects the rail's highlight styles; holds the person's rules and per-session highlights. */
export function SessionHighlightStyles() {
	const names = useSessionNames();
	const [rules] = usePreference(HighlightRulesPreference);
	const [sessions] = usePreference(HighlightSessionsPreference);
	const css = useMemo(() => buildStyleSheet(highlightStylesOf(names, sessions, rules)), [names, sessions, rules]);
	useSessionStyleSheet(css);
	return null;
}

/** The page-lifetime host (a `pageHold`): the rail's highlight styles and the highlight dialog. */
export function SessionHighlightHost() {
	return (
		<>
			<SessionHighlightStyles />
			<HighlightDialogHost />
		</>
	);
}
