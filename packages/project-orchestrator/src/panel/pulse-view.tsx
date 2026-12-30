// The project's Pulse tab: off by default; a person turns it on, chooses a daily local time or a fixed interval
// inside active hours, writes optional notes, pauses and resumes, runs one check now, and reads the quiet history of
// what past checks found. Pulse v1 only records a deterministic, read-only project-state summary in this tab: it never
// writes to the project, never sends a message and never wakes a thread or the orchestrator. Viewers read it.

import { Button, Input, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import type { Context, SessionId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "../../messages.ts";
import { useProject } from "../shared/project-hold.ts";
import styles from "../shared/projects.module.css";
import {
	emptyPulseState,
	PULSE_CHANGES_MAX,
	PULSE_EVERY_MAX_MINUTES,
	PULSE_EVERY_MIN_MINUTES,
	PULSE_PAYLOAD_MAX,
	type PulseConfig,
	type PulseRun,
	type PulseState,
} from "../shared/pulse.ts";
import { NotProject } from "./not-project.tsx";
import { Tick } from "./tick.tsx";

const READ = ["pulse"] as const;
const NO_PULSE: PulseState = emptyPulseState();

const OUTCOME_WORD = {
	quiet: "pulseQuiet",
	changed: "pulseChanged",
	missed: "pulseMissed",
	failed: "pulseFailed",
} as const;

const TRIGGER_WORD = {
	scheduled: "pulseTriggerScheduled",
	catchup: "pulseTriggerCatchup",
	manual: "pulseTriggerManual",
	missed: "pulseTriggerMissed",
} as const;

/** A stable, unique manual-check key for one click. */
function newOp(): string {
	const uuid = globalThis.crypto?.randomUUID?.();
	if (typeof uuid === "string") return uuid.replace(/-/g, "").slice(0, 16);
	return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/** `at` formatted plainly in `zone` (or the browser's zone when none or invalid). */
function formatAt(at: number, zone?: string): string {
	try {
		return new Intl.DateTimeFormat(undefined, {
			weekday: "short",
			month: "short",
			day: "numeric",
			hour: "2-digit",
			minute: "2-digit",
			...(zone === undefined ? {} : { timeZone: zone }),
		}).format(new Date(at));
	} catch {
		return new Date(at).toLocaleString();
	}
}

/** The project's Pulse tab. */
export function PulseView({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const project = useProject(session, READ);
	const held = project.kind === "ready" ? project.held : undefined;
	const edit = held?.can.edit;
	const pulse = held?.data.pulse ?? NO_PULSE;
	const action = useAction(held);
	const pauseAction = useAction(held);
	const nowAction = useAction(held);

	const stored = pulse.config;
	// The form is a draft of the stored configuration; when the stored value changes (a save, another tab, a reload)
	// the draft follows it.
	const syncKey = `${pulse.enabled}|${pulse.paused}|${JSON.stringify(stored)}`;
	const [seenKey, setSeenKey] = useState(syncKey);
	const [draft, setDraft] = useState<PulseConfig>(() => ({ ...stored }));
	const [enabled, setEnabled] = useState<boolean>(() => pulse.enabled);
	if (seenKey !== syncKey) {
		setSeenKey(syncKey);
		setDraft({ ...stored });
		setEnabled(pulse.enabled);
	}
	const dirty = enabled !== pulse.enabled || JSON.stringify(draft) !== JSON.stringify(stored);

	if (project.kind === "none")
		return (
			<div className={styles.context}>
				<NotProject session={session} />
			</div>
		);
	if (project.kind === "failed") return <ErrorLine text={project.error} />;
	if (held === undefined) return null;

	const set = <K extends keyof PulseConfig>(key: K, value: PulseConfig[K]) =>
		setDraft((now) => ({ ...now, [key]: value }));

	const save = () => {
		if (edit === undefined || action.pending) return;
		void action.run((ctx: Context) => edit.setPulse({ enabled, config: draft }, ctx));
	};
	const togglePause = () => {
		if (edit === undefined || pauseAction.pending) return;
		void pauseAction.run((ctx: Context) => edit.pausePulse({ paused: !pulse.paused }, ctx));
	};
	const checkNow = () => {
		if (edit === undefined || nowAction.pending) return;
		const op = newOp();
		void nowAction.run((ctx: Context) => edit.runPulseNow({ op }, ctx));
	};

	const { runtime, history } = pulse;
	const zone = stored.zone;
	const stateWord = !pulse.enabled ? "pulseStateOff" : pulse.paused ? "pulseStatePaused" : "pulseStateOn";
	const runs = [...history].reverse();

	return (
		<div
			className={styles.context}
			data-projects-pulse=""
			data-projects-pulse-state={!pulse.enabled ? "off" : pulse.paused ? "paused" : "on"}
		>
			<div className={styles.field}>
				<h3 className={styles.fieldTitle}>{t("pulseTitle")}</h3>
				<Text className={styles.hint}>{t("pulseIntro")}</Text>
			</div>
			<div className={styles.field}>
				<div className={styles.machineLine} data-projects-pulse-enabled="">
					<Tick
						checked={enabled}
						disabled={edit === undefined}
						label={t("pulseEnabled")}
						onChange={(on) => setEnabled(on)}
					/>
					<Text className={styles.hint} data-projects-pulse-status="">
						{t(stateWord)}
					</Text>
				</div>
				<Text className={styles.hint}>{t("pulseEnabledHint")}</Text>
			</div>
			<div className={styles.field}>
				<div className={styles.formField}>
					<span className={styles.formLabel}>{t("pulseMode")}</span>
					<select
						aria-label={t("pulseMode")}
						className={styles.select}
						data-projects-pulse-mode=""
						disabled={edit === undefined}
						onChange={(event) => set("mode", event.currentTarget.value === "interval" ? "interval" : "daily")}
						value={draft.mode}
					>
						<option value="daily">{t("pulseModeDaily")}</option>
						<option value="interval">{t("pulseModeInterval")}</option>
					</select>
				</div>
				{draft.mode === "daily" ? (
					<div className={styles.formField}>
						<span className={styles.formLabel}>{t("pulseTime")}</span>
						<Input
							aria-label={t("pulseTime")}
							data-projects-pulse-time=""
							disabled={edit === undefined}
							maxLength={5}
							onChange={(event) => set("time", event.currentTarget.value)}
							placeholder={t("pulseTimePlaceholder")}
							value={draft.time}
						/>
					</div>
				) : (
					<>
						<div className={styles.formField}>
							<span className={styles.formLabel}>{t("pulseEvery")}</span>
							<Input
								aria-label={t("pulseEvery")}
								data-projects-pulse-every=""
								disabled={edit === undefined}
								inputMode="numeric"
								onChange={(event) => {
									const digits = event.currentTarget.value.replace(/[^0-9]/g, "");
									set("everyMinutes", digits === "" ? 0 : Math.min(PULSE_EVERY_MAX_MINUTES, Number(digits)));
								}}
								placeholder={`${PULSE_EVERY_MIN_MINUTES}–${PULSE_EVERY_MAX_MINUTES}`}
								value={String(draft.everyMinutes)}
							/>
						</div>
						<Stack direction="row" gap="small">
							<div className={styles.formField}>
								<span className={styles.formLabel}>{t("pulseFrom")}</span>
								<Input
									aria-label={t("pulseFrom")}
									data-projects-pulse-from=""
									disabled={edit === undefined}
									maxLength={5}
									onChange={(event) => set("activeFrom", event.currentTarget.value)}
									placeholder="09:00"
									value={draft.activeFrom}
								/>
							</div>
							<div className={styles.formField}>
								<span className={styles.formLabel}>{t("pulseTo")}</span>
								<Input
									aria-label={t("pulseTo")}
									data-projects-pulse-to=""
									disabled={edit === undefined}
									maxLength={5}
									onChange={(event) => set("activeTo", event.currentTarget.value)}
									placeholder="17:00"
									value={draft.activeTo}
								/>
							</div>
						</Stack>
					</>
				)}
				<div className={styles.formField}>
					<span className={styles.formLabel}>{t("pulseZone")}</span>
					<Input
						aria-label={t("pulseZone")}
						data-projects-pulse-zone=""
						disabled={edit === undefined}
						maxLength={80}
						onChange={(event) => set("zone", event.currentTarget.value)}
						placeholder="Europe/Sofia"
						value={draft.zone}
					/>
					<Text className={styles.hint}>{t("pulseZoneHint")}</Text>
				</div>
				<div className={styles.formField}>
					<span className={styles.formLabel}>{t("pulsePayload")}</span>
					<TextArea
						aria-label={t("pulsePayload")}
						data-projects-pulse-payload=""
						disabled={edit === undefined}
						maxLength={PULSE_PAYLOAD_MAX}
						onChange={(event) => set("payload", event.currentTarget.value)}
						placeholder={t("pulsePayloadPlaceholder")}
						rows={3}
						value={draft.payload}
					/>
				</div>
				<ErrorLine text={action.error} />
				<div className={styles.formActions}>
					<Button
						data-projects-pulse-save=""
						density="compact"
						disabled={edit === undefined || action.pending || !dirty}
						onClick={save}
						pending={action.pending}
					>
						{t("pulseSave")}
					</Button>
					{pulse.enabled ? (
						<Button
							data-projects-pulse-pause=""
							density="compact"
							disabled={edit === undefined || pauseAction.pending}
							hierarchy="tertiary"
							onClick={togglePause}
							pending={pauseAction.pending}
						>
							{t(pulse.paused ? "pulseResume" : "pulsePause")}
						</Button>
					) : null}
					{pulse.enabled && !pulse.paused ? (
						<Button
							data-projects-pulse-now=""
							density="compact"
							disabled={edit === undefined || nowAction.pending}
							hierarchy="tertiary"
							onClick={checkNow}
							pending={nowAction.pending}
							title={t("pulseNowHint")}
						>
							{t("pulseNow")}
						</Button>
					) : null}
				</div>
				<ErrorLine text={nowAction.error} />
				<ErrorLine text={pauseAction.error} />
				{edit === undefined ? <Text className={styles.hint}>{t("pulseReadOnly")}</Text> : null}
			</div>
			<div className={styles.field} data-projects-pulse-next="">
				<Text className={styles.hint}>
					{!pulse.enabled
						? t("pulseNextOff")
						: pulse.paused
							? t("pulseNextPaused")
							: runtime.nextAt === undefined
								? t("pulseNextNone")
								: t("pulseNextAt", formatAt(runtime.nextAt, zone))}
				</Text>
				{runtime.inFlight === undefined ? null : <Text className={styles.hint}>{t("pulseChecking")}</Text>}
				{runtime.pending === undefined ? null : <Text className={styles.hint}>{t("pulseQueued")}</Text>}
				{runtime.lastCheckedAt === undefined ? null : (
					<Text className={styles.hint}>{t("pulseLastAt", formatAt(runtime.lastCheckedAt, zone))}</Text>
				)}
			</div>
			<div className={styles.field} data-projects-pulse-history="">
				<h3 className={styles.fieldTitle}>{t("pulseHistory")}</h3>
				{runs.length === 0 ? (
					<Text className={styles.empty} data-projects-pulse-empty="">
						{t("pulseHistoryEmpty")}
					</Text>
				) : (
					<ul className={styles.pulseRuns}>
						{runs.map((run) => (
							<PulseRunRow key={run.id} run={run} />
						))}
					</ul>
				)}
			</div>
		</div>
	);
}

/** One history row: when, why, what it found and the changes since the previous check. */
function PulseRunRow({ run }: { readonly run: PulseRun }) {
	const { t } = useMessages(messages);
	return (
		<li className={styles.pulseRun} data-projects-pulse-run={run.outcome}>
			<div className={styles.pulseRunHead}>
				<span className={styles.pulseOutcome} data-projects-pulse-outcome="">
					{t(OUTCOME_WORD[run.outcome])}
				</span>
				<span className={styles.pulseTrigger}>{t(TRIGGER_WORD[run.trigger])}</span>
				<span className={styles.itemTime}>{formatAt(run.finishedAt)}</span>
			</div>
			<Text className={styles.pulseSummary}>{run.summary}</Text>
			{run.changes.length === 0 ? null : (
				<ul className={styles.pulseChanges}>
					{run.changes.slice(0, PULSE_CHANGES_MAX).map((line) => (
						<li key={line}>{line}</li>
					))}
				</ul>
			)}
		</li>
	);
}
