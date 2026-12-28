// Notices the conductor raises for people in the session (budget warning/exhausted, task failed, validation
// failed, compaction failed, recovery findings, objective complete), filtered by observability.notifyOn. Pure over the
// snapshot and journal: the panel, the pill warning and status use the same list.

import type { ConductorConfigShape, ConductorEvent, MetricsRecord, StateRecord } from "./types.ts";

export type NoticeEvent =
	| "budgetWarning"
	| "budgetExhausted"
	| "taskFailed"
	| "validationFailed"
	| "compactionFailed"
	| "objectiveComplete"
	| "recoveryFindings";

export type NoticeSeverity = "info" | "warning" | "error";

export type ConductorNotice = {
	readonly id: string;
	readonly event: NoticeEvent;
	readonly severity: NoticeSeverity;
	readonly message: string;
	readonly at: number;
	readonly taskId?: string;
};

export type NoticeInput = {
	readonly config: ConductorConfigShape;
	readonly state: Pick<StateRecord, "phase" | "updatedAt">;
	readonly metrics?: Pick<MetricsRecord, "budgetWarned">;
	readonly events: readonly ConductorEvent[];
	readonly limit?: number;
};

function strings(value: unknown): string[] {
	return Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : [];
}

function findingsCount(value: unknown): number {
	return Array.isArray(value) ? value.length : 0;
}

/**
 * The notices in effect, newest last, filtered by `observability.notifyOn`. Task-scoped failures keep the newest
 * notice per (event, taskId) so one failing task does not flood the list; budget warning/exhausted and recovery
 * notices keep the newest one per event.
 */
export function noticesFor(input: NoticeInput): ConductorNotice[] {
	const flags = input.config.observability.notifyOn;
	const found = new Map<string, ConductorNotice>();
	const put = (notice: ConductorNotice): void => {
		const key = notice.taskId === undefined ? notice.event : `${notice.event}:${notice.taskId}`;
		const previous = found.get(key);
		if (previous === undefined || previous.at <= notice.at) found.set(key, notice);
	};
	const events = input.events.slice(-300);
	for (const event of events) {
		const data = event.data ?? {};
		switch (event.type) {
			case "budget.warning": {
				if (!flags.budgetWarning) break;
				const warnings = strings(data.warnings);
				put({
					id: `notice-${event.seq}`,
					event: "budgetWarning",
					severity: "warning",
					message:
						warnings.length > 0
							? `Budget warning: ${warnings.join("; ")}`
							: "A budget is nearing its configured limit.",
					at: event.at,
					...(event.taskId === undefined ? {} : { taskId: event.taskId }),
				});
				break;
			}
			case "budget.exhausted": {
				if (!flags.budgetExhausted) break;
				const reasons = strings(data.reasons);
				put({
					id: `notice-${event.seq}`,
					event: "budgetExhausted",
					severity: "error",
					message:
						reasons.length > 0
							? `Budget exhausted: ${reasons.join("; ")}`
							: "A budget is exhausted and work is suspended.",
					at: event.at,
					...(event.taskId === undefined ? {} : { taskId: event.taskId }),
				});
				break;
			}
			case "task.failed": {
				if (!flags.taskFailed) break;
				put({
					id: `notice-${event.seq}`,
					event: "taskFailed",
					severity: "error",
					message: `${event.taskId ?? "A task"} failed${event.agent ? ` (${event.agent})` : ""}.`,
					at: event.at,
					...(event.taskId === undefined ? {} : { taskId: event.taskId }),
				});
				break;
			}
			case "validation.failed": {
				if (!flags.validationFailed) break;
				const notes = strings(data.reasons ?? data.notes ?? data.evidence);
				put({
					id: `notice-${event.seq}`,
					event: "validationFailed",
					severity: "warning",
					message: `${event.taskId ?? "A task"} did not pass validation${notes.length > 0 ? `: ${notes.slice(0, 2).join("; ")}` : "."}`,
					at: event.at,
					...(event.taskId === undefined ? {} : { taskId: event.taskId }),
				});
				break;
			}
			case "compaction.failed": {
				if (!flags.compactionFailed) break;
				const error = typeof data.error === "string" ? data.error : undefined;
				put({
					id: `notice-${event.seq}`,
					event: "compactionFailed",
					severity: "error",
					message: `Compaction failed${error === undefined ? "." : `: ${error}`}`,
					at: event.at,
					...(event.taskId === undefined ? {} : { taskId: event.taskId }),
				});
				break;
			}
			case "recovery.completed": {
				if (!flags.recoveryFindings) break;
				const findings = findingsCount(data.findings);
				if (findings === 0) break;
				put({
					id: `notice-${event.seq}`,
					event: "recoveryFindings",
					severity: "warning",
					message: `Recovery found ${findings} issue${findings === 1 ? "" : "s"}. Open the panel or run recover for details.`,
					at: event.at,
					...(event.taskId === undefined ? {} : { taskId: event.taskId }),
				});
				break;
			}
			case "task.completed": {
				if (!flags.objectiveComplete || input.state.phase !== "complete") break;
				put({
					id: `notice-${event.seq}`,
					event: "objectiveComplete",
					severity: "info",
					message: "The objective is complete: every task passed verified validation.",
					at: event.at,
					...(event.taskId === undefined ? {} : { taskId: event.taskId }),
				});
				break;
			}
			default:
				break;
		}
	}
	if (
		flags.objectiveComplete &&
		input.state.phase === "complete" &&
		![...found.values()].some((n) => n.event === "objectiveComplete")
	) {
		found.set("objectiveComplete", {
			id: "notice-objective-complete",
			event: "objectiveComplete",
			severity: "info",
			message: "The objective is complete: every task passed verified validation.",
			at: input.state.updatedAt,
		});
	}
	const list = [...found.values()].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
	return list.slice(-(input.limit ?? 20));
}
