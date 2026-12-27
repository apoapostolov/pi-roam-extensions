// The Proceed button under a finished answer, ported from Tucano: a reply that offers one action in words ("say the
// word and I'll…") gets a one-click Proceed button. A click sends the approval into the conversation as a task (the
// agent goes ahead and brings back the result), and the button stays as its Approved state, remembered per answer.

import { Button } from "@earendil-works/elanor-react";
import { type SessionId, uuidv7, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { CheckIcon, ErrorLine, useAction, useHeld, useMessages, usePageView } from "@earendil-works/pi-roam/v1/web";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { AnswerFootProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useMemo, useState } from "react";
import styles from "./ask-next.module.css";
import { messages } from "./messages.ts";
import { oneActionProposal, proceedPrompt } from "./proceed.ts";
import { useAskNextSettings } from "./use-settings.ts";

/** What the agent conversation's hold reads: nothing, only its Send grant. */
const NO_READ = [] as const;

const STORE_PREFIX = "apo.ask-next.proceeded:";
const REMEMBERED_MAX = 200;

/** The Proceed button: a primary check button, and its disabled Approved state once clicked. */
export function ProceedButton({
	done,
	pending = false,
	onApprove,
}: {
	readonly done: boolean;
	readonly pending?: boolean;
	readonly onApprove: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		<Button
			aria-label={done ? t("proceedApproved") : t("proceedAria")}
			data-proceed-button=""
			disabled={done || pending}
			hierarchy="primary"
			iconStart={<CheckIcon />}
			onClick={done ? undefined : onApprove}
			pending={pending}
			type="button"
		>
			{done ? t("proceedApproved") : t("proceed")}
		</Button>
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
	const [done, setDone] = useState(() => remembered(session, answerKey));
	useEffect(() => setDone(remembered(session, answerKey)), [session, answerKey]);
	if (settings?.proceed !== true || proposal === undefined) return null;
	// Without Send (not yours to send, or the conversation isn't held yet) and not yet approved, nothing to click.
	if (!done && sender === undefined) return null;
	const approve = () => {
		if (done || sender === undefined || action.pending) return;
		setDone(true);
		remember(session, answerKey);
		void action
			.overlap((ctx) =>
				sender.submit({ parts: [proceedPrompt(proposal.paragraph)], whenBusy: "steer", requestId: uuidv7() }, ctx),
			)
			.then((result) => {
				if (result.kind === "done") return;
				// Refused or failed: the button comes back so the person may try again.
				forget(session, answerKey);
				setDone(false);
			});
	};
	return (
		<div className={styles.proceed} data-proceed="">
			<ProceedButton done={done} onApprove={approve} pending={action.pending} />
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</div>
	);
}

/** The storage key of `session`'s approved answer keys. */
function storeKey(session: SessionId): string {
	return STORE_PREFIX + session;
}

/** The answer keys approved in `session` before, as this browser remembers them. */
function approvedKeys(session: SessionId): string[] {
	if (typeof localStorage === "undefined") return [];
	try {
		const raw = localStorage.getItem(storeKey(session));
		const parsed: unknown = raw === null ? [] : JSON.parse(raw);
		return Array.isArray(parsed) ? parsed.filter((one): one is string => typeof one === "string") : [];
	} catch {
		// Storage unavailable or holding something else: nothing remembered, the button still works.
		return [];
	}
}

/** Whether `answerKey` was approved in `session` before. */
function remembered(session: SessionId, answerKey: string): boolean {
	return approvedKeys(session).includes(answerKey);
}

/** Remembers `answerKey` as approved in `session`, keeping the newest ones. */
function remember(session: SessionId, answerKey: string): void {
	const kept = approvedKeys(session).filter((one) => one !== answerKey);
	try {
		localStorage.setItem(storeKey(session), JSON.stringify([...kept, answerKey].slice(-REMEMBERED_MAX)));
	} catch {
		// Storage unavailable: the approval was sent; only the Approved state across reloads is lost.
	}
}

/** Forgets `answerKey` (its approval failed to send), so the button offers again. */
function forget(session: SessionId, answerKey: string): void {
	const kept = approvedKeys(session).filter((one) => one !== answerKey);
	try {
		localStorage.setItem(storeKey(session), JSON.stringify(kept));
	} catch {
		// Storage unavailable: nothing to forget.
	}
}
