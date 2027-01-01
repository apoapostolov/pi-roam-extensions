import { Button, Chip, IconButton, Menu, SegmentedControl, Switch } from "@earendil-works/elanor-react";
import { type Context, idOf, invalid, type Reference, type SessionId } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	ConfirmSheet,
	ErrorLine,
	MoreHorizIcon,
	useAction,
	useHeld,
	useMessages,
	useSheet,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import { useCallback, useState } from "react";
import { ProjectKind } from "../../contract.ts";
import { messages } from "../../messages.ts";
import { type PulseCardList, PulseCards } from "../pulse/cards-contract.ts";
import { NotProject } from "./not-project.tsx";
import styles from "./pulse.module.css";
import { PulseEditor, type PulseEditorStart } from "./pulse-editor.tsx";
import { PulseHistoryView, pulseTime, usePulseRead } from "./pulse-history-view.tsx";
import { PulseScheduleText, scheduleFromRule } from "./pulse-schedule-fields.tsx";

const EDITOR = "project-pulse-editor";
const NO_READ = [] as const;
type Card = PulseCardList["cards"][number];
type Calls = Pick<
	Reference<typeof PulseCards>,
	"list" | "save" | "arm" | "pause" | "remove" | "history" | "setEnabled" | "checkNow"
>;

/** Hold only while the project Pulse tab is open. */
export function PulsePane({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const listed = useThings(session, { kind: ProjectKind });
	const row = listed.kind === "ready" ? listed.rows.find(({ from }) => from === null) : undefined;
	const project = row === undefined ? undefined : idOf(ProjectKind, row);
	const remote = useHeld(PulseCards, project === undefined ? undefined : { workspace: session, project }, NO_READ);
	if (listed.kind === "ready" && project === undefined) return <NotProject session={session} />;
	if (listed.kind === "failed") return <ErrorLine text={listed.error} />;
	if (remote.kind === "failed") return <ErrorLine text={remote.error} />;
	if (remote.kind === "unavailable" || listed.kind === "unavailable")
		return <ErrorLine text={t("pulseUnavailable")} />;
	return remote.kind === "ready" ? (
		<PulseCardsView calls={remote.held.plain} key={project} />
	) : (
		<output>{t("pulseLoading")}</output>
	);
}

function PulseCardsView({ calls }: { readonly calls: Calls }) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const action = useAction();
	const [version, setVersion] = useState(0);
	const refresh = () => setVersion((old) => old + 1);
	const load = useCallback((ctx: Context) => calls.list({}, ctx), [calls]);
	const data = usePulseRead(load, version);
	const [opening, setOpening] = useState<PulseEditorStart>();
	const [remove, setRemove] = useState<Card>();
	const [queued, setQueued] = useState(false);
	const [view, setView] = useState<"pulses" | "history">("pulses");
	const edit = (value: PulseEditorStart) => {
		setOpening(value);
		sheet.open(EDITOR);
	};
	const change = async (call: (ctx: Context) => Promise<boolean | number | string | null>) => {
		setQueued(false);
		const result = await action.run(async (ctx) => {
			const value = await call(ctx);
			if (value === null || value === false) throw invalid("args", t("pulseChanged"));
			return value;
		});
		if (result.kind === "done") {
			setQueued(typeof result.value === "string");
			refresh();
		}
	};
	const project = data.kind === "ready" ? data.value : undefined;
	return (
		<section
			aria-busy={data.refreshing || undefined}
			aria-label={t("pulse")}
			className={styles.pane}
			data-pulse-pane=""
		>
			<div className={styles.toolbar}>
				<SegmentedControl.Root
					aria-label={t("pulse")}
					density="compact"
					value={[view]}
					onValueChange={(next) => {
						if (next[0] === "pulses" || next[0] === "history") setView(next[0]);
					}}
				>
					<SegmentedControl.Item value="pulses" data-pulse-view="pulses">
						{t("pulseList")}
					</SegmentedControl.Item>
					<SegmentedControl.Item value="history" data-pulse-view="history">
						{t("pulseHistory")}
					</SegmentedControl.Item>
				</SegmentedControl.Root>
				{view === "pulses" && project !== undefined ? (
					<div className={styles.tools}>
						{project.canEdit ? (
							<>
								<Switch.Root
									aria-label={t("pulseEnabled")}
									data-pulse-enabled=""
									checked={project.enabled}
									disabled={action.pending}
									onCheckedChange={(enabled) => void change((ctx) => calls.setEnabled({ enabled }, ctx))}
								>
									<Switch.Thumb />
								</Switch.Root>
								<Button
									data-pulse-new=""
									density="compact"
									iconStart={<AddIcon />}
									onClick={() => edit({ kind: "new" })}
								>
									{t("pulseNew")}
								</Button>
							</>
						) : (
							<span className={styles.secondary}>
								{project.enabled ? t("pulseEnabledState") : t("pulseOff")}
							</span>
						)}
					</div>
				) : null}
			</div>
			<div className={styles.body}>
				{action.error ? <ErrorLine text={action.error} /> : null}
				{data.kind === "error" ? <ErrorLine text={data.error} /> : null}
				{data.kind === "loading" ? <output className={styles.secondary}>{t("pulseLoading")}</output> : null}
				{view === "history" && project !== undefined ? (
					<PulseHistoryView cards={project.cards} history={calls.history} version={version} />
				) : null}
				{view === "pulses" && project !== undefined ? (
					<>
						{queued ? <output className={styles.secondary}>{t("pulseCheckQueued")}</output> : null}
						{project.cards.length === 0 ? (
							<p className={styles.secondary}>{t("pulseEmpty")}</p>
						) : (
							<ul className={styles.rows}>
								{project.cards.map((card) => (
									<PulseRow
										card={card}
										key={card.card}
										enabled={project.enabled}
										canEdit={project.canEdit}
										busy={action.pending}
										onAction={(next) => {
											const key = { card: card.card, revision: card.revision };
											if (next === "edit" || next === "duplicate") edit({ kind: next, card });
											else if (next === "remove") setRemove(card);
											else void change((ctx) => calls[next](key, ctx));
										}}
									/>
								))}
							</ul>
						)}
					</>
				) : null}
			</div>
			{opening !== undefined && sheet.isOpen(EDITOR) ? (
				<PulseEditor
					initial={opening}
					onClose={sheet.close}
					save={async (value, ctx) => {
						const saved = await calls.save(value, ctx);
						if (saved !== null) refresh();
						return saved !== null;
					}}
				/>
			) : null}
			{remove === undefined ? null : (
				<ConfirmSheet
					data={{ "data-pulse-confirm-delete": "" }}
					title={t("pulseDelete")}
					text={t("pulseDeleteConfirm", remove.name)}
					act={t("pulseDelete")}
					onClose={() => setRemove(undefined)}
					onConfirm={async (ctx) => {
						if (!(await calls.remove({ card: remove.card, revision: remove.revision }, ctx)))
							throw invalid("args", t("pulseChanged"));
						refresh();
					}}
				/>
			)}
		</section>
	);
}

const ROW_STATES = {
	draft: "pulseDraft",
	scheduled: "pulseScheduled",
	manual: "pulsePaused",
	completed: "pulseCompleted",
	finished: "pulseFinished",
} as const;
type RowAction = "edit" | "duplicate" | "remove" | "arm" | "pause" | "checkNow";

function PulseRow({
	card,
	enabled,
	canEdit,
	busy,
	onAction,
}: {
	readonly card: Card;
	readonly enabled: boolean;
	readonly canEdit: boolean;
	readonly busy: boolean;
	readonly onAction: (action: RowAction) => void;
}) {
	const { t } = useMessages(messages);
	const end = card.rule.kind === "once" ? card.rule.at : card.rule.endsAt;
	const status =
		card.paused ?? (card.slotAt !== 0 ? "scheduled" : end !== undefined && end <= Date.now() ? "finished" : "draft");
	return (
		<li className={styles.row} data-pulse-card={status}>
			<div className={styles.rowText}>
				<strong title={card.name}>{card.name}</strong>
				<span className={styles.secondary}>
					{enabled && card.slotAt !== 0 ? `${t("pulseNext", pulseTime(card.slotAt, card.rule.zone))} · ` : null}
					<PulseScheduleText schedule={scheduleFromRule(card.rule)} />
				</span>
			</div>
			<Chip.Root density="compact" variant="soft">
				<Chip.Label>{t(ROW_STATES[status])}</Chip.Label>
			</Chip.Root>
			{canEdit ? (
				<Menu.Root>
					<Menu.Trigger
						render={
							<IconButton
								type="button"
								data-pulse-card-menu=""
								density="compact"
								hierarchy="tertiary"
								disabled={busy}
								aria-label={t("pulseActions", card.name)}
							>
								<MoreHorizIcon />
							</IconButton>
						}
					/>
					<Menu.Portal>
						<Menu.Positioner>
							<Menu.Popup>
								<Menu.Item data-pulse-check="" disabled={!enabled} onClick={() => onAction("checkNow")}>
									{t(card.slotAt === 0 ? "pulseCheckPreview" : "pulseCheck")}
								</Menu.Item>
								{card.slotAt === 0 ? (
									<Menu.Item
										data-pulse-arm=""
										disabled={!enabled || status === "finished"}
										onClick={() => onAction("arm")}
									>
										{t(card.paused === undefined ? "pulseArm" : "pulseResume")}
									</Menu.Item>
								) : (
									<Menu.Item data-pulse-pause="" onClick={() => onAction("pause")}>
										{t("pulsePause")}
									</Menu.Item>
								)}
								<Menu.Item data-pulse-edit="" onClick={() => onAction("edit")}>
									{t("edit")}
								</Menu.Item>
								<Menu.Item onClick={() => onAction("duplicate")}>{t("pulseDuplicate")}</Menu.Item>
								<Menu.Item data-pulse-remove="" onClick={() => onAction("remove")}>
									{t("pulseDelete")}
								</Menu.Item>
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
			) : null}
		</li>
	);
}
