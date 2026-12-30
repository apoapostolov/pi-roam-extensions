// One thread in the panel's list: how it stands, its name and line, its time or a dot while it has something new, the
// worktree it works in beside them (a thread at work or at rest), and, joined to it by a line, what it made: its pull
// requests by their state on GitHub, its files, small pictures.

import type { Context, SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	CheckIcon,
	CloseSmallIcon,
	ComputerIcon,
	DescriptionIcon,
	Menu,
	SubdirectoryArrowRightIcon,
	UndoIcon,
	useMessages,
	WarningIcon,
} from "@earendil-works/pi-roam/v1/web";
import { SessionMark, TimeAgo, useFailureWords } from "@earendil-works/pi-roam/v1/web/sessions";
import type { ProjectFile, ReportKind } from "../../contract.ts";
import { messages } from "../../messages.ts";
import { fileKey, fileName } from "../shared/items.ts";
import { PullMark, StandMark } from "../shared/marks.tsx";
import styles from "../shared/projects.module.css";
import { flagsRow } from "../shared/report.ts";
import { type PullGroup, pullGroups, type Thread, type ThreadPull, type ThreadReview } from "../shared/threads.ts";
import { ReviewReceipt } from "./review-receipt.tsx";
import { isPicture, Thumbnail } from "./thumbnail.tsx";
import { TodoChip, useTodoTally } from "./todo-chip.tsx";

/** How many of a thread's pictures and other files its row shows: all of them are in Context. */
const PICTURES = 3;
const OTHERS = 2;

export function ThreadRow({
	thread,
	session,
	isNew,
	machine,
	onOpen,
	onFile,
	url,
	arm,
	onCircle,
	onLeave,
	onReview,
}: {
	readonly thread: Thread;
	/** The session the thread is in: its conversation's own todo list is read by it. */
	readonly session: SessionId;
	readonly isNew: boolean;
	/** The machine it runs on, when that isn't the project's own. */
	readonly machine: string | undefined;
	readonly onOpen: (conversation: ConversationKey) => void;
	/** Opens a file it made; left out where the session shows without an area. */
	readonly onFile: ((file: ProjectFile) => void) | undefined;
	/** Where a file's bytes are. */
	readonly url: (file: ProjectFile, ctx: Context) => Promise<string>;
	/** The circle's armed confirmation, when it belongs to this thread. */
	readonly arm: "resolve" | "reopen" | undefined;
	/** Resolving or reopening by the circle; left out where the person may not archive. */
	readonly onCircle: ((conversation: ConversationKey, action: "resolve" | "reopen") => void) | undefined;
	/** Drops an armed confirmation when the pointer or focus leaves the row. */
	readonly onLeave: () => void;
	/** Nudges the orchestrator to review a thread that is ready for review; left out where the person may not edit. */
	readonly onReview: ((conversation: ConversationKey, name: string) => void) | undefined;
}) {
	const { t } = useMessages(messages);
	// This thread's own todo list; none while it has none, or the todo plugin isn't installed.
	const todos = useTodoTally(session, thread.conversation);
	const failure = useFailureWords(thread.reason === undefined ? undefined : { reason: thread.reason });
	const line = thread.group === "failed" ? (failure ?? thread.line) : thread.line;
	// A resolved or ready thread is dealt with: what it last reported no longer flags its row.
	const report = flagsRow(thread) ? thread.report : undefined;
	const files = onFile === undefined ? [] : thread.files;
	const pictures = files.filter(({ path }) => isPicture(path)).slice(0, PICTURES);
	const others = files.filter(({ path }) => !isPicture(path)).slice(0, OTHERS);
	const chips = thread.pulls.length + others.length > 0 || machine !== undefined;
	// Resting idle and ready-for-review threads can be resolved, resolved ones reopened, by the circle's two-step click.
	const circleAction =
		onCircle === undefined
			? undefined
			: thread.group === "idle" || thread.group === "ready"
				? "resolve"
				: thread.group === "resolved"
					? "reopen"
					: undefined;
	const armed = circleAction !== undefined && arm === circleAction;
	const circleWords =
		circleAction === "resolve"
			? armed
				? t("circleResolveConfirm", thread.name)
				: t("circleResolve", thread.name)
			: circleAction === "reopen"
				? armed
					? t("circleReopenConfirm", thread.name)
					: t("circleReopen", thread.name)
				: undefined;
	const held = thread.group === "ready" && thread.review === "needs-you";
	const circleMark =
		thread.group === "working" || thread.group === "failed" ? (
			<SessionMark status={thread.group} />
		) : (
			<StandMark stand={held ? "needs" : thread.group} />
		);
	// Only a thread at work or at rest shows its worktree: one that needs the person, is on hold, failed or is resolved
	// speaks for itself.
	const worktree = thread.group === "working" || thread.group === "idle" ? thread.worktree : undefined;
	const canReview = thread.group === "ready" && onReview !== undefined;
	return (
		<div className={styles.threadRow} data-projects-review-state={thread.review}>
			<div className={styles.threadHead}>
				<button
					className={styles.thread}
					data-projects-thread={thread.conversation}
					data-projects-todos={todos === undefined ? undefined : ""}
					onClick={() => onOpen(thread.conversation)}
					type="button"
				>
					<span className={styles.threadName}>{thread.name}</span>
					{worktree === undefined ? null : (
						<span
							className={styles.threadWorktree}
							data-projects-worktree={worktree.name}
							title={worktree.folder}
						>
							<SubdirectoryArrowRightIcon />
							<span className={styles.threadWorktreeName}>{worktree.name}</span>
						</span>
					)}
					{todos === undefined ? null : <TodoChip done={todos.done} total={todos.total} />}
					<span className={styles.threadWhen} data-projects-when="">
						{isNew ? (
							<span
								aria-label={t("newActivity")}
								className={styles.newDot}
								data-projects-new-activity=""
								role="img"
							/>
						) : (
							<TimeAgo at={thread.at} className={styles.threadTime} />
						)}
					</span>
					{line === undefined ? null : <span className={styles.threadLine}>{line}</span>}
					{thread.review === undefined ? null : (
						<span className={styles.threadReview} data-projects-review-state={thread.review}>
							{t(REVIEWS[thread.review])}
							{thread.hold?.reason === undefined ? null : ` — ${thread.hold.reason}`}
						</span>
					)}
					{report === undefined ? null : (
						<span className={styles.threadReport} data-projects-report={report.kind}>
							<WarningIcon />
							<span className={styles.threadReportText}>{`${t(REPORTS[report.kind])}: ${report.summary}`}</span>
						</span>
					)}
				</button>
				{circleAction === undefined ? (
					<span aria-hidden="true" className={styles.threadMark}>
						{circleMark}
					</span>
				) : (
					<button
						aria-label={circleWords}
						className={styles.threadCircle}
						data-armed={armed ? circleAction : undefined}
						data-projects-circle={thread.conversation}
						onBlur={onLeave}
						onClick={(event) => {
							event.stopPropagation();
							onCircle?.(thread.conversation, circleAction);
						}}
						onPointerLeave={(event) => {
							if (event.pointerType === "mouse") onLeave();
						}}
						title={circleWords}
						type="button"
					>
						{armed ? circleAction === "resolve" ? <CheckIcon /> : <UndoIcon /> : circleMark}
					</button>
				)}
			</div>
			{chips || canReview || pictures.length > 0 ? (
				<div className={styles.outputs} data-projects-outputs="">
					{chips || canReview ? (
						<div className={styles.output}>
							{machine === undefined ? null : (
								<span className={styles.machine} data-projects-machine="">
									<ComputerIcon />
									{machine}
								</span>
							)}
							{pullGroups(thread.pulls).map((group) =>
								group.pulls.length === 1 ? (
									<PullLink key={group.pulls[0]!.url} pull={group.pulls[0]!} />
								) : (
									<PullCount group={group} key={group.state} />
								),
							)}
							{others.map((file) => (
								<button
									className={styles.outputChip}
									key={fileKey(file)}
									onClick={() => onFile?.(file)}
									title={file.path}
									type="button"
								>
									<DescriptionIcon />
									<span className={styles.artifactName}>{fileName(file.path)}</span>
								</button>
							))}
							{canReview ? (
								<button
									className={styles.outputChip}
									data-projects-review={thread.conversation}
									onClick={(event) => {
										event.stopPropagation();
										onReview?.(thread.conversation, thread.name);
									}}
									title={t("reviewThreadHint")}
									type="button"
								>
									<CheckIcon />
									<span className={styles.artifactName}>{t("reviewThread")}</span>
								</button>
							) : null}
						</div>
					) : null}
					{pictures.length > 0 ? (
						<div className={styles.output}>
							{pictures.map((file) => (
								<button
									aria-label={t("openFile", fileName(file.path))}
									className={styles.preview}
									key={fileKey(file)}
									onClick={() => onFile?.(file)}
									title={fileName(file.path)}
									type="button"
								>
									<Thumbnail large url={(ctx) => url(file, ctx)} version={`${fileKey(file)}:${thread.at}`} />
								</button>
							))}
						</div>
					) : null}
				</div>
			) : null}
			{thread.group === "ready" ? (
				<ReviewReceipt
					canArchive={onCircle !== undefined}
					canEdit={onReview !== undefined}
					conversation={thread.conversation}
					files={thread.files}
					group={thread.group}
					hold={thread.hold}
					review={thread.review}
					location={thread.location}
					model={thread.model}
					onFile={onFile}
					pulls={thread.pulls}
					receipt={thread.receipt}
					revision={thread.revision}
					verified={thread.verified}
					worktree={thread.worktreeRecord}
				/>
			) : null}
		</div>
	);
}

const REVIEWS = {
	pending: "awaitingReview",
	"needs-you": "needsYourReview",
	"changes-requested": "changesRequested",
} as const satisfies Record<ThreadReview, string>;

const REPORTS = {
	progress: "reportProgress",
	stalled: "reportStalled",
	problem: "reportProblem",
} as const satisfies Record<ReportKind, string>;

const STATES = {
	open: "pullOpen",
	draft: "pullDraft",
	merged: "pullMerged",
	closed: "pullClosed",
	unknown: "pullUnknown",
} as const satisfies Record<PullGroup["state"], string>;

const COUNTS = {
	open: "pullsOpen",
	draft: "pullsDraft",
	merged: "pullsMerged",
	closed: "pullsClosed",
	unknown: "pullsUnknown",
} as const satisfies Record<PullGroup["state"], string>;

const CHECKS = { running: "checksRunning", passed: "checksPassed", failed: "checksFailed" } as const;

/** How a pull request stands: its state, and its checks while it isn't done. */
function usePullWords() {
	const { t } = useMessages(messages);
	return ({ is }: ThreadPull) => {
		const state = is?.state ?? "unknown";
		const checks = is !== undefined && (state === "open" || state === "draft") ? is.checks : "none";
		return { state, checks, words: [t(STATES[state]), ...(checks === "none" ? [] : [t(CHECKS[checks])])].join(", ") };
	};
}

/** One pull request, a link to it. */
function PullLink({ pull }: { readonly pull: ThreadPull }) {
	const { t } = useMessages(messages);
	const { state, checks, words } = usePullWords()(pull);
	return (
		<a
			aria-label={t("pull", pull.number, words)}
			className={styles.outputChip}
			data-projects-pull={state}
			href={pull.url}
			rel="noreferrer"
			target="_blank"
			title={[pull.is?.title, words].filter(Boolean).join("\n")}
		>
			<PullMark state={state} />
			<span className={styles.pullNumber}>#{pull.number}</span>
			{checks === "failed" ? <CloseSmallIcon className={styles.bad} /> : null}
			{checks === "running" ? <span className={styles.runningDot} /> : null}
		</a>
	);
}

/** Several pull requests of one state as a count, which lists them. */
function PullCount({ group: { state, pulls } }: { readonly group: PullGroup }) {
	const { t } = useMessages(messages);
	const wordsOf = usePullWords();
	return (
		<Menu.Root>
			<Menu.Trigger render={<button className={styles.outputChip} data-projects-pull={state} type="button" />}>
				<PullMark state={state} />
				{t(COUNTS[state], pulls.length)}
				{pulls.some(({ is }) => is?.checks === "failed") && state !== "merged" && state !== "closed" ? (
					<CloseSmallIcon className={styles.bad} />
				) : null}
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="start" sideOffset={4}>
					<Menu.Popup>
						{pulls.map((pull) => {
							const { checks } = wordsOf(pull);
							return (
								<Menu.Item
									closeOnClick
									icon={
										checks === "failed" ? (
											<CloseSmallIcon className={styles.bad} />
										) : checks === "passed" ? (
											<CheckIcon className={styles.ready} />
										) : (
											<PullMark state={state} />
										)
									}
									key={pull.url}
									onClick={() => window.open(pull.url, "_blank", "noopener,noreferrer")}
								>
									{`#${pull.number}${pull.is === undefined || pull.is.title === "" ? "" : ` ${pull.is.title}`}`}
								</Menu.Item>
							);
						})}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}
