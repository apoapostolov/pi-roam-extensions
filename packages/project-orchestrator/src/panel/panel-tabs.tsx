// The panel's head: its tabs (Threads, Context, Skills, Files, Pulse, Machines) and the settings' gear. In a narrow
// panel the tabs scroll sideways; the gear stays.

import { Button, IconButton } from "@earendil-works/elanor-react";
import { SettingsIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useRef } from "react";
import type { ThreadsSpot } from "../../contract.web.ts";
import { messages } from "../../messages.ts";
import styles from "../shared/projects.module.css";

/** What the panel shows besides a thread: a tab, or the settings. */
export type PanelSpot = Exclude<ThreadsSpot, { readonly kind: "thread" }>;

export function PanelTabs({
	spot,
	needs,
	onGo,
}: {
	readonly spot: PanelSpot;
	/** How many threads wait for the person. */
	readonly needs: number;
	readonly onGo: (spot: PanelSpot) => void;
}) {
	const { t } = useMessages(messages);
	const shown = spot?.kind ?? "threads";
	return (
		<div className={styles.panelHead}>
			<div className={styles.tabs} data-projects-tabs="">
				<Tab name="threads" on={shown === "threads"} onGo={() => onGo(undefined)}>
					{t("threads")}
					{needs === 0 ? null : (
						<span aria-label={t("needsCount", needs)} className={styles.badge} role="img">
							{needs}
						</span>
					)}
				</Tab>
				<Tab name="context" on={shown === "context"} onGo={() => onGo({ kind: "context" })}>
					{t("context")}
				</Tab>
				<Tab name="skills" on={shown === "skills"} onGo={() => onGo({ kind: "skills" })}>
					{t("skills")}
				</Tab>
				<Tab name="files" on={shown === "files"} onGo={() => onGo({ kind: "files" })}>
					{t("filesTab")}
				</Tab>
				<Tab name="pulse" on={shown === "pulse"} onGo={() => onGo({ kind: "pulse" })}>
					{t("pulseTab")}
				</Tab>
				<Tab name="machines" on={shown === "machines"} onGo={() => onGo({ kind: "machines" })}>
					{t("machines")}
				</Tab>
			</div>
			<span className={styles.headEnd}>
				<IconButton
					aria-label={t("settings")}
					aria-pressed={shown === "settings"}
					className={styles.gear}
					data-projects-gear=""
					density="compact"
					hierarchy="tertiary"
					onClick={() => onGo(shown === "settings" ? undefined : { kind: "settings" })}
				>
					<SettingsIcon />
				</IconButton>
			</span>
		</div>
	);
}

function Tab({
	name,
	on,
	onGo,
	children,
}: {
	readonly name: string;
	readonly on: boolean;
	readonly onGo: () => void;
	readonly children: ReactNode;
}) {
	const tab = useRef<HTMLButtonElement>(null);
	// The chosen tab stays in sight, also when the room changes or a tab before it grows (a badge).
	useEffect(() => {
		const button = tab.current;
		if (!on || button === null || button.parentElement === null) return;
		const observer = new ResizeObserver(() => button.scrollIntoView({ block: "nearest", inline: "nearest" }));
		for (const each of [button.parentElement, ...button.parentElement.children]) observer.observe(each);
		return () => observer.disconnect();
	}, [on]);
	return (
		<Button
			aria-pressed={on}
			className={styles.tab}
			data-projects-tab={name}
			density="compact"
			hierarchy="tertiary"
			onClick={onGo}
			ref={tab}
		>
			{children}
		</Button>
	);
}
