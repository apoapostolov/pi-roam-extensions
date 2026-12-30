// One quiet, expandable dispatch/result receipt for a thread: what is known with provenance, what the worker was
// given (role, resolved model and fallback, advisory tools, guidance-only skills), where it ran, the live result and
// verification, what needs action, and the reader's authorization kept apart from provenance. It reads only admitted
// structured metadata; task text, playbooks and transcripts are never shown.

import type { ConversationKey, Location, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { ChevronRightIcon, InfoIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useId, useState } from "react";
import type {
	KnowledgeAuthor,
	ProjectFile,
	PullState,
	Receipt,
	ReceiptRouteVia,
	ReviewRecord,
	VerifiedRecordV8,
	Worktree,
} from "../../contract.ts";
import { messages } from "../../messages.ts";
import { verdictState } from "../agents/verify.ts";
import styles from "../shared/projects.module.css";
import { type ReceiptAction, receiptAction } from "../shared/receipts.ts";
import type { Group, ThreadPull, ThreadReview } from "../shared/threads.ts";

const VIA = {
	"explicit-role": "receiptViaExplicitRole",
	"classified-role": "receiptViaClassifiedRole",
	"default-role": "receiptViaDefaultRole",
	"cheaper-model": "receiptViaCheaperModel",
	"explicit-model": "receiptViaExplicitModel",
	"follow-model": "receiptViaFollowModel",
	unknown: "receiptViaUnknown",
} as const satisfies Record<ReceiptRouteVia, string>;

const ACTIONS = {
	"none-resolved": "receiptActNoneResolved",
	answer: "receiptActAnswer",
	failed: "receiptActFailed",
	working: "receiptActWorking",
	waiting: "receiptActWaiting",
	"verify-passed": "receiptActVerifyPassed",
	"verify-failed": "receiptActVerifyFailed",
	"verify-stale": "receiptActVerifyStale",
	"review-requested": "receiptActReviewRequested",
	"needs-review": "receiptActNeedsReview",
	"needs-person": "receiptActNeedsPerson",
	"changes-requested": "receiptActChangesRequested",
	idle: "receiptActIdle",
} as const satisfies Record<ReceiptAction, string>;

const STATES = {
	open: "pullOpen",
	draft: "pullDraft",
	merged: "pullMerged",
	closed: "pullClosed",
	unknown: "pullUnknown",
} as const satisfies Record<PullState["state"], string>;

const CHECKS = {
	none: undefined,
	running: "checksRunning",
	passed: "checksPassed",
	failed: "checksFailed",
} as const satisfies Record<PullState["checks"], string | undefined>;

const modelWords = (choice: ModelChoice): string => `${choice.provider}/${choice.model} · ${choice.thinking}`;

const timeWords = (at: number): string => `${new Date(at).toISOString().replace("T", " ").slice(0, 19)} UTC`;

export type ReviewReceiptProps = {
	readonly conversation: ConversationKey;
	/** The stored dispatch receipt, when one was recorded. */
	readonly receipt: Receipt | undefined;
	/** The latest verification verdict, when one was recorded. */
	readonly verified: VerifiedRecordV8 | undefined;
	/** The thread's current result revision fingerprint. */
	readonly revision: string;
	/** What the thread needs now (its panel group). */
	readonly group: Group;
	/** The orchestrator's active hold for the person's attention, when there is one. */
	readonly hold?: ReviewRecord;
	/** The thread's review state for its current work revision (pending, needs-you or changes-requested). */
	readonly review?: ThreadReview;
	/** What the session's registry reports the thread runs on now. */
	readonly model: ModelChoice | null;
	readonly location: Location | null;
	readonly worktree: Worktree | undefined;
	readonly files: readonly ProjectFile[];
	readonly pulls: readonly ThreadPull[];
	/** The reader's authorization: Project edit access (Review nudge) and the session's archive access (Resolve). */
	readonly canEdit: boolean;
	readonly canArchive: boolean;
	readonly onFile?: (file: ProjectFile) => void;
};

/** A quiet receipt disclosure: a compact summary line, expanded to provenance, authorization, dispatch, result and action. */
export function ReviewReceipt({
	conversation,
	receipt,
	verified,
	revision,
	group,
	hold,
	review,
	model,
	location,
	worktree,
	files,
	pulls,
	canEdit,
	canArchive,
	onFile,
}: ReviewReceiptProps) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const panelId = useId();
	const verdict = verdictState(verified, revision);
	const verdictMatches = verified?.fingerprint !== undefined && verified.fingerprint === revision;
	// The row's Changes requested comes from the work-bound review record, so an external pull request check change
	// must not drop the receipt action either; the older failed-verdict fallback stays for threads without a record.
	const changesRequested =
		review === "changes-requested" ||
		(review === undefined && group === "idle" && verified?.verdict === "failed" && verdictMatches);
	const action = receiptAction({
		group,
		verdict,
		reviewRequested: receipt?.review !== undefined,
		attention: hold !== undefined,
		changesRequested,
	});
	const route = receipt?.route;
	const requester = receipt?.requester;
	const reviewer = receipt?.review?.by;
	const author = (who: KnowledgeAuthor): string =>
		who.kind === "person" ? who.name : t("receiptAgentAuthor", String(who.session));
	const nowLocation = location === null ? undefined : location;
	const shownLocation = receipt?.location ?? nowLocation;
	const chosen = route?.chosen ?? model;
	const modelResolved =
		route?.chosen !== undefined
			? `${modelWords(route.chosen)}${
					route.fallback === undefined ? "" : ` · ${t("receiptFallback", route.fallback)}`
				}${route.inventory === "unknown" ? ` · ${t("receiptModelConfiguredOnly")}` : ""}`
			: model !== null
				? `${modelWords(model)} · ${t("receiptModelLive")}`
				: t("receiptNoModel");
	const verdictWords =
		verified === undefined
			? t("receiptNoVerdict")
			: `${verified.verdict} — ${
					verified.verdict === "failed"
						? verified.legacy === true
							? t("receiptVerdictLegacy")
							: verdictMatches
								? t("receiptVerdictFailedCurrent")
								: t("receiptVerdictFailedStale")
						: verdict === "fresh-pass"
							? t("receiptVerdictFresh")
							: verified.legacy === true
								? t("receiptVerdictLegacy")
								: t("receiptVerdictStale")
				} · ${t("receiptVerdictBy", verified.by)}`;
	const shortVerdict =
		verdict === "fresh-pass"
			? t("receiptShortPassed")
			: verdict === "failed"
				? t("receiptShortFailed")
				: verdict === "stale"
					? t("receiptShortStale")
					: receipt?.review !== undefined
						? t("receiptShortReview")
						: t("receiptShortNone");
	const roleName = route?.role ?? (route === undefined ? undefined : route.role);
	const roleWords = roleName === undefined || route?.level === undefined ? roleName : `${roleName} · ${route.level}`;
	const summaryParts = [
		receipt === undefined && verified === undefined && worktree === undefined
			? t("receiptSummaryNoRecord")
			: undefined,
		roleWords ?? (receipt === undefined ? undefined : t("receiptNoRole")),
		chosen === undefined || chosen === null ? undefined : chosen.model,
		shortVerdict,
	]
		.filter((part): part is string => part !== undefined && part !== "")
		.join(t("receiptSummarySeparator"));
	const isUpdate = receipt?.dispatch === "update";
	const hasDispatch = route !== undefined || requester !== undefined || receipt?.dispatch !== undefined;
	const hasRole = route?.role !== undefined;
	// The dispatch's provenance and the review request's reviewer are different facts: never use one for the other.
	const sourceWords =
		route !== undefined
			? isUpdate
				? t("receiptSourceUpdate")
				: t("receiptSourceSpawn")
			: receipt === undefined
				? t("receiptSourceUnknown")
				: t("receiptNoDispatch");
	const actorWords = hasDispatch
		? t("receiptActorUnknown")
		: receipt === undefined
			? t("receiptKindUnknown")
			: t("receiptNoDispatch");
	const reviewerWords =
		receipt?.review === undefined
			? t("receiptNoReview")
			: reviewer === undefined
				? t("receiptReviewerUnproven")
				: author(reviewer);
	const requesterWords =
		requester === undefined
			? receipt === undefined
				? t("receiptKindUnknown")
				: t("receiptNoDispatch")
			: `${t(
					requester.kind === "orchestrator"
						? "receiptKindOrchestrator"
						: requester.kind === "thread"
							? "receiptKindThread"
							: "receiptKindUnknown",
				)}${requester.name === undefined ? "" : ` “${requester.name}”`} (${requester.conversation})`;
	const pullWords = (pull: ThreadPull): string => {
		const state = pull.is?.state ?? "unknown";
		const checks = pull.is !== undefined && (state === "open" || state === "draft") ? pull.is.checks : "none";
		const checkKey = CHECKS[checks];
		return [t(STATES[state]), ...(checkKey === undefined ? [] : [t(checkKey)])].join(", ");
	};
	return (
		<div className={styles.receipt} data-projects-receipt={conversation}>
			<button
				aria-controls={panelId}
				aria-expanded={open}
				className={styles.receiptToggle}
				data-projects-receipt-toggle={conversation}
				onClick={() => setOpen((was) => !was)}
				title={open ? t("receiptHide") : t("receiptShow")}
				type="button"
			>
				{open ? (
					<ChevronRightIcon className={styles.receiptChevron} data-open="" />
				) : (
					<ChevronRightIcon className={styles.receiptChevron} />
				)}
				<InfoIcon />
				<span className={styles.receiptLabel}>{t("receipt")}</span>
				<span className={styles.receiptSummary}>{summaryParts}</span>
			</button>
			{open ? (
				<section
					aria-label={t("receiptHint")}
					className={styles.receiptPanel}
					data-projects-receipt-panel=""
					id={panelId}
				>
					<section className={styles.receiptSection} data-projects-receipt-section="provenance">
						<h4 className={styles.receiptHeading}>{t("receiptProvenance")}</h4>
						<dl className={styles.receiptGrid}>
							<dt>{t("receiptRequester")}</dt>
							<dd data-projects-receipt-requester="">{requesterWords}</dd>
							<dt>{t("receiptSource")}</dt>
							<dd data-projects-receipt-source="">{sourceWords}</dd>
							<dt>{t("receiptActor")}</dt>
							<dd data-projects-receipt-actor="">{actorWords}</dd>
							<dt>{t("receiptReviewer")}</dt>
							<dd data-projects-receipt-reviewer="">{reviewerWords}</dd>
							{receipt === undefined ? null : (
								<>
									<dt>{t("receiptRecorded")}</dt>
									<dd>{timeWords(receipt.at)}</dd>
								</>
							)}
						</dl>
					</section>
					<section className={styles.receiptSection} data-projects-receipt-section="authorization">
						<h4 className={styles.receiptHeading}>{t("receiptAuthorization")}</h4>
						<ul className={styles.receiptList}>
							<li>{canEdit ? t("receiptYouEditor") : t("receiptYouViewer")}</li>
							<li>{canArchive ? t("receiptArchiveAllowed") : t("receiptArchiveDenied")}</li>
							<li>{t("receiptGateReview")}</li>
							<li>{t("receiptGateVerify")}</li>
						</ul>
					</section>
					<section className={styles.receiptSection} data-projects-receipt-section="dispatch">
						<h4 className={styles.receiptHeading}>{t("receiptDispatch")}</h4>
						<dl className={styles.receiptGrid}>
							<dt>{t("receiptRole")}</dt>
							<dd data-projects-receipt-role="">{roleWords ?? t("receiptNoRole")}</dd>
							<dt>{t("receiptReason")}</dt>
							<dd>{route === undefined ? t("receiptNoReason") : t(VIA[route.via])}</dd>
							<dt>{t("receiptModelRequested")}</dt>
							<dd>{route?.requested === undefined ? t("receiptModelNone") : modelWords(route.requested)}</dd>
							<dt>{t("receiptModelResolved")}</dt>
							<dd data-projects-receipt-model="">{modelResolved}</dd>
							<dt>{t("receiptTools")}</dt>
							<dd data-projects-receipt-tools="">
								{receipt?.tools !== undefined
									? t("receiptToolsAdvisory", receipt.tools.names.join(", "))
									: isUpdate && hasRole
										? t("receiptToolsNotSentOnUpdate")
										: route === undefined || !hasRole
											? t("receiptNotRecorded")
											: t("receiptToolsInherit")}
							</dd>
							<dt>{t("receiptSkills")}</dt>
							<dd data-projects-receipt-skills="">
								{receipt?.skills !== undefined
									? t("receiptSkillsGuidance", receipt.skills.names.join(", "))
									: isUpdate && hasRole
										? t("receiptSkillsLaterTurns")
										: route === undefined || !hasRole
											? t("receiptNotRecorded")
											: t("receiptSkillsNone")}
								{receipt?.skills === undefined ? null : (
									<span className={styles.receiptNote}>{t("receiptSkillsNote")}</span>
								)}
							</dd>
							<dt>{t("receiptPlaybook")}</dt>
							<dd>
								{receipt?.playbook === true
									? t("receiptPlaybookAppended")
									: isUpdate && hasRole
										? t("receiptPlaybookNotAppendedOnUpdate")
										: route === undefined || !hasRole
											? t("receiptNotRecorded")
											: t("receiptPlaybookNone")}
							</dd>
							<dt>{t("receiptLocation")}</dt>
							<dd>
								{shownLocation === undefined
									? t("receiptUnknown")
									: `${shownLocation.machine}: ${shownLocation.folder}`}
							</dd>
							<dt>{t("receiptWorktree")}</dt>
							<dd data-projects-receipt-worktree="">
								{worktree === undefined
									? t("receiptWorktreeNone")
									: `${worktree.state} — ${worktree.folder}${worktree.machine === undefined ? "" : ` on ${worktree.machine}`}`}
							</dd>
							<dt>{t("receiptWorktreeBranch")}</dt>
							<dd data-projects-receipt-worktree-branch="">
								{worktree === undefined ? t("receiptWorktreeNone") : worktree.branch}
							</dd>
							<dt>{t("receiptBase")}</dt>
							<dd>{worktree === undefined ? t("receiptUnknown") : `${worktree.base} @ ${worktree.baseSha}`}</dd>
							<dt>{t("receiptBranch")}</dt>
							<dd data-projects-receipt-branch="">{t("receiptBranchUnknown")}</dd>
							<dt>{t("receiptCommit")}</dt>
							<dd data-projects-receipt-commit="">{t("receiptCommitUnknown")}</dd>
						</dl>
					</section>
					<section className={styles.receiptSection} data-projects-receipt-section="result">
						<h4 className={styles.receiptHeading}>{t("receiptResult")}</h4>
						<dl className={styles.receiptGrid}>
							<dt>{t("receiptVerification")}</dt>
							<dd data-projects-receipt-verification="" data-verdict={verdict}>
								<span>{verdictWords}</span>
								{verified === undefined ? null : (
									<span className={styles.receiptEvidence}>{verified.evidence}</span>
								)}
							</dd>
							<dt>{t("receiptReviewRequest")}</dt>
							<dd>
								{receipt?.review === undefined
									? t("receiptNoReview")
									: `${t(
											"receiptReviewRequested",
											receipt.review.by === undefined ? undefined : author(receipt.review.by),
										)} · ${timeWords(receipt.review.at)}`}
							</dd>
						</dl>
						<div className={styles.receiptSubsection}>
							<span className={styles.receiptSubheading}>{t("receiptChecks")}</span>
							{pulls.length === 0 ? (
								<span className={styles.receiptUnknown}>{t("receiptNoChecks")}</span>
							) : (
								<ul className={styles.receiptList}>
									{pulls.map((pull) => (
										<li key={pull.url}>
											<a href={pull.url} rel="noreferrer" target="_blank">
												#{pull.number}
											</a>{" "}
											{pullWords(pull)}
										</li>
									))}
								</ul>
							)}
						</div>
						<div className={styles.receiptSubsection} data-projects-receipt-files="">
							<span className={styles.receiptSubheading}>{t("receiptFiles")}</span>
							{files.length === 0 ? (
								<span className={styles.receiptUnknown}>{t("receiptNoFiles")}</span>
							) : (
								<ul className={styles.receiptList}>
									{files.map((file) =>
										onFile === undefined ? (
											<li key={file.path}>{file.path}</li>
										) : (
											<li key={file.path}>
												<button
													className={styles.receiptLink}
													onClick={() => onFile(file)}
													title={file.path}
													type="button"
												>
													{file.path}
												</button>
											</li>
										),
									)}
								</ul>
							)}
						</div>
						<div className={styles.receiptSubsection}>
							<span className={styles.receiptSubheading}>{t("receiptPulls")}</span>
							{pulls.length === 0 ? (
								<span className={styles.receiptUnknown}>{t("receiptNoPulls")}</span>
							) : (
								<ul className={styles.receiptList}>
									{pulls.map((pull) => (
										<li key={pull.url}>
											<a href={pull.url} rel="noreferrer" target="_blank">
												{pull.url}
											</a>{" "}
											— {pullWords(pull)}
										</li>
									))}
								</ul>
							)}
						</div>
					</section>
					<section className={styles.receiptSection} data-projects-receipt-section="action">
						<h4 className={styles.receiptHeading}>{t("receiptAction")}</h4>
						<p className={styles.receiptAction} data-projects-receipt-action={action}>
							{t(ACTIONS[action])}
							{hold?.reason === undefined ? null : ` — ${hold.reason}`}
						</p>
					</section>
				</section>
			) : null}
		</div>
	);
}
