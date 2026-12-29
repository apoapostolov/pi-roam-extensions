// The rail's Routines row: a header control of the coding app's rail (`CodingRailSections`, `/v1/web/coding`), below
// Search (`pi.coding.search` has order 2, so order 3). It links to the routines page over the page shown
// (`?modal=apo.routines.page`): the page draws in the coding app's content area beside the rail, which stays in
// use. A copy of the address, a reload and Back land on it as on any page.

import { ButtonLink } from "@earendil-works/elanor-react";
import { CalendarMonthIcon, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { CodingRailSection } from "@earendil-works/pi-roam/v1/web/coding";
import { useModalRouteHref } from "@earendil-works/pi-roam/v1/web/kit";
import { RoutinesRoute, RoutinesUnread } from "./contract.ts";
import { messages } from "./messages.ts";
import { routinesPlugin } from "./plugin.ts";
import styles from "./rail.module.css";

const UNREAD_READ = ["unread"] as const;

/**
 * The rail's Routines row: a tertiary button with the plugin's calendar glyph, as Search and + New have theirs, and a
 * numbered badge at its end while runs said something since the Routines page was last opened.
 */
function RoutinesRail() {
	const { t } = useMessages(messages);
	const modalHref = useModalRouteHref();
	const hold = useHeld(RoutinesUnread, {}, UNREAD_READ);
	const unread = hold.kind === "ready" ? hold.held.data.unread : 0;
	return (
		<ButtonLink
			aria-label={unread > 0 ? `${t("title")}, ${t("unread", unread)}` : undefined}
			data-routines-rail=""
			data-routines-unread={unread > 0 ? unread : undefined}
			hierarchy="tertiary"
			href={modalHref(RoutinesRoute)}
			iconStart={<CalendarMonthIcon />}
		>
			<span className={styles.row}>
				<span className={styles.label}>{t("title")}</span>
				{unread > 0 ? (
					<span aria-hidden="true" className={styles.badge} data-routines-badge="">
						{unread > 99 ? "99+" : unread}
					</span>
				) : null}
			</span>
		</ButtonLink>
	);
}

/** The rail's Routines row, below Search. */
export const routinesSection: CodingRailSection = {
	slot: "header",
	part: routinesPlugin.id("rail"),
	order: 3,
	component: RoutinesRail,
};
