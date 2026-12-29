// The coding rail's Sessions heading: the sessions right below the rail's root (the threads with no project) sit under
// a "Sessions" heading, with a glyph, and indent one level, as the sessions inside a project are indented. Pressing the
// heading folds those sessions closed and open again (kept per person on this device); the + at its end makes a new
// thing at the rail's root, as the rail's own + New does (a session opens the start screen, a document its make form).
// The coding app draws the root's sessions in its tree with no heading of their own and offers a plugin no hook into
// that level, so the heading is a body section just above Places (hidden while the tree lists no session at its root)
// and the indentation and the fold come from adopted style rules on the tree's own rows (the page's content policy
// takes no style element).

import { Button, IconButton, SideNavigation, Stack } from "@earendil-works/elanor-react";
import { bool, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	AddIcon,
	AddThing,
	ForumIcon,
	KeyboardArrowDownIcon,
	MakeElsewhere,
	plugin,
	useMessages,
	usePageSlot,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import type { CodingRailSection, RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { useId, useLayoutEffect, useMemo, useState } from "react";
import { messages } from "./messages.ts";
import { caretakerPlugin } from "./plugin.ts";
import styles from "./rail.module.css";

/** The section's name in the rail (`data-coding-section`). */
const PART = caretakerPlugin.id("sessions");

/** The coding plugin's own Places section, drawn right after this one (`order` 50). */
const PLACES = "pi.coding.places";

/** The rows of a session right below the rail's root, in the tree the coding plugin draws. */
const ROOT_SESSIONS = "[data-coding-places] > [data-coding-level] > ul > li[data-coding-item-of='session']";

/** The plugin's page maker, for the fill's slot: whether the reader folded the Sessions heading, per person. */
const caretakerWeb = plugin("apo.caretaker");

/** Whether the reader folded the Sessions heading closed in the rail; kept per person, in the browser. */
const SessionsFolded = caretakerWeb.pageSlot<boolean>("sessions-folded", {
	initial: false,
	stored: { version: 1, schema: bool() },
});

/**
 * The rail's rules for this section: a root session's row indents one level in (`--rail-depth`: the CSS every row's
 * padding reads, a nested level's own wrapper sets it to 1), a folded heading hides those rows, and the heading shows
 * only while the Places section lists such a row: no heading over an empty group, none while the level loads, and none
 * for sessions listed in Pinned instead (the tree leaves those out).
 */
function railCss(folded: boolean): string {
	return [
		`${ROOT_SESSIONS} { --rail-depth: 1; }`,
		folded ? `${ROOT_SESSIONS} { display: none; }` : "",
		`section[data-coding-section='${PART}']:not(:has(~ section[data-coding-section='${PLACES}'] ${ROOT_SESSIONS})) { display: none; }`,
	]
		.filter((rule) => rule !== "")
		.join("\n");
}

/**
 * The "Sessions" heading over the rail's root sessions: its glyph and label (pressing it folds the sessions closed or
 * open again), and a + making a new thing at the rail's root while the reader may make one there.
 */
export function SessionsSection({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const label = useId();
	const [folded, setFolded] = usePageSlot(SessionsFolded, root);
	useRule(railCss(folded));
	const facts = model.source.useFacts(root);
	const offers = model.offersAny(facts.kind === "ready" ? facts.value : undefined);
	return (
		<SideNavigation.Root aria-labelledby={label} className={styles.root} data-caretaker-sessions={root}>
			<SideNavigation.Group aria-labelledby={label} className={styles.group} role="group">
				<Stack align="center" className={styles.head} direction="row">
					<Button
						aria-expanded={!folded}
						aria-labelledby={label}
						className={styles.toggle}
						data-caretaker-sessions-toggle=""
						hierarchy="tertiary"
						iconEnd={<KeyboardArrowDownIcon />}
						iconStart={<ForumIcon />}
						onClick={() => setFolded(!folded)}
					>
						<span className={styles.text} data-caretaker-sessions-label="" id={label}>
							{t("sessions")}
						</span>
					</Button>
					{offers ? <NewAtRoot root={root} /> : null}
				</Stack>
			</SideNavigation.Group>
		</SideNavigation.Root>
	);
}

/** The rail's body section: right above the coding plugin's Places (order 50) and below Pinned (order 10). */
export const sessionsSection: CodingRailSection = {
	slot: "body",
	part: PART,
	order: 49,
	component: SessionsSection,
};

/**
 * The heading's +: the rail's own add sheet at the root, where the reader may make a thing there (a session picked
 * opens the start screen, as the rail's + New's sheet does; a document opens its make form).
 */
function NewAtRoot({ root }: { readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const [adding, setAdding] = useState(false);
	const elsewhere = useRegistry(MakeElsewhere);
	const openSession = elsewhere?.get(SessionWorkspace.name)?.open;
	const instead = useMemo(
		() => (openSession === undefined ? undefined : new Map([[SessionWorkspace.name, openSession]])),
		[openSession],
	);
	return (
		<>
			<IconButton
				aria-label={t("new")}
				className={styles.add}
				data-caretaker-sessions-add=""
				density="compact"
				hierarchy="tertiary"
				onClick={() => setAdding(true)}
			>
				<AddIcon />
			</IconButton>
			{adding ? (
				<AddThing
					instead={instead}
					onAdded={() => setAdding(false)}
					onClose={() => setAdding(false)}
					opens
					workspace={root}
				/>
			) : null}
		</>
	);
}

/** Adds `css` as an adopted stylesheet for as long as the section shows (the page takes no style element). */
function useRule(css: string): void {
	useLayoutEffect(() => {
		const sheet = new CSSStyleSheet();
		sheet.replaceSync(css);
		document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
		return () => {
			document.adoptedStyleSheets = document.adoptedStyleSheets.filter((each) => each !== sheet);
		};
	}, [css]);
}
