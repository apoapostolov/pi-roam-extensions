// The project's Pulse tab: off by default; a person turns it on with the switch in the head, adds, edits and removes
// pulse cards (each with a name, a frequency — daily, every N minutes in active hours, or a five-field cron expression —
// a named time zone and an optional instruction), pauses and resumes, checks one card now, and reads the combined
// history of what the checks found (each row: the pulse's name, the run and its result). Pulse only records a
// deterministic, read-only project-state summary in this tab: it never writes to the project, never sends a message and
// never wakes a thread or the orchestrator. Viewers read it.

import { Button, Card, Input, Switch, Text, TextArea } from "@earendil-works/elanor-react";
import type { Context, SessionId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useId, useState } from "react";
import { messages } from "../../messages.ts";
import { useProject } from "../shared/project-hold.ts";
import styles from "../shared/projects.module.css";
import {
	emptyPulseState,
	newPulseCardFields,
	PULSE_CARDS_MAX,
	PULSE_CHANGES_MAX,
	PULSE_CRON_MAX,
	PULSE_EVERY_MAX_MINUTES,
	PULSE_EVERY_MIN_MINUTES,
	PULSE_NAME_MAX,
	PULSE_PAYLOAD_MAX,
	type PulseCard,
	type PulseCardFields,
	type PulseRun,
	type PulseSchedule,
	type PulseState,
	pulseHistory,
} from "../shared/pulse.ts";
import { NotProject } from "./not-project.tsx";

const READ = ["pulse"] as const;
// A card's editor only needs the edit tick the hold carries: it reads none of the project's values itself.
const NO_READ = [] as const;
const NO_PULSE: PulseState = emptyPulseState();

const RESULT_WORD = {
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

/** The browser's own IANA zone for a new card, falling back to UTC. */
function browserZone(): string {
	try {
		return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
	} catch {
		return "UTC";
	}
}

/** What a card's form edits: the name, the friendly frequency, the cron switch and the fields of every mode. */
type PulseDraft = {
	readonly name: string;
	readonly mode: "daily" | "interval";
	readonly cron: boolean;
	readonly time: string;
	readonly everyMinutes: number;
	readonly activeFrom: string;
	readonly activeTo: string;
	readonly cronText: string;
	readonly zone: string;
	readonly instruction: string;
};

/** The draft a stored card (or a new card's defaults) starts from. */
function draftOf(fields: PulseCardFields): PulseDraft {
	return {
		name: fields.name,
		mode: fields.schedule.mode === "interval" ? "interval" : "daily",
		cron: fields.schedule.mode === "cron",
		time: fields.schedule.time,
		everyMinutes: fields.schedule.everyMinutes,
		activeFrom: fields.schedule.activeFrom,
		activeTo: fields.schedule.activeTo,
		cronText: fields.schedule.cron,
		zone: fields.schedule.zone,
		instruction: fields.instruction,
	};
}

/** The fields a draft saves: the cron text or the friendly schedule, whichever the switch chose. */
function fieldsOf(draft: PulseDraft): PulseCardFields {
	const schedule: PulseSchedule = {
		mode: draft.cron ? "cron" : draft.mode,
		time: draft.time.trim(),
		everyMinutes: draft.everyMinutes,
		activeFrom: draft.activeFrom.trim(),
		activeTo: draft.activeTo.trim(),
		cron: draft.cronText.trim(),
		zone: draft.zone.trim(),
	};
	return { name: draft.name.trim(), schedule, instruction: draft.instruction.trim() };
}

/** A stored card's own fields (the draft's starting point). */
function cardFields(card: PulseCard): PulseCardFields {
	return { name: card.name, schedule: card.schedule, instruction: card.instruction };
}

/** The project's Pulse tab. */
export function PulseView({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const project = useProject(session, READ);
	const held = project.kind === "ready" ? project.held : undefined;
	const edit = held?.can.edit;
	const pulse = held?.data.pulse ?? NO_PULSE;
	const switchAction = useAction(held);
	const pauseAction = useAction(held);
	const [newDraft, setNewDraft] = useState<PulseDraft | undefined>(undefined);
	const titleId = useId();
	const hintId = useId();

	if (project.kind === "none")
		return (
			<div className={styles.context}>
				<NotProject session={session} />
			</div>
		);
	if (project.kind === "failed") return <ErrorLine text={project.error} />;
	if (held === undefined) return null;

	const toggleEnabled = (on: boolean) => {
		if (edit === undefined || switchAction.pending) return;
		void switchAction.run((ctx: Context) => edit.setPulse({ enabled: on }, ctx));
	};
	const togglePause = () => {
		if (edit === undefined || pauseAction.pending) return;
		void pauseAction.run((ctx: Context) => edit.pausePulse({ paused: !pulse.paused }, ctx));
	};
	const stateWord = !pulse.enabled
		? t("pulseStateOff")
		: pulse.paused
			? t("pulseStatePaused")
			: t("pulseStateCount", pulse.cards.length);
	const runs = pulseHistory(pulse.cards);

	return (
		<div
			className={styles.context}
			data-projects-pulse=""
			data-projects-pulse-state={!pulse.enabled ? "off" : pulse.paused ? "paused" : "on"}
		>
			<div className={styles.pulseHead} data-projects-pulse-head="">
				<div className={styles.pulseHeadText}>
					<h3 className={styles.fieldTitle} id={titleId}>
						{t("pulseTitle")}
					</h3>
					<Text className={styles.hint} id={hintId}>
						{t("pulseIntro")}
					</Text>
					<Text className={styles.hint} data-projects-pulse-status="">
						{stateWord}
					</Text>
				</div>
				<Switch.Root
					aria-describedby={hintId}
					aria-labelledby={titleId}
					checked={pulse.enabled}
					data-projects-pulse-enabled=""
					disabled={edit === undefined || switchAction.pending}
					onCheckedChange={(on) => toggleEnabled(on === true)}
				>
					<Switch.Thumb />
				</Switch.Root>
			</div>
			<ErrorLine text={switchAction.error} />
			{edit !== undefined && pulse.enabled ? (
				<div className={styles.formActions}>
					<Button
						data-projects-pulse-pause=""
						density="compact"
						disabled={pauseAction.pending}
						hierarchy="tertiary"
						onClick={togglePause}
						pending={pauseAction.pending}
					>
						{t(pulse.paused ? "pulseResume" : "pulsePause")}
					</Button>
				</div>
			) : null}
			<ErrorLine text={pauseAction.error} />
			<div className={styles.pulseCards} data-projects-pulse-cards="">
				{pulse.cards.length === 0 && newDraft === undefined ? (
					<Text className={styles.empty} data-projects-pulse-empty="">
						{t("pulseCardsEmpty")}
					</Text>
				) : null}
				{pulse.cards.map((card) => (
					<PulseCardView card={card} key={card.id} pulse={pulse} session={session} />
				))}
				{newDraft === undefined ? null : (
					<NewPulseCard initial={newDraft} onDone={() => setNewDraft(undefined)} session={session} />
				)}
			</div>
			{edit === undefined ? (
				<Text className={styles.hint} data-projects-pulse-readonly="">
					{t("pulseReadOnly")}
				</Text>
			) : (
				<div className={styles.formActions}>
					<Button
						data-projects-pulse-add=""
						density="compact"
						disabled={newDraft !== undefined || pulse.cards.length >= PULSE_CARDS_MAX}
						hierarchy="secondary"
						onClick={() => setNewDraft(draftOf(newPulseCardFields(browserZone())))}
					>
						{t("pulseAdd")}
					</Button>
					{pulse.cards.length >= PULSE_CARDS_MAX ? (
						<Text className={styles.hint}>{t("pulseCardsFull", PULSE_CARDS_MAX)}</Text>
					) : null}
				</div>
			)}
			<div className={styles.field} data-projects-pulse-history="">
				<h3 className={styles.fieldTitle}>{t("pulseHistory")}</h3>
				{runs.length === 0 ? (
					<Text className={styles.empty} data-projects-pulse-history-empty="">
						{t("pulseHistoryEmpty")}
					</Text>
				) : (
					<ul className={styles.pulseRuns}>
						{runs.map(({ card, run }) => (
							<PulseRunRow card={card} key={`${card.id}:${run.id}`} run={run} />
						))}
					</ul>
				)}
			</div>
		</div>
	);
}

/** The editor of the new card ("Add pulse"): no stored card yet; saving adds it and closes the form. */
function NewPulseCard({
	initial,
	session,
	onDone,
}: {
	readonly initial: PulseDraft;
	readonly session: SessionId;
	readonly onDone: () => void;
}) {
	const project = useProject(session, NO_READ);
	const held = project.kind === "ready" ? project.held : undefined;
	const edit = held?.can.edit;
	const action = useAction(held);
	const save = (fields: PulseCardFields) => {
		if (edit === undefined || action.pending) return;
		void action
			.run((ctx: Context) => edit.addPulseCard(fields, ctx))
			.then((settled) => {
				if (settled.kind === "done") onDone();
			});
	};
	return (
		<Card className={styles.pulseCard} data-projects-pulse-card-new="" data-projects-pulse-form="">
			<PulseCardForm
				error={action.error}
				initial={initial}
				onCancel={onDone}
				onSave={save}
				pending={action.pending}
				saveLabel="pulseAdd"
			/>
		</Card>
	);
}

/** One stored pulse card: its name, schedule, status and instruction, with Check now, Edit and Remove for editors. */
function PulseCardView({
	card,
	pulse,
	session,
}: {
	readonly card: PulseCard;
	readonly pulse: PulseState;
	readonly session: SessionId;
}) {
	const { t } = useMessages(messages);
	const project = useProject(session, NO_READ);
	const held = project.kind === "ready" ? project.held : undefined;
	const edit = held?.can.edit;
	const saveAction = useAction(held);
	const removeAction = useAction(held);
	const nowAction = useAction(held);
	const [editing, setEditing] = useState(false);

	if (held === undefined) return null;
	const save = (fields: PulseCardFields) => {
		if (edit === undefined || saveAction.pending) return;
		void saveAction
			.run((ctx: Context) => edit.setPulseCard({ id: card.id, ...fields }, ctx))
			.then((settled) => {
				if (settled.kind === "done") setEditing(false);
			});
	};
	const remove = () => {
		if (edit === undefined || removeAction.pending) return;
		void removeAction.run((ctx: Context) => edit.removePulseCard({ id: card.id }, ctx));
	};
	const checkNow = () => {
		if (edit === undefined || nowAction.pending) return;
		const op = newOp();
		void nowAction.run((ctx: Context) => edit.runPulseNow({ card: card.id, op }, ctx));
	};
	const zone = card.schedule.zone;
	const scheduleText =
		card.schedule.mode === "cron"
			? t("pulseScheduleCron", card.schedule.cron, zone)
			: card.schedule.mode === "daily"
				? t("pulseScheduleDaily", card.schedule.time, zone)
				: card.schedule.activeFrom !== "" && card.schedule.activeTo !== ""
					? t(
							"pulseScheduleIntervalHours",
							card.schedule.everyMinutes,
							card.schedule.activeFrom,
							card.schedule.activeTo,
							zone,
						)
					: t("pulseScheduleInterval", card.schedule.everyMinutes, zone);
	const nextLine = !pulse.enabled
		? t("pulseNextOff")
		: pulse.paused
			? t("pulseNextPaused")
			: card.runtime.nextAt === undefined
				? t("pulseNextNone")
				: t("pulseNextAt", formatAt(card.runtime.nextAt, zone));

	return (
		<Card
			className={styles.pulseCard}
			data-projects-pulse-card={card.id}
			data-projects-pulse-form={editing ? "" : undefined}
		>
			{editing ? (
				<PulseCardForm
					error={saveAction.error}
					initial={draftOf(cardFields(card))}
					key={JSON.stringify(cardFields(card))}
					onCancel={() => setEditing(false)}
					onSave={save}
					pending={saveAction.pending}
					saveLabel="pulseSave"
				/>
			) : (
				<>
					<div className={styles.pulseCardHead}>
						<h4 className={styles.pulseCardName} data-projects-pulse-card-name="">
							{card.name}
						</h4>
						{edit === undefined ? null : (
							<div className={styles.pulseCardActions}>
								{pulse.enabled && !pulse.paused ? (
									<Button
										data-projects-pulse-now=""
										density="compact"
										disabled={nowAction.pending}
										hierarchy="tertiary"
										onClick={checkNow}
										pending={nowAction.pending}
										title={t("pulseNowHint")}
									>
										{t("pulseNow")}
									</Button>
								) : null}
								<Button
									data-projects-pulse-edit=""
									density="compact"
									disabled={removeAction.pending}
									hierarchy="tertiary"
									onClick={() => setEditing(true)}
								>
									{t("pulseEdit")}
								</Button>
								<Button
									data-projects-pulse-remove=""
									density="compact"
									disabled={removeAction.pending}
									hierarchy="tertiary"
									onClick={remove}
									pending={removeAction.pending}
								>
									{t("pulseRemove")}
								</Button>
							</div>
						)}
					</div>
					<Text className={styles.hint} data-projects-pulse-card-schedule="">
						{scheduleText}
					</Text>
					<Text className={styles.hint} data-projects-pulse-card-next="">
						{nextLine}
					</Text>
					{card.runtime.inFlight === undefined ? null : (
						<Text className={styles.hint} data-projects-pulse-card-checking="">
							{t("pulseChecking")}
						</Text>
					)}
					{card.runtime.pending === undefined ? null : (
						<Text className={styles.hint} data-projects-pulse-card-queued="">
							{t("pulseQueued")}
						</Text>
					)}
					{card.runtime.lastCheckedAt === undefined ? null : (
						<Text className={styles.hint} data-projects-pulse-card-last="">
							{t("pulseLastAt", formatAt(card.runtime.lastCheckedAt, zone))}
						</Text>
					)}
					{card.instruction === "" ? null : (
						<Text className={styles.pulseSummary} data-projects-pulse-card-instruction="">
							{card.instruction}
						</Text>
					)}
					<ErrorLine text={removeAction.error ?? nowAction.error} />
				</>
			)}
		</Card>
	);
}

/** The form that edits one pulse card's fields: name, frequency, its period fields or the cron switch, zone, instruction. */
function PulseCardForm({
	initial,
	pending,
	error,
	onSave,
	onCancel,
	saveLabel,
}: {
	readonly initial: PulseDraft;
	readonly pending: boolean;
	readonly error: string | undefined;
	readonly onSave: (fields: PulseCardFields) => void;
	readonly onCancel: () => void;
	readonly saveLabel: "pulseSave" | "pulseAdd";
}) {
	const { t } = useMessages(messages);
	const [draft, setDraft] = useState<PulseDraft>(initial);
	const cronLabelId = useId();
	const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
	const set = <K extends keyof PulseDraft>(key: K, value: PulseDraft[K]) =>
		setDraft((now) => ({ ...now, [key]: value }));
	return (
		<>
			<div className={styles.formField}>
				<span className={styles.formLabel}>{t("pulseCardName")}</span>
				<Input
					aria-label={t("pulseCardName")}
					data-projects-pulse-name=""
					maxLength={PULSE_NAME_MAX}
					onChange={(event) => set("name", event.currentTarget.value)}
					placeholder={t("pulseCardNamePlaceholder")}
					value={draft.name}
				/>
			</div>
			{draft.cron ? null : (
				<div className={styles.formField}>
					<span className={styles.formLabel}>{t("pulseFrequency")}</span>
					<select
						aria-label={t("pulseFrequency")}
						className={styles.select}
						data-projects-pulse-mode=""
						onChange={(event) => set("mode", event.currentTarget.value === "interval" ? "interval" : "daily")}
						value={draft.mode}
					>
						<option value="daily">{t("pulseModeDaily")}</option>
						<option value="interval">{t("pulseModeInterval")}</option>
					</select>
				</div>
			)}
			{draft.cron ? (
				<div className={styles.formField}>
					<span className={styles.formLabel}>{t("pulseCron")}</span>
					<Input
						aria-label={t("pulseCron")}
						data-projects-pulse-cron=""
						maxLength={PULSE_CRON_MAX}
						onChange={(event) => set("cronText", event.currentTarget.value)}
						placeholder={t("pulseCronPlaceholder")}
						value={draft.cronText}
					/>
				</div>
			) : draft.mode === "daily" ? (
				<div className={styles.formField}>
					<span className={styles.formLabel}>{t("pulseTime")}</span>
					<Input
						aria-label={t("pulseTime")}
						data-projects-pulse-time=""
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
							inputMode="numeric"
							onChange={(event) => {
								const digits = event.currentTarget.value.replace(/[^0-9]/g, "");
								set("everyMinutes", digits === "" ? 0 : Math.min(PULSE_EVERY_MAX_MINUTES, Number(digits)));
							}}
							placeholder={`${PULSE_EVERY_MIN_MINUTES}–${PULSE_EVERY_MAX_MINUTES}`}
							value={String(draft.everyMinutes)}
						/>
					</div>
					<div className={styles.pulseFieldsRow}>
						<div className={styles.formField}>
							<span className={styles.formLabel}>{t("pulseFrom")}</span>
							<Input
								aria-label={t("pulseFrom")}
								data-projects-pulse-from=""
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
								maxLength={5}
								onChange={(event) => set("activeTo", event.currentTarget.value)}
								placeholder="17:00"
								value={draft.activeTo}
							/>
						</div>
					</div>
				</>
			)}
			<div className={styles.pulseCronRow}>
				<Switch.Root
					aria-labelledby={cronLabelId}
					checked={draft.cron}
					data-projects-pulse-cron-toggle=""
					onCheckedChange={(on) => set("cron", on === true)}
				>
					<Switch.Thumb />
				</Switch.Root>
				<span className={styles.formLabel} id={cronLabelId}>
					{t("pulseCronSwitch")}
				</span>
				<Text className={styles.hint}>{t("pulseCronHint")}</Text>
			</div>
			<div className={styles.formField}>
				<span className={styles.formLabel}>{t("pulseZone")}</span>
				<Input
					aria-label={t("pulseZone")}
					data-projects-pulse-zone=""
					maxLength={80}
					onChange={(event) => set("zone", event.currentTarget.value)}
					placeholder="Europe/Sofia"
					value={draft.zone}
				/>
				<Text className={styles.hint}>{t("pulseZoneHint")}</Text>
			</div>
			<div className={styles.formField}>
				<span className={styles.formLabel}>{t("pulseCardInstruction")}</span>
				<TextArea
					aria-label={t("pulseCardInstruction")}
					data-projects-pulse-payload=""
					maxLength={PULSE_PAYLOAD_MAX}
					onChange={(event) => set("instruction", event.currentTarget.value)}
					placeholder={t("pulseCardInstructionPlaceholder")}
					rows={2}
					value={draft.instruction}
				/>
			</div>
			<ErrorLine text={error} />
			<div className={styles.formActions}>
				<Button
					data-projects-pulse-save=""
					density="compact"
					disabled={pending || !dirty}
					onClick={() => onSave(fieldsOf(draft))}
					pending={pending}
				>
					{t(saveLabel)}
				</Button>
				<Button
					data-projects-pulse-cancel=""
					density="compact"
					disabled={pending}
					hierarchy="tertiary"
					onClick={onCancel}
				>
					{t("pulseCancel")}
				</Button>
			</div>
		</>
	);
}

/** One history row: the pulse's name, the run (why and when) and the result, with its summary and changes. */
function PulseRunRow({ card, run }: { readonly card: PulseCard; readonly run: PulseRun }) {
	const { t } = useMessages(messages);
	return (
		<li className={styles.pulseRun} data-projects-pulse-run={run.outcome} data-projects-pulse-run-card={card.id}>
			<div className={styles.pulseRunHead}>
				<span className={styles.pulseRunName} data-projects-pulse-run-name="">
					{card.name}
				</span>
				<span className={styles.pulseTrigger} data-projects-pulse-run-trigger="">
					{t(TRIGGER_WORD[run.trigger])}
				</span>
				<span className={styles.itemTime}>{formatAt(run.finishedAt, card.schedule.zone)}</span>
				<span className={styles.pulseOutcome} data-projects-pulse-outcome="">
					{t(RESULT_WORD[run.outcome])}
				</span>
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
