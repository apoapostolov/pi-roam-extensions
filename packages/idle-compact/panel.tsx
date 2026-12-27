// The idle-compact rows inside the context figure's popover: the status and savings are added as rows to the
// existing context section's <dl> (no heading of their own), and Compact now is appended to that section below the
// rows. The connected component holds the worker's status and the conversation's feed; the rows and action are
// separate so their words and presses can be tested directly.

import { Button } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { CompressIcon, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { createPortal } from "react-dom";
import { type IdleCompactState, IdleCompactStatus } from "./contract.ts";
import styles from "./hover.module.css";
import { messages } from "./messages.ts";
import { idleStatusView, savedUsdText } from "./ui-status.ts";

/** What the connected injector reads of the status and the conversation's view. */
const STATUS_READ = ["info"] as const;
const CONVERSATION_READ = ["view"] as const;

type ConversationViewShape = {
	readonly docs?: Readonly<Record<string, unknown>>;
};

/**
 * Portals the idle-compact rows into the existing context section's `<dl>` and Compact now into the section below
 * the rows, so the rows join the context heading group and take no heading or vertical block of their own.
 */
export function IdleCompactInjector({
	popup,
	session,
	conversation,
}: {
	readonly popup: HTMLElement;
	readonly session: SessionId;
	readonly conversation: ConversationKey;
}) {
	const status = useHeld(IdleCompactStatus, { session, conversation }, STATUS_READ);
	const feed = useHeld(AgentConversation, { session, conversation }, CONVERSATION_READ);
	const info = status.kind === "ready" ? status.held.data.info : undefined;
	const view = feed.kind === "ready" ? (feed.held.data.view as ConversationViewShape | null) : undefined;
	const live = view?.docs?.["pi.live"] as { readonly compactions?: readonly unknown[] } | undefined;
	const liveCompacting = Array.isArray(live?.compactions) && live.compactions.length > 0;
	const compactor = feed.kind === "ready" ? feed.held.can.configure : undefined;
	const action = useAction(compactor);
	const section = popup.querySelector<HTMLElement>("section");
	const rows = section?.querySelector<HTMLElement>("dl") ?? null;
	const state = idleStatusView(info, Date.now(), liveCompacting);
	return (
		<>
			{rows !== null && info !== undefined ? (
				<IdleCompactRows host={rows} info={info} liveCompacting={liveCompacting} now={Date.now()} />
			) : null}
			{section !== null ? (
				<IdleCompactAction
					canCompact={compactor !== undefined}
					compacting={state?.kind === "compacting"}
					error={action.error}
					host={section}
					onCompact={() => {
						if (compactor !== undefined) void action.run((ctx) => compactor.compact({}, ctx));
					}}
					pending={action.pending}
				/>
			) : null}
		</>
	);
}

/** The status and savings rows, portalled into the existing `<dl>`. */
export function IdleCompactRows({
	host,
	info,
	now,
	liveCompacting,
}: {
	readonly host?: HTMLElement | null;
	readonly info: IdleCompactState;
	readonly now: number;
	readonly liveCompacting: boolean;
}) {
	const { t } = useMessages(messages);
	const state = idleStatusView(info, now, liveCompacting);
	let status: string | undefined;
	switch (state?.kind) {
		case "compacting":
			status = t("statusCompacting");
			break;
		case "armed":
			status = t("statusArmed", state.minutes);
			break;
		case "below-gate":
			status = t("statusBelowGate");
			break;
		case "cache-cold":
			status = t("statusCacheCold");
			break;
		case "waiting":
			status = t("statusWaiting");
			break;
		case "nothing":
			status = t("statusNothing");
			break;
		case "failed":
			status = t("statusFailed");
			break;
		case "aborted":
			status = t("statusAborted");
			break;
		case "disabled":
			status = t("statusDisabled");
			break;
		case "subagent":
			status = t("statusSubagent");
			break;
		case "unavailable":
			status = t("statusUnavailable");
			break;
		case "not-armed":
			status = t("statusNotArmed");
			break;
		default:
			break;
	}
	const saved = savedUsdText(info);
	const content = (
		<>
			{status === undefined ? null : (
				<div data-idle-compact-row="idle">
					<dt>{t("rowIdle")}</dt>
					<dd data-idle-compact-status={state?.kind}>{status}</dd>
				</div>
			)}
			{saved === undefined ? null : (
				<div data-idle-compact-row="saved">
					<dt>{t("rowSaved")}</dt>
					<dd data-idle-compact-savings="">{t("saved", saved)}</dd>
				</div>
			)}
		</>
	);
	if (host === undefined || host === null) return content;
	return createPortal(content, host);
}

/** Compact now, portalled into the existing context section below its rows. */
export function IdleCompactAction({
	host,
	canCompact,
	pending,
	compacting,
	error,
	onCompact,
}: {
	readonly host?: HTMLElement | null;
	readonly canCompact: boolean;
	readonly pending: boolean;
	readonly compacting: boolean;
	readonly error: string | undefined;
	readonly onCompact: () => void;
}) {
	const { t } = useMessages(messages);
	const content = (
		<div className={styles.action} data-idle-compact-action="">
			<Button
				className={styles.compactButton}
				density="compact"
				disabled={!canCompact || pending || compacting}
				hierarchy="secondary"
				onClick={onCompact}
				pending={pending}
				title={canCompact ? undefined : t("needsConfigure")}
				type="button"
				data-idle-compact-now=""
			>
				<span aria-hidden="true" className={styles.glyph}>
					<CompressIcon />
				</span>
				{t("compactNow")}
			</Button>
			{error === undefined ? null : (
				<p className={styles.error} role="alert">
					{error}
				</p>
			)}
		</div>
	);
	if (host === undefined || host === null) return content;
	return createPortal(content, host);
}
