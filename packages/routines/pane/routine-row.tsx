import { Button, IconButton, Stack } from "@earendil-works/elanor-react";
import type { Context, ViewId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	CalendarMonthIcon,
	CheckIcon,
	ChevronRightIcon,
	ConfirmPopover,
	ErrorLine,
	ExpandLessIcon,
	ExpandMoreIcon,
	InboxIcon,
	RefreshIcon,
	RestartAltIcon,
	StopCircleIcon,
	useAction,
	useLinks,
	useMessages,
	WarningIcon,
} from "@earendil-works/pi-roam/v1/web";
import { type MouseEvent, type ReactNode, useId, useState } from "react";
import type { Routine, Run } from "../contract.ts";
import { messages } from "../messages.ts";
import { runsInWindow } from "../runs.ts";
import styles from "./pane.module.css";

type Call = (args: Pick<Routine, "session" | "name">, ctx: Context) => Promise<null>;
export type Calls = Record<"pause" | "resume" | "run" | "remove", Call>;

const today = () => new Date().toDateString();
const time = (at: number) =>
	new Date(at).toLocaleString(undefined, {
		hour: "2-digit",
		minute: "2-digit",
		...(new Date(at).toDateString() === today() ? {} : { month: "short", day: "numeric" }),
	});

/** Pi Roam's coding app (`pi.coding.app`): it draws a session and its messages, so a link to a message names it. */
const CODING_APP = "pi.coding.app" as ViewId;

/** The group a routine is listed under, in the order the list draws them. */
export const GROUPS = ["attention", "suggested", "active", "paused", "done"] as const;
export type Group = (typeof GROUPS)[number];

export function groupOf({ nextAt, paused, recent, state }: Routine): Group {
	if (state === "suggested") return "suggested";
	if (recent[0]?.ending === "failed") return "attention";
	if (paused) return "paused";
	return nextAt === 0 ? "done" : "active";
}

/** One glyph per group: colour and shape live here alone, the group heading names the state. */
const GLYPHS = {
	attention: WarningIcon,
	suggested: InboxIcon,
	active: CalendarMonthIcon,
	paused: StopCircleIcon,
	done: CheckIcon,
} as const;

/** The word a run's ending is shown by, so the state is read and not only coloured. */
export const endingWord = (ending: Run["ending"]) =>
	ending === "post" ? "posted" : ending === "wake" ? "woke" : ending === "failed" ? "failed" : "quiet";

/** The text of a run after its word: the message, the error, or nothing for a quiet one. */
export const endingText = ({ ending, text }: Run) => (ending === "quiet" ? "" : text);

export function RoutineRow({
	routine,
	calls,
	chat,
	runsHours,
}: {
	routine: Routine;
	calls: Calls;
	/** Which chat it is in, when that isn't obvious. */
	chat?: ReactNode;
	/** How many hours of runs the line under the row lists (from the plugin's settings). */
	runsHours: number;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const links = useLinks();
	const [open, setOpen] = useState(false);
	const panel = useId();
	const { memory, name, nextAt, paused, recent, script, session } = routine;
	const { prompt, state, why } = routine;
	const suggested = state === "suggested";
	const group = groupOf(routine);
	const Glyph = GLYPHS[group];
	const shown = runsInWindow(recent, runsHours, Date.now());
	const call = (verb: keyof Calls) => void action.run((ctx) => calls[verb]({ session, name }, ctx));
	const next = suggested ? t("inInbox") : paused ? t("paused") : nextAt === 0 ? t("done") : t("next", time(nextAt));
	/** A press on the row opens it, unless it was a control or a text selection. */
	const press = (event: MouseEvent<HTMLDivElement>) => {
		const target = event.target as HTMLElement;
		if (target.closest("button, a") || window.getSelection()?.toString()) return;
		setOpen(!open);
	};
	return (
		<article className={styles.routine} data-routines-row={name} data-group={group} data-open={open ? "" : undefined}>
			{/** biome-ignore lint/a11y/noStaticElementInteractions: a press on the row opens it as a pointer convenience; the toggle button is its keyboard and screen reader action */}
			{/** biome-ignore lint/a11y/useKeyWithClickEvents: the toggle button beside it carries the keyboard action */}
			<div className={styles.row} onClick={press}>
				<span className={styles.glyph} data-group={group} aria-hidden="true">
					<Glyph />
				</span>
				<span className={styles.who}>
					<span className={styles.name}>{name}</span>
					{chat && (
						<>
							<span className={styles.sep} aria-hidden="true">
								·
							</span>
							<span className={styles.chat}>{chat}</span>
						</>
					)}
				</span>
				<span className={styles.schedule}>{routine.schedule}</span>
				<span className={styles.next} data-routines-next="">
					{next}
				</span>
				<span className={styles.actions} data-routines-actions="">
					{!suggested && (nextAt > 0 || paused) && (
						<IconButton
							aria-label={t(paused ? "resume" : "pause")}
							onClick={() => call(paused ? "resume" : "pause")}
							title={t(paused ? "resume" : "pause")}
						>
							{paused ? <RestartAltIcon /> : <StopCircleIcon />}
						</IconButton>
					)}
					{!suggested && (
						<IconButton aria-label={t("run")} onClick={() => call("run")} title={t("run")}>
							<RefreshIcon />
						</IconButton>
					)}
				</span>
				<IconButton
					aria-controls={panel}
					aria-expanded={open}
					aria-label={t("detailsOf", name)}
					className={styles.toggle}
					onClick={() => setOpen(!open)}
					title={t("detailsOf", name)}
				>
					{open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
				</IconButton>
			</div>
			{/* The line of the routine's runs in the last hours (from the settings), under its row. */}
			<div className={styles.below} data-routines-below="">
				{suggested ? (
					<span className={styles.note}>{why}</span>
				) : shown.length === 0 ? (
					<span className={styles.note} data-routines-runs="">
						{t("noRuns", runsHours)}
					</span>
				) : (
					<div className={styles.runsLine} data-routines-runs="">
						{shown.map((run) => {
							const conversation = run.conversation;
							const entry = run.entry;
							const inside = (
								<>
									<span className={styles.word} data-ending={run.ending}>
										{t(endingWord(run.ending))}
									</span>
									<time dateTime={new Date(run.at).toISOString()}>{time(run.at)}</time>
									{endingText(run) && <span className={styles.runText}>{endingText(run)}</span>}
								</>
							);
							if (run.ending !== "post" || conversation === undefined || entry === undefined)
								return (
									<span className={styles.runItem} data-ending={run.ending} data-routines-run="" key={run.at}>
										{inside}
									</span>
								);
							// A post opens in the chat at the message it was written as.
							const target = { kind: "workspace", workspace: session as unknown as WorkspaceId } as const;
							const to = {
								kind: "app",
								app: CODING_APP,
								piece: ["~c", conversation, "~entry", String(entry)],
							} as const;
							return (
								<a
									className={styles.runItem}
									data-ending={run.ending}
									data-routines-run=""
									href={links.href(target, to)}
									key={run.at}
									onClick={(event) => {
										if (event.metaKey || event.ctrlKey || event.shiftKey) return;
										event.preventDefault();
										links.open(target, to);
									}}
									title={t("openPost")}
								>
									{inside}
									<span className={styles.go} aria-hidden="true">
										<ChevronRightIcon />
									</span>
								</a>
							);
						})}
					</div>
				)}
			</div>
			{open && (
				<div className={styles.panel} data-routines-panel="" id={panel}>
					{action.error !== undefined && <ErrorLine text={action.error} />}
					{prompt && (
						<section className={styles.section}>
							<h4>{t(script ? "tellsAfter" : "tells")}</h4>
							<p className={styles.prompt}>{prompt}</p>
						</section>
					)}
					{script && (
						<section className={styles.section}>
							<h4>{t("script")}</h4>
							<pre>{script}</pre>
						</section>
					)}
					{memory !== "{}" && (
						<section className={styles.section}>
							<h4>{t("memory")}</h4>
							<pre>{memory}</pre>
						</section>
					)}
					{!suggested && (
						<Stack direction="row" gap="small" wrap="wrap">
							<ConfirmPopover
								act={t("remove")}
								onConfirm={async (ctx) => {
									await calls.remove({ session, name }, ctx);
								}}
								text={t("confirm")}
								title={t("remove")}
								trigger={
									<Button hierarchy="secondary" semantic="negative">
										{t("remove")}
									</Button>
								}
							/>
						</Stack>
					)}
				</div>
			)}
		</article>
	);
}
