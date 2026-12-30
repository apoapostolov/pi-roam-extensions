// A project's agents on a real worker with a faux model: the orchestrator gets its prompt with the goal, and a
// conversation's note reaches the project. With the subagents plugin beside it, the project's coordination rules run
// for real: the thread limit and its refusals, concurrent questions, the verification gate before resolving, and a
// report's notice kept once by its run.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	idOf,
	PI_WORKSPACE,
	ThingsList,
	until,
	type WithTicks,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId, type ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { type ProviderRows, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionControl, type SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import {
	type KnowledgeEntry,
	type ModelRole,
	ProjectKind,
	ProjectSettingsKind,
	type ProjectSkill,
	type Worktree,
} from "../contract.ts";
import { resultFingerprint, revisionOf, workFingerprint } from "../src/agents/verify.ts";
import { outboxWireRequestId } from "../src/shared/outbox.ts";
import { nearestThinking } from "../src/shared/roles.ts";
import { threadStanding } from "../src/shared/threads.ts";
import { pass as sweepPass } from "../src/sweep.ts";
import { installed, pluginCopy } from "./plugin-copy.ts";

let t: TestServer;
let h: TestHarness;
let copy: Awaited<ReturnType<typeof pluginCopy>>;
/** The subagents plugin, beside the project's, so threads can be spawned and run under the project's rules. */
const SUBAGENTS = join(installed("@earendil-works/pi-roam"), "plugins", "subagents");
beforeEach(async () => {
	copy = await pluginCopy();
	t = await testServer({ plugins: [copy.dir, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [copy.dir, SUBAGENTS], settings: "agent thing" }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		await copy?.remove();
	}
});

const script = (code: string) => fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" });

/** The text parts of messages with role (raw text, not JSON-escaped), joined by newlines. */
function textOfMessages(messages: readonly unknown[], role: string): string {
	const parts: string[] = [];
	for (const message of messages) {
		const entry = message as { readonly role?: string; readonly content?: unknown };
		if (entry.role !== role) continue;
		if (typeof entry.content === "string") {
			parts.push(entry.content);
			continue;
		}
		if (!Array.isArray(entry.content)) continue;
		for (const part of entry.content) {
			const text = (part as { readonly text?: unknown }).text;
			if (typeof text === "string") parts.push(text);
		}
	}
	return parts.join("\n");
}

it("tells the orchestrator its role and goal, and takes a note", async () => {
	const principal = await owner(t, context);
	const asOwner = <V>(work: Parameters<typeof t.host.root<V>>[0]) => t.host.root(work, context, { principal });
	const thing = await asOwner(async (ctx) => {
		const here = await ctx.get(Workspace, { workspace: h.workspace });
		return (await here.makeThing!({ kind: ProjectKind.name, name: "Films", input: {} }, ctx)).thing;
	});
	await asOwner(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: ProjectKind.name, from: "" });
		const row = (await until(list.list, ({ rows }) => rows.length > 0, within("the row", ctx))).rows[0]!;
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: idOf(ProjectKind, row)! });
		await project.setGoal!({ goal: "Make five films" }, ctx);
	});
	await h.held(thing, ({ ref }) => (ref as { goal?: { value: string } }).goal?.value === "Make five films", context);
	// Structured instructions sync the legacy goal text as labelled sections, which the prompt shows.
	await asOwner(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: ProjectKind.name, from: "" });
		const row = (await until(list.list, ({ rows }) => rows.length > 0, within("the row", ctx))).rows[0]!;
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: idOf(ProjectKind, row)! });
		await project.setInstructions!(
			{
				instructions: {
					mainGoal: "Make five films",
					constraints: "No external assets",
					reviewGates: "Review each cut",
					completionGates: "Export all cuts",
				},
			},
			ctx,
		);
	});
	await h.held(
		thing,
		({ ref }) =>
			(ref as { goal?: { value: string } }).goal?.value?.includes("Completion gates: Export all cuts") === true,
		context,
	);
	h.respond([fauxAssistantMessage([fauxText("Hello.")])]);
	await h.ask("Hi", context);
	const section = h.sections().get("project") ?? "";
	assert.match(section, /you are its orchestrator/);
	assert.match(section, /Main goal: Make five films/);
	assert.match(section, /Constraints: No external assets/);
	assert.match(section, /Review gates: Review each cut/);
	assert.match(section, /Completion gates: Export all cuts/);
	assert.match(section, /Threads get a model by role/);
	assert.match(section, /No model roles are set in this project yet/);
	assert.match(section, /pi__providers__model_provider__models/);
	assert.match(section, /cost\.input \+ cost\.output/);
	assert.doesNotMatch(section, /custom view|show_artifact|tab of its own/i, "no custom-view tab instruction");
	assert.match(h.sections().get("shared-work") ?? "", /give each a worktree of its own/);

	// The test worker has no subagents plugin, so the note is the main conversation's own.
	h.respond([
		script('return await tools.apo__project_orchestrator__project__note({ line: "First cut is ready" });'),
		fauxAssistantMessage([fauxText("Noted.")]),
	]);
	assert.equal((await h.ask("Note it.", context)).status, "done");
	await asOwner(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: ProjectKind.name, from: "" });
		const row = (await until(list.list, ({ rows }) => rows.length > 0, within("the row", ctx))).rows[0]!;
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: idOf(ProjectKind, row)! });
		const notes = await until(project.notes!, (all) => Object.keys(all).length > 0, within("the note", ctx));
		assert.deepEqual(
			Object.values(notes).map(({ line }) => line),
			["First cut is ready"],
		);
	});

	// Steps, then how many are done, each alone: the line stays.
	h.respond([
		script(
			'const note = tools.apo__project_orchestrator__project__note; const refused = await note({ status: "ready" }).then(() => "", String); await note({ steps: ["Cut it", "Share it"] }); await note({ done: 1 }); return refused;',
		),
		fauxAssistantMessage([fauxText("Noted.")]),
	]);
	assert.equal((await h.ask("Plan it.", context)).status, "done");
	await asOwner(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: ProjectKind.name, from: "" });
		const row = (await until(list.list, ({ rows }) => rows.length > 0, within("the row", ctx))).rows[0]!;
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: idOf(ProjectKind, row)! });
		const plans = await until(project.plans!, (all) => Object.values(all)[0]?.done === 1, within("the plan", ctx));
		assert.deepEqual(Object.values(plans), [{ steps: ["Cut it", "Share it"], done: 1 }]);
		assert.equal(Object.values(project.notes!.value)[0]?.line, "First cut is ready");
	});

	// A report is a thread's: the orchestrator is refused, and the project keeps none of it.
	h.respond([
		script(
			'return await tools.apo__project_orchestrator__project__report({ kind: "problem", summary: "No sandbox" }).then(() => "sent", (error) => String(error));',
		),
		fauxAssistantMessage([fauxText("Refused.")]),
	]);
	assert.equal((await h.ask("Report it.", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /only a thread reports/);
	await asOwner(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: ProjectKind.name, from: "" });
		const row = (await until(list.list, ({ rows }) => rows.length > 0, within("the row", ctx))).rows[0]!;
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: idOf(ProjectKind, row)! });
		assert.deepEqual(project.reports!.value, {});
	});

	// The removed custom-view tool is not registered in codemode.
	h.respond([
		script(
			'try { await tools.apo__project_orchestrator__project__show_artifact({ artifact: "x" }); return { offered: true }; } catch (error) { return { offered: false, absent: String(error).includes("does not exist"), error: String(error) }; }',
		),
		fauxAssistantMessage([fauxText("Absent.")]),
	]);
	assert.equal((await h.ask("Show an artifact.", context)).status, "done");
	const absent = lastOutput<{ offered: boolean; absent?: boolean }>();
	assert.equal(absent.offered, false);
	assert.equal(absent.absent, true);
	assert.deepEqual(h.errors, []);
});

/** The project's read tick, and the fields of it the tests wait for. */
type ProjectRead = WithTicks<(typeof ProjectKind)["contract"], ["read"]>;
type ReadKey =
	| "noticed"
	| "notices"
	| "receipts"
	| "admissions"
	| "maxExecuting"
	| "refusals"
	| "asked"
	| "verified"
	| "knowledge"
	| "memory"
	| "worktrees"
	| "outbox"
	| "nudged"
	| "outputs"
	| "notes"
	| "trace"
	| "pulls"
	| "reports"
	| "reviews"
	| "pulse";

type ReadValue<K extends ReadKey> = ProjectRead[K] extends { readonly value: infer T } ? T : never;

/** Runs `work` on the test server as the machine's owner. */
async function asOwner<V>(work: (ctx: Parameters<Parameters<typeof t.host.root<V>>[0]>[0]) => Promise<V>): Promise<V> {
	const principal = await owner(t, context);
	return t.host.root(work, context, { principal });
}

/** Makes a project thing in the harness's session, as a person does. */
async function makeProject(): Promise<string> {
	return asOwner(async (ctx) => {
		const here = await ctx.get(Workspace, { workspace: h.workspace });
		return (await here.makeThing!({ kind: ProjectKind.name, name: "Films", input: {} }, ctx)).thing;
	});
}

/** A field of the project's read tick, read as the owner once `done` says it is there. */
async function projectValue<K extends ReadKey>(
	thing: string,
	field: K,
	done: (value: ReadValue<K>) => boolean = (value) => value !== undefined,
): Promise<ReadValue<K>> {
	return asOwner(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			const read = withTicks(project, "read");
			if (read === undefined) throw new Error("projects: no read tick on the project");
			const value = await until(
				read[field] as never,
				(now: unknown) => now !== undefined && done(now as ReadValue<K>),
				within(`the project's ${field}`, ctx),
			);
			return value as ReadValue<K>;
		} finally {
			project.release();
		}
	});
}

/** How a thread stands from the live project and agent rows (the panel's own group/review computation). */
async function standingOf(
	thing: string,
	conversation: ConversationKey,
): Promise<{
	readonly group: string;
	readonly review: string | undefined;
	readonly hold: { readonly reason?: string; readonly fingerprint: string } | undefined;
	readonly revision: string;
	readonly work: string;
	readonly archived: boolean;
}> {
	const [notes, outputs, pulls, reports, verified, reviews, rows] = await Promise.all([
		projectValue(thing, "notes"),
		projectValue(thing, "outputs"),
		projectValue(thing, "pulls"),
		projectValue(thing, "reports"),
		projectValue(thing, "verified"),
		projectValue(thing, "reviews"),
		agentRows(),
	]);
	const open = rows.open.find((row) => row.conversation === conversation);
	const archived = open === undefined ? rows.archived.find((row) => row.conversation === conversation) : undefined;
	const row = open ?? archived;
	if (row === undefined) throw new Error("projects: the thread has no row yet");
	const output = outputs[conversation];
	const noteAt = notes[conversation]?.at;
	const reportAt = reports[conversation]?.at;
	const input = revisionOf({
		conversation,
		row,
		output,
		pulls,
		...(noteAt === undefined ? {} : { noteAt }),
		...(reportAt === undefined ? {} : { reportAt }),
	});
	const revision = resultFingerprint(input);
	const work = workFingerprint(input);
	const standing = threadStanding(row, output, pulls, {
		verified: verified[conversation] as never,
		revision,
		workRevision: work,
		record: reviews[conversation] as never,
	});
	return {
		group: standing.group,
		review: standing.review,
		hold: standing.hold as never,
		revision,
		work,
		archived: archived !== undefined,
	};
}

/** The project's write tick, as the session's worker (agents). */
type ProjectWrite = WithTicks<(typeof ProjectKind)["contract"], ["write"]>;

/** Runs `work` as the session's worker on the test server. */
async function asWorker<V>(work: Parameters<typeof t.host.root<V>>[0]): Promise<V> {
	return t.host.root(work, context, { principal: { kind: "worker", session: h.session } });
}

/** Calls `work` with the project's write tick as the session's worker. */
async function writeProject<V>(
	thing: string,
	work: (ref: ProjectWrite, ctx: Parameters<Parameters<typeof t.host.root<void>>[0]>[0]) => Promise<V>,
): Promise<V> {
	return asWorker(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			const write = withTicks(project, "write");
			if (write === undefined) throw new Error("projects: no write tick");
			return await work(write, ctx);
		} finally {
			project.release();
		}
	});
}

/** The session's agent thing rows: open and archived subagents. */
async function agentRows(): Promise<{
	readonly open: readonly SubagentRow[];
	readonly archived: readonly SubagentRow[];
	readonly conversations: readonly { readonly conversation: ConversationKey; readonly lastActivityAt: number }[];
}> {
	return asOwner(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: AgentKind.name, from: "" });
		const rows = (await until(list.list, ({ rows }) => rows.length > 0, within("the agent thing", ctx))).rows;
		const thing = idOf(AgentKind, rows.at(-1)!);
		if (thing === undefined) throw new Error("projects: no agent thing");
		const agent = await ctx.get(AgentKind.contract, { workspace: h.workspace, thing });
		try {
			const [open, archived, conversations] = await Promise.all([
				until(agent.subagents, (value) => value !== undefined, within("the subagents", ctx)),
				until(agent.archivedSubagents, (value) => value !== undefined, within("the archived subagents", ctx)),
				until(agent.conversations, (value) => value !== undefined, within("the conversations", ctx)),
			]);
			return { open: open.rows, archived: archived.rows, conversations: conversations.rows };
		} finally {
			agent.release();
		}
	});
}

/** Sets the project's model roles as its owner, waiting until the worker holds them. */
async function setRoles(thing: string, roles: readonly ModelRole[]): Promise<void> {
	await asOwner(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			await withTicks(project, "edit")!.setRoles({ roles: [...roles] }, ctx);
		} finally {
			project.release();
		}
	});
	await h.held(
		thing as never,
		({ ref }) => {
			const held = (ref as { effectiveRoles?: { value: readonly ModelRole[] } }).effectiveRoles?.value ?? [];
			return (
				held.length === roles.length &&
				held.every(
					(one, at) =>
						one.name === roles[at]?.name &&
						one.prompt === roles[at]?.prompt &&
						(one.skills ?? []).join(",") === (roles[at]?.skills ?? []).join(","),
				)
			);
		},
		context,
	);
}

/** Sets Pi's default model roles as its owner, waiting until the worker's project holds them as effective roles. */
async function setPiRoles(thing: string, roles: readonly ModelRole[]): Promise<void> {
	await asOwner(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: ProjectSettingsKind.name });
		const id = await until(one.thing, (value) => value !== "", within("Pi's settings thing", ctx));
		const settings = await ctx.get(ProjectSettingsKind.contract, { workspace: PI_WORKSPACE, thing: id as never });
		try {
			await settings.setRoles!({ roles: [...roles] }, ctx);
		} finally {
			settings.release();
			one.release();
		}
	});
	await h.held(
		thing as never,
		({ ref }) => {
			const held = (ref as { effectiveRoles?: { value: readonly ModelRole[] } }).effectiveRoles?.value ?? [];
			return held.length === roles.length && held.every((one, at) => one.name === roles[at]?.name);
		},
		context,
	);
}

/** Patches one skill of the project as its owner, waiting until the worker holds the change. */
async function patchSkill(thing: string, name: string, delivery: ProjectSkill["delivery"] | null): Promise<void> {
	await editProject(thing, (edit, ctx) => edit.setProjectSkill({ name, delivery }, ctx));
	const exact = name.trim();
	await h.held(
		thing as never,
		({ ref }) => {
			const held = (ref as { skills?: { value: readonly ProjectSkill[] } }).skills?.value ?? [];
			return delivery === null
				? !held.some((skill) => skill.name === exact)
				: held.some((skill) => skill.name === exact && skill.delivery === delivery);
		},
		context,
	);
}

/** Sets what a spawn without a model does on a broken default role, as its owner, waiting until the worker holds it. */
async function setUnavailableDefault(thing: string, mode: "continue" | "refuse"): Promise<void> {
	await asOwner(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			await withTicks(project, "edit")!.setUnavailableDefault!({ unavailableDefault: mode }, ctx);
		} finally {
			project.release();
		}
	});
	await h.held(
		thing as never,
		({ ref }) => (ref as { unavailableDefault?: { value: string } }).unavailableDefault?.value === mode,
		context,
	);
}

/** The models the session's agents are offered, as the server lists them. */
async function offeredRows(): Promise<readonly ProviderRows[]> {
	const held = await t.host.get(SessionModels, { workspace: h.workspace, agents: "own" }, context);
	await until(held.complete, (now) => now === true, within("the offered models", context));
	return held.list === undefined ? [] : await held.list({}, context);
}

/** The last codemode tool result's text, parsed as JSON. */
function lastOutput<T>(): T {
	const result = h.results().at(-1);
	assert.equal(result?.tool, "codemode");
	assert.equal(result?.isError, false, result?.text);
	return JSON.parse(result!.text.split("Output:\n").at(-1)!) as T;
}

/** Waits up to five seconds for `read` to give a value `done` accepts. */
async function eventually<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
	const deadline = Date.now() + 5_000;
	for (;;) {
		const value = await read();
		if (done(value)) return value;
		if (Date.now() > deadline) throw new Error("timed out waiting for what was expected");
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
}

/** Sets the project's open-thread limit as a person edits it. */
async function setLimit(thing: string, limit: number): Promise<void> {
	await asOwner(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			await project.setThreadLimit!({ limit }, ctx);
		} finally {
			project.release();
		}
	});
}

it("keeps a report's notice once by its run and tells the orchestrator each new report", async () => {
	const thing = await makeProject();
	h.respond([
		// The orchestrator starts a thread; the thread reports; each finishes its turn.
		script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Start." });'),
		script(
			'return await tools.apo__project_orchestrator__project__report({ kind: "progress", summary: "Half done" });',
		),
		fauxAssistantMessage([fauxText("Cut it is at work.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const notices = await projectValue(thing, "notices", (all) => all.length === 1);
	assert.equal(notices.length, 1);
	const [first] = notices;
	assert.match(first!.id, /^report:\d+:\d+$/, "run-keyed: the thread's conversation and the call's task");
	assert.equal(first!.kind, "report");
	assert.match(first!.text, /^Thread report \(progress\): Half done$/);
	const noticed = await projectValue(thing, "noticed");
	assert.deepEqual(noticed, [first!.id]);
	assert.deepEqual(h.errors, []);

	// A second report is a new run, so a new id, and is delivered too.
	h.respond([
		script('return await tools.pi__subagents__tools__send({ name: "Cut it", task: "Report again." });'),
		script(
			'return await tools.apo__project_orchestrator__project__report({ kind: "progress", summary: "Almost done" });',
		),
		fauxAssistantMessage([fauxText("It is at work.")]),
		fauxAssistantMessage([fauxText("Sent.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Ask it again.", context)).status, "done");
	const after = await projectValue(thing, "notices", (all) => all.length === 2);
	assert.equal(after.length, 2);
	assert.notEqual(after[1]!.id, first!.id);
	assert.match(after[1]!.text, /Almost done/);
	assert.deepEqual(h.errors, []);
});

it("queues a spawn past the project's open-thread limit with its task, and writes no legacy refusal name", async () => {
	const thing = await makeProject();
	await setLimit(thing, 1);
	h.respond([
		script(
			'const spawn = tools.pi__subagents__tools__spawn; const out = {}; await spawn({ name: "First", task: "Start." }); try { await spawn({ name: "Second", task: "Trim it." }); out.second = "started"; } catch (error) { out.second = String(error); } return out;',
		),
		fauxAssistantMessage([fauxText("First is at work.")]),
		fauxAssistantMessage([fauxText("Second queued.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const blocked = h.results().at(-1)?.text ?? "";
	assert.match(blocked, /was not started yet: all 1 open thread slot is in use \(1 open\)/);
	assert.match(blocked, /Second/);
	assert.match(blocked, /queued durably as intent/);
	assert.match(blocked, /start_intent\(\{ id: /);
	const state = await projectValue(thing, "admissions", (all) =>
		all.queue.some((one) => one.name === "Second" && one.state === "waiting"),
	);
	const second = state.queue.find((one) => one.name === "Second")!;
	assert.equal(second.task, "Trim it.");
	assert.equal(second.context, "fresh");
	assert.equal(second.priority, 0);
	assert.equal(second.attempts, 0);
	assert.match(String(second.by), /\d+/);
	const firstIntent = state.queue.find((one) => one.name === "First")!;
	assert.equal(firstIntent.state, "attached");
	const firstReservation = state.reservations.find((one) => one.name === "First")!;
	assert.equal(firstReservation.state, "attached");
	assert.ok(firstReservation.conversation !== undefined, "the admit attached to the new thread");
	assert.deepEqual(await projectValue(thing, "refusals"), [], "no legacy refusal names were written");
	assert.deepEqual(h.errors, []);
});

it("records a thread's question to a person with its request id", async () => {
	const thing = await makeProject();
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Ask it", task: "Ask the person." });'),
		script('return await tools.pi__things__workspace__ask({ question: "Which cut?" });'),
		fauxAssistantMessage([fauxText("Asked.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const asked = await projectValue(thing, "asked", (all) => Object.keys(all).length === 1);
	const entries = Object.values(asked);
	assert.equal(entries.length, 1);
	assert.equal(entries[0]!.question, "Which cut?");
	assert.match(entries[0]!.request ?? "", /^[0-9a-f-]{20,}$/, "the ask's request id");
	assert.deepEqual(h.errors, []);
});

it("blocks resolving a thread until a passed verification is recorded, and a failed one keeps it blocked", async () => {
	const thing = await makeProject();
	const stop = (archive: boolean) =>
		`try { await tools.pi__subagents__tools__stop({ name: "Cut it", archive: ${archive} }); return "stopped"; } catch (error) { return String(error); }`;
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Start." });'),
		fauxAssistantMessage([fauxText("Cut it is done.")]),
		script(`return await (async () => { ${stop(true)} })();`),
		fauxAssistantMessage([fauxText("Not yet.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /needs a passed verification first/);
	assert.deepEqual(await projectValue(thing, "verified"), {});
	assert.deepEqual(h.errors, []);

	h.respond([
		script(
			`await tools.apo__project_orchestrator__project__verify({ name: "Cut it", verdict: "failed", evidence: "Tests missing." }); return await (async () => { ${stop(true)} })();`,
		),
		fauxAssistantMessage([fauxText("Back to it.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Check it.", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /needs a passed verification first/);
	const failed = await projectValue(thing, "verified");
	assert.equal(Object.values(failed)[0]?.verdict, "failed");
	assert.equal(Object.values(failed)[0]?.by, "Orchestrator");

	h.respond([
		script(
			`await tools.apo__project_orchestrator__project__verify({ name: "Cut it", verdict: "passed", evidence: "Tests green." }); return await (async () => { ${stop(true)} })();`,
		),
		fauxAssistantMessage([fauxText("Resolved.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Verify and resolve.", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /stopped/);
	const passed = await projectValue(thing, "verified");
	assert.equal(Object.values(passed)[0]?.verdict, "passed");
	assert.deepEqual(h.errors, []);
});

it("refuses a thread verifying itself, and an independent pass on a ready thread archives it", async () => {
	const thing = await makeProject();
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Start." });'),
		script(
			'await tools.apo__project_orchestrator__project__note({ line: "Ready", status: "ready" }); try { await tools.apo__project_orchestrator__project__verify({ name: "Cut it", verdict: "passed", evidence: "Self check." }); return "self-passed"; } catch (error) { return String(error); }',
		),
		fauxAssistantMessage([fauxText("Ready.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const rows = await eventually(
		() => agentRows(),
		(state) => state.open.length === 1,
	);
	const conv = rows.open[0]!.conversation;
	await projectValue(thing, "outputs", (all) => all[conv]?.status === "ready");
	const open = await h.harness(context);
	const threadConversation = await open.durable.conversation(conversationId(conv), context);
	assert.ok(threadConversation !== undefined);
	const transcript = await eventually(
		async () => JSON.stringify((await threadConversation.context(context)).messages),
		(text) => /cannot verify its own work/.test(text),
	);
	assert.match(transcript, /cannot verify its own work/);
	assert.deepEqual(await projectValue(thing, "verified"), {}, "nothing was recorded by the self check");

	h.respond([
		script(
			'return await tools.apo__project_orchestrator__project__verify({ name: "Cut it", verdict: "passed", evidence: "Checked independently." });',
		),
		fauxAssistantMessage([fauxText("Verified.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Verify it.", context)).status, "done");
	const verified = await projectValue(thing, "verified");
	const record = verified[conv] as
		| {
				readonly verdict: string;
				readonly by: string;
				readonly verifier?: string;
				readonly fingerprint?: string;
				readonly evidence: string;
		  }
		| undefined;
	assert.equal(record?.verdict, "passed");
	assert.equal(record?.by, "Orchestrator");
	assert.equal(record?.verifier, "1", "the trusted calling conversation is recorded, not a self-claimed label");
	assert.match(record?.fingerprint ?? "", /^v1:[0-9a-f]{64}$/);
	assert.equal(record?.evidence, "Checked independently.");
	// The passed verdict on the resting ready thread archived it (it left Ready for review).
	const after = await eventually(
		() => agentRows(),
		(now) => now.open.length === 0 && now.archived.some((row) => row.conversation === conv),
	);
	assert.ok(after.archived.some((row) => row.conversation === conv));
	assert.equal((await projectValue(thing, "verified"))[conv]?.verdict, "passed", "the passed verdict stays recorded");
	// Metadata-only: the Ready output status is never cleared or restored; the fresh pass governs the group.
	assert.equal((await projectValue(thing, "outputs"))[conv]?.status, "ready", "the ready status stays untouched");
	const settled = await standingOf(thing, conv as ConversationKey);
	const passRecord = (await projectValue(thing, "verified"))[conv] as { readonly fingerprint?: string };
	assert.equal(passRecord.fingerprint, settled.revision, "the pass binds to the archived result revision");
	assert.equal((await projectValue(thing, "reviews"))[conv], undefined, "no review record is written for a verdict");
	assert.deepEqual(h.errors, []);
});

it("keeps a failed verdict's ready thread open, and a failure invalidates an earlier pass", async () => {
	const thing = await makeProject();
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Start." });'),
		script('return await tools.apo__project_orchestrator__project__note({ line: "Ready", status: "ready" });'),
		fauxAssistantMessage([fauxText("Ready.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const before = await agentRows();
	const readyConv = before.open[0]!.conversation;
	h.respond([
		script(
			'return await tools.apo__project_orchestrator__project__verify({ name: "Cut it", verdict: "failed", evidence: "Tests missing." });',
		),
		fauxAssistantMessage([fauxText("Failed.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Check it.", context)).status, "done");
	const failed = await projectValue(thing, "verified");
	assert.equal((failed[readyConv] as { readonly verdict?: string } | undefined)?.verdict, "failed");
	const stillOpen = await agentRows();
	assert.ok(
		stillOpen.open.some((row) => row.conversation === readyConv),
		"a failed verdict leaves a ready thread open",
	);
	assert.ok(!stillOpen.archived.some((row) => row.conversation === readyConv));
	// A failed review no longer leaves the thread in Ready: it moves to idle rework (changes requested).
	const sentBack = await standingOf(thing, readyConv);
	assert.equal(sentBack.group, "idle", "the failed review leaves the Ready group");
	assert.equal(sentBack.review, "changes-requested");
	// A non-ready thread: pass then fail; the failure overwrites and the older pass cannot resolve it.
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Trim it", task: "Start." });'),
		fauxAssistantMessage([fauxText("Trim done.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Start another.", context)).status, "done");
	const trim = (await agentRows()).open.find((row) => row.name === "Trim it")!;
	h.respond([
		script(
			'await tools.apo__project_orchestrator__project__verify({ name: "Trim it", verdict: "passed", evidence: "Green." }); await tools.apo__project_orchestrator__project__verify({ name: "Trim it", verdict: "failed", evidence: "Actually broken." }); return "done";',
		),
		fauxAssistantMessage([fauxText("Checked.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Verify it twice.", context)).status, "done");
	const stop = `try { await tools.pi__subagents__tools__stop({ name: "Trim it", archive: true }); return "stopped"; } catch (error) { return String(error); }`;
	h.respond([
		script(`return await (async () => { ${stop} })();`),
		fauxAssistantMessage([fauxText("Blocked.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Resolve it.", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /needs a passed verification first: its last verification failed/);
	const afterFail = await projectValue(thing, "verified");
	assert.equal((afterFail[trim.conversation] as { readonly verdict?: string } | undefined)?.verdict, "failed");
	assert.deepEqual(h.errors, []);
});

it("returns a failed review's ready thread to ready only after rework, and never leaves it in Ready before", async () => {
	const thing = await makeProject();
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Start." });'),
		script('return await tools.apo__project_orchestrator__project__note({ line: "Ready", status: "ready" });'),
		fauxAssistantMessage([fauxText("Ready.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const conv = (await agentRows()).open[0]!.conversation;
	await projectValue(thing, "outputs", (all) => all[conv]?.status === "ready");
	h.respond([
		script(
			'return await tools.apo__project_orchestrator__project__verify({ name: "Cut it", verdict: "failed", evidence: "Tests missing." });',
		),
		fauxAssistantMessage([fauxText("Failed.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Check it.", context)).status, "done");
	const sentBack = await standingOf(thing, conv);
	assert.deepEqual([sentBack.group, sentBack.review], ["idle", "changes-requested"]);
	// Rework: a follow-up makes the thread work again, and its new ready result awaits review again.
	const open = await h.harness(context);
	h.respond([
		script('return await tools.apo__project_orchestrator__project__note({ line: "Fixed", status: "ready" });'),
		fauxAssistantMessage([fauxText("Fixed.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	await open.submit(
		conv,
		{
			text: "Fix the tests.",
			requestId: "test:rework",
			author: { kind: "conversation", conversation: "1" as ConversationKey, name: "main" },
		},
		context,
	);
	await projectValue(thing, "notes", (all) => all[conv]?.line === "Fixed");
	const afterRework = await eventually(
		() => standingOf(thing, conv),
		(standing) => standing.group === "ready" && standing.review === "pending",
	);
	assert.deepEqual([afterRework.group, afterRework.review], ["ready", "pending"]);
	assert.equal(afterRework.hold, undefined);
	assert.deepEqual(h.errors, []);
});

it("holds a ready thread for the person only by the orchestrator, keeps it ready marked, and clears it", async () => {
	const thing = await makeProject();
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Start." });'),
		script(
			'const refused = await tools.apo__project_orchestrator__project__hold_for_person({ name: "Cut it", reason: "Self hold" }).then(() => "held", (error) => String(error)); await tools.apo__project_orchestrator__project__note({ line: "Ready", status: "ready" }); return refused;',
		),
		fauxAssistantMessage([fauxText("Ready.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const rows = await eventually(
		() => agentRows(),
		(state) => state.open.length === 1,
	);
	const conv = rows.open[0]!.conversation;
	await projectValue(thing, "outputs", (all) => all[conv]?.status === "ready");
	const open = await h.harness(context);
	const thread = await open.durable.conversation(conversationId(conv), context);
	assert.ok(thread !== undefined);
	const transcript = await eventually(
		async () => JSON.stringify((await thread.context(context)).messages),
		(text) => /only the orchestrator can hold/.test(text),
	);
	assert.match(transcript, /only the orchestrator can hold/);
	assert.deepEqual(await projectValue(thing, "reviews"), {}, "a thread's own hold is refused");
	h.respond([
		script(
			'return await tools.apo__project_orchestrator__project__hold_for_person({ name: "Cut it", reason: "Choose the banner" });',
		),
		fauxAssistantMessage([fauxText("Held.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Hold it.", context)).status, "done");
	const holds = await projectValue(thing, "reviews", (all) => all[conv]?.reason === "Choose the banner");
	assert.equal(holds[conv]?.by, "Orchestrator");
	assert.match(holds[conv]?.fingerprint ?? "", /^w1:[0-9a-f]{64}$/);
	const held = await standingOf(thing, conv);
	assert.deepEqual([held.group, held.review, held.hold?.reason], ["ready", "needs-you", "Choose the banner"]);
	// Clearing returns it to awaiting AI review; no leftover hold remains.
	h.respond([
		script(
			'return await tools.apo__project_orchestrator__project__hold_for_person({ name: "Cut it", clear: true });',
		),
		fauxAssistantMessage([fauxText("Cleared.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Clear the hold.", context)).status, "done");
	await projectValue(thing, "reviews", (all) => all[conv] === undefined);
	const cleared = await standingOf(thing, conv);
	assert.deepEqual([cleared.group, cleared.review, cleared.hold], ["ready", "pending", undefined]);
	// A second hold is superseded by a passed review, which archives and settles the thread.
	h.respond([
		script(
			'return await tools.apo__project_orchestrator__project__hold_for_person({ name: "Cut it", reason: "Needs a decision" });',
		),
		fauxAssistantMessage([fauxText("Held again.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Hold it again.", context)).status, "done");
	await projectValue(thing, "reviews", (all) => all[conv]?.reason === "Needs a decision");
	h.respond([
		script(
			'return await tools.apo__project_orchestrator__project__verify({ name: "Cut it", verdict: "passed", evidence: "Checked." });',
		),
		fauxAssistantMessage([fauxText("Resolved.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Verify it.", context)).status, "done");
	const after = await eventually(
		() => agentRows(),
		(state) => state.archived.some((row) => row.conversation === conv),
	);
	assert.ok(after.archived.some((row) => row.conversation === conv));
	await projectValue(thing, "reviews", (all) => all[conv] === undefined);
	assert.equal((await projectValue(thing, "outputs"))[conv]?.status, "ready", "no output was cleared or restored");
	assert.deepEqual(h.errors, []);
});

it("keeps a newer same-fingerprint hold authoritative when it lands after the verifier's original decision", async () => {
	const thing = await makeProject();
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Start." });'),
		script('return await tools.apo__project_orchestrator__project__note({ line: "Ready", status: "ready" });'),
		fauxAssistantMessage([fauxText("Ready.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const conv = (
		await eventually(
			() => agentRows(),
			(state) => state.open.length === 1,
		)
	).open[0]!.conversation;
	await projectValue(thing, "outputs", (all) => all[conv]?.status === "ready");
	const before = await standingOf(thing, conv);
	assert.deepEqual([before.group, before.review], ["ready", "pending"]);
	const holder = globalThis as { __projectOrchestratorVerifyGate?: () => Promise<void> };
	let reach!: () => void;
	let release!: () => void;
	const reached = new Promise<void>((resolve) => {
		reach = resolve;
	});
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	holder.__projectOrchestratorVerifyGate = async () => {
		reach();
		await gate;
	};
	process.env.PROJECT_ORCHESTRATOR_TEST_VERIFY_GATE = "1";
	try {
		h.respond([
			script(
				'return await tools.apo__project_orchestrator__project__verify({ name: "Cut it", verdict: "passed", evidence: "Checked." });',
			),
			fauxAssistantMessage([fauxText("Verified.")]),
			fauxAssistantMessage([fauxText("More.")]),
		]);
		const asking = h.ask("Verify it.", context);
		await reached;
		// Deterministic interleaving: a same-fingerprint newer hold lands after the original decision snapshot.
		await writeProject(thing, async (write, ctx) => {
			await write.setReviewState!(
				{
					conversation: conv,
					expected: (await projectValue(thing, "reviews"))[conv] ?? null,
					state: {
						kind: "needs-person",
						reason: "Newer hold",
						by: "Orchestrator",
						fingerprint: before.work,
					},
				},
				ctx,
			);
		});
		await projectValue(thing, "reviews", (all) => all[conv]?.reason === "Newer hold");
		release();
		assert.equal((await asking).status, "done");
	} finally {
		delete process.env.PROJECT_ORCHESTRATOR_TEST_VERIFY_GATE;
		delete holder.__projectOrchestratorVerifyGate;
		release?.();
	}
	const rows = await agentRows();
	assert.ok(
		rows.open.some((row) => row.conversation === conv),
		"the stale pass did not archive the thread",
	);
	assert.ok(!rows.archived.some((row) => row.conversation === conv));
	assert.equal((await projectValue(thing, "verified"))[conv], undefined, "no stale pass overwrote the decision");
	const review = (await projectValue(thing, "reviews"))[conv];
	assert.equal(review?.kind, "needs-person");
	assert.equal(review?.reason, "Newer hold", "the newer hold stays authoritative");
	assert.equal((await projectValue(thing, "outputs"))[conv]?.status, "ready", "the original Ready status stays");
	const held = await standingOf(thing, conv);
	assert.deepEqual([held.group, held.review, held.hold?.reason], ["ready", "needs-you", "Newer hold"]);
	assert.deepEqual(h.errors, []);
});

it("keeps a newer same-fingerprint verdict authoritative when it lands after the verifier's original decision", async () => {
	const thing = await makeProject();
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Start." });'),
		script('return await tools.apo__project_orchestrator__project__note({ line: "Ready", status: "ready" });'),
		fauxAssistantMessage([fauxText("Ready.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const conv = (
		await eventually(
			() => agentRows(),
			(state) => state.open.length === 1,
		)
	).open[0]!.conversation;
	await projectValue(thing, "outputs", (all) => all[conv]?.status === "ready");
	const before = await standingOf(thing, conv);
	const holder = globalThis as { __projectOrchestratorVerifyGate?: () => Promise<void> };
	let reach!: () => void;
	let release!: () => void;
	const reached = new Promise<void>((resolve) => {
		reach = resolve;
	});
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	holder.__projectOrchestratorVerifyGate = async () => {
		reach();
		await gate;
	};
	process.env.PROJECT_ORCHESTRATOR_TEST_VERIFY_GATE = "1";
	try {
		h.respond([
			script(
				'return await tools.apo__project_orchestrator__project__verify({ name: "Cut it", verdict: "passed", evidence: "Checked." });',
			),
			fauxAssistantMessage([fauxText("Verified.")]),
			fauxAssistantMessage([fauxText("More.")]),
		]);
		const asking = h.ask("Verify it.", context);
		await reached;
		// Deterministic interleaving: a newer verdict with the same full result fingerprint lands after the snapshot.
		await writeProject(thing, async (write, ctx) => {
			await write.setVerified!(
				{
					conversation: conv,
					verdict: "passed",
					evidence: "Newer verdict.",
					by: "Orchestrator",
					verifier: "1" as ConversationKey,
					fingerprint: before.revision,
				},
				ctx,
			);
		});
		await projectValue(thing, "verified", (all) => all[conv]?.evidence === "Newer verdict.");
		release();
		assert.equal((await asking).status, "done");
	} finally {
		delete process.env.PROJECT_ORCHESTRATOR_TEST_VERIFY_GATE;
		delete holder.__projectOrchestratorVerifyGate;
		release?.();
	}
	const rows = await agentRows();
	assert.ok(
		rows.open.some((row) => row.conversation === conv),
		"the stale pass did not archive the thread",
	);
	const verified = (await projectValue(thing, "verified"))[conv];
	assert.equal(verified?.evidence, "Newer verdict.", "the newer same-fingerprint verdict stays authoritative");
	assert.equal(verified?.fingerprint, before.revision);
	assert.equal((await projectValue(thing, "reviews"))[conv], undefined, "no settled record overwrote the review");
	assert.equal((await projectValue(thing, "outputs"))[conv]?.status, "ready", "the original Ready status stays");
	assert.deepEqual(h.errors, []);
});

it("archives a pull-request-only held thread on a pass through the guarded commit even without an open PR", async () => {
	const thing = await makeProject();
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Start." });'),
		fauxAssistantMessage([fauxText("Cut it finished.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const conv = (
		await eventually(
			() => agentRows(),
			(state) => state.open.length === 1,
		)
	).open[0]!.conversation;
	const pullUrl = "https://github.com/acme/films/pull/7";
	await writeProject(thing, async (write, ctx) => {
		await write.addPulls!({ conversation: conv, pulls: [pullUrl] }, ctx);
	});
	await projectValue(
		thing,
		"outputs",
		(all) => all[conv]?.pulls.includes(pullUrl) === true && all[conv]?.status === undefined,
	);
	const unheld = await standingOf(thing, conv);
	assert.deepEqual(
		[unheld.group, unheld.review],
		["idle", undefined],
		"no open PR state and no status: not ready by itself",
	);
	await writeProject(thing, async (write, ctx) => {
		await write.setReviewState!(
			{
				conversation: conv,
				expected: (await projectValue(thing, "reviews"))[conv] ?? null,
				state: { kind: "needs-person", reason: "Approve the design", by: "Orchestrator", fingerprint: unheld.work },
			},
			ctx,
		);
	});
	await projectValue(thing, "reviews", (all) => all[conv]?.reason === "Approve the design");
	const held = await standingOf(thing, conv);
	assert.deepEqual([held.group, held.review, held.hold?.reason], ["ready", "needs-you", "Approve the design"]);
	h.respond([
		script(
			'return await tools.apo__project_orchestrator__project__verify({ name: "Cut it", verdict: "passed", evidence: "Checked." });',
		),
		fauxAssistantMessage([fauxText("Resolved.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Verify it.", context)).status, "done");
	const after = await eventually(
		() => agentRows(),
		(state) => state.archived.some((row) => row.conversation === conv),
	);
	assert.ok(
		after.archived.some((row) => row.conversation === conv),
		"the held row archived on a pass",
	);
	await projectValue(thing, "reviews", (all) => all[conv] === undefined);
	const output = (await projectValue(thing, "outputs"))[conv];
	assert.equal(output?.status, undefined);
	assert.deepEqual(output?.pulls, [pullUrl], "the verdict leaves the thread's pull request record untouched");
	const verified = (await projectValue(thing, "verified"))[conv] as {
		readonly verdict?: string;
		readonly fingerprint?: string;
	};
	assert.equal(verified.verdict, "passed");
	const settled = await standingOf(thing, conv);
	assert.equal(verified.fingerprint, settled.revision, "the pass binds to the archived settled revision");
	assert.deepEqual(h.errors, []);
});

it("keeps the metadata-only verdict when the archive is restored before the post-settle check", async () => {
	const thing = await makeProject();
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Start." });'),
		script('return await tools.apo__project_orchestrator__project__note({ line: "Ready", status: "ready" });'),
		fauxAssistantMessage([fauxText("Ready.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const conv = (
		await eventually(
			() => agentRows(),
			(state) => state.open.length === 1,
		)
	).open[0]!.conversation;
	await projectValue(thing, "outputs", (all) => all[conv]?.status === "ready");
	const holder = globalThis as {
		__projectOrchestratorVerifyPostSettleGate?: () => Promise<void>;
	};
	let reach!: () => void;
	let release!: () => void;
	const reached = new Promise<void>((resolve) => {
		reach = resolve;
	});
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	holder.__projectOrchestratorVerifyPostSettleGate = async () => {
		reach();
		await gate;
	};
	process.env.PROJECT_ORCHESTRATOR_TEST_VERIFY_POST_SETTLE_GATE = "1";
	try {
		h.respond([
			script(
				'return await tools.apo__project_orchestrator__project__verify({ name: "Cut it", verdict: "passed", evidence: "Checked." });',
			),
			fauxAssistantMessage([fauxText("Verified.")]),
			fauxAssistantMessage([fauxText("More.")]),
		]);
		const asking = h.ask("Verify it.", context);
		await reached;
		// The guarded verdict committed and archived the thread; restore it before the post-settle check.
		const during = await projectValue(thing, "verified");
		assert.equal(during[conv]?.verdict, "passed");
		assert.equal((await projectValue(thing, "reviews"))[conv], undefined);
		await archiveThread(conv, false);
		await eventually(
			() => agentRows(),
			(state) => state.open.some((row) => row.conversation === conv),
		);
		release();
		assert.equal((await asking).status, "done");
	} finally {
		delete process.env.PROJECT_ORCHESTRATOR_TEST_VERIFY_POST_SETTLE_GATE;
		delete holder.__projectOrchestratorVerifyPostSettleGate;
		release?.();
	}
	const rows = await agentRows();
	assert.ok(
		rows.open.some((row) => row.conversation === conv),
		"the thread stayed open",
	);
	assert.ok(!rows.archived.some((row) => row.conversation === conv));
	assert.equal(
		(await projectValue(thing, "outputs"))[conv]?.status,
		"ready",
		"the Ready status is neither cleared nor restored",
	);
	assert.equal((await projectValue(thing, "reviews"))[conv], undefined, "no review record is written");
	assert.equal((await projectValue(thing, "verified"))[conv]?.verdict, "passed", "the verdict is the legacy boundary");
	const standing = await standingOf(thing, conv);
	assert.deepEqual([standing.group, standing.review], ["idle", undefined], "the fresh pass settles the reopened row");
	assert.deepEqual(h.errors, []);
});

it("does not restore an older pass's Ready status over a newer verifier's no-status failed result", async () => {
	const thing = await makeProject();
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Start." });'),
		script('return await tools.apo__project_orchestrator__project__note({ line: "Ready", status: "ready" });'),
		fauxAssistantMessage([fauxText("Ready.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const conv = (
		await eventually(
			() => agentRows(),
			(state) => state.open.length === 1,
		)
	).open[0]!.conversation;
	await projectValue(thing, "outputs", (all) => all[conv]?.status === "ready");
	const holder = globalThis as {
		__projectOrchestratorVerifyPostSettleGate?: () => Promise<void>;
	};
	let reach!: () => void;
	let release!: () => void;
	const reached = new Promise<void>((resolve) => {
		reach = resolve;
	});
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	holder.__projectOrchestratorVerifyPostSettleGate = async () => {
		reach();
		await gate;
	};
	process.env.PROJECT_ORCHESTRATOR_TEST_VERIFY_POST_SETTLE_GATE = "1";
	try {
		h.respond([
			script(
				'return await tools.apo__project_orchestrator__project__verify({ name: "Cut it", verdict: "passed", evidence: "Older pass." });',
			),
			fauxAssistantMessage([fauxText("Verified.")]),
			fauxAssistantMessage([fauxText("More.")]),
		]);
		const asking = h.ask("Verify it.", context);
		await reached;
		// While the older pass waits in its post-settle check, newer work lands with no status and a newer verifier fails it.
		await writeProject(thing, async (write, ctx) => {
			await write.setNote!({ conversation: conv, line: "Newer result" }, ctx);
		});
		await projectValue(thing, "outputs", (all) => all[conv]?.status === undefined && all[conv] !== undefined);
		await projectValue(thing, "notes", (all) => all[conv]?.line === "Newer result");
		const newer = await standingOf(thing, conv);
		const olderPass = (await projectValue(thing, "verified"))[conv]!;
		const committed = await writeProject(thing, async (write, ctx) => {
			return await write.commitVerdict!(
				{
					conversation: conv,
					expected: {
						verified: {
							at: olderPass.at,
							verdict: olderPass.verdict,
							...(olderPass.fingerprint === undefined ? {} : { fingerprint: olderPass.fingerprint }),
							...(olderPass.workFingerprint === undefined ? {} : { workFingerprint: olderPass.workFingerprint }),
						},
						review: null,
					},
					verdict: {
						verdict: "failed",
						evidence: "Newer failed.",
						by: "Orchestrator",
						verifier: "1" as ConversationKey,
						fingerprint: newer.revision,
						workFingerprint: newer.work,
					},
				},
				ctx,
			);
		});
		assert.equal(committed.committed, true);
		release();
		assert.equal((await asking).status, "done");
	} finally {
		delete process.env.PROJECT_ORCHESTRATOR_TEST_VERIFY_POST_SETTLE_GATE;
		delete holder.__projectOrchestratorVerifyPostSettleGate;
		release?.();
	}
	const rows = await agentRows();
	assert.ok(
		rows.open.some((row) => row.conversation === conv),
		"the changed work stayed open",
	);
	assert.equal(
		(await projectValue(thing, "outputs"))[conv]?.status,
		undefined,
		"the older pass did not restore Ready over the newer no-status result",
	);
	const verified = (await projectValue(thing, "verified"))[conv]!;
	assert.equal(verified.verdict, "failed", "the newer verifier verdict stays authoritative");
	assert.equal(verified.evidence, "Newer failed.");
	assert.equal((await projectValue(thing, "reviews"))[conv], undefined, "no review record was restored or written");
	const standing = await standingOf(thing, conv);
	assert.deepEqual([standing.group, standing.review], ["idle", "changes-requested"]);
	assert.deepEqual(h.errors, []);
});

it("makes a passed verification stale after new work on the thread", async () => {
	const thing = await makeProject();
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Start." });'),
		fauxAssistantMessage([fauxText("Cut it is done.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const conv = (await agentRows()).open[0]!.conversation;
	h.respond([
		script(
			'return await tools.apo__project_orchestrator__project__verify({ name: "Cut it", verdict: "passed", evidence: "Green." });',
		),
		fauxAssistantMessage([fauxText("Verified.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Verify it.", context)).status, "done");
	const pass = (await projectValue(thing, "verified"))[conv] as
		| { readonly verdict?: string; readonly fingerprint?: string }
		| undefined;
	assert.equal(pass?.verdict, "passed");
	// New work on the thread changes its result revision (its note/output identity, and in production its activity).
	const open = await h.harness(context);
	h.respond([
		script('return await tools.apo__project_orchestrator__project__note({ line: "Did more", status: "ready" });'),
		fauxAssistantMessage([fauxText("Did more.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	await open.submit(
		conv,
		{
			text: "Do more.",
			requestId: "test:more",
			author: { kind: "conversation", conversation: "1" as ConversationKey, name: "main" },
		},
		context,
	);
	await projectValue(thing, "notes", (all) => all[conv]?.line === "Did more");
	const stop = `try { await tools.pi__subagents__tools__stop({ name: "Cut it", archive: true }); return "stopped"; } catch (error) { return String(error); }`;
	h.respond([
		script(`return await (async () => { ${stop} })();`),
		fauxAssistantMessage([fauxText("Not stale.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Resolve it.", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /earlier verdict is stale/);
	assert.equal(((await projectValue(thing, "verified"))[conv] as { readonly verdict?: string })?.verdict, "passed");
	assert.deepEqual(h.errors, []);
});

it("never lets a pass for one thread resolve another", async () => {
	const thing = await makeProject();
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Start." });'),
		fauxAssistantMessage([fauxText("Cut done.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Start the first.", context)).status, "done");
	const cut = (await agentRows()).open[0]!;
	h.respond([
		script(
			'return await tools.apo__project_orchestrator__project__verify({ name: "Cut it", verdict: "passed", evidence: "Green." });',
		),
		fauxAssistantMessage([fauxText("Verified.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Verify the first.", context)).status, "done");
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Trim it", task: "Start." });'),
		fauxAssistantMessage([fauxText("Trim done.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Start the second.", context)).status, "done");
	const rows = await agentRows();
	const trim = rows.open.find((row) => row.name === "Trim it")!;
	assert.notEqual(trim.conversation, cut.conversation);
	const stop = `try { await tools.pi__subagents__tools__stop({ name: "Trim it", archive: true }); return "stopped"; } catch (error) { return String(error); }`;
	h.respond([
		script(`return await (async () => { ${stop} })();`),
		fauxAssistantMessage([fauxText("Blocked.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Resolve the second.", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /needs a passed verification first/);
	const verified = await projectValue(thing, "verified");
	assert.ok(verified[cut.conversation] !== undefined);
	assert.equal(verified[trim.conversation], undefined);
	assert.deepEqual(h.errors, []);
});

it("delivers a durably enqueued report from the server sweep (crash after enqueue before send)", async () => {
	const thing = await makeProject();
	h.respond([fauxAssistantMessage([fauxText("Hello.")])]);
	assert.equal((await h.ask("Hi", context)).status, "done");
	const author = { kind: "conversation" as const, conversation: "123" as ConversationKey, name: "Cut it" };
	const text = "Thread report (progress): Half done";
	await writeProject(thing, async (write, ctx) => {
		const out = await write.enqueueOutbox!(
			{
				id: "report:123:1",
				kind: "report",
				conversation: author.conversation,
				text,
				author,
				whenBusy: "steer",
				report: { kind: "progress", summary: "Half done" },
			},
			ctx,
		);
		assert.deepEqual(out, { fresh: true });
	});
	const pending = await projectValue(thing, "outbox", (all) => all.length === 1);
	assert.equal(pending[0]?.state, "pending");
	assert.deepEqual(await projectValue(thing, "notices"), []);
	h.respond([fauxAssistantMessage([fauxText("Got the report.")])]);
	await t.host.root(async (ctx) => await sweepPass(ctx), context, { principal: { kind: "server" } });
	const settled = await projectValue(thing, "outbox", (all) => all[0]?.state === "sent");
	assert.equal(settled[0]?.state, "sent");
	assert.ok(settled[0]?.sentAt !== undefined);
	const notices = await projectValue(thing, "notices", (all) => all.length === 1);
	assert.equal(notices[0]?.id, "report:123:1");
	assert.equal(notices[0]?.kind, "report");
	assert.deepEqual(h.errors, []);
});

it("retries an unacknowledged outbox row with the same request id so it reaches the orchestrator once", async () => {
	const thing = await makeProject();
	h.respond([fauxAssistantMessage([fauxText("Hello.")])]);
	assert.equal((await h.ask("Hi", context)).status, "done");
	const author = { kind: "conversation" as const, conversation: "123" as ConversationKey, name: "Cut it" };
	const text = "Thread report (progress): Only once";
	const id = "report:123:77";
	await writeProject(thing, async (write, ctx) => {
		await write.enqueueOutbox!(
			{
				id,
				kind: "report",
				conversation: author.conversation,
				text,
				author,
				whenBusy: "steer",
			},
			ctx,
		);
	});
	// Simulate a send that succeeded before the acknowledgement was recorded: the same author and wire request id.
	h.respond([fauxAssistantMessage([fauxText("Got it once.")])]);
	await t.host.root(
		async (ctx) => {
			const control = await ctx.get(SessionControl, { session: h.session });
			try {
				await control.send(
					{
						conversation: "1" as ConversationKey,
						text,
						author,
						requestId: outboxWireRequestId(id),
						whenBusy: "steer",
					},
					ctx,
				);
			} finally {
				control.release();
			}
		},
		context,
		{ principal: { kind: "server" } },
	);
	assert.equal(
		(await projectValue(thing, "outbox", (all) => all[0]?.state === "pending"))[0]?.state,
		"pending",
		"a crash after send before ack leaves the row pending",
	);
	// The sweep retries with the same effective request id (already admitted above), then acknowledges once.
	await t.host.root(async (ctx) => await sweepPass(ctx), context, { principal: { kind: "server" } });
	const sent = await projectValue(thing, "outbox", (all) => all[0]?.state === "sent");
	assert.equal(sent[0]?.state, "sent");
	const notices = await projectValue(thing, "notices", (all) => all.length === 1);
	assert.equal(notices[0]?.id, id);
	// A second sweep of the settled row sends and remembers nothing again.
	await t.host.root(async (ctx) => await sweepPass(ctx), context, { principal: { kind: "server" } });
	assert.equal((await projectValue(thing, "notices")).length, 1);
	assert.deepEqual(h.errors, []);
});

it("records typed knowledge with who said it, and archives it by its id", async () => {
	const thing = await makeProject();
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Research", task: "Find out." });'),
		script(
			'return await tools.apo__project_orchestrator__project__learn({ kind: "decision", text: "Use bun, not npm", evidence: "README" });',
		),
		fauxAssistantMessage([fauxText("Found out.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const first = await projectValue(thing, "knowledge", (all) => all.length === 1);
	const decision = first[0]!;
	assert.equal(decision.kind, "decision");
	assert.equal(decision.text, "Use bun, not npm");
	assert.equal(decision.evidence, "README");
	assert.equal(decision.by, "Research", "a thread's entry is by the thread's name");
	assert.equal(decision.from, "19");
	assert.deepEqual(decision.author, { kind: "agent", session: h.session });
	assert.deepEqual(decision.source, { conversation: "19" });
	assert.equal(decision.revision, 1);
	assert.equal(decision.updatedAt, decision.at);
	assert.match(decision.id, /^[0-9a-f]{8}$/);

	// The orchestrator records one of its own: it is by Orchestrator.
	h.respond([
		script(
			'return await tools.apo__project_orchestrator__project__learn({ kind: "requirement", text: "Films are 4K" });',
		),
		fauxAssistantMessage([fauxText("Noted.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Note the requirement.", context)).status, "done");
	const both = await projectValue(thing, "knowledge", (all) => all.length === 2);
	const requirement = both.find((entry) => entry.kind === "requirement");
	assert.equal(requirement?.by, "Orchestrator");
	assert.equal(requirement?.from, "1");
	assert.deepEqual(requirement?.author, { kind: "agent", session: h.session });

	h.respond([
		script(`return await tools.apo__project_orchestrator__project__unlearn({ id: "${decision.id}" });`),
		fauxAssistantMessage([fauxText("Forgot it.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Drop that one.", context)).status, "done");
	const left = await projectValue(
		thing,
		"knowledge",
		(all) => all.find((e) => e.id === decision.id)?.archivedAt !== undefined,
	);
	assert.equal(left.length, 2, "unlearn archives instead of deleting");
	assert.equal(left.find((entry) => entry.id === decision.id)?.revision, 2);
	assert.deepEqual(
		left.filter((entry) => entry.archivedAt === undefined).map((entry) => entry.text),
		["Films are 4K"],
	);
	assert.deepEqual(h.errors, []);
});

/** Runs `work` on the project's edit tick as the machine's owner. */
async function editProject<V>(
	thing: string,
	work: (edit: WithTicks<(typeof ProjectKind)["contract"], ["edit"]>, ctx: Context) => Promise<V>,
): Promise<V> {
	return asOwner(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			const edit = withTicks(project, "edit");
			if (edit === undefined) throw new Error("projects: no edit tick on the project");
			return await work(edit, ctx);
		} finally {
			project.release();
		}
	});
}

/** Waits until the worker holds updated knowledge. */
async function workerKnowledge(thing: string, done: (all: readonly KnowledgeEntry[]) => boolean): Promise<void> {
	await h.held(
		thing as never,
		({ ref }) => done((ref as { knowledge?: { value: readonly KnowledgeEntry[] } }).knowledge?.value ?? []),
		context,
	);
}

it("keeps learn idempotent, labels always-included entries, omits archived ones, and keeps legacy memory", async () => {
	const thing = await makeProject();
	// A person's entry exists too: the agents must not archive it.
	let annEntry = "";
	await editProject(thing, async (edit, ctx) => {
		const added = await edit.addKnowledge!({ kind: "preference", text: "Short replies" }, ctx);
		annEntry = added.id;
	});
	await workerKnowledge(thing, (all) => all.some((entry) => entry.id === annEntry));
	h.respond([
		script(
			`const learn = tools.apo__project_orchestrator__project__learn;
const a = await learn({ kind: "decision", text: "Use bun, not npm", evidence: "README" });
const b = await learn({ kind: "decision", text: "  Use   bun, not npm ", evidence: "Other" });
const c = await learn({ kind: "fact", text: "Films are 4K" });
await tools.apo__project_orchestrator__project__remember({ line: "Old note first" });
await tools.apo__project_orchestrator__project__edit_memory({ old: "first", new: "second" });
const refused = await tools.apo__project_orchestrator__project__unlearn({ id: ${JSON.stringify(annEntry)} }).then(() => "archived", (e) => "refused");
return JSON.stringify({ same: a.id === b.id, fact: c.id, refused });`,
		),
		fauxAssistantMessage([fauxText("Learned.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Learn things.", context)).status, "done");
	const entries = await projectValue(thing, "knowledge", (all) => all.length === 3);
	const decision = entries.find((entry) => entry.kind === "decision")!;
	assert.equal(decision.text, "Use bun, not npm");
	assert.equal(decision.evidence, "README", "the first evidence stays; differing evidence is not merged");
	assert.equal(decision.by, "Orchestrator", "the first attribution stays");
	assert.deepEqual(
		decision.author,
		{ kind: "agent", session: h.session },
		"the author is the calling worker's session, never a tool argument",
	);
	assert.equal(
		entries.filter((entry) => entry.kind === "decision").length,
		1,
		"same kind and normalized text is one entry",
	);
	const ann = entries.find((entry) => entry.id === annEntry)!;
	assert.equal(ann.archivedAt, undefined, "an agent may not archive a person's entry");
	assert.match(
		h
			.results()
			.map(({ text }) => text)
			.join("\n"),
		/"same":true/,
	);
	assert.equal(
		await projectValue(thing, "memory", (memory) => memory.includes("Old note second")),
		"- Old note second",
	);

	// A person marks the fact always included and archives the decision: the next prompt shows one and omits the other.
	const current = await projectValue(thing, "knowledge", (all) => all.length === 3);
	const fact = current.find((entry) => entry.kind === "fact")!;
	const decisionEntry = current.find((entry) => entry.kind === "decision")!;
	await editProject(thing, async (edit, ctx) => {
		await edit.setKnowledgeAlwaysInclude!({ id: fact.id, revision: fact.revision, alwaysInclude: true }, ctx);
		await edit.archiveKnowledge!({ id: decisionEntry.id, revision: decisionEntry.revision }, ctx);
	});
	await workerKnowledge(
		thing,
		(all) =>
			all.some((entry) => entry.kind === "fact" && entry.alwaysInclude === true) &&
			all.some((entry) => entry.kind === "decision" && entry.archivedAt !== undefined),
	);
	h.respond([fauxAssistantMessage([fauxText("Ready.")]), fauxAssistantMessage([fauxText("More.")])]);
	assert.equal((await h.ask("What now?", context)).status, "done");
	const section = h.sections().get("project") ?? "";
	assert.match(section, /always included:\n- \[fact\] Films are 4K/);
	assert.doesNotMatch(section, /Use bun, not npm/, "archived knowledge is omitted from the prompt");
	assert.match(section, /legacy shared memory/i);
	assert.match(section, /Do not add new notes to it/);
	assert.match(section, /Old note second/, "legacy memory still reaches the prompt");
	assert.doesNotMatch(section, /Add a line with remember/);
	assert.deepEqual(h.errors, []);
});

it("never blocks a spawn with classifier routing on when the Decision plugin is not installed", async () => {
	const thing = await makeProject();
	await asOwner(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			await withTicks(project, "edit")!.setClassifierRouting!({ classifierRouting: true }, ctx);
		} finally {
			project.release();
		}
	});
	await h.held(
		thing as never,
		({ ref }) => (ref as { classifierRouting?: { value: boolean } }).classifierRouting?.value === true,
		context,
	);
	h.respond([
		script(
			'try { await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Start." }); return "started"; } catch (error) { return String(error); }',
		),
		fauxAssistantMessage([fauxText("Cut it is at work.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	assert.doesNotMatch(h.results().at(-1)?.text ?? "", /Classifiers|Decision|failed/i);
	assert.deepEqual(h.errors, []);
});

it("a person's review button nudges the orchestrator to review a ready thread and keeps the notice", async () => {
	const thing = await makeProject();
	h.respond([fauxAssistantMessage([fauxText("Hello.")])]);
	assert.equal((await h.ask("Hi", context)).status, "done");
	h.respond([fauxAssistantMessage([fauxText("I will review it.")])]);
	await asOwner(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			const edit = withTicks(project, "edit");
			assert.ok(edit?.reviewThread !== undefined, "a person may nudge a review");
			await edit.reviewThread({ conversation: "123" as never, name: "Cut it" }, ctx);
		} finally {
			project.release();
		}
	});
	const notices = await projectValue(thing, "notices", (all) => all.length === 1);
	assert.equal(notices[0]?.kind, "review");
	assert.match(notices[0]?.text ?? "", /review the thread "Cut it"/);
	assert.match(notices[0]?.id ?? "", /^review:123:/);
	await h.held(
		thing as never,
		({ ref }) => (ref as { notices?: { value: unknown[] } }).notices?.value.length === 1,
		context,
	);
	assert.deepEqual(h.errors, []);
});

it("the server's sweep frees legacy refusals when the limit is turned off, clearing each by its exact id", async () => {
	const thing = await makeProject();
	await setLimit(thing, 1);
	// A legacy name-only refusal (as an older version of the plugin wrote them).
	await writeProject(thing, async (write, ctx) => {
		await write.refuseThread({ name: "Second", by: "1" as ConversationKey }, ctx);
	});
	assert.equal((await projectValue(thing, "refusals", (all) => all.length === 1)).length, 1);
	// Turning the limit off (0: unlimited) frees every refused name: the sweep (as the server's own caller) tells the
	// orchestrator once and clears the exact refusal ids.
	await setLimit(thing, 0);
	h.respond([fauxAssistantMessage([fauxText("Starting it again.")])]);
	await t.host.root(async (ctx) => await sweepPass(ctx), context, { principal: { kind: "server" } });
	const notices = await projectValue(thing, "notices", (all) => all.length === 1);
	assert.equal(notices[0]?.kind, "room");
	assert.equal(
		notices[0]?.text,
		'The project\'s open-thread limit is off now: start again the thread(s) you tried before: "Second".',
	);
	assert.match(notices[0]?.id ?? "", /^room:r:\d+:[0-9a-f]+$/, "keyed by the newest refusal's exact id");
	assert.deepEqual(await projectValue(thing, "refusals", (all) => all.length === 0), []);
	assert.deepEqual(h.errors, []);
});

/** The faux provider's offered row and its two models' info. */
function faux(rows: readonly ProviderRows[]) {
	const row = rows.find((one) => one.models.some((info) => info.model === "faux-thinking"));
	assert.ok(row !== undefined, "the faux provider is offered");
	const strong = row.models.find((info) => info.model === "faux-thinking")!;
	const plain = row.models.find((info) => info.model === "faux-1")!;
	/** A choice on a model this session does not offer. */
	const stale = (model = "no-such-model"): ModelChoice => ({
		provider: row.provider,
		model: model as ModelChoice["model"],
		thinking: "off",
	});
	return { provider: row.provider, strong, plain, stale };
}

it("resolve_role answers a role's delegation profile as the session offers it, and refuses an unknown role", async () => {
	const thing = await makeProject();
	const { provider, strong, plain, stale } = faux(await offeredRows());
	const primary: ModelChoice = { provider, model: strong.model, thinking: "high" };
	const backup: ModelChoice = { provider, model: plain.model, thinking: "max" };
	const coding: ModelRole = {
		name: "coding",
		description: "Write, change and fix code",
		model: primary,
		default: true,
		prompt: "Run the tests before you answer.",
		tools: ["read", "bash"],
		skills: ["requesting-code-review", "systematic-debugging"],
		fallbacks: [stale(), backup],
	};
	const ghost: ModelRole = {
		name: "ghost",
		description: "A role this session cannot run",
		model: stale(),
		fallbacks: [stale("also-gone")],
	};
	await setRoles(thing, [coding, ghost]);

	h.respond([
		script(
			'const resolve = tools.apo__project_orchestrator__project__resolve_role; const coding = await resolve({ name: "Coding" }); const ghost = await resolve({ name: "ghost" }); let unknown = ""; try { await resolve({ name: "design" }); } catch (error) { unknown = String(error); } return { coding, ghost, unknown };',
		),
		fauxAssistantMessage([fauxText("Read.")]),
	]);
	assert.equal((await h.ask("What does coding run on?", context)).status, "done");
	type Profile = {
		readonly role: string;
		readonly description: string;
		readonly default: boolean;
		readonly model: ModelChoice | null;
		readonly offered: boolean;
		readonly fallbacks: readonly ModelChoice[];
		readonly tools: readonly string[] | null;
		readonly prompt: string | null;
		readonly skills: readonly string[];
	};
	const answer = lastOutput<{ readonly coding: Profile; readonly ghost: Profile; readonly unknown: string }>();

	// Its own model is offered: that is the one it runs on, thinking clamped, its backups listed (each clamped where offered).
	assert.equal(answer.coding.role, "coding");
	assert.equal(answer.coding.description, "Write, change and fix code");
	assert.equal(answer.coding.default, true);
	assert.equal(answer.coding.offered, true);
	assert.deepEqual(answer.coding.model, {
		provider,
		model: strong.model,
		thinking: nearestThinking(strong.thinkingLevels, "high"),
	});
	assert.deepEqual(answer.coding.fallbacks, [
		stale(),
		{ provider, model: plain.model, thinking: nearestThinking(plain.thinkingLevels, "max") },
	]);
	assert.deepEqual(answer.coding.tools, ["read", "bash"]);
	assert.equal(answer.coding.prompt, "Run the tests before you answer.");
	assert.deepEqual(answer.coding.skills, ["requesting-code-review", "systematic-debugging"]);

	// None of its models is offered: no model, not offered; no tools and no playbook when it has none.
	assert.equal(answer.ghost.role, "ghost");
	assert.equal(answer.ghost.offered, false);
	assert.equal(answer.ghost.model, null);
	assert.deepEqual(answer.ghost.fallbacks, [stale("also-gone")]);
	assert.equal(answer.ghost.tools, null, "absent tools: inherit all");
	assert.equal(answer.ghost.prompt, null, "no playbook");
	assert.deepEqual(answer.ghost.skills, [], "skills is always present, empty when none");
	assert.equal(answer.ghost.default, false);

	// An unknown role names the project's roles.
	assert.match(answer.unknown, /no model role "design"/);
	assert.match(answer.unknown, /coding, ghost/);
	assert.deepEqual(h.errors, []);
});

it("runs a spawn on a role's first offered backup, blocks when none is offered, and appends its playbook to the task", async () => {
	const thing = await makeProject();
	const { provider, plain, stale } = faux(await offeredRows());
	const fallback: ModelChoice = { provider, model: plain.model, thinking: "low" };
	const expected: ModelChoice = {
		provider,
		model: plain.model,
		thinking: nearestThinking(plain.thinkingLevels, "low"),
	};
	const coding: ModelRole = {
		name: "coding",
		description: "Write, change and fix code",
		model: stale(),
		default: true,
		prompt: "Run the tests before you answer.",
		tools: ["read", "bash"],
		fallbacks: [stale("also-gone"), fallback],
	};
	const writing: ModelRole = { name: "writing", description: "Docs and summaries", model: fallback };
	const gone: ModelRole = {
		name: "gone",
		description: "A role with nothing offered",
		model: stale(),
		fallbacks: [stale("also-gone")],
	};
	await setRoles(thing, [coding, writing, gone]);
	const open = await h.harness(context);

	// A role whose own model is stale: its first offered backup runs the thread, and its playbook follows the task.
	h.respond([
		script(
			'return await tools.pi__subagents__tools__spawn({ name: "Coder", task: "Fix the build.", model: "coding" });',
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started.")]),
	]);
	assert.equal((await h.ask("Start a coder.", context)).status, "done");
	const spawned = lastOutput<{ readonly conversation: string }>();
	const thread = await open.durable.conversation(conversationId(spawned.conversation as ConversationKey), context);
	assert.ok(thread !== undefined, "the thread's conversation exists");
	const transcript = await eventually(
		() => thread.context(context),
		(now) => JSON.stringify(now.messages).includes("Your role: coding"),
	);
	const task = JSON.stringify(transcript.messages.filter((message) => message.role === "user"));
	assert.match(task, /Fix the build\./);
	assert.match(task, /Your role: coding — Write, change and fix code/);
	assert.match(task, /Run the tests before you answer\./);
	assert.match(task, /Tools this role reaches for: read, bash/);

	// The thread runs on the backup, clamped to an offered thinking level.
	type Conversation = NonNullable<Awaited<ReturnType<typeof open.durable.conversation>>>;
	const modelOf = async (conversation: Conversation): Promise<ModelChoice | null> => {
		const deadline = Date.now() + 5_000;
		for (;;) {
			const agent = await conversation.agent(context);
			if (agent.model !== undefined)
				return {
					provider: agent.model.provider as ModelChoice["provider"],
					model: agent.model.modelId as ModelChoice["model"],
					thinking: agent.thinkingLevel as ModelChoice["thinking"],
				};
			if (Date.now() > deadline) return null;
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
	};
	assert.deepEqual(await modelOf(thread), expected);

	// A spawn without a model takes the default role's backup the same way, and its playbook too.
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Default", task: "Start." });'),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started.")]),
	]);
	assert.equal((await h.ask("Start without a model.", context)).status, "done");
	const fallbackSpawn = lastOutput<{ readonly conversation: string }>();
	const defaultThread = await open.durable.conversation(
		conversationId(fallbackSpawn.conversation as ConversationKey),
		context,
	);
	const defaultTranscript = await eventually(
		() => defaultThread!.context(context),
		(now) => JSON.stringify(now.messages).includes("Your role: coding"),
	);
	assert.match(JSON.stringify(defaultTranscript.messages), /Run the tests before you answer\./);
	assert.deepEqual(await modelOf(defaultThread!), expected);

	// A role with no playbook leaves the task as it was given.
	h.respond([
		script(
			'return await tools.pi__subagents__tools__spawn({ name: "Writer", task: "Document it.", model: "writing" });',
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started.")]),
	]);
	assert.equal((await h.ask("Start a writer.", context)).status, "done");
	const writerSpawn = lastOutput<{ readonly conversation: string }>();
	const writer = await open.durable.conversation(conversationId(writerSpawn.conversation as ConversationKey), context);
	const writerTranscript = await eventually(
		() => writer!.context(context),
		(now) => JSON.stringify(now.messages).includes("Document it."),
	);
	assert.doesNotMatch(JSON.stringify(writerTranscript.messages), /Your role:/);
	assert.deepEqual(await modelOf(writer!), expected);

	// A role all of whose models are stale is refused with its name and its backups named.
	h.respond([
		script(
			'try { await tools.pi__subagents__tools__spawn({ name: "Gone", task: "Start.", model: "gone" }); return "ran"; } catch (error) { return String(error); }',
		),
		fauxAssistantMessage([fauxText("Blocked.")]),
	]);
	assert.equal((await h.ask("Start a gone role.", context)).status, "done");
	const blocked = h.results().at(-1)?.text ?? "";
	assert.match(blocked, /model role "gone"/);
	assert.match(blocked, /not offered in this session/);
	assert.match(blocked, /1 backup/);

	// A raw model object is refused while the project has roles: roles are how this project gives a thread its model.
	h.respond([
		script(
			`try { await tools.pi__subagents__tools__spawn({ name: "Strong", task: "On your own model.", model: ${JSON.stringify({ provider, model: plain.model, thinking: "off" })} }); return "ran"; } catch (error) { return String(error); }`,
		),
		fauxAssistantMessage([fauxText("Blocked.")]),
	]);
	assert.equal((await h.ask("Start a strong one.", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /gives threads their models by role/);
	assert.deepEqual(h.errors, []);
});

it("records a compact dispatch receipt for a role spawn and update, keeping the review request apart", async () => {
	const thing = await makeProject();
	const { provider, plain, stale } = faux(await offeredRows());
	const fallback: ModelChoice = { provider, model: plain.model, thinking: "low" };
	const expected: ModelChoice = {
		provider,
		model: plain.model,
		thinking: nearestThinking(plain.thinkingLevels, "low"),
	};
	const coding: ModelRole = {
		name: "coding",
		description: "Write, change and fix code",
		model: stale(),
		default: true,
		prompt: "Run the tests before you answer.",
		tools: ["read", "bash"],
		skills: ["requesting-code-review", "systematic-debugging"],
		fallbacks: [stale("also-gone"), fallback],
	};
	const writing: ModelRole = {
		name: "writing",
		description: "Docs and summaries",
		model: fallback,
		prompt: "Write clearly.",
		tools: ["read"],
		skills: ["docs-style"],
	};
	await setRoles(thing, [coding, writing]);
	h.respond([
		script(
			'return await tools.pi__subagents__tools__spawn({ name: "Coder", task: "Fix the build.", model: "coding" });',
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started.")]),
	]);
	assert.equal((await h.ask("Start a coder.", context)).status, "done");
	const spawned = lastOutput<{ readonly conversation: string }>();
	const receipts = await projectValue(thing, "receipts", (all) => all[spawned.conversation]?.route?.role === "coding");
	const receipt = receipts[spawned.conversation]!;
	assert.equal(
		receipt.requester?.kind,
		"orchestrator",
		"the calling conversation is recorded, not invented as a person",
	);
	assert.equal(receipt.dispatch, "spawn", "the receipt says it came from a spawn");
	assert.equal(receipt.route?.via, "explicit-role");
	assert.equal(receipt.route?.role, "coding");
	assert.equal(receipt.route?.fallback, 1, "the first offered backup is named by its index");
	assert.deepEqual(receipt.route?.requested, stale());
	assert.deepEqual(receipt.route?.chosen, expected);
	assert.equal(receipt.route?.inventory, "known");
	assert.deepEqual(receipt.tools, { names: ["read", "bash"], policy: "advisory" });
	assert.deepEqual(receipt.skills, {
		names: ["requesting-code-review", "systematic-debugging"],
		delivery: "guidance-only",
	});
	assert.equal(receipt.playbook, true, "only that a playbook was appended is recorded, never its text");
	assert.equal(JSON.stringify(receipt).includes("Run the tests"), false, "no playbook text reaches the receipt");
	assert.ok(receipt.location !== undefined, "where the spawn started is recorded");
	assert.equal(receipt.review, undefined);

	// Updating the thread's role records the update truthfully: the new role/model route, but no spawn-only playbook,
	// advisory tools or skill guidance (an update leaves the task history untouched and sends none of that on the call).
	h.respond([
		script('return await tools.pi__subagents__tools__update({ name: "Coder", model: "writing" });'),
		fauxAssistantMessage([fauxText("Updated.")]),
	]);
	assert.equal((await h.ask("Switch it to writing.", context)).status, "done");
	const updated = await projectValue(thing, "receipts", (all) => all[spawned.conversation]?.dispatch === "update");
	const afterUpdate = updated[spawned.conversation]!;
	assert.equal(afterUpdate.route?.role, "writing");
	assert.deepEqual(afterUpdate.route?.chosen, expected);
	assert.equal(afterUpdate.route?.requested?.model, plain.model);
	assert.equal(afterUpdate.route?.fallback, undefined, "the new role's own model is offered");
	assert.equal(afterUpdate.tools, undefined, "an update does not reuse the spawn's advisory tools");
	assert.equal(afterUpdate.skills, undefined, "an update does not reuse the spawn's skill guidance");
	assert.equal(afterUpdate.playbook, undefined, "an update does not append a playbook");
	assert.deepEqual(afterUpdate.location, receipt.location, "the spawn location stays");
	assert.deepEqual(afterUpdate.requester, receipt.requester, "the original spawn requester stays");

	// A person's Review click records the reviewer (server-proved) apart from the dispatch and keeps the update receipt.
	h.respond([fauxAssistantMessage([fauxText("I will review it.")])]);
	await asOwner(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			const edit = withTicks(project, "edit");
			assert.ok(edit?.reviewThread !== undefined, "a person may request a review");
			await edit.reviewThread({ conversation: spawned.conversation as never, name: "Coder" }, ctx);
		} finally {
			project.release();
		}
	});
	const after = await projectValue(thing, "receipts", (all) => all[spawned.conversation]?.review !== undefined);
	const reviewed = after[spawned.conversation]!;
	assert.equal(reviewed.review?.by?.kind, "person");
	assert.equal(reviewed.dispatch, "update", "the dispatch is kept beside the review request");
	assert.equal(reviewed.route?.role, "writing", "the updated role is kept beside the review request");
	assert.equal(reviewed.tools, undefined);
	assert.deepEqual(h.errors, []);
});

it("refuses a spawn without a model on a broken default role when the project asks, and keeps backups and explicit choices", async () => {
	const thing = await makeProject();
	const { provider, plain, stale } = faux(await offeredRows());
	const offered: ModelChoice = {
		provider,
		model: plain.model,
		thinking: nearestThinking(plain.thinkingLevels, "off"),
	};
	const coding: ModelRole = {
		name: "coding",
		description: "Write, change and fix code",
		model: stale(),
		default: true,
		fallbacks: [stale("gone-one"), stale("gone-two")],
	};
	const writing: ModelRole = { name: "writing", description: "Docs and summaries", model: offered };
	await setRoles(thing, [coding, writing]);
	const open = await h.harness(context);

	// Continue (the default): the broken default role falls through and the thread starts.
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Cheap", task: "Start." });'),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started.")]),
	]);
	assert.equal((await h.ask("Start with a broken default.", context)).status, "done");
	const started = lastOutput<{ readonly conversation: string }>();
	assert.ok(started.conversation !== "", "a thread started under continue");

	// Refuse: the spawn is blocked before the tool runs, naming the role, its backups and what to do.
	await setUnavailableDefault(thing, "refuse");
	h.respond([
		script(
			'try { await tools.pi__subagents__tools__spawn({ name: "Refused", task: "Start." }); return "ran"; } catch (error) { return String(error); }',
		),
		fauxAssistantMessage([fauxText("Blocked.")]),
	]);
	assert.equal((await h.ask("Start another.", context)).status, "done");
	const blocked = h.results().at(-1)?.text ?? "";
	assert.match(blocked, /default model role "coding"/);
	assert.match(blocked, /not offered in this session/);
	assert.match(blocked, /2 backups/);
	assert.match(blocked, /Settings/);
	assert.match(blocked, /coding, writing/);
	assert.match(blocked, /model: null/);

	// An explicit role name still runs on its own model under refusal.
	h.respond([
		script(
			'return await tools.pi__subagents__tools__spawn({ name: "Writer", task: "Document it.", model: "writing" });',
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started.")]),
	]);
	assert.equal((await h.ask("Start a writer.", context)).status, "done");
	const writerSpawn = lastOutput<{ readonly conversation: string }>();
	const writer = await open.durable.conversation(conversationId(writerSpawn.conversation as ConversationKey), context);
	assert.ok(writer !== undefined, "the explicitly named role started its thread");
	assert.deepEqual(h.errors, []);
});

/** The session agent thing's settings rows (each conversation's name and own location), as its owner reads them. */
type AgentSettingsRow = {
	readonly conversation: string;
	readonly name?: string;
	readonly location?: { readonly machine: string; readonly folder: string } | null;
};
async function agentSettingsRows(): Promise<readonly AgentSettingsRow[]> {
	return await asOwner(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: AgentKind.name, from: "" });
		const row = (await until(list.list, ({ rows }) => rows.length > 0, within("the agent's row", ctx))).rows[0]!;
		const agent = await ctx.get(AgentKind.contract, { workspace: h.workspace, thing: idOf(AgentKind, row)! });
		try {
			const all = await until(agent.settings, (value) => value !== undefined, within("the agent's settings", ctx));
			return (all?.rows ?? []).map((one) => ({
				conversation: one.conversation as string,
				...(one.name === undefined ? {} : { name: one.name }),
				...(one.location === undefined ? {} : { location: one.location as AgentSettingsRow["location"] }),
			}));
		} finally {
			agent.release();
		}
	});
}

/** This device's machine id, as the test server's places list it. */
async function machineHere(): Promise<string> {
	const store = await thingsStore(t.host, context);
	const device = (await store.placesIn(store.pi, context)).find((row) => row.kind === "pi.environments.this-device");
	assert.ok(device?.thing !== undefined, "this device is a place");
	return device.thing as string;
}

/** Puts the machine in the project's places under its name, as a person picks it, and waits until the worker holds it. */
async function placeMachine(thing: string, machine: string, name: string): Promise<void> {
	await asOwner(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			await withTicks(project, "edit")!.setPlace!(
				{ machine: machine as never, place: { machine: machine as never, name, folder: "/tmp" } },
				ctx,
			);
		} finally {
			project.release();
		}
	});
	await h.held(
		thing as never,
		({ ref }) =>
			((ref as { places?: { value: readonly { machine: string }[] } }).places?.value ?? []).some(
				(one) => one.machine === machine,
			),
		context,
	);
}

/** Archives a spawned thread through the session's agent archive tick, as the person's Resolve does. */
async function archiveThread(conversation: string, archived = true): Promise<void> {
	await asOwner(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: AgentKind.name, from: "" });
		const row = (await until(list.list, ({ rows }) => rows.length > 0, within("the agent thing", ctx))).rows.at(-1)!;
		const agent = await ctx.get(AgentKind.contract, { workspace: h.workspace, thing: idOf(AgentKind, row)! });
		try {
			const archive = withTicks(agent, "archive");
			assert.ok(archive !== undefined, "the session's agents may archive their subagents");
			await archive.archiveAgent({ conversation: conversation as never, archived }, ctx);
		} finally {
			agent.release();
		}
	});
}

/** Waits until the project holds a worktree `id` for which `done` says so, and answers it. */
async function worktreeHeld(
	thing: string,
	id: string,
	done: (record: Worktree) => boolean,
): Promise<Worktree | undefined> {
	return eventually(
		() => projectValue(thing, "worktrees"),
		(all) => {
			const record = all.find((one) => one.id === id);
			return record !== undefined && done(record);
		},
	).then((all) => all.find((one) => one.id === id));
}

/** Seeds a provisioned project worktree record as the session's own agent (no git side effect). */
async function seedWorktree(thing: string, record: Worktree, owner?: ConversationKey): Promise<void> {
	await t.host.root(
		async (ctx) => {
			const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
			try {
				const write = withTicks(project, "write");
				assert.ok(write !== undefined, "the session's agent writes its project");
				await write.reserveWorktree!({ worktree: record }, ctx);
				await write.provisionedWorktree!({ id: record.id, by: record.by }, ctx);
				if (owner !== undefined) await write.bindWorktree!({ id: record.id, owner, by: record.by }, ctx);
			} finally {
				project.release();
			}
		},
		context,
		{ principal: { kind: "worker", session: h.session } as never },
	);
}

it("binds a provisioned worktree to a named thread, moving only that thread; refuses self and unknown targets", async () => {
	const thing = await makeProject();
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Wait." });'),
		fauxAssistantMessage([fauxText("Waiting.")]),
		fauxAssistantMessage([fauxText("Started.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const spawned = lastOutput<{ readonly conversation: string }>();
	const thread = spawned.conversation as ConversationKey;
	const place = await mkdtemp(join(tmpdir(), "pi-projects-bind-"));
	const folder = join(await realpath(place), "films-abc", "cut");
	await mkdir(folder, { recursive: true });
	try {
		const store = await thingsStore(t.host, context);
		const device = (await store.placesIn(store.pi, context)).find(
			(row) => row.kind === "pi.environments.this-device",
		);
		assert.ok(device?.thing !== undefined, "this device is a place");
		const machine = device.thing as never;
		const record: Worktree = {
			id: "wt-cut",
			machine,
			repo: "/tmp/films/.git",
			root: "/tmp/films",
			branch: "cut",
			folder,
			base: "main",
			baseSha: "a".repeat(40),
			state: "reserved",
			by: "1" as never,
			at: Date.now() as EpochMs,
		};
		await seedWorktree(thing, record);
		await eventually(
			async () => (await agentSettingsRows()).find((one) => one.conversation === thread)?.name,
			(name) => name === "Cut it",
		);
		h.respond([
			script(`const bind = tools.apo__project_orchestrator__project__bind_worktree;
const folder = ${JSON.stringify(folder)};
const out = {};
try { await bind({ folder }); out.self = "bound"; } catch (error) { out.self = String(error); }
try { await bind({ folder, thread: "Nobody" }); out.unknown = "bound"; } catch (error) { out.unknown = String(error); }
try { await bind({ folder, thread: "1" }); out.main = "bound"; } catch (error) { out.main = String(error); }
try { await bind({ folder, thread: "Cut it" }); out.bound = "ok"; } catch (error) { out.bound = String(error); }
try { await bind({ folder, thread: ${JSON.stringify(thread)} }); out.again = "ok"; } catch (error) { out.again = String(error); }
return out;`),
			fauxAssistantMessage([fauxText("Bound.")]),
		]);
		assert.equal((await h.ask("Bind it.", context)).status, "done");
		const out = lastOutput<Record<string, string>>();
		assert.match(out.self ?? "", /orchestrator never moves into a worktree/);
		assert.match(out.unknown ?? "", /no thread "Nobody"/);
		assert.match(out.main ?? "", /orchestrator is not a thread/);
		assert.equal(out.bound, "ok");
		assert.equal(out.again, "ok");
		const works = await projectValue(
			thing,
			"worktrees",
			(all) => all.length === 1 && all[0]?.owner === thread && all[0]?.state === "bound",
		);
		assert.equal(works[0]?.state, "bound");
		assert.equal(works[0]?.owner, thread);
		const settled = await eventually(
			async () => (await agentSettingsRows()).find((one) => one.conversation === thread),
			(row) => row?.location?.folder === folder,
		);
		assert.equal(settled?.location?.folder, folder);
		assert.equal(settled?.location?.machine, machine);
		assert.deepEqual(h.errors, []);
	} finally {
		await rm(place, { recursive: true, force: true });
	}
});

it("keeps a thread from binding or removing another thread's worktree", async () => {
	const thing = await makeProject();
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Wait." });'),
		fauxAssistantMessage([fauxText("Waiting.")]),
		fauxAssistantMessage([fauxText("Started.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const spawned = lastOutput<{ readonly conversation: string }>();
	const thread = spawned.conversation as ConversationKey;
	const folder = "/tmp/pi-projects-test/films-abc/other";
	const record: Worktree = {
		id: "wt-other",
		repo: "/tmp/films/.git",
		root: "/tmp/films",
		branch: "other",
		folder,
		base: "main",
		baseSha: "a".repeat(40),
		state: "reserved",
		by: "1" as never,
		at: Date.now() as EpochMs,
	};
	await seedWorktree(thing, record, "999" as never);
	await eventually(
		async () => (await agentSettingsRows()).find((one) => one.conversation === thread)?.name,
		(name) => name === "Cut it",
	);
	h.respond([
		script('return await tools.pi__subagents__tools__send({ to: "Cut it", message: "Try it." });'),
		script(`const bind = tools.apo__project_orchestrator__project__bind_worktree;
const remove = tools.apo__project_orchestrator__project__remove_worktree;
const folder = ${JSON.stringify(folder)};
const out = {};
try { await bind({ folder }); out.bind = "bound"; } catch (error) { out.bind = String(error); }
try { await remove({ folder }); out.remove = "removed"; } catch (error) { out.remove = String(error); }
await tools.apo__project_orchestrator__project__remember({ line: JSON.stringify({ bind: out.bind, remove: out.remove }) });
return out;`),
		fauxAssistantMessage([fauxText("Sent.")]),
		fauxAssistantMessage([fauxText("Tried.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Ask it.", context)).status, "done");
	const memory = await projectValue(thing, "memory", (value) => value.includes('"bind"'));
	const line = memory.trim().split("\n").at(-1)!.replace(/^- /, "");
	const out = JSON.parse(line) as { bind: string; remove: string };
	assert.match(out.bind, /provisioned by another conversation|belongs to another thread/);
	assert.match(out.remove, /belongs to another thread/);
	const works = await projectValue(thing, "worktrees", (all) => all[0]?.owner === "999");
	assert.equal(works[0]?.owner, "999");
	assert.equal(works[0]?.state, "bound");
	assert.deepEqual(h.errors, []);
});

it("refuses binding a worktree to an archived thread, leaving the record as it was", async () => {
	const thing = await makeProject();
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Wait." });'),
		fauxAssistantMessage([fauxText("Waiting.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const spawned = lastOutput<{ readonly conversation: string }>();
	const thread = spawned.conversation as ConversationKey;
	const folder = "/tmp/pi-projects-test/films-abc/archived-target";
	const record: Worktree = {
		id: "wt-archived",
		repo: "/tmp/films/.git",
		root: "/tmp/films",
		branch: "archived-target",
		folder,
		base: "main",
		baseSha: "a".repeat(40),
		state: "reserved",
		by: "1" as never,
		at: Date.now() as EpochMs,
	};
	await seedWorktree(thing, record);
	await archiveThread(thread);
	await eventually(
		() => agentRows(),
		(rows) => rows.archived.some((row) => row.conversation === thread),
	);
	h.respond([
		script(`const bind = tools.apo__project_orchestrator__project__bind_worktree;
const folder = ${JSON.stringify(folder)};
const out = {};
try { await bind({ folder, thread: "Cut it" }); out.byName = "bound"; } catch (error) { out.byName = String(error); }
try { await bind({ folder, thread: ${JSON.stringify(thread)} }); out.byKey = "bound"; } catch (error) { out.byKey = String(error); }
return out;`),
		fauxAssistantMessage([fauxText("Refused.")]),
	]);
	assert.equal((await h.ask("Bind it.", context)).status, "done");
	const out = lastOutput<Record<string, string>>();
	assert.match(out.byName ?? "", /the thread "Cut it" is archived: a worktree cannot be bound to it/);
	assert.match(out.byKey ?? "", new RegExp(`the thread "${thread}" is archived: a worktree cannot be bound to it`));
	const works = await projectValue(thing, "worktrees");
	assert.equal(works[0]?.owner, undefined, "the archived target took no ownership");
	assert.equal(works[0]?.state, "provisioned");
	assert.deepEqual(h.errors, []);
});

it("refuses removing a worktree recorded on another machine, leaving the record intact", async () => {
	const thing = await makeProject();
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Wait." });'),
		fauxAssistantMessage([fauxText("Waiting.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const spawned = lastOutput<{ readonly conversation: string }>();
	const thread = spawned.conversation as ConversationKey;
	const folder = "/tmp/pi-projects-test/films-abc/elsewhere";
	const elsewhere = "01999999-0000-7000-8000-00000000dead";
	const record: Worktree = {
		id: "wt-elsewhere",
		machine: elsewhere as never,
		repo: "/tmp/films/.git",
		root: "/tmp/films",
		branch: "elsewhere",
		folder,
		base: "main",
		baseSha: "a".repeat(40),
		state: "reserved",
		by: "1" as never,
		at: Date.now() as EpochMs,
	};
	await seedWorktree(thing, record, thread);
	await eventually(
		async () => (await agentSettingsRows()).find((one) => one.conversation === thread)?.name,
		(name) => name === "Cut it",
	);
	h.respond([
		script(`const remove = tools.apo__project_orchestrator__project__remove_worktree;
const folder = ${JSON.stringify(folder)};
try { await remove({ folder }); return { removed: true }; } catch (error) { return { error: String(error) }; }`),
		fauxAssistantMessage([fauxText("Refused.")]),
	]);
	assert.equal((await h.ask("Remove it.", context)).status, "done");
	const out = lastOutput<{ error?: string; removed?: boolean }>();
	assert.equal(out.removed, undefined, "no removal ran on the wrong machine");
	assert.match(out.error ?? "", new RegExp(`is on another machine \\(${elsewhere}\\), not `));
	const works = await projectValue(thing, "worktrees");
	assert.equal(works[0]?.state, "bound", "the record is not released falsely");
	assert.equal(works[0]?.owner, thread);
	assert.deepEqual(h.errors, []);
});

it("lets one of two concurrent spawns claim a provisioned worktree, refusing the loser before it starts", async () => {
	const thing = await makeProject();
	const machine = await machineHere();
	await placeMachine(thing, machine, "This device");
	const folder = await realpath(await mkdtemp(join(tmpdir(), "pi-projects-race-")));
	try {
		const record: Worktree = {
			id: "wt-race",
			machine: machine as never,
			repo: "/tmp/films/.git",
			root: "/tmp/films",
			branch: "race",
			folder,
			base: "main",
			baseSha: "a".repeat(40),
			state: "reserved",
			by: "1" as never,
			at: Date.now() as EpochMs,
		};
		await seedWorktree(thing, record);
		h.respond([
			script(`const spawn = tools.pi__subagents__tools__spawn;
const out = {};
const one = async (name) => { try { const made = await spawn({ name, task: "Start " + name + ".", location: { machine: ${JSON.stringify(machine)}, folder: ${JSON.stringify(folder)} } }); out[name] = { started: true, conversation: made.conversation }; } catch (error) { out[name] = { error: String(error) }; } };
await Promise.all([one("Alpha"), one("Beta")]);
return out;`),
			fauxAssistantMessage([fauxText("On it.")]),
			fauxAssistantMessage([fauxText("Started.")]),
			fauxAssistantMessage([fauxText("More.")]),
			fauxAssistantMessage([fauxText("More.")]),
		]);
		assert.equal((await h.ask("Go.", context)).status, "done");
		const out = lastOutput<Record<string, { started?: boolean; conversation?: string; error?: string }>>();
		const started = Object.entries(out).filter(([, value]) => value.started === true);
		assert.equal(started.length, 1, JSON.stringify(out));
		const loser = Object.entries(out).find(([, value]) => value.started !== true);
		assert.ok(loser !== undefined, "one spawn was refused");
		assert.match(loser[1].error ?? "", /already being claimed by another spawn/);
		const winner = started[0]![1].conversation;
		const works = await worktreeHeld(thing, record.id, (one) => one.state === "bound");
		assert.equal(works?.state, "bound");
		assert.equal(works?.owner, winner, "the worktree belongs to the thread that started");
		assert.equal(works?.claim, undefined, "the claim became the ownership");
		const rows = await agentRows();
		assert.equal(rows.open.length, 1, "only the winner created a thread");
		assert.equal(rows.open[0]?.conversation, winner);
		assert.deepEqual(h.errors, []);
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

it("releases a spawn's worktree claim when a later hook refuses it or the spawn fails, and frees the worktree", async () => {
	const thing = await makeProject();
	const machine = await machineHere();
	await placeMachine(thing, machine, "This device");
	const folder = await realpath(await mkdtemp(join(tmpdir(), "pi-projects-claim-release-")));
	try {
		const record: Worktree = {
			id: "wt-claim-release",
			machine: machine as never,
			repo: "/tmp/films/.git",
			root: "/tmp/films",
			branch: "claim-release",
			folder,
			base: "main",
			baseSha: "a".repeat(40),
			state: "reserved",
			by: "1" as never,
			at: Date.now() as EpochMs,
		};
		await seedWorktree(thing, record);
		// A later before-tool hook (the model role check) refuses the spawn after the placement hook claimed it.
		h.respond([
			script(`const spawn = tools.pi__subagents__tools__spawn;
try { await spawn({ name: "Alpha", task: "Start.", location: { machine: ${JSON.stringify(machine)}, folder: ${JSON.stringify(folder)} }, model: "NoSuchRole" }); return { started: true }; } catch (error) { return { error: String(error) }; }`),
			fauxAssistantMessage([fauxText("Refused.")]),
		]);
		assert.equal((await h.ask("Start Alpha.", context)).status, "done");
		const refused = lastOutput<{ error?: string; started?: boolean }>();
		assert.equal(refused.started, undefined);
		assert.match(refused.error ?? "", /no model role "NoSuchRole"/);
		const afterRefusal = await worktreeHeld(thing, record.id, (one) => one.claim === undefined);
		assert.equal(afterRefusal?.state, "provisioned");
		assert.equal(afterRefusal?.owner, undefined);
		assert.equal((await agentRows()).open.length, 0, "the refused spawn created no thread");
		// The subagents tool itself fails after the claim (a name it refuses); the claim is dropped again.
		h.respond([
			script(`const spawn = tools.pi__subagents__tools__spawn;
try { await spawn({ name: "main", task: "Start.", location: { machine: ${JSON.stringify(machine)}, folder: ${JSON.stringify(folder)} } }); return { started: true }; } catch (error) { return { error: String(error) }; }`),
			fauxAssistantMessage([fauxText("Refused.")]),
		]);
		assert.equal((await h.ask("Start main.", context)).status, "done");
		const failed = lastOutput<{ error?: string; started?: boolean }>();
		assert.equal(failed.started, undefined);
		assert.match(failed.error ?? "", /main names the main agent/);
		const afterFailure = await worktreeHeld(thing, record.id, (one) => one.claim === undefined);
		assert.equal(afterFailure?.owner, undefined);
		// Both claims are gone: the next spawn claims and binds the worktree (a leaked claim would refuse it).
		h.respond([
			script(`const spawn = tools.pi__subagents__tools__spawn;
return await spawn({ name: "Alpha", task: "Start.", location: { machine: ${JSON.stringify(machine)}, folder: ${JSON.stringify(folder)} } });`),
			fauxAssistantMessage([fauxText("On it.")]),
			fauxAssistantMessage([fauxText("Started.")]),
			fauxAssistantMessage([fauxText("More.")]),
		]);
		assert.equal((await h.ask("Start Alpha.", context)).status, "done");
		const started = lastOutput<{ conversation?: string }>();
		const bound = await worktreeHeld(thing, record.id, (one) => one.state === "bound");
		assert.equal(bound?.owner, started.conversation);
		assert.equal(bound?.claim, undefined);
		assert.equal((await agentRows()).open.length, 1);
		assert.deepEqual(h.errors, []);
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

it("lets the orchestrator bind a worktree a thread provisioned, and refuses a forged main", async () => {
	const thing = await makeProject();
	const machine = await machineHere();
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Wait." });'),
		fauxAssistantMessage([fauxText("Waiting.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const cut = lastOutput<{ readonly conversation: string }>().conversation as ConversationKey;
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Trim it", task: "Wait." });'),
		fauxAssistantMessage([fauxText("Waiting.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Another.", context)).status, "done");
	const trim = lastOutput<{ readonly conversation: string }>().conversation as ConversationKey;
	const folder = await realpath(await mkdtemp(join(tmpdir(), "pi-projects-pair-")));
	try {
		const record: Worktree = {
			id: "wt-pair",
			machine: machine as never,
			repo: "/tmp/films/.git",
			root: "/tmp/films",
			branch: "pair",
			folder,
			base: "main",
			baseSha: "a".repeat(40),
			state: "reserved",
			by: cut,
			at: Date.now() as EpochMs,
		};
		// Provisioned by "Cut it", unowned: only the orchestrator may bind it to another thread.
		await seedWorktree(thing, record);
		await eventually(
			async () => (await agentSettingsRows()).find((one) => one.conversation === trim)?.name,
			(name) => name === "Trim it",
		);
		await eventually(
			async () => (await agentSettingsRows()).find((one) => one.conversation === cut)?.name,
			(name) => name === "Cut it",
		);
		// A caller naming a thread as `main` is refused: the server verifies `main` against the session's agent thing.
		await writeProject(thing, (write, ctx) =>
			assert.rejects(
				write.bindWorktree!({ id: record.id, owner: trim, by: cut, main: cut }, ctx),
				/`main` is not this session's orchestrator conversation/,
			),
		);
		assert.equal((await projectValue(thing, "worktrees"))[0]?.owner, undefined, "the forged bind bound nothing");
		h.respond([
			script(`const bind = tools.apo__project_orchestrator__project__bind_worktree;
const folder = ${JSON.stringify(folder)};
try { await bind({ folder, thread: "Trim it" }); return { bound: true }; } catch (error) { return { error: String(error) }; }`),
			fauxAssistantMessage([fauxText("Bound.")]),
		]);
		assert.equal((await h.ask("Bind it.", context)).status, "done");
		const out = lastOutput<{ bound?: boolean; error?: string }>();
		assert.equal(out.error, undefined, out.error);
		assert.equal(out.bound, true);
		const works = await worktreeHeld(thing, record.id, (one) => one.state === "bound");
		assert.equal(works?.owner, trim, "the orchestrator bound the thread-provisioned worktree to the named thread");
		// The orchestrator releases it again through the server's verified `main` (the thread owns it now).
		await writeProject(thing, (write, ctx) =>
			write.releasedWorktree!({ id: record.id, by: "1" as never, main: "1" as never }, ctx),
		);
		assert.equal((await worktreeHeld(thing, record.id, (one) => one.state === "released"))?.state, "released");
		assert.deepEqual(h.errors, []);
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

it("refuses a spawn into a worktree being removed and a removal while a spawn holds its claim", async () => {
	const thing = await makeProject();
	const machine = await machineHere();
	await placeMachine(thing, machine, "This device");
	const folder = await realpath(await mkdtemp(join(tmpdir(), "pi-projects-removal-")));
	try {
		const record: Worktree = {
			id: "wt-removal",
			machine: machine as never,
			repo: "/tmp/films/.git",
			root: "/tmp/films",
			branch: "removal",
			folder,
			base: "main",
			baseSha: "a".repeat(40),
			state: "reserved",
			by: "1" as never,
			at: Date.now() as EpochMs,
		};
		await seedWorktree(thing, record);
		// A live spawn claim refuses a removal before git is touched.
		await writeProject(thing, (write, ctx) =>
			write.claimWorktree!({ id: record.id, claim: "spawn-live", by: "1" as never }, ctx),
		);
		h.respond([
			script(`const remove = tools.apo__project_orchestrator__project__remove_worktree;
const folder = ${JSON.stringify(folder)};
try { await remove({ folder }); return { removed: true }; } catch (error) { return { error: String(error) }; }`),
			fauxAssistantMessage([fauxText("Refused.")]),
		]);
		assert.equal((await h.ask("Remove it.", context)).status, "done");
		const refused = lastOutput<{ removed?: boolean; error?: string }>();
		assert.equal(refused.removed, undefined);
		assert.match(refused.error ?? "", /is being claimed by a starting thread; remove it after that spawn settles/);
		assert.equal(
			(await worktreeHeld(thing, record.id, (one) => one.claim?.call === "spawn-live"))?.claim?.call,
			"spawn-live",
			"the refused removal left the claim as it was",
		);
		// Drop the claim and take the server's removal hold, the orchestrator's `main` verified in a real session.
		await writeProject(thing, async (write, ctx) => {
			await write.releaseWorktreeClaim!({ id: record.id, claim: "spawn-live", by: "1" as never }, ctx);
			await write.beginWorktreeRemoval!(
				{ id: record.id, by: "1" as never, token: "worker-removal", main: "1" as never },
				ctx,
			);
		});
		const holding = await worktreeHeld(thing, record.id, (one) => one.removal !== undefined);
		assert.equal(holding?.removal?.by, "1");
		assert.equal(holding?.removal?.token, "worker-removal");
		// While the removal hold is live a spawn into that folder is refused before any thread starts.
		h.respond([
			script(`const spawn = tools.pi__subagents__tools__spawn;
try { await spawn({ name: "Alpha", task: "Start.", location: { machine: ${JSON.stringify(machine)}, folder: ${JSON.stringify(folder)} } }); return { started: true }; } catch (error) { return { error: String(error) }; }`),
			fauxAssistantMessage([fauxText("Refused.")]),
		]);
		assert.equal((await h.ask("Start Alpha.", context)).status, "done");
		const blocked = lastOutput<{ started?: boolean; error?: string }>();
		assert.equal(blocked.started, undefined);
		assert.match(
			blocked.error ?? "",
			/is being removed by another conversation; make a new worktree for this thread/,
		);
		assert.equal((await agentRows()).open.length, 0, "no thread started into the worktree being removed");
		// The server's atomic claim refuses it too while the hold is live.
		await writeProject(thing, (write, ctx) =>
			assert.rejects(
				write.claimWorktree!({ id: record.id, claim: "spawn-after", by: "1" as never }, ctx),
				/being removed by another conversation/,
			),
		);
		// Dropping the hold frees the worktree for the next spawn; a wrong token does not.
		await writeProject(thing, (write, ctx) =>
			write.cancelWorktreeRemoval!({ id: record.id, by: "1" as never, token: "wrong-token" }, ctx),
		);
		assert.equal((await projectValue(thing, "worktrees"))[0]?.removal?.token, "worker-removal");
		await writeProject(thing, (write, ctx) =>
			write.cancelWorktreeRemoval!({ id: record.id, by: "1" as never, token: "worker-removal" }, ctx),
		);
		await worktreeHeld(thing, record.id, (one) => one.removal === undefined);
		h.respond([
			script(`const spawn = tools.pi__subagents__tools__spawn;
return await spawn({ name: "Alpha", task: "Start.", location: { machine: ${JSON.stringify(machine)}, folder: ${JSON.stringify(folder)} } });`),
			fauxAssistantMessage([fauxText("On it.")]),
			fauxAssistantMessage([fauxText("Started.")]),
			fauxAssistantMessage([fauxText("More.")]),
		]);
		assert.equal((await h.ask("Start Alpha.", context)).status, "done");
		const started = lastOutput<{ conversation?: string }>();
		const bound = await worktreeHeld(thing, record.id, (one) => one.state === "bound");
		assert.equal(bound?.owner, started.conversation);
		assert.equal(bound?.removal, undefined);
		assert.equal((await agentRows()).open.length, 1);
		assert.deepEqual(h.errors, []);
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

it("tells the orchestrator and every thread the project's curated skills, escaped and live, with no section when empty", async () => {
	const thing = await makeProject();
	const open = await h.harness(context);
	// No curated skills: no project-skills section at all, so Pi's prompt stays as it was.
	h.respond([fauxAssistantMessage([fauxText("Ready.")])]);
	assert.equal((await h.ask("Hello.", context)).status, "done");
	assert.equal(h.sections().get("project-skills"), undefined);

	// Curate two names and one with markup: the orchestrator sees them escaped, read-first marked as sent automatically.
	await patchSkill(thing, "architecture-diagram", "suggested");
	await patchSkill(thing, "requesting-code-review", "worker-start");
	await patchSkill(thing, 'plain <tag> & "q"', "suggested");
	h.respond([fauxAssistantMessage([fauxText("Seen.")])]);
	assert.equal((await h.ask("What skills?", context)).status, "done");
	const main = h.sections().get("project-skills") ?? "";
	assert.match(main, /project's curated skills/i);
	assert.match(main, /Told to read first when workers start \(sent automatically\):\n- "requesting-code-review"/);
	assert.match(
		main,
		/Suggested for the project \(recommended, optional\):\n- "architecture-diagram"\n- "plain &lt;tag&gt; &amp; &quot;q&quot;"/,
	);
	assert.doesNotMatch(main, /<tag>/, "names are escaped in the prompt");
	assert.doesNotMatch(main, /\/Users\/|\.md/, "no paths or bodies");
	assert.match(main, /does not hide other skills Pi offers/);

	// An update shows on the next request; removing a skill is Remove from project, not disabling Pi's skill.
	await patchSkill(thing, "architecture-diagram", "worker-start");
	h.respond([fauxAssistantMessage([fauxText("Updated.")])]);
	assert.equal((await h.ask("Again.", context)).status, "done");
	const updated = h.sections().get("project-skills") ?? "";
	assert.match(
		updated,
		/Told to read first when workers start \(sent automatically\):\n- "architecture-diagram"\n- "requesting-code-review"/,
	);
	assert.match(
		updated,
		/Suggested for the project \(recommended, optional\):\n- "plain &lt;tag&gt; &amp; &quot;q&quot;"/,
	);
	await patchSkill(thing, "architecture-diagram", null);
	h.respond([fauxAssistantMessage([fauxText("Removed.")])]);
	assert.equal((await h.ask("Again.", context)).status, "done");
	const after = h.sections().get("project-skills") ?? "";
	assert.match(after, /- "requesting-code-review"/);
	assert.doesNotMatch(after, /architecture-diagram/);

	// A real native subagent thread gets the section on its first request, in the thread wording, with nothing added
	// to its task or any native skills argument.
	h.respond([
		script(
			'return await tools.pi__subagents__tools__spawn({ name: "Reader", task: "Review the code.", model: null });',
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started.")]),
	]);
	assert.equal((await h.ask("Start a reader.", context)).status, "done");
	const spawned = lastOutput<{ readonly conversation: string }>();
	const thread = await open.durable.conversation(conversationId(spawned.conversation as ConversationKey), context);
	const transcript = await eventually(
		() => thread!.context(context),
		(now) => JSON.stringify(now.messages).includes("project-skills"),
	);
	const serialized = JSON.stringify(transcript.messages);
	assert.match(serialized, /Read first if offered here/);
	assert.match(serialized, /Suggested, use when relevant/);
	assert.match(serialized, /requesting-code-review/);
	assert.match(serialized, /plain &lt;tag&gt;/);
	assert.match(serialized, /re-check after a move/);
	const task = JSON.stringify(transcript.messages.filter((message) => message.role === "user"));
	assert.match(task, /Review the code\./);
	assert.doesNotMatch(task, /requesting-code-review|architecture-diagram|project-skills/);

	// A forked thread gets its own live section too.
	h.respond([
		script(
			'return await tools.pi__subagents__tools__spawn({ name: "Forked", task: "Carry on.", context: "fork", model: null });',
		),
		fauxAssistantMessage([fauxText("Forking.")]),
		fauxAssistantMessage([fauxText("Started.")]),
	]);
	assert.equal((await h.ask("Fork it.", context)).status, "done");
	const forked = lastOutput<{ readonly conversation: string }>();
	const fork = await open.durable.conversation(conversationId(forked.conversation as ConversationKey), context);
	const forkTranscript = await eventually(
		() => fork!.context(context),
		(now) => JSON.stringify(now.messages).includes("Carry on."),
	);
	assert.match(JSON.stringify(forkTranscript.messages), /Read first if offered here/);
	assert.match(JSON.stringify(forkTranscript.messages), /requesting-code-review/);
	assert.deepEqual(h.errors, []);
});

it("writes a role's exact skills into its spawn task and reminds the thread on later turns after an update", async () => {
	const thing = await makeProject();
	const { provider, plain } = faux(await offeredRows());
	const model: ModelChoice = { provider, model: plain.model, thinking: "low" };
	const review: ModelRole = {
		name: "review",
		description: "Check another thread's work",
		model,
		default: true,
		prompt: "Cite the evidence.",
		tools: ["read", "bash"],
		skills: ["requesting-code-review", "systematic-debugging", "code review", "a  b, c"],
	};
	const writing: ModelRole = {
		name: "writing",
		description: "Docs and summaries",
		model,
		skills: ["docs-style"],
	};
	await setRoles(thing, [review, writing]);
	const open = await h.harness(context);
	h.respond([
		script(
			'return await tools.pi__subagents__tools__spawn({ name: "Reviewer", task: "Review the change.", model: "review" });',
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started.")]),
	]);
	assert.equal((await h.ask("Start a reviewer.", context)).status, "done");
	const spawned = lastOutput<{ readonly conversation: string }>();
	const thread = await open.durable.conversation(conversationId(spawned.conversation as ConversationKey), context);
	assert.ok(thread !== undefined, "the thread's conversation exists");
	const transcript = await eventually(
		() => thread.context(context),
		(now) => JSON.stringify(now.messages).includes("Your role: review"),
	);
	const task = textOfMessages(transcript.messages, "user");
	assert.match(task, /Review the change./);
	assert.match(task, /Your role: review — Check another thread's work/);
	assert.match(task, /Cite the evidence./);
	assert.match(
		task,
		/Skills to load first \(JSON array of exact names\): \["requesting-code-review","systematic-debugging","code review","a {2}b, c"\]/,
	);
	assert.match(
		task,
		/Match each exact name in your available skills and read its SKILL\.md at the listed location before starting./,
	);
	assert.match(task, /tell the orchestrator which skill is missing; do not guess a path or bypass restrictions/);
	assert.match(task, /Tools this role reaches for: read, bash/);

	// Update the thread's role: its next turn carries the new role's skills, not the old ones, without rewriting the task.
	h.respond([
		script('return await tools.pi__subagents__tools__update({ name: "Reviewer", model: "writing" });'),
		fauxAssistantMessage([fauxText("Updated.")]),
	]);
	assert.equal((await h.ask("Switch it to writing.", context)).status, "done");
	// The update does not interrupt it; its next turn (a message sent to it) gets the new role's skills.
	h.respond([
		script('return await tools.pi__subagents__tools__send({ to: "Reviewer", message: "Write the notes." });'),
		fauxAssistantMessage([fauxText("Noted.")]),
		fauxAssistantMessage([fauxText("Sent.")]),
	]);
	assert.equal((await h.ask("Ask it to write the notes.", context)).status, "done");
	const systemOf = (now: { readonly messages: readonly unknown[] }) => {
		const systems = now.messages.filter(
			(message): message is { role: string } => (message as { role?: string }).role === "system",
		);
		const last = systems.at(-1) as
			| { readonly content?: string; readonly sections?: Readonly<Record<string, string>> }
			| undefined;
		if (last === undefined) return "";
		return [last.content ?? "", ...Object.values(last.sections ?? {})].join("\n");
	};
	const updated = await eventually(
		() => thread.context(context),
		(now) =>
			systemOf(now).includes('Required skills for this assignment (JSON array of exact names): ["docs-style"]'),
	);
	const latestSystem = systemOf(updated);
	assert.match(latestSystem, /Your assigned role: writing — Docs and summaries/);
	assert.match(latestSystem, /Required skills for this assignment \(JSON array of exact names\): \["docs-style"\]/);
	assert.match(
		latestSystem,
		/Read any required skills not yet loaded for this assignment, and re-check when your location changes\./,
	);
	assert.match(latestSystem, /tell the orchestrator which skill is missing/);
	assert.doesNotMatch(latestSystem, /requesting-code-review/, "the old role's skills are no longer required");
	// The spawn task in the transcript is untouched by the update.
	assert.match(textOfMessages(updated.messages, "user"), /Review the change\./);

	// Clearing the assignment (an explicit null model) removes the reminder on the next turn.
	h.respond([
		script('return await tools.pi__subagents__tools__update({ name: "Reviewer", model: null });'),
		fauxAssistantMessage([fauxText("Cleared.")]),
	]);
	assert.equal((await h.ask("Let it follow yours.", context)).status, "done");
	h.respond([
		script('return await tools.pi__subagents__tools__send({ to: "Reviewer", message: "Carry on." });'),
		fauxAssistantMessage([fauxText("Carrying on.")]),
		fauxAssistantMessage([fauxText("Sent again.")]),
	]);
	assert.equal((await h.ask("Send it on.", context)).status, "done");
	const cleared = await eventually(
		() => thread.context(context),
		(now) => !systemOf(now).includes("Required skills for this assignment"),
	);
	assert.doesNotMatch(systemOf(cleared), /Your assigned role:/);
	assert.deepEqual(h.errors, []);
});

it("uses Pi's default roles live for a project that follows them, and stops once the project saves its own list", async () => {
	const thing = await makeProject();
	const { provider, plain } = faux(await offeredRows());
	const model: ModelChoice = { provider, model: plain.model, thinking: "low" };
	const coding: ModelRole = {
		name: "coding",
		description: "Write, change and fix code",
		model,
		default: true,
		prompt: "Run the tests before you answer.",
		skills: ["requesting-code-review"],
	};
	await setPiRoles(thing, [coding]);
	const open = await h.harness(context);
	// A spawn without a model takes Pi's default role: its playbook and skill instruction follow the task.
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Coder", task: "Fix it." });'),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started.")]),
	]);
	assert.equal((await h.ask("Start a coder.", context)).status, "done");
	const spawned = lastOutput<{ readonly conversation: string }>();
	const thread = await open.durable.conversation(conversationId(spawned.conversation as ConversationKey), context);
	const transcript = await eventually(
		() => thread!.context(context),
		(now) => JSON.stringify(now.messages).includes("Your role: coding"),
	);
	const task = textOfMessages(transcript.messages, "user");
	assert.match(task, /Run the tests before you answer\./);
	assert.match(task, /Skills to load first \(JSON array of exact names\): \["requesting-code-review"\]/);
	// A raw model object is refused while the project inherits nonempty roles.
	h.respond([
		script(
			`try { await tools.pi__subagents__tools__spawn({ name: "Raw", task: "Go.", model: ${JSON.stringify(model)} }); return "ran"; } catch (error) { return String(error); }`,
		),
		fauxAssistantMessage([fauxText("Blocked.")]),
	]);
	assert.equal((await h.ask("Raw model?", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /gives threads their models by role/);

	// Editing Pi's defaults shows live: the project's effective roles follow, and the default role changes.
	const writing: ModelRole = {
		name: "writing",
		description: "Docs and summaries",
		model,
		default: true,
		prompt: "Write clearly.",
		skills: ["docs-style"],
	};
	await setPiRoles(thing, [writing]);
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Writer", task: "Document it." });'),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started.")]),
	]);
	assert.equal((await h.ask("Start a writer.", context)).status, "done");
	const writerSpawn = lastOutput<{ readonly conversation: string }>();
	const writer = await open.durable.conversation(conversationId(writerSpawn.conversation as ConversationKey), context);
	const writerTranscript = await eventually(
		() => writer!.context(context),
		(now) => JSON.stringify(now.messages).includes("Your role: writing"),
	);
	const writerTask = textOfMessages(writerTranscript.messages, "user");
	assert.match(writerTask, /Write clearly\./);
	assert.match(writerTask, /Skills to load first \(JSON array of exact names\): \["docs-style"\]/);
	assert.doesNotMatch(writerTask, /requesting-code-review/, "the replaced default role's skills are gone");

	// Saving the project's own empty list stops following Pi: the effective roles are empty.
	await setRoles(thing, []);
	await h.held(
		thing as never,
		({ ref }) =>
			(ref as { rolesSource?: { value: string } }).rolesSource?.value === "project" &&
			((ref as { effectiveRoles?: { value: readonly ModelRole[] } }).effectiveRoles?.value?.length ?? -1) === 0,
		context,
	);
	assert.deepEqual(h.errors, []);
});

it("bounds the project prompt over many records, recalls a seeded hit with provenance, and keeps recall inside its project", async () => {
	const thing = await makeProject();
	const targetText = `Deploy uses the release channel zebramarker ${"q".repeat(520)}`.slice(0, 600);
	let target = "";
	await editProject(thing, async (edit, ctx) => {
		// The target is a preference, the lowest-weighted kind for both roles: with no lexical match the orchestrator's
		// prompt (a goal-less query) and an unrelated thread task rank the 24 requirement entries above it and leave it
		// out, deterministically whatever the clock or the ids say.
		target = (await edit.addKnowledge!({ kind: "preference", text: targetText, evidence: "runbook section 4" }, ctx))
			.id;
		for (let at = 0; at < 24; at++) {
			const prefix = `Entry ${at} statement `;
			const text = `${prefix}${"x".repeat(600 - prefix.length)}`.slice(0, 600);
			await edit.addKnowledge!({ kind: "requirement", text, evidence: "e".repeat(299) }, ctx);
		}
		const old = await edit.addKnowledge!({ kind: "preference", text: "Deploy used to use zebramarker" }, ctx);
		await edit.archiveKnowledge!({ id: old.id, revision: old.revision }, ctx);
		const memory = [
			"- legacy memorymarker note about deploys",
			...Array.from({ length: 120 }, (_, at) => `- old note ${at} with plenty of words to exceed the preview limit`),
		].join("\n");
		await edit.setMemory!({ memory: memory.slice(0, 12_000), was: "" }, ctx);
	});
	await workerKnowledge(
		thing,
		(all) => all.length === 26 && all.filter((one) => one.archivedAt === undefined).length === 25,
	);
	await h.held(
		thing as never,
		({ ref }) => ((ref as { memory?: { value: string } }).memory?.value ?? "").includes("legacy memorymarker note"),
		context,
	);
	const open = await h.harness(context);
	let other: TestHarness | undefined;

	// The orchestrator's prompt stays bounded, states what did not fit, and previews the legacy memory with recall named.
	h.respond([fauxAssistantMessage([fauxText("Ready.")])]);
	assert.equal((await h.ask("Hello.", context)).status, "done");
	const section = h.sections().get("project") ?? "";
	assert.ok(section.length < 14_500, `25 max-width entries and the memory stay bounded (${section.length})`);
	assert.doesNotMatch(section, /zebramarker/, "the oldest entry did not fit the orchestrator's prompt");
	assert.match(section, /more active entries did not fit this context budget/);
	assert.match(section, /call apo__project_orchestrator__project__recall_knowledge with a query to recall them/);
	assert.match(section, /legacy memorymarker note about deploys/, "the memory preview shows its start");
	assert.doesNotMatch(section, /old note 110/, "the memory preview is bounded");
	assert.match(section, /characters shown: this is a bounded preview/);
	assert.match(section, /kind: "memory"/);

	// Recall finds the entry the prompt left out, with its provenance, and counts every omission by reason.
	h.respond([
		script(
			'return await tools.apo__project_orchestrator__project__recall_knowledge({ query: "zebramarker release channel" });',
		),
		fauxAssistantMessage([fauxText("Recalled.")]),
	]);
	assert.equal((await h.ask("Recall it.", context)).status, "done");
	type Recalled = {
		readonly query: string;
		readonly kind: string;
		readonly limit: number;
		readonly considered: number;
		readonly matched: number;
		readonly returned: number;
		readonly hits: readonly {
			readonly id: string;
			readonly kind: string;
			readonly text: string;
			readonly evidence?: string;
			readonly by: string;
			readonly authorKind: string;
			readonly revision?: number;
			readonly updatedAt?: number;
			readonly score: number;
		}[];
		readonly omitted: {
			readonly total: number;
			readonly reasons: Record<string, number>;
			readonly entries: readonly { readonly id: string; readonly reason: string }[];
		};
	};
	const recalled = lastOutput<Recalled>();
	assert.equal(recalled.returned, 1);
	assert.equal(recalled.hits[0]?.id, target);
	assert.equal(recalled.hits[0]?.text, targetText);
	assert.equal(recalled.hits[0]?.evidence, "runbook section 4");
	assert.equal(recalled.hits[0]?.kind, "preference");
	assert.equal(recalled.hits[0]?.authorKind, "person");
	assert.equal(recalled.hits[0]?.revision, 1);
	assert.equal(typeof recalled.hits[0]?.updatedAt, "number");
	assert.ok((recalled.hits[0]?.score ?? 0) > 0);
	assert.equal(recalled.considered, 26);
	assert.equal(recalled.omitted.total, 25);
	assert.deepEqual(recalled.omitted.reasons, { kind: 0, archived: 1, superseded: 0, noMatch: 24, limit: 0 });
	assert.equal(
		Object.values(recalled.omitted.reasons).reduce((total, count) => total + count, 0),
		recalled.omitted.total,
		"every omitted entry is counted by exactly one reason",
	);
	assert.equal(
		recalled.omitted.entries.length,
		20,
		"the per-id omitted list is bounded; the counts cover every omitted entry",
	);
	assert.ok(recalled.omitted.entries.every((one) => one.reason === "no-match" || one.reason === "archived"));

	// A bounded limit and a kind filter each explain what they left out.
	h.respond([
		script(
			"const recall = tools.apo__project_orchestrator__project__recall_knowledge;\n" +
				'const kinds = await recall({ query: "zebramarker", kind: "preference", limit: 1 });\n' +
				'const none = await recall({ query: "nothing matches this phrase" });\n' +
				"return JSON.stringify({ kinds, none });",
		),
		fauxAssistantMessage([fauxText("Filtered.")]),
	]);
	assert.equal((await h.ask("Filter it.", context)).status, "done");
	const filtered = lastOutput<{ readonly kinds: Recalled; readonly none: Recalled }>();
	assert.equal(filtered.kinds.returned, 1);
	assert.equal(filtered.kinds.hits[0]?.id, target);
	assert.equal(filtered.kinds.limit, 1);
	assert.deepEqual(filtered.kinds.omitted.reasons, { kind: 24, archived: 1, superseded: 0, noMatch: 0, limit: 0 });
	assert.equal(filtered.none.returned, 0);
	assert.equal(
		filtered.none.omitted.reasons.noMatch,
		25,
		"every active entry matched nothing; the archived one stays archived",
	);

	// The legacy memory is searched only with kind memory, and its lines are named apart from knowledge.
	h.respond([
		script(
			'return await tools.apo__project_orchestrator__project__recall_knowledge({ query: "legacy memorymarker", kind: "memory" });',
		),
		fauxAssistantMessage([fauxText("Memory recalled.")]),
	]);
	assert.equal((await h.ask("Recall memory.", context)).status, "done");
	const memoryRecall = lastOutput<Recalled>();
	assert.equal(memoryRecall.returned, 1);
	assert.equal(memoryRecall.hits[0]?.id, "memory:1");
	assert.equal(memoryRecall.hits[0]?.kind, "memory");
	assert.equal(memoryRecall.hits[0]?.authorKind, "legacy");
	assert.equal(memoryRecall.hits[0]?.text, "- legacy memorymarker note about deploys");
	assert.equal(memoryRecall.omitted.reasons.kind, 26, "every knowledge entry is out of scope for a memory recall");
	assert.ok(memoryRecall.omitted.reasons.noMatch >= 100, "the other memory lines did not match");

	// Recall has no project argument: an attempt to point it at another project is refused, never followed.
	h.respond([
		script(
			'let out; try { await tools.apo__project_orchestrator__project__recall_knowledge({ query: "zebramarker", project: "ffffffff" }); out = { accepted: true }; } catch (error) { out = { accepted: false, error: String(error) }; } return JSON.stringify(out);',
		),
		fauxAssistantMessage([fauxText("Refused.")]),
	]);
	assert.equal((await h.ask("Try another project.", context)).status, "done");
	const scoped = lastOutput<{ readonly accepted: boolean; readonly error?: string }>();
	assert.equal(scoped.accepted, false, "a project argument is refused, never followed");
	assert.match(scoped.error ?? "", /invalid|unknown|unexpected|argument/i);

	// A thread's own prompt scores the knowledge for its task: the entry the orchestrator did not see is listed in the
	// thread told to work on it.
	h.respond([
		script(
			'return await tools.pi__subagents__tools__spawn({ name: "Deployer", task: "Deploy uses the release channel zebramarker", model: null });',
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started.")]),
	]);
	assert.equal((await h.ask("Start a deployer.", context)).status, "done");
	const spawned = lastOutput<{ readonly conversation: string }>();
	const thread = await open.durable.conversation(conversationId(spawned.conversation as ConversationKey), context);
	const transcript = await eventually(
		() => thread!.context(context),
		(now) => JSON.stringify(now.messages).includes("[preference] Deploy uses"),
	);
	assert.match(JSON.stringify(transcript.messages), /zebramarker/);
	assert.doesNotMatch(
		textOfMessages(transcript.messages, "user"),
		/project's knowledge/,
		"the knowledge is in the prompt, not the task",
	);

	// A follow-up message sent with the native `send` (its target is `to`, not `name`) re-scores the thread's next
	// prompt: a thread started on unrelated work did not list the zebramarker entry until the message named it.
	h.respond([
		script(
			'return await tools.pi__subagents__tools__spawn({ name: "Painter", task: "Paint the fence", model: null });',
		),
		fauxAssistantMessage([fauxText("Painting.")]),
		fauxAssistantMessage([fauxText("Started painting.")]),
	]);
	assert.equal((await h.ask("Start a painter.", context)).status, "done");
	const painterSpawn = lastOutput<{ readonly conversation: string }>();
	const painter = await open.durable.conversation(
		conversationId(painterSpawn.conversation as ConversationKey),
		context,
	);
	const painted = await eventually(
		() => painter!.context(context),
		(now) => JSON.stringify(now.messages).includes("Paint the fence"),
	);
	assert.doesNotMatch(
		JSON.stringify(painted.messages),
		/\[preference\] Deploy uses/,
		"the painter's prompt scores for its own task, so the zebramarker entry is not listed yet",
	);
	h.respond([
		script(
			'return await tools.pi__subagents__tools__send({ to: "Painter", message: "Deploy uses the release channel zebramarker" });',
		),
		fauxAssistantMessage([fauxText("Noted.")]),
		fauxAssistantMessage([fauxText("Sent.")]),
	]);
	assert.equal((await h.ask("Tell the painter.", context)).status, "done");
	const resent = await eventually(
		() => painter!.context(context),
		(now) => JSON.stringify(now.messages).includes("[preference] Deploy uses"),
	);
	assert.match(JSON.stringify(resent.messages), /zebramarker/);

	// A second project in another session's own workspace: its knowledge is real for its own worker and can never be
	// returned by this project's recall, and this session's worker has no read tick on it.
	other = await testHarness(t, { plugins: [copy.dir, SUBAGENTS], settings: "agent thing" }, context);
	const otherOwner = await owner(t, context);
	const otherProject = await t.host.root(
		async (ctx) => {
			const here = await ctx.get(Workspace, { workspace: other!.workspace });
			return (await here.makeThing!({ kind: ProjectKind.name, name: "Other films", input: {} }, ctx)).thing;
		},
		context,
		{ principal: otherOwner },
	);
	const secretText = `Other project secret leak-token-zz ${"y".repeat(560)}`.slice(0, 600);
	const secretId = await t.host.root(
		async (ctx) => {
			const contract = await ctx.get(ProjectKind.contract, {
				workspace: other!.workspace,
				thing: otherProject as never,
			});
			try {
				return (
					await withTicks(contract, "edit")!.addKnowledge!(
						{ kind: "fact", text: secretText, evidence: "secret runbook" },
						ctx,
					)
				).id;
			} finally {
				contract.release();
			}
		},
		context,
		{ principal: otherOwner },
	);
	// The other project's own worker recalls its entry: the second project is real, not empty.
	other.respond([
		script('return await tools.apo__project_orchestrator__project__recall_knowledge({ query: "leak-token-zz" });'),
		fauxAssistantMessage([fauxText("Found.")]),
	]);
	assert.equal((await other.ask("Recall it.", context)).status, "done");
	const otherResult = other.results().at(-1);
	assert.equal(otherResult?.isError, false, otherResult?.text);
	const otherRecall = JSON.parse(otherResult!.text.split("Output:\n").at(-1)!) as Recalled;
	assert.equal(otherRecall.returned, 1);
	assert.equal(otherRecall.hits[0]?.id, secretId);
	assert.equal(otherRecall.hits[0]?.text, secretText);
	// This session's worker has no read tick on the other project: a read through the server is refused or absent.
	const denied = await t.host.root(
		async (ctx) => {
			try {
				const contract = await ctx.get(ProjectKind.contract, {
					workspace: other!.workspace,
					thing: otherProject as never,
				});
				try {
					const read = withTicks(contract, "read");
					return {
						refused: false as const,
						read: read !== undefined,
						entries: read?.knowledge.value.length ?? -1,
					};
				} finally {
					contract.release();
				}
			} catch (error) {
				return { refused: true as const, message: String(error) };
			}
		},
		context,
		{ principal: { kind: "worker", session: h.session } },
	);
	assert.ok(
		denied.refused || (!denied.read && denied.entries === -1),
		`this worker's read tick is denied on the other project: ${JSON.stringify(denied)}`,
	);
	// And this project's recall cannot return the other project's entry, however it is queried.
	h.respond([
		script(
			'return await tools.apo__project_orchestrator__project__recall_knowledge({ query: "leak-token-zz secret" });',
		),
		fauxAssistantMessage([fauxText("Nothing.")]),
	]);
	assert.equal((await h.ask("Search for the other project's secret.", context)).status, "done");
	const cross = lastOutput<Recalled>();
	assert.equal(cross.returned, 0, "no entry of the other project is returned");
	assert.equal(cross.hits.length, 0);
	assert.equal(cross.query, "leak-token-zz secret");
	assert.doesNotMatch(
		JSON.stringify(cross.hits) + JSON.stringify(cross.omitted),
		/leak-token-zz|secret runbook/,
		"not even the other project's text leaks into the answer",
	);
	assert.deepEqual(cross.omitted.reasons, { kind: 0, archived: 1, superseded: 0, noMatch: 25, limit: 0 });
	await other.close(context);
	assert.deepEqual(h.errors, []);
});

it("resolves role families by complexity level, falls back within the family and records it in receipts, traces and resolve_role", async () => {
	const thing = await makeProject();
	const { provider, strong, plain } = faux(await offeredRows());
	const highModel: ModelChoice = { provider, model: strong.model, thinking: "high" };
	const standardModel: ModelChoice = { provider, model: plain.model, thinking: "low" };
	const expectedHigh: ModelChoice = {
		...highModel,
		thinking: nearestThinking(strong.thinkingLevels, "high"),
	};
	const expectedStandard: ModelChoice = {
		...standardModel,
		thinking: nearestThinking(plain.thinkingLevels, "low"),
	};
	const codingHigh: ModelRole = {
		name: "coding",
		description: "Deep code",
		model: highModel,
		level: "high",
		default: true,
		prompt: "High code playbook.",
	};
	const codingStandard: ModelRole = {
		name: "coding",
		description: "Usual code",
		model: standardModel,
		level: "standard",
		prompt: "Standard code playbook.",
	};
	await setRoles(thing, [codingHigh, codingStandard]);
	// Exact level: coding/high runs the high model; the bare family name picks standard.
	h.respond([
		script(
			'return await tools.pi__subagents__tools__spawn({ name: "High", task: "Deep fix.", model: "coding/high" });',
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started.")]),
	]);
	assert.equal((await h.ask("Start high.", context)).status, "done");
	const highSpawn = lastOutput<{ readonly conversation: string }>();
	const highReceipts = await projectValue(
		thing,
		"receipts",
		(all) => all[highSpawn.conversation]?.route?.role === "coding",
	);
	const highRoute = highReceipts[highSpawn.conversation]?.route;
	assert.equal(highRoute?.level, "high");
	assert.equal(highRoute?.requestedLevel, "high");
	assert.equal(highRoute?.levelFallback, undefined, "an exact level match is not a fallback");
	assert.deepEqual(highRoute?.chosen, expectedHigh);

	h.respond([
		script(
			'return await tools.pi__subagents__tools__spawn({ name: "Standard", task: "Normal fix.", model: "coding" });',
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started.")]),
	]);
	assert.equal((await h.ask("Start standard.", context)).status, "done");
	const standardSpawn = lastOutput<{ readonly conversation: string }>();
	const standardReceipts = await projectValue(
		thing,
		"receipts",
		(all) => all[standardSpawn.conversation]?.route?.role === "coding",
	);
	const standardRoute = standardReceipts[standardSpawn.conversation]?.route;
	assert.equal(standardRoute?.level, "standard");
	assert.equal(standardRoute?.requestedLevel, "standard");
	assert.equal(standardRoute?.levelFallback, undefined);
	assert.deepEqual(standardRoute?.chosen, expectedStandard);

	// The same family with only high configured: a standard request falls back to high, recorded as a level fallback.
	await setRoles(thing, [codingHigh]);
	h.respond([
		script(
			'return await tools.pi__subagents__tools__spawn({ name: "Fallback", task: "Deep fix.", model: "coding/standard" });',
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started.")]),
	]);
	assert.equal((await h.ask("Start the fallback one.", context)).status, "done");
	const fallbackSpawn = lastOutput<{ readonly conversation: string }>();
	const fallbackReceipts = await projectValue(
		thing,
		"receipts",
		(all) => all[fallbackSpawn.conversation]?.route?.levelFallback === true,
	);
	const fallbackRoute = fallbackReceipts[fallbackSpawn.conversation]?.route;
	assert.equal(fallbackRoute?.role, "coding");
	assert.equal(fallbackRoute?.level, "high");
	assert.equal(fallbackRoute?.requestedLevel, "standard");
	assert.equal(fallbackRoute?.levelFallback, true);
	assert.deepEqual(fallbackRoute?.chosen, expectedHigh);
	const trace = await projectValue(thing, "trace", (now) =>
		now.events.some((event) => event.kind === "spawn_routed" && event.levelFallback === true),
	);
	const routed = trace.events.find((event) => event.kind === "spawn_routed" && event.levelFallback === true);
	assert.equal(routed?.requestedLevel, "standard");
	assert.equal(routed?.resolvedLevel, "high");
	assert.equal(routed?.levelFallback, true);
	// resolve_role reads the level (explicitly or in the name) and falls back within the family when it is missing.
	h.respond([
		script(
			'const resolve = tools.apo__project_orchestrator__project__resolve_role; const high = await resolve({ name: "coding/high" }); const fallback = await resolve({ name: "coding", level: "minimal" }); return { high, fallback };',
		),
		fauxAssistantMessage([fauxText("Read.")]),
	]);
	assert.equal((await h.ask("What does coding run on?", context)).status, "done");
	const resolved = lastOutput<{
		readonly high: { readonly role: string; readonly level: string; readonly model: unknown };
		readonly fallback: { readonly role: string; readonly level: string; readonly model: unknown };
	}>();
	assert.equal(resolved.high.role, "coding");
	assert.equal(resolved.high.level, "high");
	assert.deepEqual(resolved.high.model, expectedHigh);
	assert.equal(resolved.fallback.role, "coding");
	assert.equal(resolved.fallback.level, "high", "minimal falls back to the configured high level");
	assert.deepEqual(resolved.fallback.model, resolved.high.model);
	// An unknown family with a level is refused with the role identifier named.
	h.respond([
		script(
			'const spawn = tools.pi__subagents__tools__spawn; try { await spawn({ name: "Ghost", task: "X.", model: "ghost/high" }); return { started: true }; } catch (error) { return { error: String(error) }; }',
		),
		fauxAssistantMessage([fauxText("Refused.")]),
	]);
	assert.equal((await h.ask("Try a ghost.", context)).status, "done");
	assert.match(lastOutput<{ readonly error?: string }>().error ?? "", /no model role "ghost\/high"/);
	assert.deepEqual(h.errors, []);
});

it("remembers a non-standard role level on later turns and in the intercom roster", async () => {
	const thing = await makeProject();
	const { provider, plain } = faux(await offeredRows());
	const model: ModelChoice = { provider, model: plain.model, thinking: "low" };
	const writingStandard: ModelRole = {
		name: "writing",
		description: "Docs",
		model,
		level: "standard",
		prompt: "Write clearly.",
		skills: ["standard-style"],
	};
	const writingMinimal: ModelRole = {
		name: "writing",
		description: "Small docs",
		model,
		level: "minimal",
		prompt: "Keep it short.",
		skills: ["docs-style"],
	};
	await setRoles(thing, [writingStandard, writingMinimal]);
	const open = await h.harness(context);
	h.respond([
		script(
			'return await tools.pi__subagents__tools__spawn({ name: "Minimal writer", task: "Write a note.", model: "writing/minimal" });',
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started.")]),
	]);
	assert.equal((await h.ask("Start a minimal writer.", context)).status, "done");
	const spawned = lastOutput<{ readonly conversation: string }>();
	const thread = await open.durable.conversation(conversationId(spawned.conversation as ConversationKey), context);
	assert.ok(thread !== undefined, "the thread's conversation exists");
	const transcript = await eventually(
		() => thread.context(context),
		(now) => JSON.stringify(now.messages).includes("Your role: writing/minimal"),
	);
	const task = textOfMessages(transcript.messages, "user");
	assert.match(task, /Your role: writing\/minimal — Small docs/);
	assert.match(task, /Skills to load first \(JSON array of exact names\): \["docs-style"\]/);
	assert.doesNotMatch(task, /standard-style/);
	// A later turn keeps the stored minimal level (not the standard writing entry).
	h.respond([
		script('return await tools.pi__subagents__tools__send({ to: "Minimal writer", message: "Shorten it." });'),
		fauxAssistantMessage([fauxText("Sent.")]),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask("Ask it to shorten.", context)).status, "done");
	const systemOf = (now: { readonly messages: readonly unknown[] }) => {
		const systems = now.messages.filter(
			(message): message is { role: string } => (message as { role?: string }).role === "system",
		);
		const last = systems.at(-1) as
			| { readonly content?: string; readonly sections?: Readonly<Record<string, string>> }
			| undefined;
		if (last === undefined) return "";
		return [last.content ?? "", ...Object.values(last.sections ?? {})].join("\n");
	};
	const updated = await eventually(
		() => thread.context(context),
		(now) =>
			systemOf(now).includes('Required skills for this assignment (JSON array of exact names): ["docs-style"]'),
	);
	const latestSystem = systemOf(updated);
	assert.match(latestSystem, /Your assigned role: writing\/minimal — Small docs/);
	assert.match(latestSystem, /Required skills for this assignment \(JSON array of exact names\): \["docs-style"\]/);
	assert.doesNotMatch(latestSystem, /standard-style/);
	// The intercom roster label keeps the level too.
	h.respond([
		script("return await tools.apo__project_orchestrator__project__intercom_list({});"),
		fauxAssistantMessage([fauxText("Roster.")]),
	]);
	assert.equal((await h.ask("Who is open?", context)).status, "done");
	const roster = lastOutput<{
		readonly threads: readonly { readonly name?: string | null; readonly role?: string | null }[];
	}>();
	const listed = roster.threads.find((one) => one.name === "Minimal writer");
	assert.equal(listed?.role, "writing/minimal");
	assert.deepEqual(h.errors, []);
});

it("resolve_role accepts a long role family name with a level in the name or as a parameter", async () => {
	const thing = await makeProject();
	const { provider, plain } = faux(await offeredRows());
	const longName = "a".repeat(30);
	await setRoles(thing, [
		{
			name: longName,
			description: "A long family name",
			model: { provider, model: plain.model, thinking: "low" },
			level: "standard",
		},
	]);
	h.respond([
		script(
			`const resolve = tools.apo__project_orchestrator__project__resolve_role; const byName = await resolve({ name: "${longName}/standard" }); const byLevel = await resolve({ name: "${longName}", level: "standard" }); return { byName, byLevel };`,
		),
		fauxAssistantMessage([fauxText("Read.")]),
	]);
	assert.equal((await h.ask("What does the long family run on?", context)).status, "done");
	const answer = lastOutput<{
		readonly byName: { readonly role: string; readonly level: string };
		readonly byLevel: { readonly role: string; readonly level: string };
	}>();
	assert.equal(answer.byName.role, longName);
	assert.equal(answer.byName.level, "standard");
	assert.equal(answer.byLevel.role, longName);
	assert.equal(answer.byLevel.level, "standard");
	assert.deepEqual(h.errors, []);
});
