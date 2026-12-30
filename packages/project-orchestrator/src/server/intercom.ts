// Server-private peer intercom: a session-keyed durable outbox and the agent-only remote that writes to it. Peer
// message bodies live here, never in project state or its broad read tick. Delivery uses Pi's ordinary input path (the
// worker's direct follow-up submission, and the sweep's SessionControl retry), with the same effective request id on
// both sides so a crash between send and acknowledgement never admits a message twice.
//
// Sender identity is not trusted from a bare key: one session worker serves every conversation, so the server issues
// one secret to the bound session worker incarnation and every send/ack/fail/status must carry the per-sender HMAC
// capability derived from it; the worker retry path carries its own retry capability for due rows and retry claims.
// Local server-host calls posing as a worker are refused by incarnation.

import type { JsonValue } from "@earendil-works/pi-roam/v1";
import {
	type Admission,
	type Admit,
	allow,
	arr,
	bool,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	forbidden,
	idOf,
	int,
	invalid,
	keyed,
	method,
	nul,
	obj,
	opt,
	type PiRoamPrincipal,
	SessionId,
	str,
	ThingsList,
	union,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey, type InputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import type { ConversationInfo, SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { Intercom, ProjectKind } from "../../contract.ts";
import { projectsPlugin } from "../../plugin.ts";
import { type Admissions, EMPTY_ADMISSIONS } from "../shared/admission.ts";
import {
	ackIntercomMessage,
	claimIntercomRetry,
	dueIntercomMessages,
	enqueueIntercomBatch,
	failIntercomMessage,
	INTERCOM_BATCH_MAX,
	INTERCOM_ERROR_MAX,
	INTERCOM_ID_MAX,
	INTERCOM_NAME_MAX,
	INTERCOM_RECIPIENTS_MAX,
	INTERCOM_TEXT_MAX,
	IntercomBatchRequest,
	IntercomBindResult,
	IntercomDoc,
	IntercomMessage,
	IntercomReceipt,
	IntercomRetryResult,
	type IntercomRosterSource,
	IntercomStatusResult,
	intercomBatchId,
	intercomBodyHash,
	intercomBusyKeys,
	intercomExecutingBase,
	intercomReceiptState,
	intercomStatusOf,
	intercomWakeFor,
	isWildcardRecipient,
	planIntercomTargets,
	pruneWakeReservations,
	sanitizeIntercomMessage,
	sanitizeIntercomOp,
	sanitizeIntercomReason,
	sanitizeIntercomText,
} from "../shared/intercom.ts";
import {
	intercomNewSecret,
	intercomRetryToken,
	intercomSenderToken,
	intercomTokenMatches,
} from "../shared/intercom-auth.ts";
import { classifyOutboxError, outboxWireRequestId } from "../shared/outbox.ts";

function backoffBaseMs(): number {
	const raw = process.env.PROJECT_ORCHESTRATOR_INTERCOM_BACKOFF_BASE_MS;
	if (raw === undefined || raw.trim() === "") return 15_000;
	const value = Number(raw);
	return Number.isFinite(value) && value >= 0 ? value : 15_000;
}

function backoffCapMs(): number {
	const raw = process.env.PROJECT_ORCHESTRATOR_INTERCOM_BACKOFF_CAP_MS;
	if (raw === undefined || raw.trim() === "") return 5 * 60_000;
	const value = Number(raw);
	return Number.isFinite(value) && value >= 0 ? value : 5 * 60_000;
}

function wakeTtlMs(): number | undefined {
	const raw = process.env.PROJECT_ORCHESTRATOR_INTERCOM_WAKE_TTL_MS;
	if (raw === undefined || raw.trim() === "") return undefined;
	const value = Number(raw);
	return Number.isFinite(value) && value >= 0 ? value : undefined;
}

function wakeGraceMs(): number | undefined {
	const raw = process.env.PROJECT_ORCHESTRATOR_INTERCOM_WAKE_GRACE_MS;
	if (raw === undefined || raw.trim() === "") return undefined;
	const value = Number(raw);
	return Number.isFinite(value) && value >= 0 ? value : undefined;
}

export function migrateIntercomDoc(old: JsonValue, from: number): IntercomDoc {
	const empty = { messages: [], wakeReservations: [], replay: {} };
	if (from > 4 || typeof old !== "object" || old === null || Array.isArray(old)) return empty;
	const record = old as { readonly [key: string]: unknown };
	const messages = Array.isArray(record.messages) ? (record.messages as JsonValue[]) : [];
	const nextMessages = messages.flatMap((raw) => {
		if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return [];
		const row = raw as { readonly [key: string]: unknown };
		if (typeof row.id !== "string" || typeof row.batch !== "string") return [];
		return [
			{
				...row,
				bodyHash:
					typeof row.bodyHash === "string"
						? row.bodyHash
						: typeof row.text === "string"
							? intercomBodyHash(sanitizeIntercomMessage(row.text))
							: typeof row.textHash === "string"
								? row.textHash
								: "0",
				wakes: row.wakes === true,
			} as never,
		];
	});
	const wakeReservations = Array.isArray(record.wakeReservations)
		? (record.wakeReservations as IntercomDoc["wakeReservations"])
				.filter((one) => one !== null && typeof one === "object" && Array.isArray(one.rows))
				.map((one) =>
					from <= 3 && one.rows.length === 0 && typeof one.heldUntil !== "number"
						? { ...one, heldUntil: one.expiresAt }
						: one,
				)
		: [];
	const replay: Record<string, { sender: never; bodyHash: string; at: never }> = {};
	if (from >= 3 && typeof record.replay === "object" && record.replay !== null && !Array.isArray(record.replay)) {
		for (const [batch, raw] of Object.entries(record.replay as Record<string, unknown>)) {
			if (typeof raw !== "object" || raw === null || Array.isArray(raw)) continue;
			const entry = raw as { readonly [key: string]: unknown };
			if (typeof entry.sender !== "string" || typeof entry.bodyHash !== "string" || typeof entry.at !== "number")
				continue;
			replay[batch] = { sender: entry.sender as never, bodyHash: entry.bodyHash, at: entry.at as never };
		}
	} else {
		for (const row of nextMessages as Array<{
			sender?: string;
			bodyHash?: string;
			at?: number;
			batch?: string;
			createdAt?: number;
		}>) {
			if (row.batch === undefined || row.sender === undefined || row.bodyHash === undefined) continue;
			replay[row.batch] = { sender: row.sender as never, bodyHash: row.bodyHash, at: (row.createdAt ?? 0) as never };
		}
	}
	const worker =
		record.worker !== null && typeof record.worker === "object" && !Array.isArray(record.worker)
			? (record.worker as IntercomDoc["worker"])
			: undefined;
	return {
		messages: nextMessages,
		wakeReservations,
		replay,
		...(worker === undefined ? {} : { worker }),
	};
}

/** One session's stored peer outbox (a keyed document, server-private). Version 2 adds wake reservations and binding. */
const IntercomStore = projectsPlugin.document("intercom", {
	version: 4,
	schema: IntercomDoc,
	keyed: true,
	persist: true,
	initial: () => ({ messages: [], wakeReservations: [], replay: {} }),
	migrate: migrateIntercomDoc,
	checkpointWhen: () => true,
});

const EnqueueResult = obj({ results: arr(IntercomReceipt, { max: 32 }) });

/** Server-private services behind the intercom remote and the sweep. */
export const IntercomService = projectsPlugin.local("intercom-store", {
	version: 1,
	params: {},
	members: {
		snapshots: keyed(IntercomDoc),
		enqueue: method(IntercomBatchRequest, EnqueueResult),
		bind: method(obj({ session: SessionId, incarnation: str({ min: 1, max: 200 }) }), IntercomBindResult),
		secretFor: method(
			obj({ session: SessionId, incarnation: str({ min: 1, max: 200 }) }),
			union([str({ min: 1, max: 200 }), nul()]),
		),
		row: method(
			obj({ session: SessionId, id: str({ min: 1, max: INTERCOM_ID_MAX }) }),
			union([IntercomMessage, nul()]),
		),
		ack: method(
			obj({
				session: SessionId,
				sender: str({ min: 1, max: 20 }),
				id: str({ min: 1, max: INTERCOM_ID_MAX }),
			}),
			nul(),
		),
		fail: method(
			obj({
				session: SessionId,
				sender: str({ min: 1, max: 20 }),
				id: str({ min: 1, max: INTERCOM_ID_MAX }),
				error: str({ min: 1, max: 1_000 }),
				permanent: bool(),
			}),
			nul(),
		),
		due: method(
			obj({
				session: SessionId,
				project: str({ min: 1, max: 200 }),
				now: int({ min: 0 }),
				limit: int({ min: 1, max: 50 }),
			}),
			arr(IntercomMessage, { max: 50 }),
		),
		claimRetry: method(
			obj({
				session: SessionId,
				sender: opt(ConversationKey),
				id: str({ min: 1, max: INTERCOM_ID_MAX }),
				eligible: bool(),
				reason: union([str({ max: 300 }), nul()]),
				wakes: bool(),
				observedBusy: opt(arr(ConversationKey, { max: 200 })),
				maxExecuting: int({ min: 0, max: 50 }),
				executingBase: int({ min: 0, max: 1_000 }),
			}),
			IntercomRetryResult,
		),
		status: method(
			obj({
				session: SessionId,
				sender: str({ min: 1, max: 20 }),
				batch: opt(str({ min: 1, max: INTERCOM_BATCH_MAX })),
				requestId: opt(str({ min: 1, max: 300 })),
			}),
			IntercomStatusResult,
		),
		clear: method(obj({ session: SessionId }), nul()),
	},
});

/** The session's live agent rows, read on the server (the same source the sweep uses). */
type SessionAgents = {
	readonly main: ConversationKey;
	readonly conversations: readonly ConversationInfo[];
	readonly subagents: readonly SubagentRow[];
	readonly archivedSubagents: readonly SubagentRow[];
};

export async function readSessionAgents(
	session: SessionId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<SessionAgents | undefined> {
	try {
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		try {
			const listed = await things.list.watch(ctx);
			try {
				const row = listed.value.rows.findLast((one) => !one.hidden);
				if (row === undefined) return undefined;
				const agentThing = idOf(AgentKind, row);
				if (agentThing === undefined) return undefined;
				const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: agentThing });
				try {
					const [main, conversations, subagents, archived] = await Promise.all([
						until(agent.main, (value) => value !== undefined && value !== null, ctx),
						until(agent.conversations, (value) => value !== undefined, ctx),
						until(agent.subagents, (value) => value !== undefined, ctx),
						until(agent.archivedSubagents, (value) => value !== undefined, ctx),
					]);
					if (main === undefined || main === null) return undefined;
					return {
						main: main as ConversationKey,
						conversations: conversations.rows,
						subagents: subagents.rows,
						archivedSubagents: archived.rows,
					};
				} finally {
					agent.release();
				}
			} finally {
				await listed.stop();
			}
		} finally {
			things.release();
		}
	} catch {
		return undefined;
	}
}

/** The project values the roster policy needs, read fresh on the server. */
export async function readServerProjectState(
	session: SessionId,
	project: string,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<{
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
	readonly admissions: Admissions;
	readonly maxExecuting: number;
	readonly asked: Record<string, { readonly conversation: ConversationKey; readonly request?: string }>;
}> {
	const ref = await ctx.get(ProjectKind.contract, { workspace: session as never, thing: project as never });
	try {
		const read = withTicks(ref, "read");
		if (read === undefined) throw forbidden("projects: this project's read tick is not available");
		const [notes, outputs, pulls, reports, verified, reviews, worktrees, admissions, maxExecuting, asked] =
			await Promise.all([
				until(read.notes, (value) => value !== undefined, ctx),
				until(read.outputs, (value) => value !== undefined, ctx),
				until(read.pulls, (value) => value !== undefined, ctx),
				until(read.reports, (value) => value !== undefined, ctx),
				until(read.verified, (value) => value !== undefined, ctx),
				until(read.reviews, (value) => value !== undefined, ctx),
				until(read.worktrees, (value) => value !== undefined, ctx),
				until(read.admissions, (value) => value !== undefined, ctx),
				until(read.maxExecuting, (value) => value !== undefined, ctx),
				until(read.asked, (value) => value !== undefined, ctx),
			]);
		return {
			notes: (notes ?? {}) as never,
			outputs: (outputs ?? {}) as never,
			pulls: (pulls ?? {}) as never,
			reports: (reports ?? {}) as never,
			verified: (verified ?? {}) as never,
			reviews: (reviews ?? {}) as never,
			worktrees: (worktrees ?? []) as never,
			admissions: (admissions ?? EMPTY_ADMISSIONS) as Admissions,
			maxExecuting: maxExecuting ?? 0,
			asked: (asked ?? {}) as never,
		};
	} finally {
		ref.release();
	}
}

/** A sender as the session's agent thing proves it: derived name/author, never trusted from the caller's word. */
type Member = { readonly author: InputAuthor; readonly name: string; readonly archived: boolean };

export function memberOf(agents: SessionAgents, sender: ConversationKey): Member | undefined {
	const nameOf = (raw: string) =>
		sanitizeIntercomText(raw, INTERCOM_NAME_MAX, { singleLine: true, truncate: true }).trim() || "thread";
	if (sender === agents.main) {
		return {
			author: { kind: "conversation", conversation: sender, name: "main", main: true },
			name: "main",
			archived: false,
		};
	}
	const open = agents.subagents.find((row) => row.conversation === sender);
	if (open !== undefined) {
		const name = nameOf(open.name);
		return { author: { kind: "conversation", conversation: sender, name }, name, archived: false };
	}
	const archived = agents.archivedSubagents.find((row) => row.conversation === sender);
	if (archived !== undefined) {
		const name = nameOf(archived.name);
		return { author: { kind: "conversation", conversation: sender, name }, name, archived: true };
	}
	return undefined;
}

export function sourceOf(
	agents: SessionAgents,
	sender: ConversationKey,
	project: Awaited<ReturnType<typeof readServerProjectState>>,
	now: number,
): IntercomRosterSource {
	const asked = new Map<ConversationKey, { readonly request?: string }>();
	for (const entry of Object.values(project.asked)) {
		if (entry === undefined) continue;
		if (!asked.has(entry.conversation))
			asked.set(entry.conversation, entry.request === undefined ? {} : { request: entry.request });
	}
	return {
		main: agents.main,
		caller: sender,
		open: agents.subagents,
		archived: agents.archivedSubagents,
		conversations: agents.conversations,
		known: true,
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

/** Serves the durable store on `host` (server-private; the sweep and the remote use it). */
function serveIntercomStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(IntercomService, (_params, self) => {
		const docs = self.document(IntercomStore);
		return {
			snapshots: docs,
			enqueue: (request, ctx) =>
				self.tx(async (tx) => {
					const doc = await tx.draft(docs, request.session);
					const outcome = enqueueIntercomBatch(
						doc.messages,
						doc.wakeReservations,
						request,
						Date.now(),
						{ wakeTtlMs: wakeTtlMs() },
						doc.replay,
					);
					if (!outcome.ok) throw invalid("args", outcome.error);
					doc.replay = outcome.replay;
					doc.wakeReservations = outcome.wakeReservations;
					if (outcome.changed) doc.messages = outcome.messages;
					return { results: outcome.results };
				}, ctx),
			bind: async ({ session, incarnation }, ctx) =>
				await self.tx(async (tx) => {
					const doc = await tx.draft(docs, session);
					if (doc.worker?.incarnation === incarnation)
						throw forbidden("projects: this session's worker is already bound to intercom");
					const secret = intercomNewSecret();
					doc.worker = { incarnation, secret };
					return { secret };
				}, ctx),
			row: async ({ session, id }, ctx) =>
				await self.tx(async (tx) => {
					const doc = await tx.draft(docs, session);
					const found = doc.messages.find((row) => row.id === id);
					return found === undefined ? null : ({ ...found, author: { ...found.author } } as IntercomMessage);
				}, ctx),
			secretFor: async ({ session, incarnation }, ctx) =>
				await self.tx(async (tx) => {
					const doc = await tx.draft(docs, session);
					return doc.worker?.incarnation === incarnation ? doc.worker.secret : null;
				}, ctx),
			ack: async ({ session, sender, id }, ctx) => {
				await self.tx(async (tx) => {
					const doc = await tx.draft(docs, session);
					const existing = doc.messages.find((row) => row.id === id);
					if (existing !== undefined && existing.sender !== sender)
						throw forbidden("projects: that intercom message belongs to another sender");
					const outcome = ackIntercomMessage(
						doc.messages,
						doc.wakeReservations,
						id,
						Date.now(),
						undefined,
						wakeGraceMs(),
					);
					if (outcome.changed) {
						doc.messages = outcome.messages;
						doc.wakeReservations = outcome.wakeReservations;
					}
					return null;
				}, ctx);
				return null;
			},
			fail: async ({ session, sender, id, error, permanent }, ctx) => {
				await self.tx(async (tx) => {
					const doc = await tx.draft(docs, session);
					const existing = doc.messages.find((row) => row.id === id);
					if (existing !== undefined && existing.sender !== sender)
						throw forbidden("projects: that intercom message belongs to another sender");
					const outcome = failIntercomMessage(doc.messages, doc.wakeReservations, id, {
						now: Date.now(),
						error,
						permanent: permanent || classifyOutboxError(error) === "permanent",
						backoffBaseMs: backoffBaseMs(),
						backoffCapMs: backoffCapMs(),
					});
					if (outcome.changed) {
						doc.messages = outcome.messages;
						doc.wakeReservations = outcome.wakeReservations;
					}
					return null;
				}, ctx);
				return null;
			},
			due: async ({ session, project, now, limit }, ctx) =>
				await self.tx(async (tx) => {
					const doc = await tx.draft(docs, session);
					doc.wakeReservations = pruneWakeReservations(doc.wakeReservations, now);
					return dueIntercomMessages(doc.messages, { now, project, limit }).map(
						(row): IntercomMessage => ({
							...row,
							author: { ...row.author } as IntercomMessage["author"],
						}),
					);
				}, ctx),
			claimRetry: async (
				{ session, sender, id, eligible, reason, wakes, observedBusy, maxExecuting, executingBase },
				ctx,
			) =>
				await self.tx(async (tx) => {
					const doc = await tx.draft(docs, session);
					const outcome = claimIntercomRetry(
						doc.messages,
						doc.wakeReservations,
						{ id, sender, eligible, reason, wakes, observedBusy, maxExecuting, executingBase },
						Date.now(),
						{ wakeTtlMs: wakeTtlMs() },
					);
					doc.messages = outcome.messages;
					doc.wakeReservations = outcome.wakeReservations;
					return { ok: outcome.ok, row: outcome.row, reason: outcome.reason, state: outcome.state };
				}, ctx),
			status: async ({ session, sender, batch, requestId }, ctx) =>
				await self.tx(async (tx) => {
					const doc = await tx.draft(docs, session);
					const results = intercomStatusOf(doc.messages, {
						sender: sender as ConversationKey,
						...(batch === undefined ? {} : { batch }),
						...(requestId === undefined ? {} : { requestId }),
					});
					if (results.length === 0 && (batch !== undefined || requestId !== undefined)) {
						const someone =
							batch !== undefined
								? doc.messages.some((row) => row.batch === batch)
								: doc.messages.some((row) => row.id === requestId || outboxWireRequestId(row.id) === requestId);
						if (someone) throw forbidden("projects: that intercom batch belongs to another sender");
					}
					return { batch: batch ?? null, results };
				}, ctx),
			clear: async ({ session }, ctx) => {
				await self.tx(async (tx) => {
					const doc = await tx.draft(docs, session);
					doc.messages = [];
					doc.wakeReservations = [];
					doc.replay = {};
					if (doc.worker !== undefined) delete doc.worker;
					return null;
				}, ctx);
				return null;
			},
		};
	});
}

const intercomDenied: Admission<never> = deny("projects: intercom is for this session's own worker only");

const admitIntercom: Admit<typeof Intercom, PiRoamPrincipal> = ({ session }, principal) =>
	principal.kind === "worker" && principal.session === session ? constant(allow({})) : constant(intercomDenied);

/** Serves the server-private store and the agent-only intercom remote on `host`. */
export function serveIntercom(host: FacetHost<PiRoamPrincipal>): void {
	serveIntercomStore(host);
	host.serve(
		Intercom,
		({ session }, principal, _admitted, self) => {
			const store = self.get(IntercomService, {});
			const serverRuntime = self.registry(ServerRuntime);
			const requireWorker = () => {
				if (principal.kind !== "worker" || principal.session !== session)
					throw forbidden("projects: intercom is only for this session's own worker");
			};
			const requireRemoteWorker = (ctx: Ctx<PiRoamPrincipal>) => {
				requireWorker();
				if (ctx.incarnation === serverRuntime.value.host.incarnation)
					throw forbidden("projects: intercom calls must come from the session's worker");
			};
			const authenticate = async (
				ctx: Ctx<PiRoamPrincipal>,
				token: string | undefined,
				options: { readonly sender?: ConversationKey; readonly retry?: boolean },
			) => {
				requireRemoteWorker(ctx);
				const secret = await store.secretFor({ session, incarnation: ctx.incarnation }, ctx);
				if (secret === null) throw forbidden("projects: this session's worker has not bound intercom");
				if (options.retry === true) {
					if (!intercomTokenMatches(token, intercomRetryToken(secret)))
						throw forbidden("projects: the intercom retry capability does not match this worker");
				} else if (
					options.sender === undefined ||
					!intercomTokenMatches(token, intercomSenderToken(secret, options.sender))
				)
					throw forbidden("projects: the sender capability does not match the sender");
				return secret;
			};
			return {
				bind: async (_args, ctx) => {
					requireRemoteWorker(ctx);
					return await store.bind({ session, incarnation: ctx.incarnation }, ctx);
				},
				send: async (args, ctx) => {
					await authenticate(ctx, args.senderToken, { sender: args.sender });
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
					const agents = await readSessionAgents(session, ctx);
					if (agents === undefined)
						throw invalid("args", "projects: this session's agent data isn't ready yet: try again in a moment");
					const sender = memberOf(agents, args.sender);
					if (sender === undefined) throw forbidden("projects: the sender is not a conversation of this session");
					if (sender.archived) throw forbidden("projects: an archived thread cannot send intercom messages");
					let project: Awaited<ReturnType<typeof readServerProjectState>>;
					try {
						project = await readServerProjectState(session, args.project, ctx);
					} catch (error) {
						ctx.abortSignal?.throwIfAborted();
						throw forbidden(
							`projects: that project is not readable in this session${error instanceof Error ? `: ${error.message}` : ""}`,
						);
					}
					const now = Date.now();
					const source = sourceOf(agents, args.sender, project, now);
					const plans = planIntercomTargets(source, args.to);
					if (plans.length === 0) throw invalid("args", "projects: list at least one explicit thread name");
					const text = sanitizeIntercomMessage(args.text);
					if (text === "") throw invalid("args", "projects: the message is empty");
					if (Array.from(text).length > INTERCOM_TEXT_MAX)
						throw invalid("args", `projects: the message is too long (max ${INTERCOM_TEXT_MAX} characters)`);
					const op = sanitizeIntercomOp(args.op);
					if (op === "") throw invalid("args", "projects: a request operation id is required");
					const batch = intercomBatchId(args.sender, op);
					const targets = plans.map((plan) => ({
						to: plan.to,
						target: plan.target,
						refusal: plan.ok ? null : sanitizeIntercomReason(plan.reason),
						wakes: plan.ok ? plan.wakes : false,
					}));
					const result = await store.enqueue(
						{
							session,
							project: args.project,
							batch,
							sender: args.sender,
							senderName: sender.name,
							author: sender.author,
							text,
							...(args.inReplyTo === undefined ? {} : { replyTo: args.inReplyTo }),
							targets,
							observedBusy: intercomBusyKeys(source),
							maxExecuting: source.maxExecuting,
							executingBase: intercomExecutingBase(source),
						},
						ctx,
					);
					return {
						batch,
						sender: args.sender,
						senderName: sender.name,
						author: sender.author,
						results: result.results,
					};
				},
				ack: async (args, ctx) => {
					await authenticate(ctx, args.senderToken, { sender: args.sender });
					const agents = await readSessionAgents(session, ctx);
					if (agents === undefined || memberOf(agents, args.sender) === undefined)
						throw forbidden("projects: the sender is not a conversation of this session");
					await store.ack({ session, sender: args.sender, id: args.id }, ctx);
					return null;
				},
				fail: async (args, ctx) => {
					await authenticate(ctx, args.senderToken, { sender: args.sender });
					const agents = await readSessionAgents(session, ctx);
					if (agents === undefined || memberOf(agents, args.sender) === undefined)
						throw forbidden("projects: the sender is not a conversation of this session");
					await store.fail(
						{
							session,
							sender: args.sender,
							id: args.id,
							error: args.error.slice(0, INTERCOM_ERROR_MAX),
							permanent: args.permanent === true,
						},
						ctx,
					);
					return null;
				},
				status: async (args, ctx) => {
					await authenticate(ctx, args.senderToken, { sender: args.sender });
					const agents = await readSessionAgents(session, ctx);
					if (agents === undefined || memberOf(agents, args.sender) === undefined)
						throw forbidden("projects: the sender is not a conversation of this session");
					return await store.status(
						{
							session,
							sender: args.sender,
							...(args.batch === undefined ? {} : { batch: args.batch }),
							...(args.requestId === undefined ? {} : { requestId: args.requestId }),
						},
						ctx,
					);
				},
				due: async (args, ctx) => {
					await authenticate(ctx, args.retryToken, { retry: true });
					return await store.due({ session, project: args.project, now: Date.now(), limit: args.limit }, ctx);
				},
				claimDelivery: async (args, ctx) => {
					await authenticate(ctx, args.senderToken, { sender: args.sender });
					const row = await store.row({ session, id: args.id }, ctx);
					if (row === null)
						return { ok: false, row: null, reason: "intercom row was not found", state: "failed" as const };
					if (row.sender !== args.sender)
						return {
							ok: false,
							row: null,
							reason: "intercom row belongs to another sender",
							state: "refused" as const,
						};
					if (row.state !== "pending")
						return {
							ok: false,
							row: null,
							reason: row.state === "sent" ? null : "intercom row is no longer pending",
							state: intercomReceiptState(row.state),
						};
					const agents = await readSessionAgents(session, ctx);
					if (agents === undefined) throw invalid("args", "projects: this session's agent data isn't ready yet");
					const project = await readServerProjectState(session, row.project, ctx);
					const source = sourceOf(agents, row.sender, project, Date.now());
					const wake =
						row.target === undefined
							? { eligible: false, reason: "recipient thread is no longer open", wakes: false }
							: intercomWakeFor(source, row.target);
					return await store.claimRetry(
						{
							session,
							sender: row.sender,
							id: row.id,
							eligible: wake.eligible,
							reason: wake.reason,
							wakes: wake.wakes,
							observedBusy: intercomBusyKeys(source),
							maxExecuting: source.maxExecuting,
							executingBase: intercomExecutingBase(source),
						},
						ctx,
					);
				},
				claimRetry: async (args, ctx) => {
					await authenticate(ctx, args.retryToken, { retry: true });
					return await store.claimRetry(
						{
							session,
							sender: args.sender,
							id: args.id,
							eligible: args.eligible,
							reason: args.reason,
							wakes: args.wakes,
							observedBusy: args.observedBusy,
							maxExecuting: args.maxExecuting,
							executingBase: args.executingBase,
						},
						ctx,
					);
				},
			};
		},
		{ admit: admitIntercom },
	);
}
