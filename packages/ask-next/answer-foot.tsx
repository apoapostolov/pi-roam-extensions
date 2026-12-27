// The Proceed buttons under a finished answer, ported from Tucano: a reply that offers one action in words ("say the
// word and I'll…") gets a one-click Proceed button and a Propose alternative button beside it. A click sends the
// approval (or the request for a different solution) into the conversation as a task, and the row stays as its
// Approved or Alternative proposed state, remembered per answer.

import { Button } from "@earendil-works/elanor-react";
import { type SessionId, uuidv7, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { CheckIcon, ErrorLine, useAction, useHeld, useMessages, usePageView } from "@earendil-works/pi-roam/v1/web";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { AnswerFootProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useMemo, useState } from "react";
import styles from "./ask-next.module.css";
import { messages } from "./messages.ts";
import { alternativePrompt, oneActionProposal, proceedPrompt } from "./proceed.ts";
import { useAskNextSettings } from "./use-settings.ts";

/** What the agent conversation's hold reads: nothing, only its Send grant. */
const NO_READ = [] as const;

const STORE_PREFIX = "apo.ask-next.proceeded:";
const REMEMBERED_MAX = 200;

/** The two choices a one-action proposal offers: go ahead, or ask for a different solution. */
export type ProceedChoice = "proceed" | "alternative";

/**
 * The Proceed row: the unfilled Proceed and Propose alternative buttons, and the disabled Approved or Alternative
 * proposed state once one was chosen.
 */
export function ProceedActions({
	choice,
	error,
	onChoose,
}: {
	readonly choice: ProceedChoice | null;
	readonly error?: string | undefined;
	readonly onChoose: (choice: ProceedChoice) => void;
}) {
	const { t } = useMessages(messages);
	if (choice !== null) {
		const label = choice === "alternative" ? t("proceedAlternativeProposed") : t("proceedApproved");
		const alternative = choice === "alternative";
		return (
			<div className={styles.proceed} data-proceed="">
				<Button
					aria-label={label}
					className={alternative ? `${styles.proceedButton} ${styles.proceedAlternative}` : styles.proceedButton}
					data-proceed-button=""
					data-proceed-choice={choice}
					disabled
					hierarchy={alternative ? "tertiary" : "secondary"}
					iconStart={alternative ? undefined : <CheckIcon />}
					semantic="neutral"
					title={label}
					type="button"
				>
					{label}
				</Button>
				{error === undefined ? null : <ErrorLine text={error} />}
			</div>
		);
	}
	return (
		<div className={styles.proceed} data-proceed="">
			<Button
				aria-label={t("proceedAria")}
				className={styles.proceedButton}
				data-proceed-button=""
				hierarchy="secondary"
				iconStart={<CheckIcon />}
				onClick={() => onChoose("proceed")}
				title={t("proceedAria")}
				type="button"
			>
				{t("proceed")}
			</Button>
			<Button
				aria-label={t("proceedAlternativeAria")}
				className={`${styles.proceedButton} ${styles.proceedAlternative}`}
				data-propose-alternative=""
				hierarchy="tertiary"
				onClick={() => onChoose("alternative")}
				semantic="neutral"
				title={t("proceedAlternativeAria")}
				type="button"
			>
				{t("proceedAlternative")}
			</Button>
			{error === undefined ? null : <ErrorLine text={error} />}
		</div>
	);
}

/**
 * The page's AnswerFoot: the Proceed row when the answer offers one action in words and the Proceed setting is on at
 * the session's place, then the built-in foot (Copy, Quote and the time) as it was.
 */
export function AnswerFootWithProceed(props: AnswerFootProps) {
	const page = usePageView();
	const workspace = page.kind === "app" || page.kind === "target" ? page.target?.workspace : undefined;
	const BuiltIn = props.BuiltIn;
	return (
		<>
			{workspace === undefined ? null : (
				<ProceedOffer
					answerKey={props.answer.key}
					markdown={props.answer.markdown}
					session={workspace as SessionId}
				/>
			)}
			<BuiltIn {...props} />
		</>
	);
}

/** One answer's Proceed offer: detected from its words, sent into the session's main conversation. */
function ProceedOffer({
	session,
	markdown,
	answerKey,
}: {
	readonly session: SessionId;
	readonly markdown: string;
	readonly answerKey: string;
}) {
	const settings = useAskNextSettings(session as unknown as WorkspaceId);
	const main = useMainConversation(session);
	const conversation = main.kind === "ready" ? main.main : undefined;
	const feed = useHeld(AgentConversation, conversation === undefined ? undefined : { session, conversation }, NO_READ);
	const sender = feed.kind === "ready" ? feed.held.can.send : undefined;
	const action = useAction(feed.kind === "ready" ? feed.held : undefined);
	const proposal = useMemo(() => oneActionProposal(markdown), [markdown]);
	const [choice, setChoice] = useState<ProceedChoice | null>(() => rememberedChoice(session, answerKey));
	useEffect(() => setChoice(rememberedChoice(session, answerKey)), [session, answerKey]);
	if (settings?.proceed !== true || proposal === undefined) return null;
	// Without Send (not yours to send, or the conversation isn't held yet) and not yet chosen, nothing to click.
	if (choice === null && sender === undefined) return null;
	const choose = (chosen: ProceedChoice) => {
		if (choice !== null || sender === undefined || action.pending) return;
		setChoice(chosen);
		remember(session, answerKey, chosen);
		const task = chosen === "alternative" ? alternativePrompt(proposal.paragraph) : proceedPrompt(proposal.paragraph);
		void action
			.overlap((ctx) => sender.submit({ parts: [task], whenBusy: "steer", requestId: uuidv7() }, ctx))
			.then((result) => {
				if (result.kind === "done") return;
				// Refused or failed: the buttons come back so the person may try again.
				forget(session, answerKey);
				setChoice(null);
			});
	};
	return <ProceedActions choice={choice} error={action.error} onChoose={choose} />;
}

/** The storage key of `session`'s approved answer keys. */
function storeKey(session: SessionId): string {
	return STORE_PREFIX + session;
}

/** The choices made in `session` before, as this browser remembers them. Older lists of keys count as Proceed. */
function chosenAnswers(session: SessionId): Record<string, ProceedChoice> {
	if (typeof localStorage === "undefined") return {};
	try {
		const raw = localStorage.getItem(storeKey(session));
		if (raw === null) return {};
		const parsed: unknown = JSON.parse(raw);
		if (Array.isArray(parsed)) {
			const migrated: Record<string, ProceedChoice> = {};
			for (const key of parsed) if (typeof key === "string") migrated[key] = "proceed";
			return migrated;
		}
		if (parsed === null || typeof parsed !== "object") return {};
		const chosen: Record<string, ProceedChoice> = {};
		for (const [key, value] of Object.entries(parsed)) {
			if (value === "proceed" || value === "alternative") chosen[key] = value;
		}
		return chosen;
	} catch {
		// Storage unavailable or holding something else: nothing remembered, the buttons still work.
		return {};
	}
}

/** Which choice `answerKey` was given in `session` before, when this browser remembers it. */
function rememberedChoice(session: SessionId, answerKey: string): ProceedChoice | null {
	return chosenAnswers(session)[answerKey] ?? null;
}

/** Remembers `answerKey`'s choice in `session`, keeping the newest ones. */
function remember(session: SessionId, answerKey: string, choice: ProceedChoice): void {
	const chosen = chosenAnswers(session);
	delete chosen[answerKey];
	chosen[answerKey] = choice;
	const keys = Object.keys(chosen);
	for (const old of keys.slice(0, Math.max(0, keys.length - REMEMBERED_MAX))) delete chosen[old];
	try {
		localStorage.setItem(storeKey(session), JSON.stringify(chosen));
	} catch {
		// Storage unavailable: the choice was sent; only the remembered state across reloads is lost.
	}
}

/** Forgets `answerKey`'s choice (its send failed), so the buttons offer again. */
function forget(session: SessionId, answerKey: string): void {
	const chosen = chosenAnswers(session);
	if (!(answerKey in chosen)) return;
	delete chosen[answerKey];
	try {
		localStorage.setItem(storeKey(session), JSON.stringify(chosen));
	} catch {
		// Storage unavailable: nothing to forget.
	}
}
