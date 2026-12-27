// The title bar pill: the active OpenCode Go key's remaining quota, next to the account at the window's top right.
// The bar stays the built-in one (`TitleBarView`'s `BuiltIn`): only the chrome's account piece is wrapped, with the
// pill before it, so the page's items, the title, the Plugins chip and the connection stay as they are.

import { type ThingId, ThingPlace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MonitoringIcon, useHeld, useLinks, useMessages, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { HostPhoneRail, type TitleBarViewProps } from "@earendil-works/pi-roam/v1/web/chrome";
import type { CSSProperties } from "react";
import { type KeyInfo, PoolView } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./pill.module.css";
import { headroom, keyPace, remaining } from "./quota.ts";

/** What the pill reads of the pool. */
const READ = ["pool", "keys", "active", "threshold", "rollingBelow", "weeklyBelow"] as const;

/** The pool's state the pill draws, as the hold gives it. */
type PoolState = {
	readonly pool: string;
	readonly keys: readonly KeyInfo[];
	readonly active: string;
	readonly threshold: number;
	readonly rollingBelow: number;
	readonly weeklyBelow: number;
};

/** Whether the pill shows a window whose remaining quota is `left` percent: always when `below` is 0, else under it. */
export function showsWindow(left: number, below: number): boolean {
	return below === 0 || Math.round(left) < below;
}

/**
 * The window's title bar (`TitleBarView`'s replacement): the built-in bar with the quota pill placed before the
 * account at its end. A phone bar shared with a host's frame keeps its own layout: its account is the host's menu,
 * positioned by the bar itself.
 */
export function QuotaBar(model: TitleBarViewProps) {
	const rail = useRegistry(HostPhoneRail) ?? null;
	if (model.form === "phone" && rail !== null) return <model.BuiltIn {...model} />;
	return (
		<model.BuiltIn
			{...model}
			account={
				<>
					<QuotaPill />
					{model.account}
				</>
			}
		/>
	);
}

/**
 * Whether the address `pathname` already shows thing `pool`'s Settings: any of the app's forms of it — the thing's
 * Settings face (`.../t/<pool>/-/~settings` or `.../t/<pool>/settings`) or a session area hosting it
 * (`.../~thing/<pool>`).
 */
export function showsSettingsOf(pathname: string, pool: string): boolean {
	if (!pathname.includes(pool)) return false;
	return pathname.includes("~settings") || pathname.endsWith("/settings") || pathname.includes(`~thing/${pool}`);
}

/** The key the pill describes: the active one, else the key with the most headroom, else the first. */
function shownKey(keys: readonly KeyInfo[], active: string): KeyInfo | undefined {
	const chosen = keys.find((key) => key.id === active);
	if (chosen !== undefined) return chosen;
	let best: KeyInfo | undefined;
	for (const key of keys) {
		if (headroom(key) < 0) continue;
		if (best === undefined || headroom(key) > headroom(best)) best = key;
	}
	return best ?? keys[0];
}

/** The pill for the owner's pool: nothing until the pool has a key checked; the place comes from ThingPlace. */
export function QuotaPill() {
	const hold = useHeld(PoolView, {}, READ);
	if (hold.kind !== "ready") return null;
	const state = hold.held.data;
	if (state.pool === "" || state.keys.length === 0) return null;
	return <PlacedPill pool={state.pool as ThingId} state={state} />;
}

/** The pill once the pool thing is known: its place (`ThingPlace`), for the link to its Settings. */
function PlacedPill({ pool, state }: { readonly pool: ThingId; readonly state: PoolState }) {
	const place = useHeld(ThingPlace, { thing: pool }, ["workspace"]);
	if (place.kind !== "ready") return null;
	const workspace = place.held.data.workspace;
	if (workspace === "") return null;
	return <Pill pool={pool} workspace={workspace} state={state} />;
}

/** Severity of the pill's look: ok, hot (ahead of pace), low (near a limit), over (far over pace), exhausted or failed. */
type Severity = "ok" | "hot" | "low" | "over" | "exhausted";

function severityOf(
	key: KeyInfo | undefined,
	keys: readonly KeyInfo[],
	threshold: number,
	room: number,
	now: number,
): Severity {
	if (key === undefined || key.state === "error" || key.usage === null || room <= 0) return "exhausted";
	if (room <= threshold) return "low";
	const pace = keyPace(key, keys, now);
	if (pace?.level === "!!" || pace?.level === "!!!") return "over";
	if (pace?.level === "!") return "hot";
	return "ok";
}

/**
 * The pill itself: a full-radius button as tall as the bar's other controls (Elanor's medium size), its inside a soft
 * wash of the logo's colours over the surface, a ring around the gauge mark for the least remaining quota, and the
 * remaining quota in the three windows (5h, week, month). The tint turns to the warning colour near a limit or
 * ahead of pace, and to the negative colour when exhausted or far over pace. A press opens the pool's Settings.
 */
function Pill({
	pool,
	workspace,
	state,
}: {
	readonly pool: ThingId;
	readonly workspace: WorkspaceId;
	readonly state: PoolState;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const { keys, active, threshold, rollingBelow, weeklyBelow } = state;
	const key = shownKey(keys, active);
	const room = key === undefined ? -1 : headroom(key);
	const severity = severityOf(key, keys, threshold, room, Date.now());
	const windowLeft = (part: keyof NonNullable<KeyInfo["usage"]>): number | undefined =>
		key?.usage === null || key?.usage === undefined ? undefined : remaining(key.usage[part]);
	const rolling = windowLeft("rolling");
	const weekly = windowLeft("weekly");
	const monthly = windowLeft("monthly");
	const shown = (value: number | undefined): string => (value === undefined ? "—" : t("percent", value));
	// Only the windows that matter now: the 5-hour and week windows when under their settings' thresholds, the month
	// always.
	const withRolling = rolling !== undefined && showsWindow(rolling, rollingBelow);
	const withWeekly = weekly !== undefined && showsWindow(weekly, weeklyBelow);
	const parts = [
		...(withRolling && rolling !== undefined ? [t("pillRolling", t("percent", rolling))] : []),
		...(withWeekly && weekly !== undefined ? [t("pillWeekly", t("percent", weekly))] : []),
		...(monthly !== undefined ? [t("pillMonthly", t("percent", monthly))] : []),
	];
	const aria = monthly === undefined ? t("pillNoKey") : t("pillLabel", parts.join(", "));
	const target = { kind: "thing", workspace, thing: pool } as const;
	// A press opens the pool's Settings; pressed while they already show, it closes them again (one step back, as
	// the app's own Settings button closes; a deep link with no step to go back opens the workspace instead).
	const toggleSettings = () => {
		if (!showsSettingsOf(window.location.pathname, pool)) {
			links.open(target, { kind: "settings" });
			return;
		}
		if (window.history.length > 1) window.history.back();
		else links.open({ kind: "workspace", workspace });
	};
	const ring = `${Math.max(0, Math.min(100, room))}`;
	return (
		<button
			type="button"
			className={styles.pill}
			data-quota-pill=""
			data-quota-state={severity}
			data-quota-active-key={key?.id ?? ""}
			aria-label={aria}
			onClick={toggleSettings}
		>
			<span className={styles.mark} aria-hidden="true" style={{ "--quota-room": ring } as CSSProperties}>
				<MonitoringIcon />
			</span>
			<span className={styles.windows} aria-hidden="true">
				{withRolling ? (
					<span className={styles.win} data-quota-window="rolling">
						<span className={styles.winLabel}>{t("windowRolling")}</span>
						<span className={styles.winValue}>{shown(rolling)}</span>
					</span>
				) : null}
				{withWeekly ? (
					<span className={styles.win} data-quota-window="weekly">
						<span className={styles.winLabel}>{t("windowWeekly")}</span>
						<span className={styles.winValue}>{shown(weekly)}</span>
					</span>
				) : null}
				<span className={styles.win} data-quota-window="monthly">
					<span className={styles.winLabel}>{t("windowMonthly")}</span>
					<span className={styles.winValue}>{shown(monthly)}</span>
				</span>
			</span>
		</button>
	);
}
