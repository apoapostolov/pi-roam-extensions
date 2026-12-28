// A thread's report to the orchestrator as plain text: its kind first on one line, so the orchestrator reads what it
// asks of it, then any details under it. Pure: the worker's tool, the prompt, the panel and the tests share it.

import type { Report, ReportKind } from "../../contract.ts";
import type { Thread } from "./threads.ts";

/** What every report's message to the orchestrator opens with. */
export const REPORT_HEAD = "Thread report";

/** The words a report's kind is said with, in the message and in the panel. */
export const REPORT_WORDS: Readonly<Record<ReportKind, string>> = {
	progress: "progress",
	stalled: "stalled",
	problem: "problem",
};

/** The message a report sends the orchestrator: its kind and one line, then what the thread gave as details. */
export function reportText(kind: ReportKind, summary: string, details?: string): string {
	const head = `${REPORT_HEAD} (${REPORT_WORDS[kind]}): ${summary.trim()}`;
	const more = details?.trim() ?? "";
	return more === "" ? head : `${head}\n\n${more}`;
}

/** Whether a thread's last report is one its row flags: stuck or blocked, never one of work going on. */
export function flagged(report: Report | undefined): boolean {
	return report !== undefined && report.kind !== "progress";
}

/**
 * Whether a thread's row shows its last report: a stall or a problem, while the thread has no result to look at yet
 * (one that rests ready or is resolved has said how it stands, so the report is past).
 */
export function flagsRow(thread: Pick<Thread, "group" | "report">): boolean {
	return flagged(thread.report) && thread.group !== "ready" && thread.group !== "resolved";
}
