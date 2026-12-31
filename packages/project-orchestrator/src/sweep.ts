// The server's sweep: every half minute (PROJECT_ORCHESTRATOR_SWEEP_MS for tests) it looks at every project and
// - retries the project's durable outbox rows due now through SessionControl (the only principal admitted there) and
//   acknowledges each only after its send succeeded, remembering its panel notice once;
// - nudges the orchestrator about a thread that rested with activity newer than its own last sign of life (a run whose
//   report may have been missed), once per activity — also on a fresh default project;
// - tells the orchestrator when a room is free again after spawns refused by the project's thread limit, only the
//   refusals that fit the free slots, clearing each by its exact id;
// - tells the orchestrator when a thread's question to a person is settled (answered, declined, expired or closed),
//   once per question, settling only the exact question entry that was checked.
// What to tell is decided by pure functions in `src/shared/sweep.ts` and `src/shared/outbox.ts`; this file reads the
// session and writes the messages and the project's memory of what was told. Each project runs under its own bounded
// deadline and each step catches its own failure, so one stalled or failing project or step never blocks the others.

import {
	type Ctx,
	contribute,
	type EpochMs,
	type FacetHost,
	idOf,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	reportError,
	SelectionList,
	sessionOf,
	ThingsList,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { RequestOutcomeOf } from "@earendil-works/pi-roam/v1/server";
import {
	AgentKind,
	type ConversationInfo,
	SessionControl,
	type SubagentRow,
} from "@earendil-works/pi-roam/v1/sessions";
import { ProjectKind, Projects } from "../contract.ts";
import { projectsPlugin } from "../plugin.ts";
import { IntercomService, readServerProjectState, sourceOf } from "./server/intercom.ts";
import { runProjectPasses } from "./server/project-passes.ts";
import type { AdmissionEvent, AdmissionSnapshot } from "./shared/admission.ts";
import { INTERCOM_PER_PASS, intercomBusyKeys, intercomExecutingBase, intercomWakeFor } from "./shared/intercom.ts";
import {
	admissionFailedNotice,
	admissionNotice,
	type NoticeKind,
	noticeText,
	nudgeNotice,
	questionNotice,
	roomNotice,
	roomOpenNotice,
} from "./shared/notices.ts";
import { classifyOutboxError, dueOutbox, outboxErrorMessage, outboxRetryRequestId } from "./shared/outbox.ts";
import { missedRuns, roomFreed, settledQuestions } from "./shared/sweep.ts";
import { noticeAttemptEvent } from "./shared/trace.ts";

/** How often the sweep runs; `PROJECT_ORCHESTRATOR_SWEEP_MS` for tests. */
const EVERY_MS = Number(process.env.PROJECT_ORCHESTRATOR_SWEEP_MS) || 30_000;

/** How long one project's sweep work may take before its context aborts; `PROJECT_ORCHESTRATOR_SWEEP_PROJECT_MS` for tests. */
const PROJECT_MS = Number(process.env.PROJECT_ORCHESTRATOR_SWEEP_PROJECT_MS) || 15_000;

/** The plugin's author on the messages the sweep sends. */
const AUTHOR = { kind: "plugin", plugin: projectsPlugin.name, name: "Project Orchestrator" } as const;

/** Whether a thread's recorded question is still open: its request's outcome, or `undefined` when none was recorded. */
async function outcomeOf(
	request: string | undefined,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<"open" | "settled" | undefined> {
	if (request === undefined) return undefined;
	const ref = await ctx.get(RequestOutcomeOf, { request: request as never });
	try {
		const outcome = await until(ref.outcome, (value) => value !== undefined, ctx);
		return outcome.kind === "open" ? "open" : "settled";
	} finally {
		ref.release();
	}
}

/** Serves the sweep on `host`. */
export function serveSweep(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, projectsPlugin.id("sweep"), (self) => {
		self.onLive((ctx) => runProjectPasses("sweep", EVERY_MS, () => pass(ctx), ctx));
		return {};
	});
}

/**
 * Awaits `work` at most `ms` (0/undefined: no extra deadline). Pi's per-handler Ctx cannot take a child abort signal
 * (`withAbortSignal` returns a plain chord Context without `get`), so the deadline bounds the sweep's own latency by
 * racing; a stalled underlying read may finish later, but it never holds up the next project.
 */
async function within<T>(
	ctx: Ctx<PiRoamPrincipal>,
	ms: number,
	work: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	if (!(ms > 0)) return await work(ctx);
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new Error(`projects: the sweep step timed out after ${ms} ms`)), ms);
	});
	try {
		return await Promise.race([work(ctx), timeout]);
	} finally {
		if (timer !== undefined) clearTimeout(timer);
	}
}

/** One look at every project; one that fails or stalls past its deadline leaves the others theirs. */
export async function pass(
	ctx: Ctx<PiRoamPrincipal>,
	options: { readonly projectTimeoutMs?: number } = {},
): Promise<void> {
	const pi = await ctx.get(Workspace, { workspace: PI_WORKSPACE });
	const { workspace } = pi.info.value;
	pi.release();
	const list = await ctx.get(SelectionList, { screen: "sweep", selection: Projects.name, workspace });
	const timeout = options.projectTimeoutMs ?? PROJECT_MS;
	try {
		const { rows } = await until(list.list, (now) => now !== undefined, ctx);
		for (const row of rows) {
			const thing = idOf(ProjectKind, { thing: row.row as never, kind: row.kind } as never);
			if (thing === undefined) continue;
			try {
				await within(ctx, timeout, (inner) => project(row.parent, thing, inner));
			} catch (error) {
				ctx.abortSignal?.throwIfAborted();
				reportError(`projects: the sweep of ${thing} could not run`, error, ctx);
			}
		}
	} finally {
		list.release();
	}
}

/** A session's conversations as the sweep reads them from its agent thing. */
type Session = {
	readonly main: ConversationKey;
	readonly conversations: readonly ConversationInfo[];
	readonly subagents: readonly SubagentRow[];
	readonly archivedSubagents: readonly SubagentRow[];
};

/** The session's main conversation, its conversations and its open subagents, from its agent thing. */
async function sessionNow(
	session: ReturnType<typeof sessionOf>,
	workspace: Parameters<typeof sessionOf>[0],
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Session | undefined> {
	const things = await ctx.get(ThingsList, { workspace, kind: AgentKind.name, from: "" });
	try {
		const listed = await things.list.watch(ctx);
		const row = listed.value.rows.findLast((one) => !one.hidden);
		await listed.stop();
		if (row === undefined) return undefined;
		const agentThing = idOf(AgentKind, row);
		if (agentThing === undefined) return undefined;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: agentThing });
		try {
			const [main, conversations, subagents, archivedSubagents] = await Promise.all([
				until(agent.main, (value) => value !== undefined && value !== null, ctx),
				until(agent.conversations, (value) => value !== undefined, ctx),
				until(agent.subagents, (value) => value !== undefined, ctx),
				until(agent.archivedSubagents, (value) => value !== undefined, ctx),
			]);
			if (main === undefined || main === null) return undefined;
			return {
				main,
				conversations: conversations.rows,
				subagents: subagents.rows,
				archivedSubagents: archivedSubagents.rows,
			};
		} finally {
			agent.release();
		}
	} finally {
		things.release();
	}
}

/** One project: what to tell its orchestrator, and what to remember. Every step is guarded on its own. */
async function project(
	workspace: Parameters<typeof sessionOf>[0],
	thing: NonNullable<ReturnType<typeof idOf<typeof ProjectKind>>>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const ref = await ctx.get(ProjectKind.contract, { workspace, thing });
	try {
		const read = withTicks(ref, "read");
		const write = withTicks(ref, "write");
		if (read === undefined || write === undefined) return;
		const [nudged, limit, refusals, asked, outbox, admissions] = await Promise.all([
			until(read.nudged, (value) => value !== undefined, ctx),
			until(read.maxThreads, (value) => value !== undefined, ctx),
			until(read.refusals, (value) => value !== undefined, ctx),
			until(read.asked, (value) => value !== undefined, ctx),
			until(read.outbox, (value) => value !== undefined, ctx),
			until(read.admissions, (value) => value !== undefined, ctx),
		]);
		const session = sessionOf(workspace);
		const now = await sessionNow(session, workspace, ctx);
		if (now === undefined) return;
		const control = await ctx.get(SessionControl, { session });
		/** Sends the orchestrator one notice and remembers it on the project for the panel. */
		const tell = async (text: string, id: string, kind: NoticeKind, about?: ConversationKey): Promise<void> => {
			try {
				await control.send(
					{
						conversation: now.main,
						text,
						author: AUTHOR,
						// The same notice again (a restart between the two steps) is taken once.
						requestId: `projects:${id}`,
						whenBusy: "followUp",
					},
					ctx,
				);
			} catch (error) {
				// A failed send is recorded as a transient notice attempt (metadata only). The server allocates the attempt
				// number atomically from the committed ledger, so a delayed failure and a faster retry always get distinct
				// attempts and neither overwrites the other (no snapshot-based numbering here).
				try {
					const event = noticeAttemptEvent({
						noticeId: id,
						notice: kind,
						attempt: 1,
						outcome: "transient_failure",
						at: Date.now(),
						...(about === undefined ? {} : { conversation: about }),
					});
					const pending = write.recordTrace?.({ event }, ctx);
					void pending?.catch(() => undefined);
				} catch {
					// A trace failure never hides or changes the send failure.
				}
				throw error;
			}
			await write.notice(
				{ id, kind, ...(about === undefined ? {} : { conversation: about }), text: noticeText(text) },
				ctx,
			);
		};
		try {
			// 0. Durable outbox rows due now: retry as the server principal, acknowledge only after a successful send.
			try {
				for (const entry of dueOutbox(outbox, Date.now())) {
					try {
						await control.send(
							{
								conversation: now.main,
								text: entry.text,
								author: entry.author,
								requestId: outboxRetryRequestId(entry.id),
								whenBusy: entry.whenBusy,
							},
							ctx,
						);
						await write.outboxAck({ id: entry.id }, ctx);
					} catch (error) {
						ctx.abortSignal?.throwIfAborted();
						const permanent = classifyOutboxError(error) === "permanent";
						try {
							await write.outboxFail({ id: entry.id, error: outboxErrorMessage(error), permanent }, ctx);
						} catch (recordError) {
							reportError(
								`projects: the sweep could not record the outbox failure of ${entry.id}`,
								recordError,
								ctx,
							);
						}
					}
				}
			} catch (error) {
				ctx.abortSignal?.throwIfAborted();
				reportError(`projects: the sweep could not retry the outbox of ${thing}`, error, ctx);
			}
			// 0b. Durable peer intercom rows due now: retry as the server principal after re-running full wake
			// eligibility, atomically claiming any needed idle slot, acknowledging only after a successful send.
			try {
				const intercom = await ctx.get(IntercomService, {});
				const duePeer = await intercom.due(
					{ session, project: thing, now: Date.now(), limit: INTERCOM_PER_PASS },
					ctx,
				);
				for (const entry of duePeer) {
					try {
						const fresh = await sessionNow(session, workspace, ctx);
						if (fresh === undefined) continue;
						const projectState = await readServerProjectState(session, thing, ctx);
						const source = sourceOf(fresh, entry.sender, projectState, Date.now());
						const wake =
							entry.target === undefined
								? { eligible: false, reason: "recipient thread is no longer open", wakes: false }
								: intercomWakeFor(source, entry.target);
						const decision = await intercom.claimRetry(
							{
								session,
								id: entry.id,
								eligible: wake.eligible,
								reason: wake.reason,
								wakes: wake.wakes,
								observedBusy: intercomBusyKeys(source),
								maxExecuting: source.maxExecuting,
								executingBase: intercomExecutingBase(source),
							},
							ctx,
						);
						const row = decision.row;
						if (!decision.ok || row === null || row.target === undefined || row.text === undefined) continue;
						await control.send(
							{
								conversation: row.target,
								text: row.text,
								author: row.author,
								requestId: outboxRetryRequestId(row.id),
								whenBusy: "followUp",
							},
							ctx,
						);
						await intercom.ack({ session, sender: row.sender, id: row.id }, ctx);
					} catch {
						ctx.abortSignal?.throwIfAborted();
						// Leave the row pending at its due time; the session worker's retry pass revalidates and claims
						// the same effective request id, or dead-letters a recipient that truly went away.
					}
				}
			} catch (error) {
				ctx.abortSignal?.throwIfAborted();
				reportError("projects: the sweep could not retry the intercom outbox of " + thing, error, ctx);
			}
			// 1. Missed runs: a thread rested with activity after the orchestrator's own last one (and after its last nudge).
			try {
				const main = now.conversations.find((one) => one.conversation === now.main);
				if (main !== undefined) {
					for (const nudge of missedRuns({
						main: { run: main.run.kind, lastActivityAt: main.lastActivityAt },
						subagents: now.subagents.map((row) => ({
							conversation: row.conversation,
							name: row.name,
							run: row.run.kind,
							lastActivityAt: row.lastActivityAt,
						})),
						nudged,
					})) {
						try {
							await tell(
								nudgeNotice(nudge.name),
								`nudge:${nudge.conversation}:${nudge.at}`,
								"nudge",
								nudge.conversation,
							);
							await write.nudgeTold({ conversation: nudge.conversation, at: nudge.at as EpochMs }, ctx);
						} catch (error) {
							ctx.abortSignal?.throwIfAborted();
							reportError(`projects: the sweep could not nudge ${nudge.name}`, error, ctx);
						}
					}
				}
			} catch (error) {
				ctx.abortSignal?.throwIfAborted();
				reportError(`projects: the missed-run sweep of ${thing} failed`, error, ctx);
			}
			// 2. Durable admission: reconcile reservations against the session (rest, archive, recovery, lease expiry), let
			// queued intents whose prerequisites are met take free slots, and tell the orchestrator once per batch.
			try {
				const live =
					(admissions?.reservations ?? []).some((one) => one.state === "reserved" || one.state === "attached") ||
					(admissions?.queue ?? []).some((one) => one.state === "waiting" || one.state === "reserved");
				if (live) {
					const snapshot: AdmissionSnapshot = {
						known: true,
						open: now.subagents.map((row) => ({
							conversation: row.conversation as string,
							name: row.name,
							busy: row.run.kind === "busy",
							lastActivityAt: row.lastActivityAt,
						})),
						archived: now.archivedSubagents.map((row) => ({
							conversation: row.conversation as string,
							name: row.name,
							busy: false,
							lastActivityAt: row.lastActivityAt,
						})),
						busy: [
							...new Set([
								...now.conversations
									.filter((row) => row.conversation !== now.main && row.run.kind === "busy")
									.map((row) => row.conversation as string),
								...now.subagents
									.filter((row) => row.run.kind === "busy")
									.map((row) => row.conversation as string),
							]),
						],
					};
					const reconciled = await write.reconcileAdmission({ snapshot }, ctx);
					const promoted = await write.promoteQueued({ snapshot, upTo: 20 }, ctx);
					const failures: AdmissionEvent[] = [
						...reconciled.events.filter((one) => one.kind === "failed"),
						...promoted.failed,
					];
					if (failures.length > 0) {
						const first = failures[0]!;
						try {
							await tell(
								admissionFailedNotice(failures),
								`admitfail:${first.id}:${first.at}`.slice(0, 160),
								"room",
							);
						} catch (error) {
							ctx.abortSignal?.throwIfAborted();
							reportError(`projects: the sweep could not announce failed queued work of ${thing}`, error, ctx);
						}
					}
					if (promoted.promoted.length > 0) {
						const first = promoted.promoted[0]!;
						try {
							await tell(
								admissionNotice(promoted.promoted),
								`admit:${first.id}:${first.at}`.slice(0, 160),
								"room",
							);
						} catch (error) {
							ctx.abortSignal?.throwIfAborted();
							reportError(`projects: the sweep could not announce admitted queued work of ${thing}`, error, ctx);
						}
					}
				}
			} catch (error) {
				ctx.abortSignal?.throwIfAborted();
				reportError(`projects: the admission sweep of ${thing} failed`, error, ctx);
			}
			// 3. A room is free again for the refused threads that fit (legacy name-only refusals): tell them and clear
			// each exact refusal.
			try {
				const room = roomFreed(refusals, now.subagents.length, limit);
				if (room !== undefined) {
					const newest = room.entries.reduce((last, one) => (one.at >= last.at ? one : last));
					try {
						await tell(
							limit <= 0 ? roomOpenNotice(room.names) : roomNotice(now.subagents.length, limit, room.names),
							`room:${newest.id}`.slice(0, 160),
							"room",
						);
						for (const one of room.entries) {
							try {
								await write.clearRefusal({ id: one.id }, ctx);
							} catch (error) {
								ctx.abortSignal?.throwIfAborted();
								reportError(`projects: the sweep could not clear a refusal of ${thing}`, error, ctx);
							}
						}
					} catch (error) {
						ctx.abortSignal?.throwIfAborted();
						reportError(`projects: the sweep could not announce room in ${thing}`, error, ctx);
					}
				}
			} catch (error) {
				ctx.abortSignal?.throwIfAborted();
				reportError(`projects: the room sweep of ${thing} failed`, error, ctx);
			}
			// 3. A thread's question to a person is settled now (past the grace, and its exact request no longer open).
			try {
				if (Object.keys(asked).length > 0) {
					const stillOpen = new Set<string>();
					for (const [id, entry] of Object.entries(asked)) {
						try {
							const outcome = await outcomeOf(entry.request, ctx);
							if (outcome !== "settled") stillOpen.add(id);
						} catch (error) {
							ctx.abortSignal?.throwIfAborted();
							// An unreadable outcome leaves this question alone this pass; others continue.
							stillOpen.add(id);
							reportError(`projects: the sweep could not read a question's outcome in ${thing}`, error, ctx);
						}
					}
					for (const one of settledQuestions(asked, stillOpen, Date.now())) {
						const name = now.conversations.find((row) => row.conversation === one.conversation)?.name ?? "thread";
						try {
							await tell(questionNotice(name), `question:${one.id}`.slice(0, 160), "question", one.conversation);
							await write.questionSettled({ id: one.id, at: one.at as EpochMs }, ctx);
						} catch (error) {
							ctx.abortSignal?.throwIfAborted();
							reportError(`projects: the sweep could not announce a settled question of ${thing}`, error, ctx);
						}
					}
				}
			} catch (error) {
				ctx.abortSignal?.throwIfAborted();
				reportError(`projects: the question sweep of ${thing} failed`, error, ctx);
			}
		} finally {
			control.release();
		}
	} finally {
		ref.release();
	}
}
