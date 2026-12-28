// The worker-side controller: captures each conversation's last real request (the cached prefix), schedules the idle
// timer after a run answers, starts a background compaction when the conversation is idle, gives it a warm summary
// when the captured prefix still covers what is being compacted, and holds a shared document with the timer epoch,
// pending compaction and ledger. A run that leaves the context over the gate schedules the check at once; below the
// gate the timer sleeps until shortly before the prompt cache expires.

import { BACKGROUND_CONTEXT, type Context, reportError } from "@earendil-works/pi-roam/v1";
import {
	type Api,
	type AssistantMessage,
	type CompactionHooks,
	type CompactionResult,
	CompactionTask,
	type ConversationId,
	defineExtension,
	type Extension,
	type GenerationHooks,
	GenerationTask,
	type Harness,
	type HookApi,
	hook,
	LiveDoc,
	type Message,
	type Model,
	type ModelRef,
	ProviderDoc,
	type RunEnd,
	type RunEndApi,
	recordUsage,
	type TaskId,
	type TaskRuntime,
	type Usage,
} from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { contextSizeOfView } from "./estimate.ts";
import { DEFAULT_IDLE_SETTINGS, type IdleCompactSettings } from "./idle-settings.ts";
import {
	computeCompactionSavings,
	computeGate,
	promptCacheTtlMs,
	resolveCompactionPolicy,
	scheduleDelayMs,
	usageCostUsd,
} from "./policy.ts";
import { IdleCompactDoc } from "./state.ts";
import {
	type IdleCompactResult,
	type IdleCompactTimerInput,
	type IdleCompactTimerState,
	type IdleTimerController,
	idleCompactTimer,
} from "./timer.ts";
import { buildWarmMessages, coversCompaction, isMessagePrefix, summaryFromMessage, warmPayloadHook } from "./warm.ts";

type BeforeCompact = NonNullable<CompactionHooks["beforeCompact"]>;
type CompactionInfo = Parameters<BeforeCompact>[0];
type BeforeCompactResult = Awaited<ReturnType<BeforeCompact>>;
type BeforeRequest = NonNullable<GenerationHooks["beforeRequest"]>;

/** What the worker facet gives the controller: the session's open harness, live. */
export type HarnessRegistry = { readonly value: OpenHarness | undefined };

/** The last real request of one conversation, the cached prefix a warm summary repeats. */
type Capture = {
	messages: readonly Message[];
	response: AssistantMessage | undefined;
	/** When the response was received on the harness clock; 0 until one succeeds. */
	responseAt: number;
	provider: string;
	modelId: string;
	model: Model<Api> | undefined;
};

type ScheduledTimer = { epoch: number; taskId: number; deadline: number };

type TimerRuntime = TaskRuntime<IdleCompactTimerInput, IdleCompactTimerState, IdleCompactResult, object>;

function tokenText(tokens: number): string {
	if (tokens < 1000) return String(Math.round(tokens));
	return `${(tokens / 1000).toFixed(tokens >= 100_000 ? 0 : 1)}K`;
}

function moneyText(usd: number): string {
	return usd >= 0.01 || usd <= -0.01
		? `${usd >= 0 ? "+" : "-"}$${Math.abs(usd).toFixed(2)}`
		: `${usd >= 0 ? "+" : "-"}$${Math.abs(usd).toFixed(4)}`;
}

/** Whether `conversationId` is top-level (the main conversation or a branch), never a subagent's. */
async function isTopLevel(harness: Harness, conversationId: ConversationId, context: Context): Promise<boolean> {
	return harness.commit(async (tx) => (await tx.conversation(conversationId))?.owner === undefined, context);
}

/** The worker controller; one per worker facet attempt. */
export class IdleCompactController implements IdleTimerController {
	readonly #harness: HarnessRegistry;
	readonly #settings: () => IdleCompactSettings;
	readonly #captures = new Map<ConversationId, Capture>();
	readonly #timers = new Map<ConversationId, ScheduledTimer>();
	readonly #chains = new Map<ConversationId, Promise<void>>();
	readonly #timerTask = idleCompactTimer(this);
	#closed = false;

	constructor(harness: HarnessRegistry, settings: () => IdleCompactSettings = () => DEFAULT_IDLE_SETTINGS) {
		this.#harness = harness;
		this.#settings = settings;
	}

	/** The always-installed extension: request capture, response capture, run end scheduling and the warm summary. */
	extension(): Extension {
		return defineExtension({
			name: "apo.idle-compact.worker",
			tasks: [this.#timerTask],
			hooks: [
				hook(GenerationTask, {
					beforeRequest: (request, api) => this.#beforeRequest(request, api),
					afterResponse: (message, api, context) => this.#afterResponse(message, api, context),
					onRunEnd: (end, api, context) => this.#onRunEnd(end, api, context),
				}),
				hook(CompactionTask, {
					beforeCompact: (compaction, api, context) => this.#beforeCompact(compaction, api, context),
				}),
			],
		});
	}

	/** Marks the controller closed (the facet object ended): no new work from hooks or callbacks. */
	close(): void {
		this.#closed = true;
		this.#captures.clear();
		this.#timers.clear();
		this.#chains.clear();
	}

	/** Whether the controller was closed by a reload or worker stop. */
	get closed(): boolean {
		return this.#closed;
	}

	#open(): OpenHarness | undefined {
		const open = this.#harness.value;
		return open !== undefined && !open.closing ? open : undefined;
	}

	#beforeRequest(request: Parameters<BeforeRequest>[0], api: HookApi): undefined {
		if (this.#closed) return undefined;
		const id = api.conversationId;
		this.#captures.set(id, {
			messages: [...request.messages],
			response: undefined,
			responseAt: 0,
			provider: "",
			modelId: "",
			model: undefined,
		});
		if (this.#timers.has(id)) void this.#cancelTimer(id);
		return undefined;
	}

	async #afterResponse(message: AssistantMessage, api: HookApi, context: Context): Promise<void> {
		if (this.#closed) return;
		// Only a clean answer writes the prompt cache entry with a body a summary can continue from.
		if (message.stopReason !== "stop") return;
		const capture = this.#captures.get(api.conversationId);
		if (capture === undefined) return;
		try {
			const agent = await api.agent(context);
			const ref = agent.model;
			if (ref === undefined) return;
			capture.response = message;
			capture.responseAt = api.now();
			capture.provider = ref.provider;
			capture.modelId = ref.modelId;
			capture.model = api.models.getModel(ref.provider, ref.modelId);
		} catch (error) {
			if (!this.#closed) reportError("idle-compact: reading the answering conversation", error, BACKGROUND_CONTEXT);
		}
	}

	#onRunEnd(end: RunEnd, api: RunEndApi, _context: Context): void {
		if (this.#closed) return;
		const id = api.conversationId;
		if (end.kind !== "answered") {
			this.#captures.delete(id);
			return;
		}
		const capture = this.#captures.get(id);
		if (capture?.response === undefined) {
			this.#captures.delete(id);
			return;
		}
		void this.#afterRunEnd(id, capture, api.now());
	}

	async #afterRunEnd(id: ConversationId, capture: Capture, endedAt: number): Promise<void> {
		try {
			const open = this.#open();
			if (open === undefined) return;
			if (!(await isTopLevel(open.durable, id, BACKGROUND_CONTEXT))) {
				this.#captures.delete(id);
				return;
			}
			await this.#schedule(id, capture, endedAt);
		} catch (error) {
			if (!this.#closed && this.#open() !== undefined) {
				reportError("idle-compact: scheduling an idle compaction", error, BACKGROUND_CONTEXT);
			}
		}
	}

	/** Runs one operation at a time per conversation so schedules and cancellations land in order. */
	#enqueue(id: ConversationId, action: () => Promise<void>): Promise<void> {
		const previous = this.#chains.get(id) ?? Promise.resolve();
		const next = previous.then(action, action).catch((error: unknown) => {
			if (!this.#closed && this.#open() !== undefined) {
				reportError("idle-compact: an ordering step failed", error, BACKGROUND_CONTEXT);
			}
		});
		this.#chains.set(id, next);
		void next.finally(() => {
			if (this.#chains.get(id) === next) this.#chains.delete(id);
		});
		return next;
	}

	async #schedule(id: ConversationId, capture: Capture, endedAt: number): Promise<void> {
		const settings = this.#settings();
		if (!settings.enabled) return;
		if (capture.provider === "" || capture.modelId === "" || capture.responseAt <= 0) return;
		const ttlMs = promptCacheTtlMs(capture.model, capture.modelId);
		const cacheDeadline = capture.responseAt + scheduleDelayMs(ttlMs);
		await this.#enqueue(id, async () => {
			if (this.#closed) return;
			// A new request since the answer replaced the capture: this timer belongs to a run that was left behind.
			if (this.#captures.get(id) !== capture) return;
			const open = this.#open();
			if (open === undefined) return;
			const harness = open.durable;
			let deadline = cacheDeadline;
			if (capture.model !== undefined) {
				const gate = computeGate(capture.model, settings.autoCompactPercent);
				const conversation = await harness.conversation(id, BACKGROUND_CONTEXT);
				const view = conversation === undefined ? undefined : await conversation.context(BACKGROUND_CONTEXT);
				// Over the auto-compact threshold: check now instead of waiting for the prompt cache to near expiry.
				if (view !== undefined && contextSizeOfView(view) >= gate) {
					deadline = Math.max(capture.responseAt, endedAt);
				}
			}
			const current = await harness.snapshot(IdleCompactDoc, id, BACKGROUND_CONTEXT).catch(() => undefined);
			const epoch = (current?.epoch ?? 0) + 1;
			const old = current?.timerTaskId ?? 0;
			let taskId: TaskId<IdleCompactResult> | undefined;
			await harness.commit(async (tx) => {
				taskId = await tx.createTask(
					this.#timerTask,
					{ epoch, deadline },
					{ ownership: { kind: "conversation" }, conversationId: id, background: true },
				);
				const doc = await tx.doc(IdleCompactDoc, id);
				doc.epoch = epoch;
				doc.timerTaskId = taskId;
				doc.deadline = deadline;
				doc.lastTtlMs = ttlMs;
			}, BACKGROUND_CONTEXT);
			if (taskId === undefined) return;
			this.#timers.set(id, { epoch, taskId, deadline });
			if (old !== 0 && old !== taskId) {
				// A previous timer is replaced; its abort handler clears the document fields only if they are still its.
				await harness.abortTask(old as TaskId<IdleCompactResult>, BACKGROUND_CONTEXT).catch(() => {});
			}
		});
	}

	async #cancelTimer(id: ConversationId): Promise<void> {
		const timer = this.#timers.get(id);
		if (timer === undefined) return;
		this.#timers.delete(id);
		await this.#enqueue(id, async () => {
			if (this.#closed) return;
			const open = this.#open();
			if (open === undefined) return;
			await open.durable.abortTask(timer.taskId as TaskId<IdleCompactResult>, BACKGROUND_CONTEXT).catch(() => {});
		});
	}

	#clearTimer(id: ConversationId, epoch: number): void {
		const current = this.#timers.get(id);
		if (current !== undefined && current.epoch === epoch) this.#timers.delete(id);
	}

	/** The timer deadline passed: verify everything and start a compaction, or complete with a skip reason. */
	async timerDue(epoch: number, runtime: TimerRuntime, context: Context): Promise<void> {
		const id = runtime.conversationId;
		const doc = await runtime.snapshot(IdleCompactDoc, id, context);
		if (doc?.epoch !== epoch || doc.timerTaskId !== runtime.taskId) {
			// Superseded by a newer schedule or cancelled: nothing to do and no document to touch.
			await this.#finish(runtime, context, "skipped", "superseded");
			return;
		}
		const live = await runtime.snapshot(LiveDoc, id, context);
		if (live?.run !== undefined || live?.generation !== undefined || (live?.compactions?.length ?? 0) > 0) {
			await this.#skip(id, epoch, runtime, context, "busy");
			return;
		}
		let top = false;
		await runtime.commit(async (tx) => {
			top = (await tx.conversation(id))?.owner === undefined;
			return undefined;
		}, context);
		if (!top) {
			await this.#skip(id, epoch, runtime, context, "not-top-level");
			return;
		}
		const settings = this.#settings();
		if (!settings.enabled) {
			await this.#skip(id, epoch, runtime, context, "disabled");
			return;
		}
		const capture = this.#captures.get(id);
		if (capture?.response === undefined || capture.model === undefined) {
			await this.#skip(id, epoch, runtime, context, "no-capture");
			return;
		}
		const agent = await runtime.agent(context);
		const ref = agent.model;
		if (ref === undefined || ref.provider !== capture.provider || ref.modelId !== capture.modelId) {
			this.#dropCapture(id, capture);
			await this.#skip(id, epoch, runtime, context, "model-changed");
			return;
		}
		const model = runtime.models.getModel(ref.provider, ref.modelId) ?? capture.model;
		if (!(model.contextWindow > 0)) {
			this.#dropCapture(id, capture);
			await this.#skip(id, epoch, runtime, context, "no-window");
			return;
		}
		const policy = resolveCompactionPolicy(runtime.settings.compaction, agent.compaction, ref);
		if (!policy.enabled) {
			await this.#skip(id, epoch, runtime, context, "disabled");
			return;
		}
		const ttlMs = promptCacheTtlMs(model, ref.modelId);
		const now = runtime.now();
		if (now >= capture.responseAt + ttlMs) {
			this.#dropCapture(id, capture);
			await this.#skip(id, epoch, runtime, context, "cache-cold");
			return;
		}
		const view = await runtime.context(id, context);
		if (!isMessagePrefix(view.messages, capture.messages)) {
			this.#dropCapture(id, capture);
			await this.#skip(id, epoch, runtime, context, "prefix-moved");
			return;
		}
		const size = contextSizeOfView(view);
		const gate = computeGate(model, settings.autoCompactPercent);
		if (size < gate) {
			await this.#skip(id, epoch, runtime, context, "below-gate");
			return;
		}
		const compactionTaskId = await this.#startCompaction(id, epoch, size, ttlMs, runtime, context);
		if (compactionTaskId === undefined) {
			// The conversation became busy in the deciding commit; #startCompaction already completed the task.
			this.#clearTimer(id, epoch);
			return;
		}
		this.#clearTimer(id, epoch);
	}

	async #startCompaction(
		id: ConversationId,
		epoch: number,
		size: number,
		ttlMs: number,
		runtime: TimerRuntime,
		context: Context,
	): Promise<TaskId<CompactionResult> | undefined> {
		let compactionTaskId: TaskId<CompactionResult> | undefined;
		let busy = false;
		await runtime.commit(async (tx) => {
			const live = await tx.doc(LiveDoc, id);
			if (live.run !== undefined || live.generation !== undefined || (live.compactions?.length ?? 0) > 0) {
				busy = true;
				const d = await tx.doc(IdleCompactDoc, id);
				if (d.timerTaskId === runtime.taskId) {
					d.timerTaskId = 0;
					d.deadline = 0;
				}
				d.lastSkipReason = "busy";
				return {
					status: "terminal" as const,
					outcome: { status: "completed" as const, result: { outcome: "skipped" as const, reason: "busy" } },
				};
			}
			const taskId = await tx.createTask(
				CompactionTask,
				{ reason: "threshold" },
				{ ownership: { kind: "conversation" }, conversationId: id, background: true },
			);
			compactionTaskId = taskId;
			live.compactions ??= [];
			live.compactions.push({ taskId, trigger: "threshold", blocking: false, attempt: 1 });
			const d = await tx.doc(IdleCompactDoc, id);
			d.pendingTaskId = taskId;
			d.pendingEpoch = epoch;
			d.lastBefore = size;
			d.lastTtlMs = ttlMs;
			d.lastSkipReason = "";
			d.timerTaskId = 0;
			d.deadline = 0;
			d.epoch = Math.max(d.epoch, epoch);
			return {
				status: "waiting" as const,
				checkpoint: { phase: "compacting" as const, compactionTaskId: taskId },
				on: [taskId],
				policy: "allSettled" as const,
			};
		}, context);
		if (busy || compactionTaskId === undefined) return undefined;
		return compactionTaskId;
	}

	/** The compaction this timer asked for is terminal: record its ledger and complete the timer. */
	async timerCompactionDone(
		epoch: number,
		compactionTaskId: number,
		runtime: TimerRuntime,
		context: Context,
	): Promise<void> {
		const id = runtime.conversationId;
		this.#clearTimer(id, epoch);
		const record = await runtime.getTask(compactionTaskId as TaskId<CompactionResult>, context);
		const outcome = record?.state.status === "terminal" ? record.state.outcome : undefined;
		const compacted =
			outcome?.status === "completed" &&
			(outcome.result.submissionId !== undefined || outcome.result.entryId !== undefined);
		const doc = await runtime.snapshot(IdleCompactDoc, id, context);
		if (!compacted) {
			const reason =
				outcome?.status === "completed"
					? "nothing-to-compact"
					: outcome?.status === "failed" || outcome?.status === "faulted"
						? "compaction-failed"
						: "compaction-aborted";
			await runtime.commit(async (tx) => {
				const d = await tx.doc(IdleCompactDoc, id);
				if (d.pendingTaskId === compactionTaskId) {
					d.pendingTaskId = 0;
					d.pendingEpoch = 0;
				}
				d.lastSkipReason = reason;
				return {
					status: "terminal" as const,
					outcome: { status: "completed" as const, result: { outcome: "skipped" as const, reason } },
				};
			}, context);
			return;
		}
		const after = contextSizeOfView(await runtime.context(id, context));
		const before = doc?.lastBefore ?? 0;
		const warm =
			doc !== undefined && doc.lastWarmTaskId === compactionTaskId
				? {
						provider: doc.lastWarmProvider,
						modelId: doc.lastWarmModelId,
						usage: {
							input: doc.lastWarmInput,
							output: doc.lastWarmOutput,
							cacheRead: doc.lastWarmCacheRead,
							cacheWrite: doc.lastWarmCacheWrite,
							totalTokens:
								doc.lastWarmInput + doc.lastWarmOutput + doc.lastWarmCacheRead + doc.lastWarmCacheWrite,
							cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
						} satisfies Usage,
					}
				: undefined;
		const modelRef: ModelRef | undefined =
			warm === undefined ? undefined : { provider: warm.provider, modelId: warm.modelId };
		const model = modelRef === undefined ? undefined : runtime.models.getModel(modelRef.provider, modelRef.modelId);
		const savings =
			warm !== undefined && model !== undefined ? computeCompactionSavings(model, before, warm.usage) : undefined;
		await runtime.commit(async (tx) => {
			const d = await tx.doc(IdleCompactDoc, id);
			if (d.pendingTaskId === compactionTaskId) {
				d.pendingTaskId = 0;
				d.pendingEpoch = 0;
			}
			d.compactions += 1;
			d.lastAfter = after;
			d.lastCompactionAt = runtime.now();
			d.lastSkipReason = "";
			if (savings !== undefined) {
				d.spentUsd += savings.warmUsd;
				d.savedUsd += savings.savedUsd;
				d.lastWarmCostUsd = savings.warmUsd;
			}
			return {
				status: "terminal" as const,
				outcome: {
					status: "completed" as const,
					result: { outcome: "compacted" as const, reason: "" },
				},
			};
		}, context);
		if (savings !== undefined) {
			console.info(
				`[idle-compact] compacted ${String(id).slice(0, 8)}: ${tokenText(before)} -> ${tokenText(after)} tokens; ` +
					`warm $${savings.warmUsd.toFixed(4)} vs cold $${savings.coldUsd.toFixed(4)} ` +
					`(saved ${moneyText(savings.savedUsd)}; cache read ${doc?.lastWarmCacheRead ?? 0} tokens)`,
			);
		} else {
			console.info(
				`[idle-compact] compacted ${String(id).slice(0, 8)}: ${tokenText(before)} -> ${tokenText(after)} tokens`,
			);
		}
	}

	/** Drops the capture only if it is still the one this timer read (a newer run may have replaced it). */
	#dropCapture(id: ConversationId, capture: Capture): void {
		if (this.#captures.get(id) === capture) this.#captures.delete(id);
	}

	async #skip(
		id: ConversationId,
		epoch: number,
		runtime: TimerRuntime,
		context: Context,
		reason: string,
	): Promise<void> {
		this.#clearTimer(id, epoch);
		await runtime.commit(async (tx) => {
			const d = await tx.doc(IdleCompactDoc, id);
			if (d.timerTaskId === runtime.taskId) {
				d.timerTaskId = 0;
				d.deadline = 0;
			}
			d.lastSkipReason = reason;
			return {
				status: "terminal" as const,
				outcome: { status: "completed" as const, result: { outcome: "skipped" as const, reason } },
			};
		}, context);
	}

	async #finish(
		runtime: TimerRuntime,
		context: Context,
		outcome: "compacted" | "skipped",
		reason: string,
	): Promise<void> {
		await runtime.commit(
			() => ({
				status: "terminal" as const,
				outcome: { status: "completed" as const, result: { outcome, reason } },
			}),
			context,
		);
	}

	async #beforeCompact(compaction: CompactionInfo, api: HookApi, context: Context): Promise<BeforeCompactResult> {
		if (this.#closed) return undefined;
		const id = api.conversationId;
		const doc = await api.snapshot(IdleCompactDoc, id, context);
		const idleTriggered = doc !== undefined && doc.pendingTaskId === Number(api.taskId);
		// When this plugin started the compaction, failing to go warm means standing down; for a compaction another
		// path started, leave Durable's stock summary in place.
		const standDown = (): BeforeCompactResult => (idleTriggered ? { kind: "decline" } : undefined);
		const capture = this.#captures.get(id);
		if (capture?.response === undefined || capture.model === undefined) return standDown();
		const agent = await api.agent(context);
		const ref = agent.model;
		if (ref === undefined || ref.provider !== capture.provider || ref.modelId !== capture.modelId) return standDown();
		const model = api.models.getModel(ref.provider, ref.modelId) ?? capture.model;
		const ttlMs = promptCacheTtlMs(model, ref.modelId);
		if (api.now() >= capture.responseAt + ttlMs) return standDown();
		if (!coversCompaction(capture.messages, compaction.messages)) return standDown();
		const provider = await api.snapshot(ProviderDoc, id, context);
		const sessionId = provider?.sessionId;
		if (sessionId === undefined) return standDown();
		const { messages } = buildWarmMessages(capture.messages, capture.response, compaction.instructions, api.now());
		let message: AssistantMessage | undefined;
		try {
			message = await api.models.completeSimple(
				model,
				{ messages: [...messages] },
				{
					signal: context.abortSignal,
					sessionId,
					disableContinuation: true,
					toolChoice: "none",
					maxRetries: 0,
					...(agent.thinkingLevel === "off" ? {} : { reasoning: agent.thinkingLevel }),
					onPayload: warmPayloadHook(model),
				},
			);
		} catch (error) {
			if (context.abortSignal?.aborted !== true && !this.#closed) {
				console.warn("[idle-compact] warm summary request failed:", error instanceof Error ? error.message : error);
			}
			return undefined;
		}
		if (message === undefined) return undefined;
		await this.#recordWarm(id, api.taskId, ref, model, message);
		const summary = summaryFromMessage(message);
		if (summary === undefined) return undefined;
		return { kind: "summary", summary };
	}

	async #recordWarm(
		id: ConversationId,
		taskId: TaskId,
		ref: ModelRef,
		model: Model<Api>,
		message: AssistantMessage,
	): Promise<void> {
		const open = this.#open();
		if (open === undefined) return;
		try {
			const costUsd = usageCostUsd(model, message.usage);
			await open.durable.commit(async (tx) => {
				await recordUsage(tx, id, "models", `${message.provider}/${message.model}`, message.usage);
				const d = await tx.doc(IdleCompactDoc, id);
				d.lastWarmTaskId = Number(taskId);
				d.lastWarmProvider = ref.provider;
				d.lastWarmModelId = ref.modelId;
				d.lastWarmInput = message.usage.input;
				d.lastWarmOutput = message.usage.output;
				d.lastWarmCacheRead = message.usage.cacheRead;
				d.lastWarmCacheWrite = message.usage.cacheWrite;
				d.lastWarmCostUsd = costUsd;
			}, BACKGROUND_CONTEXT);
		} catch (error) {
			if (!this.#closed && !open.closing) {
				reportError("idle-compact: recording warm summary spend", error, BACKGROUND_CONTEXT);
			}
		}
	}
}
