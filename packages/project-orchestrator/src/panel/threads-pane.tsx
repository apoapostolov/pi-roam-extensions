// The project panel of a project's session: what it published and its threads by what they need, one thread's
// conversation with its composer in the same place, the project's context, skills, files, or the machines threads run
// on. The threads are the session's subagents, read from its agent thing on the server: showing the list never wakes the
// session's worker.

import { Button, IconButton, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	ArrowBackIcon,
	ErrorLine,
	NotAvailable,
	SearchField,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import { type SessionAgent, useConversationLocation, useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	AttachDrop,
	type Quote,
	SessionComposer,
	type SessionComposerHandle,
	type SidePartProps,
	Transcript,
	TranscriptDock,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ThreadsSpot } from "../../contract.web.ts";
import { messages } from "../../messages.ts";
import type { NoticeKind } from "../../src/shared/notices.ts";
import { resultFingerprint, revisionOf, workFingerprint } from "../agents/verify.ts";
import { usePullRefresh } from "../pull-requests/pull-refresh.ts";
import { useProject } from "../shared/project-hold.ts";
import styles from "../shared/projects.module.css";
import { GROUPS, type Group, type ThreadReview, threadGroups, threadStanding } from "../shared/threads.ts";
import { useWaiting, type Waiting } from "../shared/waiting.ts";
import { Artifacts } from "./artifacts.tsx";
import { ContextView } from "./context-view.tsx";
import { FilesView } from "./files-view.tsx";
import { Heading } from "./heading.tsx";
import { pictureUrl, useMachineFiles } from "./machine-files.tsx";
import { MachinesView } from "./machines-view.tsx";
import { NoThreads } from "./no-threads.tsx";
import { NotProject } from "./not-project.tsx";
import { type PanelSpot, PanelTabs } from "./panel-tabs.tsx";
import { PulseView } from "./pulse-view.tsx";
import { ReviewReceipt } from "./review-receipt.tsx";
import { useIsNew, useSee } from "./seen.ts";
import { SettingsView } from "./settings-view.tsx";
import { SkillsView } from "./skills-view.tsx";
import { ThreadRow } from "./thread-row.tsx";

const OPEN_READ = ["subagents"] as const;
const AGENT_READ = ["subagents", "archivedSubagents"] as const;
const READ = [
	"notes",
	"outputs",
	"pulls",
	"reports",
	"notices",
	"receipts",
	"verified",
	"reviews",
	"worktrees",
] as const;
const THREAD_READ = ["outputs", "pulls", "receipts", "verified", "reviews", "worktrees", "notes", "reports"] as const;
const NOTHING = {
	notes: {},
	outputs: {},
	pulls: {},
	reports: {},
	notices: [],
	receipts: {},
	verified: {},
	reviews: {},
	worktrees: [],
};
const NO_QUESTIONS: ReadonlyMap<string, string> = new Map();
const NO_READ = [] as const;

export function ThreadsPaneView({ session, route }: SidePartProps<ThreadsSpot>) {
	const spot = route.value;
	return spot?.kind === "thread" ? (
		<WithThreads session={session}>
			{(agent) => (
				<ThreadView
					agent={agent}
					conversation={spot.conversation}
					key={spot.conversation}
					onBack={() => route.go(undefined)}
					session={session}
				/>
			)}
		</WithThreads>
	) : (
		<Panel route={route} session={session} />
	);
}

type Agent = SessionAgent<typeof AGENT_READ>;

/** What shows a session's threads, the resolved ones too, once they are read. */
function WithThreads({
	session,
	children,
}: {
	readonly session: SessionId;
	readonly children: (agent: Agent) => ReactNode;
}) {
	const agent = useSessionAgent(session, AGENT_READ);
	return agent.kind === "ready" ? children(agent.held) : <Unread agent={agent} />;
}

/** Why a session's threads don't show. */
function Unread({
	agent,
}: {
	readonly agent: Exclude<ReturnType<typeof useSessionAgent>, { readonly kind: "ready" }>;
}) {
	switch (agent.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={agent.error} />;
	}
}

function Panel({ session, route }: Omit<SidePartProps<ThreadsSpot>, "conversation">) {
	const agent = useSessionAgent(session, OPEN_READ);
	return agent.kind === "ready" ? (
		<Tabbed agent={agent.held} route={route} session={session} />
	) : (
		<Unread agent={agent} />
	);
}

/** The panel while no thread is open: its tabs and what the chosen one shows. */
function Tabbed({
	session,
	route,
	agent,
}: Omit<SidePartProps<ThreadsSpot>, "conversation"> & { readonly agent: SessionAgent<typeof OPEN_READ> }) {
	const { waiting, failed } = useWaiting();
	const open = agent.data.subagents.rows;
	const needs = open.filter(({ conversation }) => waiting.get(session)?.has(conversation) === true).length;
	const asked = route.value;
	// A thread is drawn by ThreadsPaneView; an old custom-view address parses to the panel's start, as does anything
	// this panel does not know, and shows the threads.
	const spot: PanelSpot =
		asked === undefined || asked.kind === "thread" || (asked.kind as string) === "view"
			? undefined
			: (asked as PanelSpot);
	return (
		<div className={styles.panel} data-projects-panel="">
			<PanelTabs needs={needs} onGo={(to) => route.replace(to)} spot={spot} />
			{spot === undefined ? (
				<WithThreads session={session}>
					{(threads) => (
						<ThreadList
							agent={threads}
							failed={failed}
							onOpen={(conversation) => route.go({ kind: "thread", conversation })}
							session={session}
							waiting={waiting}
						/>
					)}
				</WithThreads>
			) : spot.kind === "context" ? (
				<ContextView session={session} />
			) : spot.kind === "skills" ? (
				<SkillsView session={session} />
			) : spot.kind === "files" ? (
				<FilesView agent={agent} session={session} />
			) : spot.kind === "pulse" ? (
				<PulseView session={session} />
			) : spot.kind === "machines" ? (
				<MachinesView session={session} />
			) : spot.kind === "settings" ? (
				<SettingsView session={session} />
			) : null}
		</div>
	);
}

type Arm = "resolve" | "reopen";
type Armed = { readonly conversation: ConversationKey; readonly action: Arm };

function ThreadList({
	session,
	agent,
	waiting,
	failed,
	onOpen,
}: {
	readonly session: SessionId;
	readonly agent: Agent;
	readonly waiting: Waiting;
	readonly failed: boolean;
	readonly onOpen: (conversation: ConversationKey) => void;
}) {
	const { t } = useMessages(messages);
	const project = useProject(session, READ);
	const [query, setQuery] = useState("");
	const [armed, setArmed] = useState<Armed | undefined>(undefined);
	const archive = agent.can.archive;
	const action = useAction(agent);
	const onCircle = (conversation: ConversationKey, kind: Arm) => {
		if (archive === undefined) return;
		if (armed?.conversation === conversation && armed.action === kind) {
			setArmed(undefined);
			void action.run((ctx) => archive.archiveAgent({ conversation, archived: kind === "resolve" }, ctx));
		} else {
			setArmed({ conversation, action: kind });
		}
	};
	// A click anywhere else, or focus leaving the row, drops the pending confirmation.
	useEffect(() => {
		if (armed === undefined) return;
		const clear = (event: Event) => {
			const target = event.target;
			if (target instanceof Element && target.closest("[data-projects-circle]") !== null) return;
			setArmed(undefined);
		};
		document.addEventListener("pointerdown", clear);
		document.addEventListener("click", clear);
		return () => {
			document.removeEventListener("pointerdown", clear);
			document.removeEventListener("click", clear);
		};
	}, [armed]);
	// The groups folded or unfolded by hand; resolved threads start folded.
	const [folds, setFolds] = useState<ReadonlyMap<Group | "artifacts", boolean>>(new Map([["resolved", true]]));
	const fold = (group: Group | "artifacts") => setFolds((now) => new Map(now).set(group, now.get(group) !== true));
	const isNew = useIsNew(session);
	const { subagents, archivedSubagents } = agent.data;
	const held = project.kind === "ready" ? project.held : undefined;
	const reviewAction = useAction(held);
	const review = held?.can.edit;
	const onReview =
		review === undefined
			? undefined
			: (conversation: ConversationKey, name: string) => {
					void reviewAction.run((ctx) => review.reviewThread({ conversation, name }, ctx));
				};
	const { notes, outputs, pulls, reports, notices, receipts, verified, reviews, worktrees } = held?.data ?? NOTHING;
	const notice = notices.at(-1);
	const questions = waiting.get(session) ?? NO_QUESTIONS;
	const side = useSessionSide();
	const location = useConversationLocation(session, undefined);
	// Where the session itself works: a thread in that folder works in no worktree of its own.
	const main = location.kind === "ready" ? location.chosen : null;
	const groups = useMemo(
		() =>
			threadGroups(
				{
					open: subagents.rows,
					archived: archivedSubagents.rows,
					notes,
					outputs,
					pulls,
					reports,
					receipts,
					verified,
					reviews,
					worktrees,
					questions,
					main,
				},
				query,
			),
		[
			subagents,
			archivedSubagents,
			notes,
			outputs,
			pulls,
			reports,
			receipts,
			verified,
			reviews,
			worktrees,
			questions,
			main,
			query,
		],
	);
	// A thread that moves out of its group (here or elsewhere) never keeps a stale armed circle: resolving is offered
	// to resting idle and ready-for-review threads, reopening to resolved ones.
	useEffect(() => {
		if (armed === undefined) return;
		const offered: readonly Group[] = armed.action === "resolve" ? ["idle", "ready"] : ["resolved"];
		if (!offered.some((group) => groups.get(group)?.some((thread) => thread.conversation === armed.conversation)))
			setArmed(undefined);
	}, [armed, groups]);
	usePullRefresh(held, outputs);
	const own = main?.machine;
	const machines = useMachines(session);
	const nameOf = (machine: string | undefined) =>
		machine === undefined || machine === own || machines.kind !== "ready"
			? undefined
			: machines.rows.find((row) => row.machine === machine)?.name;
	const made = Object.values(outputs).flatMap((output) => output.files);
	const [byMachine, holders] = useMachineFiles(
		session,
		made.map(({ machine }) => machine),
	);
	const searching = query.trim() !== "";
	const none = GROUPS.every((group) => groups.get(group)?.length === 0);
	return (
		<>
			{holders}
			<div className={styles.search}>
				<SearchField autoFocus={false} onChange={setQuery} placeholder={t("searchThreads")} value={query} />
			</div>
			<div className={styles.list}>
				{project.kind === "none" ? <NotProject session={session} /> : null}
				{project.kind === "failed" ? <ErrorLine text={project.error} /> : null}
				{failed ? <ErrorLine text={t("needsFailed")} /> : null}
				<ErrorLine text={reviewAction.error} />
				{notice === undefined ? null : (
					<div className={styles.notice} data-projects-notice={notice.kind}>
						<span className={styles.noticeKind}>{t(NOTICE_WORDS[notice.kind])}</span>
						<span className={styles.noticeText}>{notice.text}</span>
					</div>
				)}
				{searching ? null : (
					<Artifacts folded={folds.get("artifacts") === true} onFold={() => fold("artifacts")} session={session} />
				)}
				{GROUPS.map((group) => {
					const threads = groups.get(group) ?? [];
					if (threads.length === 0) return null;
					const folded = folds.get(group) === true && !searching;
					const heading = t(HEADINGS[group], threads.length);
					return (
						<section aria-label={heading} className={styles.group} data-projects-group={group} key={group}>
							<Heading folded={folded} onFold={() => fold(group)}>
								{heading}
							</Heading>
							{folded
								? null
								: threads.map((thread) => (
										<ThreadRow
											arm={armed?.conversation === thread.conversation ? armed.action : undefined}
											isNew={isNew(thread)}
											key={thread.conversation}
											onCircle={archive === undefined ? undefined : onCircle}
											onFile={
												side === undefined
													? undefined
													: (output) => side.open(FilePane, output, { pending: true })
											}
											onLeave={() => setArmed(undefined)}
											onOpen={onOpen}
											onReview={onReview}
											session={session}
											thread={thread}
											machine={nameOf(thread.machine)}
											url={(file, ctx) => pictureUrl(byMachine, file, ctx)}
										/>
									))}
						</section>
					);
				})}
				{!none ? null : searching ? <Text className={styles.empty}>{t("noMatch")}</Text> : <NoThreads />}
			</div>
		</>
	);
}

const NOTICE_WORDS = {
	report: "noticeReport",
	nudge: "noticeNudge",
	room: "noticeRoom",
	question: "noticeQuestion",
	verify: "noticeVerify",
	review: "noticeReview",
} as const satisfies Record<NoticeKind, string>;

const REVIEW_WORDS = {
	pending: "awaitingReview",
	"needs-you": "needsYourReview",
	"changes-requested": "changesRequested",
} as const satisfies Record<ThreadReview, string>;

const HEADINGS = {
	needs: "groupNeeds",
	ready: "groupReady",
	waiting: "groupWaiting",
	failed: "groupFailed",
	working: "groupWorking",
	idle: "groupIdle",
	resolved: "groupResolved",
} as const satisfies Record<Group, string>;

/** One thread: its name, Resolve or Reopen, and its conversation with a composer for those who may write. */
function ThreadView({
	session,
	conversation,
	agent,
	onBack,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly agent: Agent;
	readonly onBack: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(agent);
	const open = agent.data.subagents.rows.find((row) => row.conversation === conversation);
	const archived = agent.data.archivedSubagents.rows.find((row) => row.conversation === conversation);
	useSee(session, conversation, (open ?? archived)?.lastActivityAt);
	const archive = agent.can.archive;
	const project = useProject(session, THREAD_READ);
	const held = project.kind === "ready" ? project.held : undefined;
	const edit = held?.can.edit;
	const reviewAction = useAction(held);
	// Resolving stops a thread, so it is offered only once the thread rests.
	const offers = archive !== undefined && (archived !== undefined || (open !== undefined && open.run.kind !== "busy"));
	const feed = useHeld(AgentConversation, { session, conversation }, NO_READ);
	const writes = feed.kind === "ready" && feed.held.can.send !== undefined;
	const composer = useRef<SessionComposerHandle>(null);
	const quote = useCallback((quoted: Quote) => composer.current?.quote(quoted), []);
	const pickModel = useCallback(() => composer.current?.pickModel(), []);
	const side = useSessionSide();
	const { waiting } = useWaiting();
	const row = open ?? archived;
	const output = held?.data.outputs[conversation];
	const pulls = held?.data.pulls ?? {};
	const own = (output?.pulls ?? [])
		.map((url) => ({ url, number: url.split("/").at(-1) ?? "", is: pulls[url]?.is }))
		.toReversed();
	const noteAt = held?.data.notes[conversation]?.at;
	const reportAt = held?.data.reports[conversation]?.at;
	const revisionInput =
		row === undefined || held === undefined
			? undefined
			: revisionOf({
					conversation,
					row,
					output,
					pulls,
					...(noteAt === undefined ? {} : { noteAt }),
					...(reportAt === undefined ? {} : { reportAt }),
				});
	const revision = revisionInput === undefined ? "" : resultFingerprint(revisionInput);
	const workRevision = revisionInput === undefined ? "" : workFingerprint(revisionInput);
	const question = waiting.get(session)?.has(conversation) === true;
	const standing =
		row === undefined || archived !== undefined || question
			? undefined
			: threadStanding(row, output, pulls, {
					verified: held?.data.verified[conversation],
					revision,
					workRevision,
					record: held?.data.reviews[conversation],
				});
	const group: Group =
		row === undefined || archived !== undefined ? "resolved" : question ? "needs" : (standing?.group ?? "idle");
	const review = standing?.review;
	const hold = standing?.hold;
	const ready = open !== undefined && held !== undefined && group === "ready";
	const owned = (held?.data.worktrees ?? []).filter((one) => one.owner === conversation);
	const worktreeRecord = owned.find((one) => one.state !== "released") ?? [...owned].sort((a, b) => b.at - a.at)[0];
	return (
		<div className={styles.panel} data-projects-thread-view={conversation}>
			<div className={styles.panelHead}>
				<IconButton aria-label={t("back")} density="compact" hierarchy="tertiary" onClick={onBack}>
					<ArrowBackIcon />
				</IconButton>
				<h2 className={styles.threadTitle}>{(open ?? archived)?.name ?? t("thread")}</h2>
				{review === undefined ? null : (
					<span className={styles.threadReviewHead} data-projects-review-state={review} title={hold?.reason}>
						{t(REVIEW_WORDS[review])}
						{hold?.reason === undefined ? null : ` — ${hold.reason}`}
					</span>
				)}
				{ready && edit !== undefined ? (
					<Button
						data-projects-review=""
						density="compact"
						hierarchy="tertiary"
						onClick={() =>
							void reviewAction.run((ctx) =>
								edit.reviewThread({ conversation, name: (open ?? archived)?.name ?? "thread" }, ctx),
							)
						}
						pending={reviewAction.pending}
						title={t("reviewThreadHint")}
					>
						{t("reviewThread")}
					</Button>
				) : null}
				{offers ? (
					<Button
						data-projects-resolve=""
						density="compact"
						hierarchy="tertiary"
						onClick={() =>
							void action.run((ctx) =>
								archive.archiveAgent({ conversation, archived: archived === undefined }, ctx),
							)
						}
						pending={action.pending}
					>
						{t(archived === undefined ? "resolve" : "reopen")}
					</Button>
				) : null}
			</div>
			<ErrorLine text={action.error} />
			<ErrorLine text={reviewAction.error} />
			{held === undefined || row === undefined ? null : (
				<div className={styles.threadReceipt}>
					<ReviewReceipt
						canArchive={archive !== undefined}
						canEdit={edit !== undefined}
						conversation={conversation}
						files={(output?.files ?? []).toReversed()}
						group={group}
						hold={hold}
						review={review}
						location={row.location}
						model={row.model}
						onFile={side === undefined ? undefined : (file) => side.open(FilePane, file, { pending: true })}
						pulls={own}
						receipt={held.data.receipts[conversation]}
						revision={revision}
						verified={held.data.verified[conversation]}
						worktree={worktreeRecord}
					/>
				</div>
			)}
			<AttachDrop to={composer}>
				<div className={styles.conversation}>
					<Transcript
						conversation={conversation}
						onPickModel={writes ? pickModel : undefined}
						onQuote={writes ? quote : undefined}
						session={session}
					/>
					{writes ? (
						<TranscriptDock>
							<SessionComposer conversation={conversation} ref={composer} session={session} />
						</TranscriptDock>
					) : null}
				</div>
			</AttachDrop>
		</div>
	);
}
