// The Conductor panel: Overview (live state, task counts, context meter, agents, recent events, warnings),
// Plan (task graph grouped by status, read-only), Settings (the deep project editor) and Journal, plus the Preview
// prompt and Run self-check modals. Driven by the ConductorControl held on the session's worker.

import { Button, Stack } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	RowHeading,
	RowList,
	RowNote,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, useState } from "react";
import styles from "./conductor.module.css";
import { ConductorProjectSettings, type SettingsControl } from "./conductor-settings.tsx";
import type { ControlCheck, ControlView } from "./contract.ts";
import { messages } from "./messages.ts";

type PanelTab = "overview" | "plan" | "settings" | "journal";

/** The methods of ConductorControl the panel uses, gathered from the held object's read and configure groups. */
export type HeldControl = {
	readonly view: (args: Record<string, never>, ctx: Context) => Promise<ControlView>;
	readonly previewPrompt: (args: Record<string, never>, ctx: Context) => Promise<{ readonly text: string }>;
	readonly selfCheck: (
		args: Record<string, never>,
		ctx: Context,
	) => Promise<{ readonly ok: boolean; readonly checks: readonly ControlCheck[] }>;
	readonly journal: (
		args: { readonly limit?: number },
		ctx: Context,
	) => Promise<{ readonly events: readonly unknown[] }>;
	readonly validate: SettingsControl["validate"];
	readonly patch: SettingsControl["patch"];
	readonly applyPreset: SettingsControl["applyPreset"];
	readonly reset: SettingsControl["reset"];
};

/** A task as the view carries it (a loose shape for the read-only Plan tab). */
type TaskRow = {
	readonly id: string;
	readonly title: string;
	readonly status: string;
	readonly priority?: string;
	readonly attempts?: number;
	readonly maxAttempts?: number;
	readonly dependencies?: readonly string[];
	readonly objective?: string;
};
type AgentRow = {
	readonly name: string;
	readonly role?: string;
	readonly status?: string;
	readonly taskId?: string;
};
type EventRow = {
	readonly seq?: number;
	readonly at?: number;
	readonly type?: string;
	readonly taskId?: string;
	readonly agent?: string;
	readonly checkpoint?: string;
};
type StateRow = {
	readonly objective?: string;
	readonly phase?: string;
	readonly acceptanceCriteria?: readonly string[];
	readonly constraints?: readonly string[];
	readonly pausedReason?: string | null;
};
type BudgetInfo = {
	readonly effectiveBudget?: number;
	readonly contextTokens?: number;
	readonly softRatio?: number;
	readonly hardRatio?: number;
	readonly activeAgents?: number;
	readonly maxConcurrentAgents?: number;
	readonly maxTotalTokens?: number | null;
	readonly maxCostUsd?: number | null;
	readonly counts?: Readonly<Record<string, number>>;
};
type MetricsInfo = {
	readonly tokens?: { readonly sessionTotal?: number; readonly sessionCost?: number };
	readonly pendingCompaction?: unknown;
	readonly counters?: Readonly<Record<string, number>>;
};

const TASK_STATUS_ORDER = [
	"RUNNING",
	"AWAITING_VALIDATION",
	"READY",
	"PENDING",
	"BLOCKED",
	"FAILED",
	"COMPLETED",
	"CANCELLED",
	"SUPERSEDED",
];

function when(at: number | undefined): string {
	if (at === undefined) return "";
	const d = new Date(at);
	return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function percent(tokens: number, budget: number): number {
	if (budget <= 0) return 100;
	return Math.max(0, Math.min(100, Math.round((tokens / budget) * 100)));
}

/** The Conductor panel for one session's project. */
export function ConductorPanel({
	session,
	view,
	control,
	onClose,
	onReload,
	style,
}: {
	readonly session: string;
	readonly style?: CSSProperties;
	readonly view: ControlView;
	readonly control: Partial<HeldControl>;
	readonly onClose: () => void;
	readonly onReload: () => Promise<void>;
}) {
	const { t } = useMessages(messages);
	const [tab, setTab] = useState<PanelTab>("overview");
	const [modal, setModal] = useState<"preview" | "selfcheck" | undefined>(undefined);
	const [promptText, setPromptText] = useState("");
	const [checks, setChecks] = useState<readonly ControlCheck[] | undefined>(undefined);
	const [modalError, setModalError] = useState<string | undefined>(undefined);
	const [loading, setLoading] = useState(false);
	const action = useAction();
	const state = (view.state ?? {}) as StateRow;
	const tasks = (view.tasks ?? []) as readonly TaskRow[];
	const agents = (view.agents ?? []) as readonly AgentRow[];
	const events = (view.journal ?? []) as readonly EventRow[];
	const budget = (view.budget ?? {}) as BudgetInfo;
	const metrics = (view.metrics ?? {}) as MetricsInfo;
	const effective = view.effective as {
		scheduling?: { maxConcurrentAgents?: number };
		validation?: { minEvidenceItems?: number };
	} | null;
	const notices = (view.notices ?? []) as readonly {
		readonly id: string;
		readonly event: string;
		readonly severity: string;
		readonly message: string;
	}[];
	const counts: Readonly<Record<string, number>> = budget.counts ?? {};
	const done = counts.COMPLETED ?? tasks.filter((task) => task.status === "COMPLETED").length;
	const total = tasks.length;
	const contextPct = percent(budget.contextTokens ?? 0, budget.effectiveBudget ?? 0);
	const runningAgents = agents.filter((agent) => agent.status === "running");
	const phase = state.phase ?? "idle";
	const warning =
		phase === "budget_exhausted" ||
		phase === "paused" ||
		(metrics.pendingCompaction !== null && metrics.pendingCompaction !== undefined);
	const preview = (): void => {
		if (control.previewPrompt === undefined) return;
		setModal("preview");
		setModalError(undefined);
		setPromptText("");
		setLoading(true);
		void action.run(async (ctx) => {
			try {
				const answer = await control.previewPrompt!({}, ctx);
				setPromptText(answer.text);
			} catch (caught) {
				setModalError((caught as Error).message);
			} finally {
				setLoading(false);
			}
		});
	};
	const selfCheck = (): void => {
		if (control.selfCheck === undefined) return;
		setModal("selfcheck");
		setModalError(undefined);
		setChecks(undefined);
		setLoading(true);
		void action.run(async (ctx) => {
			try {
				const answer = await control.selfCheck!({}, ctx);
				setChecks(answer.checks);
			} catch (caught) {
				setModalError((caught as Error).message);
			} finally {
				setLoading(false);
			}
		});
	};
	return (
		<div aria-label={t("panelTitle")} className={styles.panel} data-orch-panel="" role="dialog" style={style}>
			<header className={styles.header}>
				<div className={styles.title} data-orch-panel-title="">
					{t("pillLabel")} · {state.objective ?? t("panelNoObjective")}
				</div>
				<div className={styles.tabs} role="tablist" aria-label="Conductor panel tabs">
					{(
						[
							["overview", t("panelTabOverview")],
							["plan", t("panelTabPlan")],
							["settings", t("panelTabSettings")],
							["journal", t("panelTabJournal")],
						] as const
					).map(([id, label]) => (
						<Button
							aria-selected={tab === id}
							data-orch-tab={id}
							hierarchy={tab === id ? "secondary" : "tertiary"}
							key={id}
							role="tab"
							onClick={() => setTab(id)}
						>
							{label}
						</Button>
					))}
					<Button data-orch-close="" hierarchy="tertiary" onClick={onClose}>
						Close
					</Button>
				</div>
			</header>
			<div className={styles.body} data-orch-tab-body={tab}>
				{tab === "overview" ? (
					<Stack gap="xxSmall">
						<div className={styles.tags}>
							<span className={styles.tag} data-orch-phase={phase}>
								{phase}
							</span>
							<span className={styles.tag}>{t("panelTasksCount", done, total)}</span>
							<span className={styles.tag}>{t("panelContextPct", contextPct)}</span>
							{runningAgents.length > 0 ? (
								<span className={styles.tag}>{t("panelActiveAgentsCount", runningAgents.length)}</span>
							) : null}
						</div>
						{notices.length > 0 ? (
							<RowList data={{ "data-orch-notices": "" }}>
								{notices.map((notice) => (
									<ValueRow
										data={{ "data-orch-notice": notice.event, "data-orch-notice-severity": notice.severity }}
										description={notice.event}
										key={notice.id}
										label={notice.message}
										value={notice.severity}
									/>
								))}
							</RowList>
						) : null}
						{warning ? (
							<RowNote>
								Warning:{" "}
								{phase === "budget_exhausted" ? "budget exhausted" : phase === "paused" ? "paused" : "warning"}
								{state.pausedReason ? ` — ${state.pausedReason}` : ""}. Review limits in the Settings tab.
							</RowNote>
						) : null}
						{state.objective ? <p data-orch-objective="">{state.objective}</p> : null}
						{state.acceptanceCriteria !== undefined && state.acceptanceCriteria.length > 0 ? (
							<RowNote>Acceptance criteria: {state.acceptanceCriteria.join("; ")}</RowNote>
						) : null}
						{state.constraints !== undefined && state.constraints.length > 0 ? (
							<RowNote>Constraints: {state.constraints.join("; ")}</RowNote>
						) : null}
						<RowHeading>{t("panelContextHeading")}</RowHeading>
						<div>
							{(budget.contextTokens ?? 0).toLocaleString()} of {(budget.effectiveBudget ?? 0).toLocaleString()}{" "}
							effective tokens ({contextPct}%)
						</div>
						<div className={styles.meter} aria-hidden="true">
							<i style={{ width: `${contextPct}%` }} />
						</div>
						<RowHeading>{t("panelBudgetHeading")}</RowHeading>
						<div>
							Session tokens {metrics.tokens?.sessionTotal ?? 0}
							{budget.maxTotalTokens !== null && budget.maxTotalTokens !== undefined
								? ` of ${budget.maxTotalTokens}`
								: " (unlimited)"}
							{" · "}
							Agents {runningAgents.length} of{" "}
							{budget.maxConcurrentAgents ?? effective?.scheduling?.maxConcurrentAgents ?? 0}
							{budget.maxCostUsd !== null && budget.maxCostUsd !== undefined
								? ` · Cost limit $${budget.maxCostUsd}`
								: ""}
						</div>
						<RowHeading>{t("panelTasksHeading")}</RowHeading>
						<div className={styles.tags}>
							{TASK_STATUS_ORDER.filter((status) => (counts[status] ?? 0) > 0).map((status) => (
								<span className={styles.tag} key={status}>
									{status} {counts[status]}
								</span>
							))}
						</div>
						<RowHeading>{t("panelActiveAgentsHeading")}</RowHeading>
						{runningAgents.length === 0 ? (
							<RowNote>{t("panelNoAgents")}</RowNote>
						) : (
							<RowList data={{ "data-orch-agents": "" }}>
								{runningAgents.map((agent) => (
									<ValueRow
										description={`${agent.taskId ?? ""}`}
										key={agent.name}
										label={`${agent.name} (${agent.role ?? "agent"})`}
										value={agent.status ?? ""}
									/>
								))}
							</RowList>
						)}
						<RowHeading>{t("panelRecoveryHeading")}</RowHeading>
						<RowNote>
							Last checkpoint: {(view.checkpoint as { checkpointId?: string } | null)?.checkpointId ?? "none"} ·
							pending compaction: {metrics.pendingCompaction ? "yes (run recover)" : "no"}
						</RowNote>
						{view.warnings.length > 0 ? (
							<RowNote>
								{t("panelWarnings")}: {view.warnings.join("; ")}
							</RowNote>
						) : null}
						<RowHeading>{t("panelRecentEvents")}</RowHeading>
						{events.length === 0 ? (
							<RowNote>{t("panelNoEvents")}</RowNote>
						) : (
							<RowList data={{ "data-orch-recent": "" }}>
								{events
									.slice(-5)
									.reverse()
									.map((event, index) => (
										<ValueRow
											description={`${when(event.at)} · ${event.taskId ?? event.agent ?? event.checkpoint ?? ""}`}
											key={`${event.seq ?? index}`}
											label={event.type ?? "event"}
											value={`#${event.seq ?? ""}`}
										/>
									))}
							</RowList>
						)}
					</Stack>
				) : null}
				{tab === "plan" ? (
					<Stack data-orch-plan="" gap="xxSmall">
						{tasks.length === 0 ? <RowNote>{t("panelNoTasks")}</RowNote> : null}
						{TASK_STATUS_ORDER.filter((status) => tasks.some((task) => task.status === status)).map((status) => (
							<section key={status}>
								<RowHeading>
									{status} ({tasks.filter((task) => task.status === status).length})
								</RowHeading>
								<RowList>
									{tasks
										.filter((task) => task.status === status)
										.map((task) => (
											<ValueRow
												data={{ "data-orch-task": task.id }}
												description={`${task.objective ?? ""}${task.dependencies && task.dependencies.length > 0 ? ` · deps: ${task.dependencies.join(", ")}` : ""}`}
												key={task.id}
												label={`${task.id} · ${task.title} [${task.priority ?? "normal"}] attempt ${task.attempts ?? 0}/${task.maxAttempts ?? "?"}`}
												value={task.status}
											/>
										))}
								</RowList>
							</section>
						))}
					</Stack>
				) : null}
				{tab === "settings" ? (
					control.patch === undefined || control.applyPreset === undefined || control.reset === undefined ? (
						<RowNote>{t("panelConfigureNeeded")}</RowNote>
					) : (
						<ConductorProjectSettings control={control as SettingsControl} onReload={onReload} view={view} />
					)
				) : null}
				{tab === "journal" ? (
					<Stack data-orch-journal="" gap="xxSmall">
						{events.length === 0 ? <RowNote>{t("panelNoEvents")}</RowNote> : null}
						{[...events].reverse().map((event, index) => (
							<ValueRow
								description={`${when(event.at)}${event.taskId ? ` · task ${event.taskId}` : ""}${event.agent ? ` · agent ${event.agent}` : ""}${event.checkpoint ? ` · ${event.checkpoint}` : ""}`}
								key={`${event.seq ?? index}`}
								label={event.type ?? "event"}
								value={`#${event.seq ?? ""}`}
							/>
						))}
					</Stack>
				) : null}
			</div>
			<footer className={styles.footer}>
				<Button data-orch-preview="" hierarchy="secondary" onClick={preview}>
					{t("panelPreviewPrompt")}
				</Button>
				<Button data-orch-selfcheck="" hierarchy="secondary" onClick={selfCheck}>
					{t("panelRunSelfCheck")}
				</Button>
				<span style={{ flex: 1 }} />
				<span style={{ color: "var(--semantic-color-text-secondary)", fontSize: "0.85em" }}>
					{session} · {t("panelConfigVersion", view.configVersion)}
				</span>
			</footer>
			{modal !== undefined ? (
				<div className={styles.modalBackdrop} data-orch-modal={modal} role="dialog" aria-modal="true">
					<div className={styles.modal}>
						<RowHeading>
							{modal === "preview" ? t("panelPromptPreviewTitle") : t("panelSelfCheckTitle")}
						</RowHeading>
						{modalError !== undefined ? <ErrorLine text={modalError} /> : null}
						{loading ? <RowNote>{t("panelLoading")}</RowNote> : null}
						{modal === "preview" && !loading ? (
							<pre className={styles.promptText} data-orch-prompt-text="">
								{promptText}
							</pre>
						) : null}
						{modal === "selfcheck" && checks !== undefined ? (
							<RowList data={{ "data-orch-checks": "" }}>
								{checks.map((check) => (
									<ValueRow
										data={{ "data-orch-check": check.id, "data-orch-check-ok": String(check.ok) }}
										description={`${check.detail}${check.hint ? ` · ${check.hint}` : ""}`}
										key={check.id}
										label={`${check.ok ? "✓" : "✗"} ${check.label}`}
										value={check.ok ? t("panelCheckPass") : t("panelCheckFail")}
									/>
								))}
							</RowList>
						) : null}
						<div style={{ marginTop: 10 }}>
							<Button
								data-orch-modal-close=""
								hierarchy="secondary"
								onClick={() => {
									setModal(undefined);
									setChecks(undefined);
								}}
							>
								{t("panelClose")}
							</Button>
						</div>
					</div>
				</div>
			) : null}
		</div>
	);
}
