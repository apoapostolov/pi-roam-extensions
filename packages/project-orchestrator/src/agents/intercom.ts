// The worker's peer intercom tools: a read-only roster of this session's open sibling threads with safe shareable
// metadata, bounded one-way follow-ups to explicit thread names over Pi's ordinary follow-up input path (with a durable
// outbox/request-id retry through the server sweep), and the sender's own bounded delivery status. No broadcast, no
// steer, no automatic reply and never a read receipt.

import {
	agentTool,
	arr,
	type Context,
	forbidden,
	invalid,
	obj,
	opt,
	type Reference,
	type SessionId,
	str,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId, conversationKey, inputDraft } from "@earendil-works/pi-roam/v1/harness";
import type { ConversationInfo, SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, getThingWith, type SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { Intercom, type ProjectId, ProjectKind, type ThreadRoles } from "../../contract.ts";
import { EMPTY_ADMISSIONS } from "../shared/admission.ts";
import {
	INTERCOM_ID_MAX,
	INTERCOM_NAME_MAX,
	INTERCOM_RECIPIENTS_MAX,
	INTERCOM_TEXT_INPUT_MAX,
	INTERCOM_TEXT_MAX,
	type IntercomReceipt,
	IntercomRosterOutputSchema,
	type IntercomRosterSource,
	IntercomSendOutputSchema,
	IntercomStatusResult,
	intercomRoster,
	isWildcardRecipient,
	sanitizeIntercomMessage,
	sanitizeIntercomOp,
	sanitizeIntercomReason,
} from "../shared/intercom.ts";
import { intercomSenderToken } from "../shared/intercom-auth.ts";
import { classifyOutboxError, outboxErrorMessage, outboxSubmissionRequestId } from "../shared/outbox.ts";
import { roleIdentity } from "../shared/roles.ts";

export const INTERCOM_LIST = agentTool(ProjectKind.name, "intercom-list");
export const INTERCOM_SEND = agentTool(ProjectKind.name, "intercom-send");
export const INTERCOM_STATUS = agentTool(ProjectKind.name, "intercom-status");

/** What the intercom tools read from the worker's live project part. */
export type IntercomToolDeps = {
	readonly project: ProjectId;
	readonly settings: () => SessionSettings | undefined | null;
	readonly readAgentRows: (context: Context) => Promise<{
		readonly main: ConversationKey | undefined;
		readonly subagents: readonly SubagentRow[];
		readonly archivedSubagents: readonly SubagentRow[];
		readonly conversations: readonly ConversationInfo[];
	}>;
	readonly threadRoles: () => Reference<typeof ThreadRoles> | undefined;
	readonly session: () => SessionId | undefined;
	/** The bound worker secret for per-sender capabilities (never exposed to model tools). */
	readonly secret: (context: Context) => Promise<string>;
};

export type IntercomProjectSnapshot = {
	readonly known: boolean;
	readonly notes: Record<string, { readonly line: string; readonly at: number }>;
	readonly outputs: Record<string, unknown>;
	readonly pulls: Record<string, unknown>;
	readonly reports: Record<string, unknown>;
	readonly verified: Record<string, unknown>;
	readonly reviews: Record<string, unknown>;
	readonly worktrees: readonly {
		readonly owner?: ConversationKey;
		readonly branch: string;
		readonly base: string;
		readonly state: string;
		readonly at: number;
		readonly boundAt?: number;
	}[];
	readonly admissions: IntercomRosterSource["admissions"];
	readonly maxExecuting: number;
	readonly asked: Record<string, { readonly conversation: ConversationKey; readonly request?: string }>;
};

const EMPTY_SNAPSHOT: IntercomProjectSnapshot = {
	known: false,
	notes: {},
	outputs: {},
	pulls: {},
	reports: {},
	verified: {},
	reviews: {},
	worktrees: [],
	admissions: EMPTY_ADMISSIONS,
	maxExecuting: 0,
	asked: {},
};

/** Fresh project state (safe shareable metadata only); an unreadable project yields explicit unknowns. */
export async function readIntercomProjectSnapshot(
	project: ProjectId,
	context: Context,
): Promise<IntercomProjectSnapshot> {
	try {
		return await chord(async (ctx) => {
			const ref = await getThingWith(ProjectKind, project, "read", ctx);
			const [notes, outputs, pulls, reports, verified, reviews, worktrees, admissions, maxExecuting, asked] =
				await Promise.all([
					until(ref.notes, (value) => value !== undefined, ctx),
					until(ref.outputs, (value) => value !== undefined, ctx),
					until(ref.pulls, (value) => value !== undefined, ctx),
					until(ref.reports, (value) => value !== undefined, ctx),
					until(ref.verified, (value) => value !== undefined, ctx),
					until(ref.reviews, (value) => value !== undefined, ctx),
					until(ref.worktrees, (value) => value !== undefined, ctx),
					until(ref.admissions, (value) => value !== undefined, ctx),
					until(ref.maxExecuting, (value) => value !== undefined, ctx),
					until(ref.asked, (value) => value !== undefined, ctx),
				]);
			return {
				known: true,
				notes: (notes ?? {}) as never,
				outputs: (outputs ?? {}) as never,
				pulls: (pulls ?? {}) as never,
				reports: (reports ?? {}) as never,
				verified: (verified ?? {}) as never,
				reviews: (reviews ?? {}) as never,
				worktrees: (worktrees ?? []) as never,
				admissions: (admissions ?? EMPTY_ADMISSIONS) as IntercomRosterSource["admissions"],
				maxExecuting: maxExecuting ?? 0,
				asked: (asked ?? {}) as never,
			};
		}, context);
	} catch {
		return EMPTY_SNAPSHOT;
	}
}

function rolesOf(ref: Reference<typeof ThreadRoles> | undefined): ReadonlyMap<ConversationKey, string> | undefined {
	if (ref === undefined) return undefined;
	const read = withTicks(ref, "read");
	if (read === undefined) return undefined;
	const now = read as {
		readonly roles?: { readonly value?: Record<string, string> };
		readonly levels?: { readonly value?: Record<string, string> };
	};
	const values = now.roles?.value;
	if (values === undefined) return undefined;
	const levels = now.levels?.value;
	return new Map(
		Object.entries(values).map(([key, role]) => [key as ConversationKey, roleIdentity(role, levels?.[key])]),
	);
}

export function buildIntercomSource(
	caller: ConversationKey,
	settings: Extract<SessionSettings, { readonly known: true }>,
	rows: {
		readonly subagents: readonly SubagentRow[];
		readonly archivedSubagents: readonly SubagentRow[];
		readonly conversations: readonly ConversationInfo[];
	},
	project: IntercomProjectSnapshot,
	roles: ReadonlyMap<ConversationKey, string> | undefined,
	now: number,
): IntercomRosterSource {
	const asked = new Map<ConversationKey, { readonly request?: string }>();
	for (const entry of Object.values(project.asked)) {
		if (entry === undefined) continue;
		if (!asked.has(entry.conversation))
			asked.set(entry.conversation, entry.request === undefined ? {} : { request: entry.request });
	}
	const conversationSettings = new Map<ConversationKey, { readonly model?: never }>();
	for (const [key, value] of settings.conversations) {
		if (value.model !== undefined) conversationSettings.set(key, { model: value.model as never });
	}
	return {
		main: settings.main,
		caller,
		open: rows.subagents,
		archived: rows.archivedSubagents,
		conversations: rows.conversations,
		...(roles === undefined ? {} : { roles }),
		conversationSettings,
		known: project.known,
		notes: project.notes as never,
		outputs: project.outputs as never,
		pulls: project.pulls as never,
		reports: project.reports as never,
		verified: project.verified as never,
		reviews: project.reviews as never,
		worktrees: project.worktrees as never,
		asked,
		admissions: project.admissions,
		maxExecuting: project.maxExecuting,
		now,
	};
}

function settingsOf(deps: IntercomToolDeps): Extract<SessionSettings, { readonly known: true }> {
	const now = deps.settings();
	if (now?.known !== true)
		throw invalid("args", "projects: this session's settings aren't known yet: try again in a moment");
	return now;
}

function sessionOf(deps: IntercomToolDeps): SessionId {
	const session = deps.session();
	if (session === undefined) throw invalid("args", "projects: this session is not known yet: try again in a moment");
	return session;
}

/** The read-only roster tool: open sibling threads of this session and their safe shareable metadata. */
export function intercomListTool(deps: IntercomToolDeps) {
	return defineTool({
		name: INTERCOM_LIST,
		description:
			"Lists this session's open sibling threads with safe, shareable metadata you can use to choose who to message: " +
			"name, role label (if assigned), resolved model and its source, the thread's own note line as its assignment " +
			"summary, run state, whether it is ready for review, waiting, or waiting on a person, its worktree branch and base when " +
			"recorded, last activity, and whether a one-way follow-up is allowed (with why not). Read-only. It never " +
			"returns raw spawn prompts, transcripts, messages, evidence or private questions; file paths are not taken " +
			"from project metadata, though the thread's own note line is deliberately shareable text and may mention a path it wrote; unknown metadata is shown as null. " +
			"The orchestrator and each thread see only this session's own open threads (never themselves, main or " +
			"archived ones). Use intercom_send for an explicit follow-up and report to tell the orchestrator where your " +
			"work stands; native pi__subagents__tools__send steers one sibling and returns its run outcome, not a read " +
			"receipt.",
		parameters: obj({}),
		structuredOutputSchema: IntercomRosterOutputSchema,
		replay: "safe",
		execute: async (_args, api, context) => {
			const settings = settingsOf(deps);
			const caller = conversationKey(api.conversationId);
			const rows = await deps.readAgentRows(context);
			const isMain = caller === settings.main;
			const isThread =
				rows.subagents.some((row) => row.conversation === caller) ||
				rows.archivedSubagents.some((row) => row.conversation === caller);
			if (!isMain && !isThread)
				throw forbidden("projects: only the orchestrator or a thread of this project can read the intercom roster");
			const project = await readIntercomProjectSnapshot(deps.project, context);
			const roles = rolesOf(deps.threadRoles());
			const source = buildIntercomSource(caller, settings, rows, project, roles, Date.now());
			const threads = intercomRoster(source);
			return answered({
				observedAt: source.now,
				caller,
				main: settings.main,
				count: threads.length,
				threads,
			});
		},
	});
}

/** The bounded one-way follow-up tool: explicit thread names only, follow-up submission with admission receipts. */
export function intercomSendTool(deps: IntercomToolDeps) {
	return defineTool({
		name: INTERCOM_SEND,
		description:
			"Sends a bounded one-way follow-up (at most 2000 characters) from you to an explicit list of open sibling " +
			"thread names in this session (at most 8; duplicate names are sent once). A follow-up is admitted through " +
			"Pi's ordinary input path: a busy recipient queues it behind its current run without steering or interrupting " +
			"it, and an idle recipient starts a new run unless it is ready for review, waiting (including waiting on a " +
			"person), failed, stopped, or the project's executing limit would be exceeded (those are refused per recipient). There is no " +
			"broadcast, wildcard (all, *, ...) or main target; use report to reach the orchestrator or native " +
			"pi__subagents__tools__send to steer a sibling. The message is durable before any send and retried by the " +
			"server sweep with a stable request id; the answer gives each recipient's admission state " +
			"(queued, admitted, refused or failed), never read/answered/delivered, and nothing comes back " +
			"automatically. Query intercom_status with the batch id for current states; send a correlated reply explicitly " +
			"with inReplyTo. One dead or unknown recipient does not block the others. Use it for a concrete fact or " +
			"dependency the recipient needs, not for blanket updates or thanks loops.",
		parameters: obj({
			to: arr(str({ min: 1, max: INTERCOM_NAME_MAX }), { min: 1, max: 32 }),
			text: opt(str({ min: 1, max: INTERCOM_TEXT_INPUT_MAX })),
			message: opt(str({ min: 1, max: INTERCOM_TEXT_INPUT_MAX })),
			inReplyTo: opt(str({ min: 1, max: INTERCOM_ID_MAX })),
			in_reply_to: opt(str({ min: 1, max: INTERCOM_ID_MAX })),
			request_id: opt(str({ min: 1, max: INTERCOM_TEXT_INPUT_MAX })),
			requestId: opt(str({ min: 1, max: INTERCOM_TEXT_INPUT_MAX })),
		}),
		structuredOutputSchema: IntercomSendOutputSchema,
		execute: async (args, api, context) => {
			settingsOf(deps);
			const session = sessionOf(deps);
			if (args.to.length > INTERCOM_RECIPIENTS_MAX)
				throw invalid(
					"args",
					`projects: at most ${INTERCOM_RECIPIENTS_MAX} recipients per message; list explicit thread names`,
				);
			for (const name of args.to) {
				if (isWildcardRecipient(name))
					throw invalid(
						"args",
						"projects: broadcast and wildcard recipients are not supported; list explicit thread names",
					);
			}
			const rawText = args.text ?? args.message;
			if (rawText === undefined) throw invalid("args", "projects: give the message in `text`");
			const text = sanitizeIntercomMessage(rawText);
			if (text === "") throw invalid("args", "projects: the message is empty");
			if (Array.from(text).length > INTERCOM_TEXT_MAX)
				throw invalid("args", `projects: the message is too long (max ${INTERCOM_TEXT_MAX} characters)`);
			const replyTo = args.inReplyTo ?? args.in_reply_to;
			const requestKey = args.request_id ?? args.requestId;
			const op = sanitizeIntercomOp(requestKey ?? String(api.taskId));
			if (op === "") throw invalid("args", "projects: a request operation id is required");
			const caller = conversationKey(api.conversationId);
			const senderToken = intercomSenderToken(await deps.secret(context), caller);
			const sent = await chord(async (ctx) => {
				const intercom = await ctx.get(Intercom, { session });
				return await intercom.send(
					{
						project: deps.project as unknown as string,
						sender: caller,
						senderToken,
						op,
						to: args.to,
						text,
						...(replyTo === undefined ? {} : { inReplyTo: replyTo }),
					},
					ctx,
				);
			}, context);
			const results: IntercomReceipt[] = [];
			for (const receipt of sent.results) {
				if (
					receipt.state !== "queued" ||
					receipt.id === null ||
					receipt.conversation === null ||
					receipt.requestId === null
				) {
					results.push(receipt);
					continue;
				}
				const claim = await chord(async (ctx) => {
					const intercom = await ctx.get(Intercom, { session });
					return await intercom.claimDelivery({ sender: caller, senderToken, id: receipt.id! }, ctx);
				}, context);
				const row = claim.row;
				if (!claim.ok || row === null || row.target === undefined || row.text === undefined) {
					results.push({ ...receipt, state: claim.state, reason: claim.reason ?? receipt.reason });
					continue;
				}
				const id = row.id;
				const targetKey = row.target;
				try {
					const target = await api.conversation(conversationId(targetKey), context);
					if (target === undefined) throw new Error("no conversation");
					await target.submit(
						{
							...inputDraft(row.author, row.text, []),
							whenBusy: "followUp",
							requestId: outboxSubmissionRequestId(row.author, id),
						},
						context,
					);
					try {
						await chord(async (ctx) => {
							const intercom = await ctx.get(Intercom, { session });
							await intercom.ack({ sender: caller, senderToken, id }, ctx);
						}, context);
					} catch {
						// The row stays pending for the sweep; the same request id dedupes the retry in Pi.
					}
					results.push({ ...receipt, state: "admitted", reason: null });
				} catch (error) {
					const message = outboxErrorMessage(error);
					const permanent = classifyOutboxError(error) === "permanent";
					try {
						await chord(async (ctx) => {
							const intercom = await ctx.get(Intercom, { session });
							await intercom.fail({ sender: caller, senderToken, id, error: message, permanent }, ctx);
						}, context);
					} catch {
						// The row stays pending for the sweep to retry.
					}
					results.push({
						...receipt,
						state: permanent ? "failed" : "queued",
						reason: sanitizeIntercomReason(message),
					});
				}
			}
			return answered({ batch: sent.batch, sender: sent.sender, results });
		},
	});
}

/** The status tool: the calling sender's own bounded delivery states, never another sender's and never bodies. */
export function intercomStatusTool(deps: IntercomToolDeps) {
	return defineTool({
		name: INTERCOM_STATUS,
		description:
			"Reads your own bounded peer-follow-up delivery status (never another conversation's, never a message body, " +
			"and never read/answered/delivered): per recipient the batch id, stable request id, recipient, conversation " +
			"and admission state (queued, admitted, refused or failed) with a short reason. Pass a batch id from " +
			"intercom_send to narrow it; with none, your recent rows are returned (at most 50). A queued row is durable " +
			"and retried by the server sweep; an admitted row is an input Pi admitted, not proof the recipient read it.",
		parameters: obj({
			batch: opt(str({ min: 1, max: 160 })),
			request_id: opt(str({ min: 1, max: 300 })),
			requestId: opt(str({ min: 1, max: 300 })),
		}),
		structuredOutputSchema: IntercomStatusResult,
		replay: "safe",
		execute: async (args, api, context) => {
			settingsOf(deps);
			const session = sessionOf(deps);
			const caller = conversationKey(api.conversationId);
			const senderToken = intercomSenderToken(await deps.secret(context), caller);
			const requestId = args.request_id ?? args.requestId;
			return await chord(async (ctx) => {
				const intercom = await ctx.get(Intercom, { session });
				const result = await intercom.status(
					{
						sender: caller,
						senderToken,
						...(args.batch === undefined ? {} : { batch: args.batch }),
						...(requestId === undefined ? {} : { requestId }),
					},
					ctx,
				);
				return answered(result);
			}, context);
		},
	});
}
