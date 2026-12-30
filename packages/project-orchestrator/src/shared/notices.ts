// What the Project Orchestrator tells its orchestrator: one shape for every notice it sends as a message, and one
// wording for each kind, so the worker's reports, the server's nudges, room notices and question notices share their
// texts and the project keeps the last ones for the panel.

import { type EpochMs, int, obj, oneOf, opt, type Static, str } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { ReportKind } from "../../contract.ts";
import { reportText } from "./report.ts";

/** The kinds of notice the plugin sends the orchestrator. */
export const NoticeKind = oneOf("report", "nudge", "room", "question", "verify", "review");
export type NoticeKind = Static<typeof NoticeKind>;

/** The longest text of a notice the project keeps: the message sent may be longer (a report's details). */
export const NOTICE_MAX = 400;

/** One notice the project remembers: what was sent to the orchestrator, its kind and its id. */
export const Notice = obj({
	id: str({ max: 160 }),
	kind: NoticeKind,
	conversation: opt(ConversationKey),
	text: str({ max: NOTICE_MAX }),
	at: int<EpochMs>({ min: 0 }),
});
export type Notice = Static<typeof Notice>;

/** The notice a thread's report sends: its kind and line, then any details. */
export function reportNotice(kind: ReportKind, summary: string, details?: string): string {
	return reportText(kind, summary, details);
}

/** The notice the server sends when a thread rested and nothing reached the orchestrator since. */
export function nudgeNotice(name: string): string {
	return `Project Orchestrator notice: the thread "${name}" finished a run and nothing reached you since (it may have been missed while you were away). Open the thread in the Project panel to see what it said.`;
}

/** The notice the server sends once a refused thread can start again. */
export function roomNotice(free: number, limit: number, names: readonly string[]): string {
	const listed = names.map((name) => `"${name}"`).join(", ");
	return `Room is free: ${free} of ${limit} threads run now. Start again the thread(s) you tried before: ${listed}.`;
}

/** The notice the server sends once refused threads can start again because the open-thread limit was turned off. */
export function roomOpenNotice(names: readonly string[]): string {
	const listed = names.map((name) => `"${name}"`).join(", ");
	return `The project's open-thread limit is off now: start again the thread(s) you tried before: ${listed}.`;
}

/** The notice the server sends once queued dispatch intents hold a reserved slot and can be started. */
export function admissionNotice(entries: readonly { readonly name: string; readonly id: string }[]): string {
	const listed = entries.map(({ name, id }) => `"${name}" — start_intent({ id: "${id}" })`).join("; ");
	return `A slot is free again and queued work is admitted: ${listed}. Each reserved slot lasts a short while; start the work with start_intent and do not spawn it again.`;
}

/** The notice the server sends once queued dispatch intents will not start (a prerequisite failed or attempts ran out). */
export function admissionFailedNotice(entries: readonly { readonly name: string; readonly reason: string }[]): string {
	const listed = entries.map(({ name, reason }) => `"${name}" (${reason})`).join("; ");
	return `Queued work failed and will not start: ${listed}. Spawn it again if you still need it.`;
}

/** The notice the server sends once a thread's question to a person is settled. */
export function questionNotice(name: string): string {
	return `Thread "${name}" asked the person a question, and it is settled now (answered or closed): the thread carries on with it. Open the thread to see what was decided.`;
}

/** The notice the server sends when a person asks the orchestrator to review a thread that is ready for review. */
export function reviewNotice(name: string): string {
	return `Project Orchestrator notice: the person asked you to review the thread "${name}" — it is ready for review. Open it in the Project panel, verify its result, and resolve it if it is done (or send it back with what is missing). A failed review takes it out of Ready for review into rework; hold it for the person only if its review needs their attention.`;
}

/** The notice of a verification's verdict, as a line. */
export function verifyNotice(name: string, verdict: "passed" | "failed", evidence: string): string {
	return `Verification of "${name}" ${verdict}: ${evidence}`;
}

/** `text`, cut to what a stored notice keeps. */
export function noticeText(text: string): string {
	return text.length <= NOTICE_MAX ? text : `${text.slice(0, NOTICE_MAX - 1)}…`;
}
