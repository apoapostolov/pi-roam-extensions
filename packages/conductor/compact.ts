// Durable compaction as a recoverable transaction (spec §12–§14): persist the state and a versioned checkpoint, record
// the start, invoke Durable's own summarization with the conductor's instructions, verify the summary was admitted,
// reconcile the running tasks, record the completion and release the checkpoint lock. The prompt section in worker.ts
// is what reconstructs the operational context after every compaction; this module keeps the durable side honest.

import { type Context, invalid } from "@earendil-works/pi-roam/v1";
import type { ConversationId } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { estimateTokens } from "./budget.ts";
import { DEFAULT_POLICY, resolveConfig } from "./config.ts";
import { dependencyState, leaseExpired } from "./graph.ts";
import type { Snapshot, Store } from "./store.ts";
import type { MetricsRecord, PendingCompaction, PolicyShape, Task } from "./types.ts";

/** What the `compact` tool takes (spec §12). */
export type CompactArgs = {
	readonly instructions?: string;
	readonly preserve_topics?: readonly string[];
	readonly checkpoint_id?: string;
};

/** What the `compact` tool answers. */
export type CompactOutcome = {
	readonly compacted: boolean;
	readonly checkpointId: string;
	readonly tokensBefore: number;
	readonly instructions: string;
	readonly reason?: string;
};

/** A conversation's context as the budget counts it: an approximate token size and its head marker. */
export type ContextObservation = { readonly tokens: number; readonly headBefore: number | null };

/** Estimates a conversation's context tokens (four characters to a token; documented approximation) and reads its head. */
export async function observeContext(
	open: OpenHarness,
	conversationId: ConversationId,
	context: Context,
	charsPerToken = 4,
): Promise<ContextObservation | null> {
	try {
		const conversation = await open.durable.conversation(conversationId, context);
		if (conversation === undefined) return null;
		const view = await conversation.context(context);
		return {
			tokens: estimateTokens(JSON.stringify(view.messages), charsPerToken),
			headBefore: view.head?.id ?? null,
		};
	} catch {
		return null;
	}
}

/** The instructions sent to Durable's summarizer: the call's own (else the project's default) plus preserved topics. */
export function composeInstructions(
	args: CompactArgs,
	defaults?: { readonly instructions: string; readonly preserveTopics: readonly string[] },
): string {
	const parts: string[] = [];
	const explicit = args.instructions !== undefined && args.instructions.trim() !== "" ? args.instructions.trim() : "";
	const fallback = defaults?.instructions?.trim() ?? "";
	const focus = explicit !== "" ? explicit : fallback;
	if (focus !== "") parts.push(focus);
	const sourceTopics = args.preserve_topics !== undefined ? args.preserve_topics : (defaults?.preserveTopics ?? []);
	const topics = sourceTopics.map((one) => one.trim()).filter((one) => one !== "");
	if (topics.length > 0) parts.push(`Preserve above all: ${topics.join("; ")}.`);
	parts.push(
		"Keep: the original objective and its acceptance criteria, critical user constraints, current architectural decisions, unresolved work and validation failures, active agent names and task ids, and the immediate next actions. The authoritative task graph and state live in .conductor and are reinjected separately; do not invent state.",
	);
	return parts.join("\n\n");
}

/**
 * Settles a pending compaction once the new summary has been placed (its head marker differs from the one before):
 * records `compaction.completed` with the size before and after, clears the pending mark and renews the views. Does
 * nothing while the summary is not placed yet; never throws (a read failure leaves it pending).
 */
export async function settlePendingCompaction(
	store: Store,
	open: OpenHarness,
	conversationId: ConversationId,
	context: Context,
	now: number,
): Promise<MetricsRecord | null> {
	try {
		const metrics = await store.readMetrics();
		const pending = metrics.pendingCompaction;
		if (pending === null) return metrics;
		const observed = await observeContext(open, conversationId, context);
		if (observed === null || observed.headBefore === null || observed.headBefore === pending.headBefore)
			return metrics;
		return store.withLock(
			"compaction-settle",
			now,
			async () => {
				const fresh = await store.readMetrics();
				if (fresh.pendingCompaction === null) return fresh;
				const tokensAfter = observed.tokens;
				const next: MetricsRecord = {
					...fresh,
					pendingCompaction: null,
					lastCompaction: {
						checkpointId: pending.checkpointId,
						at: now,
						tokensBefore: pending.tokensBefore,
						tokensAfter,
					},
					counters: { ...fresh.counters, compactions_completed: fresh.counters.compactions_completed + 1 },
				};
				await store.appendUsage({
					at: now,
					type: "compaction.completed",
					checkpoint: pending.checkpointId,
					tokensBefore: pending.tokensBefore,
					tokensAfter,
				});
				const counted = await store.appendEvent(
					{
						type: "compaction.completed",
						checkpoint: pending.checkpointId,
						data: { tokensBefore: pending.tokensBefore, tokensAfter, reason: pending.reason },
					},
					now,
					next,
				);
				const snap = await store.load().catch(() => null);
				if (snap !== null) {
					await store.writeViews(
						snap.state,
						snap.config,
						snap.tasks,
						snap.agents,
						counted.metrics,
						snap.knowledge,
						snap.checkpoint,
					);
				}
				return counted.metrics;
			},
			{ waitMs: 600, ttlMs: 10_000 },
		);
	} catch {
		return null;
	}
}

/** What one automatic compaction (its hook) persisted before the summary: a checkpoint and the pending mark. */
export type CompactionStart = {
	readonly checkpointId: string;
	readonly tokensBefore: number;
	readonly reason: string;
	readonly headBefore: number | null;
};

/**
 * Records the start of an automatic compaction from Durable's `beforeCompact` hook: when the `compact` tool already
 * set the pending mark (by `"tool"`) this does nothing; otherwise it writes a checkpoint, the pending mark and the
 * `compaction.started` event. Never throws (the hook must not block compaction).
 */
export async function noteAutomaticCompaction(
	store: Store,
	input: { readonly reason: string; readonly messages: readonly unknown[]; readonly headBefore: number | null },
	now: number,
): Promise<CompactionStart | null> {
	try {
		if (!(await store.initialized())) return null;
		const initial = await store.readMetrics();
		if (initial.pendingCompaction !== null) return null;
		return await store.withLock(
			"compaction-hook",
			now,
			async () => {
				const snap = await store.load();
				const metrics = await store.readMetrics();
				if (metrics.pendingCompaction !== null) return null;
				const tokensBefore = estimateTokens(JSON.stringify(input.messages));
				const checkpoint = await store.writeCheckpoint(
					{
						note: `before automatic compaction (${input.reason})`,
						state: { ...snap.state, updatedAt: now },
						config: snap.config,
						tasks: snap.tasks,
						agents: snap.agents,
						metrics,
					},
					now,
				);
				const pending: PendingCompaction = {
					checkpointId: checkpoint.checkpointId,
					startedAt: now,
					tokensBefore,
					reason: input.reason,
					headBefore: input.headBefore,
					by: "auto",
				};
				const counted = await store.appendEvent(
					{
						type: "compaction.started",
						checkpoint: checkpoint.checkpointId,
						data: { reason: input.reason, tokensBefore },
					},
					now,
					{ ...metrics, pendingCompaction: pending },
				);
				await store.writeViews(
					snap.state,
					snap.config,
					snap.tasks,
					snap.agents,
					counted.metrics,
					snap.knowledge,
					snap.checkpoint,
				);
				return {
					checkpointId: checkpoint.checkpointId,
					tokensBefore,
					reason: input.reason,
					headBefore: input.headBefore,
				};
			},
			{ waitMs: 200, ttlMs: 60_000 },
		);
	} catch {
		return null;
	}
}

/** Reconciles the RUNNING tasks against their leases after a compaction (spec §13 step 10). */
function reconcileActive(tasks: readonly Task[], now: number): Task[] {
	return tasks.map((task) => {
		if (task.status !== "RUNNING") return task;
		if (task.lease !== null && leaseExpired(task, now)) {
			return {
				...task,
				lease: null,
				lastFailure: "lease expired during compaction; kept for explicit reconciliation",
				updatedAt: now,
			};
		}
		return task;
	});
}

/**
 * Runs the transactional compaction for the `compact` tool. Requires the conductor to be initialised and `open` to
 * be the session's harness. Holds the state lock for the whole protocol (steps 1–12) and releases it in `finally`.
 * Throws `invalid("args", ...)` when Durable refuses or fails the compaction.
 */
export async function runCompaction(input: {
	readonly store: Store;
	readonly open: OpenHarness;
	readonly conversationId: ConversationId;
	readonly args: CompactArgs;
	readonly context: Context;
	readonly now: number;
	readonly policy?: PolicyShape;
}): Promise<CompactOutcome> {
	const { store, open, conversationId, args, context, now } = input;
	await store.requireInit();
	const release = await store.acquireLock("compact", now, { ttlMs: 10 * 60_000, waitMs: 3_000 });
	try {
		// Steps 1-6: under the lock, persist state, active agents and blockers, write the checkpoint, record the start.
		const snap = await store.load();
		const effective = resolveConfig(snap.config, input.policy ?? DEFAULT_POLICY).config;
		const instructions = composeInstructions(args, effective.context.compaction);
		if (snap.metrics.pendingCompaction !== null) {
			throw invalid(
				"args",
				"conductor: a compaction is already pending; wait for it to settle before starting another",
			);
		}
		const conversation = await open.durable.conversation(conversationId, context);
		if (conversation === undefined) throw invalid("args", "conductor: no conversation here to compact");
		const observed = await observeContext(open, conversationId, context);
		const tokensBefore = observed?.tokens ?? 0;
		const headBefore = observed?.headBefore ?? null;
		const reconciled = reconcileActive(snap.tasks, now);
		const checkpoint = await store.writeCheckpoint(
			{
				...(args.checkpoint_id === undefined ? {} : { checkpointId: args.checkpoint_id }),
				note: "before compaction",
				state: { ...snap.state, updatedAt: now },
				config: snap.config,
				tasks: reconciled,
				agents: snap.agents,
				metrics: snap.metrics,
			},
			now,
		);
		const pending: PendingCompaction = {
			checkpointId: checkpoint.checkpointId,
			startedAt: now,
			tokensBefore,
			reason: "manual",
			headBefore,
			by: "tool",
		};
		const started = await store.appendEvent(
			{ type: "compaction.started", checkpoint: checkpoint.checkpointId, data: { reason: "manual", tokensBefore } },
			now,
			{ ...snap.metrics, pendingCompaction: pending },
		);
		await store.saveTasks(
			reconciled.filter((task, index) => JSON.stringify(task) !== JSON.stringify(snap.tasks[index])),
		);
		await store.writeViews(snap.state, snap.config, reconciled, snap.agents, started.metrics, snap.knowledge, {
			checkpointId: checkpoint.checkpointId,
			seq: checkpoint.seq,
			tasks: reconciled.length,
			at: now,
		});
		// Step 7: invoke Durable's compaction (its beforeCompact hook sees the pending mark and does nothing more).
		let taskId: Awaited<ReturnType<typeof conversation.compact>>;
		try {
			taskId = await conversation.compact(instructions, context);
		} catch (error) {
			await failPending(
				store,
				snap,
				reconciled,
				checkpoint.checkpointId,
				String((error as Error).message ?? error),
				now,
			);
			throw invalid("args", `conductor: the compaction could not start: ${(error as Error).message ?? error}`);
		}
		// Step 8: verify the runtime compaction completed.
		const settled = await open.durable.waitForTask(taskId, context);
		const outcome = settled.state.outcome;
		if (outcome.status !== "completed") {
			const message =
				outcome.status === "failed"
					? outcome.error.message
					: outcome.status === "faulted"
						? "the compaction task faulted"
						: outcome.status === "orphaned"
							? outcome.reason
							: "the compaction was stopped";
			await failPending(store, snap, reconciled, checkpoint.checkpointId, message, now);
			if (outcome.status === "aborted") {
				return {
					compacted: false,
					checkpointId: checkpoint.checkpointId,
					tokensBefore,
					instructions,
					reason: "aborted",
				};
			}
			throw invalid("args", `conductor: the compaction failed: ${message}`);
		}
		const result = outcome.result;
		if (result.entryId === undefined && result.submissionId === undefined) {
			// Nothing was compacted (nothing to cut, or a hook declined): clear the pending mark.
			await clearPending(store, snap, reconciled, checkpoint.checkpointId, now);
			return {
				compacted: false,
				checkpointId: checkpoint.checkpointId,
				tokensBefore,
				instructions,
				reason: "nothing to compact yet",
			};
		}
		// Step 9-12: the summary is admitted as a write submission placed at the next boundary; the prompt section
		// reinjects the state before the next request, and the settlement records the verified completion.
		const metricsNow = await store.readMetrics();
		const counted = await store.appendEvent(
			{
				type: "compaction.summary_admitted",
				checkpoint: checkpoint.checkpointId,
				data: { submissionId: result.submissionId ?? null, entryId: result.entryId ?? null },
			},
			now,
			metricsNow,
		);
		const snapNow = await store.load();
		await store.writeViews(
			snapNow.state,
			snapNow.config,
			snapNow.tasks,
			snapNow.agents,
			counted.metrics,
			snapNow.knowledge,
			snapNow.checkpoint,
		);
		await reconcileAfterCompaction(store, now);
		return { compacted: true, checkpointId: checkpoint.checkpointId, tokensBefore, instructions };
	} finally {
		await release();
	}
}

/** Clears the pending mark on a failed compaction, counts it failed and records the event. Caller holds the lock. */
async function failPending(
	store: Store,
	snap: Snapshot,
	tasks: readonly Task[],
	checkpointId: string,
	message: string,
	now: number,
): Promise<void> {
	try {
		const metrics = await store.readMetrics();
		const next: MetricsRecord = {
			...metrics,
			pendingCompaction: null,
			counters: { ...metrics.counters, compactions_failed: metrics.counters.compactions_failed + 1 },
		};
		const counted = await store.appendEvent(
			{ type: "compaction.failed", checkpoint: checkpointId, data: { error: message } },
			now,
			next,
		);
		await store.appendUsage({ at: now, type: "compaction.failed", checkpoint: checkpointId, error: message });
		await store.writeViews(
			snap.state,
			snap.config,
			tasks,
			snap.agents,
			counted.metrics,
			snap.knowledge,
			snap.checkpoint,
		);
	} catch {
		// Recovery clears a pending mark left behind.
	}
}

/** Clears the pending mark when nothing was compacted. Caller holds the lock. */
async function clearPending(
	store: Store,
	snap: Snapshot,
	tasks: readonly Task[],
	checkpointId: string,
	now: number,
): Promise<void> {
	const metrics = await store.readMetrics();
	const counted = await store.appendEvent({ type: "compaction.nothing", checkpoint: checkpointId }, now, {
		...metrics,
		pendingCompaction: null,
	});
	await store.writeViews(
		snap.state,
		snap.config,
		tasks,
		snap.agents,
		counted.metrics,
		snap.knowledge,
		snap.checkpoint,
	);
}

/** Step 10: after the summary is admitted, confirm no running task lost its agent or lease. Caller holds the lock. */
async function reconcileAfterCompaction(store: Store, now: number): Promise<void> {
	try {
		const snap = await store.load();
		const changed: Task[] = [];
		for (const task of snap.tasks) {
			if (task.status === "RUNNING" && task.assignedAgent === null) {
				changed.push({
					...task,
					status: "READY",
					lastFailure: "running task lost its agent during compaction",
					updatedAt: now,
				});
			} else if (task.status === "PENDING" && dependencyState(snap.tasks, task) === "satisfied") {
				changed.push({ ...task, status: "READY", updatedAt: now });
			}
		}
		if (changed.length > 0) {
			await store.saveTasks(changed);
			const metrics = await store.readMetrics();
			for (const task of changed) {
				await store.appendEvent(
					{ type: "task.reconciled", taskId: task.id, data: { status: task.status } },
					now,
					metrics,
				);
			}
		}
	} catch {
		// Best-effort reconcile; recovery fixes anything left.
	}
}
