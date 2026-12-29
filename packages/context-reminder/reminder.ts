// The reminder itself. After a round of tools, and with a final answer, the hooks measure the context and, past a new
// mark, leave one message for the agent through Durable's own queue of writes:
// - it is stored at the END of the conversation, so the start of every later request stays the same (the provider's
//   cache holds), and the agent still sees it in the requests after;
// - a write never starts a run, so an idle agent isn't woken;
// - what was already said is read from the conversation itself, so a restart forgets nothing, while a compaction, a
//   handoff or another model begins the count again.
// A reminder is about the context it was made in. After a compaction (which keeps the last messages word for word), with
// another model, or once its owner took back the permission it gives, it goes: `beforeRequest` leaves it out of each
// request, and `onYield` out of the conversation, by an edit after the final answer (an entry amid a run would split its
// steps in the chat). A fork keeps what its source was told: the start of its requests is its source's, and in the cache.
// Whatever fails here fails silently for the agent: its turn goes on without a reminder.

import type { Context } from "@earendil-works/pi-roam/v1";
import {
	type AssistantMessage,
	type Conversation,
	type EntryId,
	type EntryRecord,
	type Extension,
	GenerationTask,
	type Harness,
	type HookApi,
	hook,
	InboxDoc,
	LiveDoc,
	type Message,
} from "@earendil-works/pi-roam/v1/worker";
import { markAt, type Rules, ruleFor } from "./rules.ts";

/** What the hooks read outside themselves. */
export type ReminderHost = {
	/** The entry kind a reminder is stored as. */
	readonly kind: string;
	/** The session's Durable harness; `undefined`: closing, or not open. */
	harness(): Harness | undefined;
	/** The owner's rules; `undefined`: switched off here. */
	rules(): Rules | undefined;
	/** Whether a reminder now permits the agent to hand off by itself; one that did goes once this is false. */
	permits(): boolean;
	/** The model's text blocks for a reminder: who it is from, and what it says; `permits`: with the permission. */
	content(tokens: number, main: boolean, permits: boolean): { readonly type: "text"; readonly text: string }[];
	/** The longest a turn waits for a reminder; default `MOST_MS`. */
	readonly mostMs?: number;
	/** Told a failure, which the agent never sees. */
	failed(error: unknown): void;
};

/** What a reminder's entry keeps: the mark, the context then, the model that had answered, and the one configured. */
export type ReminderData = {
	readonly mark: number;
	readonly tokens: number;
	readonly by: string;
	readonly model: string;
	/** It permitted a handoff. */
	readonly permits?: true;
};

/** A reminder not placed by then is given up: the turn never waits longer. */
const MOST_MS = 3000;

export function reminderHooks(host: ReminderHost): NonNullable<Extension["hooks"]> {
	return [
		hook(GenerationTask, {
			beforeRequest: ({ messages }, api, context) => quietly(host, () => withoutStale(host, api, messages, context)),
			afterTools: (assistant, results, api, context) =>
				quietly(host, async (): Promise<undefined> => {
					if (host.rules() === undefined) return;
					const answer = answerOf(await api.entry(assistant, context));
					if (answer === undefined) return;
					const entries = await Promise.all(results.map((id) => api.entry(id, context)));
					const messages = entries.flatMap((entry) => entry?.model ?? []);
					await remind(host, api, answer, usedBy(answer) + estimated(messages), assistant, context);
				}),
			onYield: (answer, api, context) =>
				quietly(host, async (): Promise<undefined> => {
					await clearStale(host, api, context);
					await remind(host, api, answer, usedBy(answer), undefined, context);
				}),
		}),
	];
}

/** Runs `work` for at most `MOST_MS`; a failure, a late one too, goes to the host alone. */
async function quietly<T>(host: ReminderHost, work: () => Promise<T>): Promise<T | undefined> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<undefined>((done) => {
		timer = setTimeout(() => done(undefined), host.mostMs ?? MOST_MS);
	});
	const working = work().catch((error: unknown) => {
		try {
			host.failed(error);
		} catch {}
		return undefined;
	});
	try {
		return await Promise.race([working, late]);
	} finally {
		clearTimeout(timer);
	}
}

/** The request without the reminders that no longer hold; `undefined`: none in it. */
async function withoutStale(
	host: ReminderHost,
	api: HookApi,
	messages: readonly Message[],
	context: Context,
): Promise<{ readonly messages: readonly Message[] } | undefined> {
	const conversation = await host.harness()?.conversation(api.conversationId, context);
	if (conversation === undefined) return undefined;
	const stale = await staleIn(host, api, conversation, context);
	if (stale.length === 0) return undefined;
	const told = new Set(stale.flatMap((entry) => (entry.model ?? []).map((message) => JSON.stringify(message))));
	return { messages: messages.filter((message) => message.role !== "user" || !told.has(JSON.stringify(message))) };
}

/** Takes them out of the conversation too: Pi compares its own view of it with what the model was sent. */
async function clearStale(host: ReminderHost, api: HookApi, context: Context): Promise<void> {
	try {
		const conversation = await host.harness()?.conversation(api.conversationId, context);
		if (conversation === undefined) return;
		const stale = await staleIn(host, api, conversation, context);
		if (stale.length === 0) return;
		await conversation.submit(
			{
				type: "write",
				requestId: `${host.kind}:cleared:${stale.at(-1)!.id}`,
				entry: {
					kind: `${host.kind}-cleared`,
					edits: stale.map(({ id }) => ({ target: id, action: "omit" as const })),
				},
			},
			context,
		);
	} catch (error) {
		// The requests go without them all the same.
		host.failed(error);
	}
}

/** The reminders the model would still be shown, though they no longer hold. */
async function staleIn(
	host: ReminderHost,
	api: HookApi,
	conversation: Conversation,
	context: Context,
): Promise<readonly EntryRecord[]> {
	const { head, entries, contributions } = await conversation.context(context);
	// One taken out already contributes nothing.
	const shown = entries.filter(({ kind }, index) => kind === host.kind && contributions[index]!.length > 0);
	if (shown.length === 0) return [];
	const { model } = await api.agent(context);
	const now = model === undefined ? undefined : `${model.provider}/${model.modelId}`;
	const permits = host.permits();
	return shown.filter((entry) => {
		const data = entry.data as ReminderData;
		return data.model !== now || (data.permits === true && !permits) || !ofThisContext(entry, head, entries);
	});
}

/** Whether a reminder's entry is about the context as it is: after its head, no other model since. */
function ofThisContext(reminder: EntryRecord, head: EntryRecord | undefined, entries: readonly EntryRecord[]): boolean {
	if (head !== undefined && reminder.id <= head.id) return false;
	const { by } = reminder.data as ReminderData;
	return entries.every((entry) => {
		const answer = entry.id > reminder.id ? answerOf(entry) : undefined;
		return answer === undefined || modelOf(answer) === by;
	});
}

async function remind(
	host: ReminderHost,
	api: HookApi,
	answer: AssistantMessage,
	tokens: number,
	round: EntryId | undefined,
	context: Context,
): Promise<undefined> {
	const rules = host.rules();
	const harness = host.harness();
	if (rules === undefined || harness === undefined) return;
	const { model } = await api.agent(context);
	const window = model === undefined ? undefined : api.models.getModel(model.provider, model.modelId)?.contextWindow;
	const rule = window === undefined ? undefined : ruleFor(window, rules);
	const mark = rule === undefined ? undefined : markAt(tokens, rule);
	if (mark === undefined) return;
	const conversation = await harness.conversation(api.conversationId, context);
	if (conversation === undefined) return;
	const { head, entries, contributions } = await conversation.context(context);
	const permits = host.permits();
	// One taken out, or about to be, was as good as not said.
	const told = entries.filter(
		({ kind, data }, index) =>
			kind !== host.kind ||
			(contributions[index]!.length > 0 && (permits || (data as ReminderData).permits !== true)),
	);
	const by = modelOf(answer);
	if ((saidUpTo(host.kind, conversation.id, head, told, by) ?? 0) >= mark) return;
	// One handoff didn't help where the fresh context began past the first mark: a permission would only repeat it.
	const useful = permits && !beganPast(rule!.first, head, entries, answer);
	const at = round ?? entries.at(-1)?.id ?? 0;
	await conversation.commit(async (tx) => {
		// Tables are read before the first write.
		const owner = (await tx.conversation(conversation.id))?.owner;
		const { items } = await tx.doc(InboxDoc, conversation.id);
		for (const item of items) {
			// One waits already; or a compaction or a reset lands first, and the figure would be about the old context.
			if (item.mode === "write" && (item.entry.kind === host.kind || item.entry.head !== undefined)) return;
		}
		for (const { taskId } of (await tx.doc(LiveDoc, conversation.id)).tools ?? []) {
			// The round hands off: what is queued lands in the new context.
			if (taskId !== undefined && handsOff((await tx.task(taskId))?.state)) return;
		}
		const content = host.content(tokens, owner === undefined, useful);
		// A message a provider can't read would stand in every later request and end each run.
		if (!Array.isArray(content) || content.length === 0) throw new Error("A reminder without text");
		const data: ReminderData = {
			mark,
			tokens,
			by,
			model: `${model!.provider}/${model!.modelId}`,
			...(useful ? { permits: true as const } : {}),
		};
		await conversation.admit(tx, {
			type: "write",
			requestId: `${host.kind}:${at}:${mark}`,
			entry: {
				kind: host.kind,
				data,
				model: [{ role: "user", content, timestamp: api.now() }],
			},
		});
	}, context);
}

/**
 * The highest mark reminded of since the context began (`head`: the last compaction or handoff) and since the model
 * changed; `undefined`: none.
 */
export function saidUpTo(
	kind: string,
	conversation: EntryRecord["conversationId"],
	head: EntryRecord | undefined,
	entries: readonly EntryRecord[],
	by: string,
): number | undefined {
	for (let index = entries.length - 1; index >= 0; index--) {
		const entry = entries[index]!;
		// A summary stands first, and what it keeps word for word is older than it.
		if (head !== undefined && entry.id <= head.id) continue;
		if (entry.kind === kind) {
			// What a fork's source was told, maybe as another agent: the fork gets its own.
			if (entry.conversationId !== conversation) continue;
			const data = entry.data as ReminderData;
			return data.by === by ? data.mark : undefined;
		}
		const answer = answerOf(entry);
		if (answer !== undefined && modelOf(answer) !== by) return undefined;
	}
	return undefined;
}

/** Whether the context that `head` (a compaction or a handoff) began held `first` tokens before its first answer. */
function beganPast(
	first: number,
	head: EntryRecord | undefined,
	entries: readonly EntryRecord[],
	last: AssistantMessage,
): boolean {
	if (head === undefined) return false;
	for (const entry of entries) {
		const answer = entry.id > head.id ? answerOf(entry) : undefined;
		// One that failed or was stopped before the provider measured anything says nothing about the context.
		if (answer !== undefined && askedBy(answer) > 0) return askedBy(answer) >= first;
	}
	return askedBy(last) >= first;
}

const modelOf = ({ provider, model }: AssistantMessage) => `${provider}/${model}`;

function answerOf(entry: EntryRecord | undefined): AssistantMessage | undefined {
	return entry?.model?.find((message) => message.role === "assistant");
}

/** Whether a tool's task ended with a handoff to a fresh context. */
function handsOff(state: unknown): boolean {
	const { outcome } = (state ?? {}) as { outcome?: { result?: { control?: { handoff?: unknown } } } };
	return outcome?.result?.control?.handoff !== undefined;
}

/** What the provider was sent for this answer; 0: it didn't say. */
const askedBy = ({ usage }: AssistantMessage) => usage.input + usage.cacheRead + usage.cacheWrite;

/** The context as the provider measured it with this answer. */
function usedBy({ usage }: AssistantMessage): number {
	return usage.totalTokens || usage.input + usage.output + usage.cacheRead + usage.cacheWrite;
}

/** Tokens of what came after, by the measure Pi itself compacts with: 3.5 characters each, an image 4800 characters. */
function estimated(messages: readonly Message[]): number {
	let tokens = 0;
	for (const message of messages) {
		if (message.role !== "toolResult") continue;
		let chars = 0;
		for (const block of message.content) chars += block.type === "text" ? block.text.length : 4800;
		tokens += Math.ceil(chars / 3.5);
	}
	return tokens;
}
