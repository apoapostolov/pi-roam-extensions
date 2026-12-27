// The durable idle timer task: one sleeping task per conversation, created after a run answers and cancelled when the
// next run starts. Sleeping keeps the session's worker alive until the deadline and survives a worker or server
// restart; when it wakes, the controller checks that the conversation is still idle, the cache is still warm, and the
// context is over the gate before starting a compaction task and waiting for it.

import type { Context } from "@earendil-works/pi-roam/v1";
import { defineTask, type TaskRuntime } from "@earendil-works/pi-roam/v1/worker";
import { idleCompactPlugin } from "./plugin.ts";
import { IdleCompactDoc } from "./state.ts";

/** What the timer sleeps until: the epoch that scheduled it and the deadline on the harness clock. */
export type IdleCompactTimerInput = { epoch: number; deadline: number };

/** The timer's phases: sleep, check and start a compaction, wait for it, then finish. */
export type IdleCompactTimerState =
	| { phase: "wait" }
	| { phase: "check" }
	| { phase: "compacting"; compactionTaskId: number };

/** What a finished timer reports (for logs and tests). */
export type IdleCompactResult = { outcome: "compacted" | "skipped"; reason?: string };

/** What the timer task calls back into. */
export type IdleTimerController = {
	/** The timer's deadline passed: check the conversation and start a compaction, or complete with a skip reason. */
	timerDue(
		epoch: number,
		runtime: TaskRuntime<IdleCompactTimerInput, IdleCompactTimerState, IdleCompactResult, object>,
		context: Context,
	): Promise<void>;
	/** The compaction task this timer started is terminal: record the ledger and complete. */
	timerCompactionDone(
		epoch: number,
		compactionTaskId: number,
		runtime: TaskRuntime<IdleCompactTimerInput, IdleCompactTimerState, IdleCompactResult, object>,
		context: Context,
	): Promise<void>;
};

/** Builds the timer task definition over `controller` (built per worker facet attempt, so a reload gets a fresh one). */
export function idleCompactTimer(controller: IdleTimerController) {
	return defineTask<IdleCompactTimerInput, IdleCompactTimerState, IdleCompactResult>({
		name: idleCompactPlugin.id("timer"),
		version: 1,
		initial: () => ({ phase: "wait" }),
		phases: {
			wait: (_task, runtime, context) => runtime.sleepUntil(_task.input.deadline, { phase: "check" }, context),
			check: (task, runtime, context) => controller.timerDue(task.input.epoch, runtime, context),
			compacting: (task, runtime, context) =>
				controller.timerCompactionDone(task.input.epoch, task.state.checkpoint.compactionTaskId, runtime, context),
		},
		abort: (_task, runtime, context) =>
			runtime.commit(async (tx) => {
				const doc = await tx.doc(IdleCompactDoc, runtime.conversationId);
				if (doc.timerTaskId === runtime.taskId) {
					doc.timerTaskId = 0;
					doc.deadline = 0;
				}
				return { status: "terminal" as const, outcome: { status: "aborted" as const } };
			}, context),
	});
}
