// The server's sweep: every half minute (PROJECT_ORCHESTRATOR_SWEEP_MS for tests) it looks at every project and
// - nudges the orchestrator about a thread that rested with activity newer than its own last sign of life (a run whose
//   report may have been missed), once per activity;
// - tells the orchestrator when a room is free again after spawns refused by the project's thread limit, all refused
//   names at once, then forgets the refusals;
// - tells the orchestrator when a thread's question to a person is settled (answered, declined, expired or closed),
//   once per question, read from the question's request outcome.
// What to tell is decided by pure functions in `src/shared/sweep.ts`; this file reads the session and writes the
// messages and the project's memory of what was told.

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
	sleep,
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
import { type NoticeKind, noticeText, nudgeNotice, questionNotice, roomNotice } from "./shared/notices.ts";
import { missedRuns, roomFreed, settledQuestions } from "./shared/sweep.ts";

/** How often the sweep runs; `PROJECT_ORCHESTRATOR_SWEEP_MS` for tests. */
const EVERY_MS = Number(process.env.PROJECT_ORCHESTRATOR_SWEEP_MS) || 30_000;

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
		self.onLive(async (ctx) => {
			for (;;) {
				await sleep(EVERY_MS, ctx);
				await pass(ctx);
			}
		});
		return {};
	});
}

/** One look at every project; one that fails leaves the others theirs. */
export async function pass(ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const pi = await ctx.get(Workspace, { workspace: PI_WORKSPACE });
	const { workspace } = pi.info.value;
	pi.release();
	const list = await ctx.get(SelectionList, { screen: "sweep", selection: Projects.name, workspace });
	try {
		const { rows } = await until(list.list, (now) => now !== undefined, ctx);
		for (const row of rows) {
			const thing = idOf(ProjectKind, { thing: row.row as never, kind: row.kind } as never);
			if (thing === undefined) continue;
			try {
				await project(row.parent, thing, ctx);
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
			const [main, conversations, subagents] = await Promise.all([
				until(agent.main, (value) => value !== undefined && value !== null, ctx),
				until(agent.conversations, (value) => value !== undefined, ctx),
				until(agent.subagents, (value) => value !== undefined, ctx),
			]);
			if (main === undefined || main === null) return undefined;
			return { main, conversations: conversations.rows, subagents: subagents.rows };
		} finally {
			agent.release();
		}
	} finally {
		things.release();
	}
}

/** One project: what to tell its orchestrator, and what to remember. */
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
		const [nudged, limit, refusals, asked] = await Promise.all([
			until(read.nudged, (value) => value !== undefined, ctx),
			until(read.maxThreads, (value) => value !== undefined, ctx),
			until(read.refusals, (value) => value !== undefined, ctx),
			until(read.asked, (value) => value !== undefined, ctx),
		]);
		const quiet =
			Object.keys(nudged).length === 0 && limit === 0 && refusals.length === 0 && Object.keys(asked).length === 0;
		if (quiet) return;
		const session = sessionOf(workspace);
		const now = await sessionNow(session, workspace, ctx);
		if (now === undefined) return;
		const control = await ctx.get(SessionControl, { session });
		/** Sends the orchestrator one notice and remembers it on the project. */
		const tell = async (text: string, id: string, kind: NoticeKind, about?: ConversationKey): Promise<void> => {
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
			await write.notice(
				{ id, kind, ...(about === undefined ? {} : { conversation: about }), text: noticeText(text) },
				ctx,
			);
		};
		try {
			// 1. Missed runs: a thread rested with activity after the orchestrator's own last one (and after its last nudge).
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
					await tell(
						nudgeNotice(nudge.name),
						`nudge:${nudge.conversation}:${nudge.at}`,
						"nudge",
						nudge.conversation,
					);
					await write.nudgeTold({ conversation: nudge.conversation, at: nudge.at as EpochMs }, ctx);
				}
			}
			// 2. A room is free again for the threads refused at the project's limit.
			const room = roomFreed(refusals, now.subagents.length, limit);
			if (room !== undefined) {
				await tell(roomNotice(now.subagents.length, limit, room.names), `room:${room.name}:${room.at}`, "room");
				for (const one of refusals) await write.clearRefusal({ name: one.name }, ctx);
			}
			// 3. A thread's question to a person is settled now (after the grace, and its request no longer open).
			if (Object.keys(asked).length > 0) {
				const stillOpen = new Set<string>();
				for (const [conversation, entry] of Object.entries(asked)) {
					const outcome = await outcomeOf(entry.request, ctx);
					if (outcome !== "settled") stillOpen.add(conversation);
				}
				const settled = settledQuestions(asked, stillOpen, Date.now());
				for (const one of settled) {
					const name = now.conversations.find((row) => row.conversation === one.conversation)?.name ?? "thread";
					await tell(questionNotice(name), `question:${one.conversation}:${one.at}`, "question", one.conversation);
					await write.questionSettled({ conversation: one.conversation }, ctx);
				}
			}
		} finally {
			control.release();
		}
	} finally {
		ref.release();
	}
}
