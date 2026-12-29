// Durable admission on a real worker with the real subagents plugin and the server sweep: concurrent spawns for one
// executing slot, the server's live inventory beating a stale worker snapshot, queued work promoted and started with
// start_intent, restart recovery between spawn and attach, failed prerequisites, a failed start releasing its slot,
// and an archived/reopened thread releasing and re-entering the inventory.
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	idOf,
	ThingsList,
	until,
	type WithTicks,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId } from "@earendil-works/pi-roam/v1/harness";
import { AgentKind, type SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { ProjectKind } from "../contract.ts";
import { pass as sweepPass } from "../src/sweep.ts";
import { installed, pluginCopy } from "./plugin-copy.ts";

let t: TestServer;
let h: TestHarness;
let copy: Awaited<ReturnType<typeof pluginCopy>>;
const SUBAGENTS = join(installed("@earendil-works/pi-roam"), "plugins", "subagents");

let previousRest: string | undefined;

beforeEach(async () => {
	// The test fixture reports zero activity on its subagent rows, so a short rest grace would release every attached
	// slot on the next sweep: keep resting threads attached unless a test asks otherwise.
	previousRest = process.env.PROJECT_ORCHESTRATOR_ADMISSION_REST_MS;
	process.env.PROJECT_ORCHESTRATOR_ADMISSION_REST_MS = "9999999999999";
	copy = await pluginCopy();
	t = await testServer({ plugins: [copy.dir, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [copy.dir, SUBAGENTS], settings: "agent thing" }, context);
});
afterEach(async () => {
	if (previousRest === undefined) delete process.env.PROJECT_ORCHESTRATOR_ADMISSION_REST_MS;
	else process.env.PROJECT_ORCHESTRATOR_ADMISSION_REST_MS = previousRest;
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		await copy?.remove();
	}
});

const script = (code: string) => fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function asOwner<V>(work: (ctx: Parameters<Parameters<typeof t.host.root<V>>[0]>[0]) => Promise<V>): Promise<V> {
	const principal = await owner(t, context);
	return t.host.root(work, context, { principal });
}

async function makeProject(): Promise<string> {
	return asOwner(async (ctx) => {
		const here = await ctx.get(Workspace, { workspace: h.workspace });
		return (await here.makeThing!({ kind: ProjectKind.name, name: "Films", input: {} }, ctx)).thing;
	});
}

async function asWorker<V>(work: Parameters<typeof t.host.root<V>>[0]): Promise<V> {
	return t.host.root(work, context, { principal: { kind: "worker", session: h.session } });
}

async function writeProject<V>(
	thing: string,
	work: (ref: WithTicks<(typeof ProjectKind)["contract"], ["write"]>, ctx: Context) => Promise<V>,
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

type AdmissionsValue = WithTicks<(typeof ProjectKind)["contract"], ["read"]>["admissions"] extends {
	readonly value: infer T;
}
	? T
	: never;
type NoticesValue = WithTicks<(typeof ProjectKind)["contract"], ["read"]>["notices"] extends {
	readonly value: infer T;
}
	? T
	: never;

async function admissionsOf(
	thing: string,
	done: (value: AdmissionsValue) => boolean = () => true,
): Promise<AdmissionsValue> {
	return asOwner(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			const read = withTicks(project, "read");
			if (read === undefined) throw new Error("projects: no read tick");
			return (await until(
				read.admissions as never,
				(now: unknown) => now !== undefined && done(now as AdmissionsValue),
				within("the admissions", ctx),
			)) as AdmissionsValue;
		} finally {
			project.release();
		}
	});
}

async function noticesOf(thing: string, done: (value: NoticesValue) => boolean): Promise<NoticesValue> {
	return asOwner(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			const read = withTicks(project, "read");
			if (read === undefined) throw new Error("projects: no read tick");
			return (await until(
				read.notices as never,
				(now: unknown) => now !== undefined && done(now as NoticesValue),
				within("the notices", ctx),
			)) as NoticesValue;
		} finally {
			project.release();
		}
	});
}

async function agentRows(): Promise<{
	readonly open: readonly SubagentRow[];
	readonly archived: readonly SubagentRow[];
}> {
	return asOwner(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: AgentKind.name, from: "" });
		const rows = (await until(list.list, (now) => now.rows.length > 0, within("the agent thing", ctx))).rows;
		const thing = idOf(AgentKind, rows.at(-1)!);
		if (thing === undefined) throw new Error("projects: no agent thing");
		const agent = await ctx.get(AgentKind.contract, { workspace: h.workspace, thing });
		try {
			const [open, archived] = await Promise.all([
				until(agent.subagents, (value) => value !== undefined, within("the subagents", ctx)),
				until(agent.archivedSubagents, (value) => value !== undefined, within("the archived subagents", ctx)),
			]);
			return { open: open.rows, archived: archived.rows };
		} finally {
			agent.release();
		}
	});
}

function lastOutput<T>(): T {
	const result = h.results().at(-1);
	assert.equal(result?.tool, "codemode");
	assert.equal(result?.isError, false, result?.text);
	return JSON.parse(result!.text.split("Output:\n").at(-1)!) as T;
}

async function eventually<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
	const deadline = Date.now() + 5_000;
	for (;;) {
		const value = await read();
		if (done(value)) return value;
		if (Date.now() > deadline) throw new Error("timed out waiting for what was expected");
		await sleep(25);
	}
}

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

async function setExecutingLimit(thing: string, limit: number): Promise<void> {
	await asOwner(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			await project.setExecutingLimit!({ limit }, ctx);
		} finally {
			project.release();
		}
	});
}

async function waitLimits(thing: string, maxThreads: number, maxExecuting: number): Promise<void> {
	await h.held(
		thing as never,
		({ ref }) => {
			const held = ref as { maxThreads?: { value: number }; maxExecuting?: { value: number } };
			return held.maxThreads?.value === maxThreads && held.maxExecuting?.value === maxExecuting;
		},
		context,
	);
}

async function sweepAsServer(): Promise<void> {
	await t.host.root(async (ctx) => await sweepPass(ctx), context, { principal: { kind: "server" } });
}

it("two concurrent spawns for one executing slot admit one and queue the other, never over-admitting", async () => {
	const thing = await makeProject();
	await setExecutingLimit(thing, 1);
	await waitLimits(thing, 0, 1);
	h.respond([
		script(
			'const spawn = tools.pi__subagents__tools__spawn; const out = {}; const one = async (name) => { try { await spawn({ name, task: "Start " + name + "." }); out[name] = "started"; } catch (error) { out[name] = String(error); } }; await Promise.all([one("Alpha"), one("Beta")]); return out;',
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("One started, one queued.")]),
		fauxAssistantMessage([fauxText("More.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const out = lastOutput<Record<string, string>>();
	const values = Object.values(out);
	assert.equal(values.filter((value) => value === "started").length, 1, "exactly one spawn ran");
	const queued = values.find((value) => value !== "started")!;
	assert.match(queued, /was not started yet: all 1 executing slot is in use \(1 executing\)/);
	const state = await admissionsOf(
		thing,
		(all) => all.queue.some((one) => one.state === "attached") && all.queue.some((one) => one.state === "waiting"),
	);
	const active = state.reservations.filter((one) => one.state === "reserved" || one.state === "attached");
	assert.equal(active.length, 1, "one active reservation");
	assert.equal(active[0]!.state, "attached");
	assert.equal(state.queue.filter((one) => one.state === "waiting").length, 1);
	const waiting = state.queue.find((one) => one.state === "waiting")!;
	assert.match(waiting.reason ?? "", /all 1 executing slot is in use \(1 executing\)/);
	assert.ok(waiting.task.startsWith("Start "), "the queued intent kept its task");
	const open = await eventually(
		() => agentRows(),
		(rows) => rows.open.length === 1,
	);
	assert.equal(open.open.length, 1, "one thread was created");
	assert.deepEqual(h.errors, []);
});

it("the server's live session inventory and reservations decide admission, not a stale worker snapshot", async () => {
	const thing = await makeProject();
	await setLimit(thing, 1);
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "First", task: "Start." });'),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	await eventually(
		() => agentRows(),
		(rows) => rows.open.some((row) => row.name === "First"),
	);
	// A stale worker observation claiming nothing is open: the server reads the session's agent thing instead and queues.
	const decision = await writeProject(thing, (write, ctx) =>
		write.admitSpawn(
			{
				id: "stale-op",
				name: "Second",
				caller: "1" as ConversationKey,
				task: "Second.",
				context: "fresh",
				dependsOn: [],
				priority: 0,
				observedOpen: 0,
				observedNames: [],
				observedBusy: [],
			},
			ctx,
		),
	);
	assert.equal(decision.admitted, false);
	assert.equal(decision.queued, true);
	assert.equal(decision.id, "stale-op");
	assert.match(decision.reason, /all 1 open thread slot is in use \(1 open\)/);
	const state = await admissionsOf(thing, (all) => all.queue.some((one) => one.id === "stale-op"));
	assert.equal(state.queue.find((one) => one.id === "stale-op")?.name, "Second");
	assert.equal(
		state.reservations.some((one) => one.id === "stale-op"),
		false,
	);
});

it("the sweep promotes queued work when a slot frees, tells the orchestrator, and start_intent starts it with its saved task", async () => {
	const thing = await makeProject();
	await setLimit(thing, 1);
	h.respond([
		script(
			'const spawn = tools.pi__subagents__tools__spawn; const out = {}; await spawn({ name: "First", task: "Start." }); try { await spawn({ name: "Second", task: "Trim it." }); out.second = "started"; } catch (error) { out.second = String(error); } return out;',
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("First started.")]),
		fauxAssistantMessage([fauxText("More.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const before = await admissionsOf(thing, (all) =>
		all.queue.some((one) => one.name === "Second" && one.state === "waiting"),
	);
	const secondId = before.queue.find((one) => one.name === "Second")!.id;
	// A person raises the open limit: the sweep promotes the waiting intent into a reserved slot and tells the orchestrator.
	await setLimit(thing, 2);
	h.respond([fauxAssistantMessage([fauxText("Noted.")])]);
	await sweepAsServer();
	const promoted = await admissionsOf(
		thing,
		(all) =>
			all.queue.find((one) => one.id === secondId)?.state === "reserved" &&
			all.reservations.some((one) => one.id === secondId && one.state === "reserved"),
	);
	const reservation = promoted.reservations.find((one) => one.id === secondId)!;
	assert.ok(reservation.leaseUntil > Date.now(), "the promoted slot has a fresh lease");
	const notices = await noticesOf(thing, (all) => all.some((notice) => notice.text.includes("start_intent")));
	const admissionNote = notices.find((notice) => notice.text.includes("start_intent"))!;
	assert.equal(admissionNote.kind, "room");
	assert.ok(admissionNote.text.includes(secondId));
	assert.equal(admissionNote.id, `admit:${secondId}:${reservation.at}`);
	// start_intent spawns the thread with the intent's saved name, task and context; the reservation attaches to it.
	const open = await h.harness(context);
	h.respond([
		script(
			`return await tools.apo__project_orchestrator__project__start_intent({ id: ${JSON.stringify(secondId)} });`,
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started the queued one.")]),
		fauxAssistantMessage([fauxText("More.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Start it.", context)).status, "done");
	const started = lastOutput<{ started: boolean; id: string; name: string; conversation: string }>();
	assert.equal(started.started, true);
	assert.equal(started.id, secondId);
	assert.equal(started.name, "Second");
	const after = await admissionsOf(thing, (all) => all.queue.find((one) => one.id === secondId)?.state === "attached");
	const attached = after.reservations.find((one) => one.id === secondId)!;
	assert.equal(attached.state, "attached");
	assert.equal(attached.conversation, started.conversation);
	const thread = await open.durable.conversation(conversationId(started.conversation as ConversationKey), context);
	assert.ok(thread !== undefined, "the started thread exists");
	const transcript = await eventually(
		() => thread.context(context),
		(now) => JSON.stringify(now.messages).includes("Trim it."),
	);
	assert.match(JSON.stringify(transcript.messages), /Trim it\./);
	assert.deepEqual(h.errors, []);
});

it("recovers a reservation whose attach never happened by matching the started thread by name in the sweep", async () => {
	const thing = await makeProject();
	await setLimit(thing, 5);
	await setExecutingLimit(thing, 1);
	await waitLimits(thing, 5, 1);
	// A reserved admission whose attach never happened (the worker stopped between the spawn and the attach).
	const admitted = await writeProject(thing, (write, ctx) =>
		write.admitSpawn(
			{
				id: "ghost-op",
				name: "Ghost",
				caller: "1" as ConversationKey,
				task: "Start.",
				context: "fresh",
				dependsOn: [],
				priority: 0,
				observedOpen: 0,
				observedNames: [],
				observedBusy: [],
			},
			ctx,
		),
	);
	assert.equal(admitted.admitted, true);
	// Limits off briefly: the thread really starts (as a native spawn that never attached its reservation).
	await setLimit(thing, 0);
	await setExecutingLimit(thing, 0);
	await waitLimits(thing, 0, 0);
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Ghost", task: "Start." });'),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const ghost = lastOutput<{ conversation: string }>();
	await eventually(
		() => agentRows(),
		(rows) => rows.open.some((row) => row.name === "Ghost"),
	);
	await setLimit(thing, 5);
	await setExecutingLimit(thing, 1);
	await waitLimits(thing, 5, 1);
	await sweepAsServer();
	const state = await admissionsOf(
		thing,
		(all) =>
			all.queue.find((one) => one.id === "ghost-op")?.state === "attached" &&
			all.reservations.some((one) => one.id === "ghost-op" && one.state === "attached"),
	);
	const reservation = state.reservations.find((one) => one.id === "ghost-op")!;
	assert.equal(reservation.conversation, ghost.conversation);
	assert.equal(state.queue.find((one) => one.id === "ghost-op")?.state, "attached");
});

it("fails a dependent whose prerequisite failed, tells the orchestrator, and keeps a newer attempt of the same name", async () => {
	const thing = await makeProject();
	await setExecutingLimit(thing, 1);
	await waitLimits(thing, 0, 1);
	h.respond([
		script(
			'const spawn = tools.pi__subagents__tools__spawn; const out = {}; await spawn({ name: "First", task: "Start." }); for (const [name, args] of [["Build", { name: "Build", task: "Build it." }], ["Test", { name: "Test", task: "Test it.", after: ["Build"], priority: 3 }]]) { try { await spawn(args); out[name] = "started"; } catch (error) { out[name] = String(error); } } return out;',
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("First started.")]),
		fauxAssistantMessage([fauxText("More.")]),
		fauxAssistantMessage([fauxText("More.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const out = lastOutput<Record<string, string>>();
	assert.match(out.Build ?? "", /was not started yet: all 1 executing slot is in use \(1 executing\)/);
	assert.match(out.Test ?? "", /was not started yet: waiting for "Build" to start/);
	const queued = await admissionsOf(
		thing,
		(all) =>
			all.queue.some((one) => one.name === "Build" && one.state === "waiting") &&
			all.queue.some((one) => one.name === "Test" && one.state === "waiting"),
	);
	const build = queued.queue.find((one) => one.name === "Build")!;
	const testIntent = queued.queue.find((one) => one.name === "Test")!;
	assert.deepEqual(testIntent.dependsOn, ["Build"]);
	assert.equal(testIntent.priority, 3, "the optional priority argument reached the queued intent");
	// The waiting prerequisite is cancelled: the sweep fails the dependent and tells the orchestrator once.
	await writeProject(thing, (write, ctx) =>
		write.cancelIntent({ id: build.id, dispatchId: build.dispatchId, reason: "not needed" }, ctx),
	);
	h.respond([fauxAssistantMessage([fauxText("Understood.")])]);
	await sweepAsServer();
	const failed = await admissionsOf(
		thing,
		(all) => all.queue.find((one) => one.id === testIntent.id)?.state === "failed",
	);
	assert.match(
		failed.queue.find((one) => one.id === testIntent.id)?.reason ?? "",
		/its prerequisite "Build" cancelled: not needed/,
	);
	const notices = await noticesOf(thing, (all) => all.some((notice) => notice.text.includes("Queued work failed")));
	const notice = notices.find((one) => one.text.includes("Queued work failed"))!;
	assert.equal(notice.kind, "room");
	assert.match(notice.text, /"Test" \(its prerequisite "Build" cancelled: not needed\)/);
	assert.equal(
		notice.id,
		`admitfail:${testIntent.id}:${failed.queue.find((one) => one.id === testIntent.id)?.updatedAt}`,
	);
	// A newer attempt of the same name gets its own waiting intent; the failed one stays history and is never reused.
	const retry = await writeProject(thing, (write, ctx) =>
		write.admitSpawn(
			{
				id: "test-retry",
				name: "Test",
				caller: "1" as ConversationKey,
				task: "Test it again.",
				context: "fresh",
				dependsOn: [],
				priority: 0,
				observedOpen: 1,
				observedNames: ["First"],
				observedBusy: [],
			},
			ctx,
		),
	);
	assert.equal(retry.queued, true);
	assert.equal(retry.id, "test-retry");
	const later = await admissionsOf(thing, (all) => all.queue.some((one) => one.id === "test-retry"));
	assert.equal(
		later.queue.find((one) => one.id === testIntent.id)?.state,
		"failed",
		"the older failed intent stays failed",
	);
	assert.equal(later.queue.find((one) => one.id === "test-retry")?.state, "waiting");
});

it("a failed start_intent spawn releases its reserved slot and fails the intent", async () => {
	const thing = await makeProject();
	await setExecutingLimit(thing, 1);
	await waitLimits(thing, 0, 1);
	h.respond([
		script(
			'const spawn = tools.pi__subagents__tools__spawn; const out = {}; await spawn({ name: "First", task: "Start." }); try { await spawn({ name: "Second", task: "Trim it." }); out.second = "started"; } catch (error) { out.second = String(error); } return out;',
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("First started.")]),
		fauxAssistantMessage([fauxText("More.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const waitingState = await admissionsOf(thing, (all) =>
		all.queue.some((one) => one.name === "Second" && one.state === "waiting"),
	);
	const secondId = waitingState.queue.find((one) => one.name === "Second")!.id;
	// A person raises the executing limit: the sweep promotes the queued intent to a reserved slot.
	await setExecutingLimit(thing, 4);
	await waitLimits(thing, 0, 4);
	await sweepAsServer();
	await admissionsOf(
		thing,
		(all) =>
			all.queue.find((one) => one.id === secondId)?.state === "reserved" &&
			all.reservations.some((one) => one.id === secondId && one.state === "reserved"),
	);
	// Meanwhile a thread of the same name starts outside admission (limits off briefly): the reserved intent can no
	// longer start it, so start_intent's nested spawn fails and the reservation is released.
	await setExecutingLimit(thing, 0);
	await waitLimits(thing, 0, 0);
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Second", task: "Direct." });'),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started directly.")]),
		fauxAssistantMessage([fauxText("More.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go directly.", context)).status, "done");
	await eventually(
		() => agentRows(),
		(rows) => rows.open.some((row) => row.name === "Second"),
	);
	await setExecutingLimit(thing, 4);
	await waitLimits(thing, 0, 4);
	h.respond([
		script(
			`return await tools.apo__project_orchestrator__project__start_intent({ id: ${JSON.stringify(secondId)} });`,
		),
		fauxAssistantMessage([fauxText("Could not start it.")]),
		fauxAssistantMessage([fauxText("More.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Start the queued one.", context)).status, "done");
	const failed = await admissionsOf(
		thing,
		(all) =>
			all.queue.find((one) => one.id === secondId)?.state === "failed" &&
			all.reservations.find((one) => one.id === secondId)?.state === "cancelled",
	);
	assert.match(failed.queue.find((one) => one.id === secondId)?.reason ?? "", /exists already/);
	assert.equal(failed.reservations.find((one) => one.id === secondId)?.state, "cancelled");
	// No active reservation belongs to "Second": the direct thread started with the limits off (unmanaged, counted as
	// busy while it runs), and the reserved intent's slot was released by the failed start.
	const active = failed.reservations.filter(
		(one) => (one.state === "reserved" || one.state === "attached") && one.name === "Second",
	);
	assert.deepEqual(active, []);
	assert.ok(failed.reservations.some((one) => one.name === "First" && one.state === "attached"));
});

it("archives release an attached slot after the gone grace; a reopened thread counts as open inventory, not a slot", async () => {
	const previousGone = process.env.PROJECT_ORCHESTRATOR_ADMISSION_GONE_MS;
	process.env.PROJECT_ORCHESTRATOR_ADMISSION_GONE_MS = "30";
	try {
		const thing = await makeProject();
		await setLimit(thing, 2);
		await setExecutingLimit(thing, 1);
		await waitLimits(thing, 2, 1);
		h.respond([
			script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Start." });'),
			fauxAssistantMessage([fauxText("On it.")]),
			fauxAssistantMessage([fauxText("Started.")]),
			fauxAssistantMessage([fauxText("More.")]),
		]);
		assert.equal((await h.ask("Go.", context)).status, "done");
		const cut = lastOutput<{ conversation: string }>();
		await eventually(
			() => agentRows(),
			(rows) => rows.open.some((row) => row.name === "Cut it" && row.run.kind !== "busy"),
		);
		// The orchestrator verifies and resolves (archives) the thread.
		h.respond([
			script(
				'await tools.apo__project_orchestrator__project__verify({ name: "Cut it", verdict: "passed", evidence: "Done." }); return await tools.pi__subagents__tools__stop({ name: "Cut it", archive: true });',
			),
			fauxAssistantMessage([fauxText("Resolved.")]),
			fauxAssistantMessage([fauxText("More.")]),
			fauxAssistantMessage([fauxText("More.")]),
		]);
		assert.equal((await h.ask("Resolve it.", context)).status, "done");
		await eventually(
			() => agentRows(),
			(rows) => rows.archived.some((row) => row.name === "Cut it"),
		);
		await sleep(60);
		// The sweep releases the archived thread's executing slot after the gone grace.
		await sweepAsServer();
		const released = await admissionsOf(
			thing,
			(all) =>
				all.reservations.find((one) => one.id === (all.queue.find((q) => q.name === "Cut it")?.id ?? ""))?.state ===
				"released",
		);
		const cutIntent = released.queue.find((one) => one.name === "Cut it")!;
		assert.equal(released.reservations.find((one) => one.id === cutIntent.id)?.state, "released");
		assert.equal(
			released.reservations.find((one) => one.id === cutIntent.id)?.reason,
			"the thread was resolved (archived)",
		);
		// The slot is free: the next thread is admitted and attached.
		h.respond([
			script('return await tools.pi__subagents__tools__spawn({ name: "Next", task: "Start." });'),
			fauxAssistantMessage([fauxText("On it.")]),
			fauxAssistantMessage([fauxText("Started.")]),
			fauxAssistantMessage([fauxText("More.")]),
		]);
		assert.equal((await h.ask("Start the next one.", context)).status, "done");
		const next = lastOutput<{ conversation: string }>();
		await admissionsOf(
			thing,
			(all) =>
				all.queue.some((one) => one.name === "Next" && one.state === "attached") &&
				all.reservations.some((one) => one.name === "Next" && one.state === "attached"),
		);
		// Sending to the archived thread reopens it: it is open inventory again, but holds no executing reservation.
		h.respond([
			script('return await tools.pi__subagents__tools__send({ to: "Cut it", message: "Again." });'),
			fauxAssistantMessage([fauxText("On it.")]),
			fauxAssistantMessage([fauxText("Reopened.")]),
			fauxAssistantMessage([fauxText("More.")]),
			fauxAssistantMessage([fauxText("More.")]),
		]);
		assert.equal((await h.ask("Reopen it.", context)).status, "done");
		await eventually(
			() => agentRows(),
			(rows) => rows.open.some((row) => row.name === "Cut it"),
		);
		const reopened = await admissionsOf(thing, (all) =>
			all.queue.some((one) => one.name === "Next" && one.state === "attached"),
		);
		const held = reopened.reservations.filter(
			(one) => (one.state === "attached" || one.state === "reserved") && one.conversation === cut.conversation,
		);
		assert.deepEqual(held, [], "the reopened thread holds no executing slot");
		// The open-thread inventory is full again (Cut it + Next of 2): a third spawn queues on the open quota.
		h.respond([
			script(
				'try { await tools.pi__subagents__tools__spawn({ name: "Third", task: "Start." }); return "started"; } catch (error) { return String(error); }',
			),
			fauxAssistantMessage([fauxText("More.")]),
			fauxAssistantMessage([fauxText("More.")]),
			fauxAssistantMessage([fauxText("More.")]),
		]);
		assert.equal((await h.ask("Start a third.", context)).status, "done");
		assert.match(
			h.results().at(-1)?.text ?? "",
			/"Third" was not started yet: all 2 open thread slots are in use \(2 open\)/,
		);
		assert.ok(next.conversation !== undefined);
	} finally {
		if (previousGone === undefined) delete process.env.PROJECT_ORCHESTRATOR_ADMISSION_GONE_MS;
		else process.env.PROJECT_ORCHESTRATOR_ADMISSION_GONE_MS = previousGone;
	}
});

it("starts a queued intent once under concurrent and repeated start_intent calls, never double-dispatching or releasing the winner", async () => {
	const thing = await makeProject();
	await setLimit(thing, 1);
	h.respond([
		script(
			'const spawn = tools.pi__subagents__tools__spawn; const out = {}; await spawn({ name: "First", task: "Start." }); try { await spawn({ name: "Second", task: "Trim it." }); out.second = "started"; } catch (error) { out.second = String(error); } return out;',
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("First started.")]),
		fauxAssistantMessage([fauxText("More.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const before = await admissionsOf(thing, (all) =>
		all.queue.some((one) => one.name === "Second" && one.state === "waiting"),
	);
	const secondId = before.queue.find((one) => one.name === "Second")!.id;
	await setLimit(thing, 2);
	h.respond([fauxAssistantMessage([fauxText("Noted.")])]);
	await sweepAsServer();
	await admissionsOf(thing, (all) => all.queue.find((one) => one.id === secondId)?.state === "reserved");
	// Two concurrent start_intent calls for the same admitted intent: the atomic claim lets only one dispatch; the
	// other either loses the claim ("already being started") or sees the attached intent and answers its conversation.
	h.respond([
		script(
			`const start = tools.apo__project_orchestrator__project__start_intent; const run = async () => { try { return { ok: true, value: await start({ id: ${JSON.stringify(secondId)} }) }; } catch (error) { return { ok: false, error: String(error) }; } }; return await Promise.all([run(), run()]);`,
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started once.")]),
		fauxAssistantMessage([fauxText("More.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Start the queued one twice.", context)).status, "done");
	const results =
		lastOutput<
			readonly {
				ok: boolean;
				value?: { started: boolean; id: string; name: string; conversation: string };
				error?: string;
			}[]
		>();
	assert.equal(results.length, 2);
	const started = results.filter((one) => one.ok);
	assert.ok(started.length >= 1, "one call started the thread");
	for (const one of started) {
		assert.equal(one.value?.started, true);
		assert.equal(one.value?.id, secondId);
		assert.equal(
			one.value?.conversation,
			started[0]!.value?.conversation,
			"both answers name the one started thread",
		);
	}
	for (const one of results.filter((entry) => !entry.ok)) {
		assert.match(one.error ?? "", /already being started|already started|not waiting for a start/);
	}
	// Exactly one thread of that name exists and one attached reservation belongs to the intent.
	const open = await eventually(
		() => agentRows(),
		(rows) => rows.open.some((row) => row.name === "Second"),
	);
	assert.equal(open.open.filter((row) => row.name === "Second").length, 1, "no double dispatch");
	const after = await admissionsOf(thing, (all) => all.queue.find((one) => one.id === secondId)?.state === "attached");
	const active = after.reservations.filter(
		(one) => (one.state === "attached" || one.state === "reserved") && one.id === secondId,
	);
	assert.equal(active.length, 1);
	assert.equal(active[0]!.state, "attached");
	assert.equal(active[0]!.dispatchId, `start:${secondId}:1`);
	// A repeated start_intent after it is attached is idempotent: it answers the same conversation and spawns nothing.
	h.respond([
		script(
			`return await tools.apo__project_orchestrator__project__start_intent({ id: ${JSON.stringify(secondId)} });`,
		),
		fauxAssistantMessage([fauxText("Already started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Start it again.", context)).status, "done");
	const again = lastOutput<{ started: boolean; id: string; name: string; conversation: string }>();
	assert.equal(again.started, true);
	assert.equal(again.conversation, started[0]!.value?.conversation);
	const rows = await agentRows();
	assert.equal(rows.open.filter((row) => row.name === "Second").length, 1, "still one thread");
	assert.deepEqual(h.errors, []);
});

it("fences a stale attempt after its lease expired and the queued intent was promoted again", async () => {
	const previousLease = process.env.PROJECT_ORCHESTRATOR_ADMISSION_LEASE_MS;
	process.env.PROJECT_ORCHESTRATOR_ADMISSION_LEASE_MS = "200";
	try {
		const thing = await makeProject();
		await setLimit(thing, 1);
		h.respond([
			script(
				'const spawn = tools.pi__subagents__tools__spawn; const out = {}; await spawn({ name: "First", task: "Start." }); try { await spawn({ name: "Second", task: "Trim it." }); out.second = "started"; } catch (error) { out.second = String(error); } return out;',
			),
			fauxAssistantMessage([fauxText("On it.")]),
			fauxAssistantMessage([fauxText("First started.")]),
			fauxAssistantMessage([fauxText("More.")]),
			fauxAssistantMessage([fauxText("More.")]),
		]);
		assert.equal((await h.ask("Go.", context)).status, "done");
		const before = await admissionsOf(thing, (all) =>
			all.queue.some((one) => one.name === "Second" && one.state === "waiting"),
		);
		const secondId = before.queue.find((one) => one.name === "Second")!.id;
		// Raise the open limit: the sweep promotes the waiting intent into a reserved slot with its first dispatch id.
		await setLimit(thing, 2);
		h.respond([fauxAssistantMessage([fauxText("Noted.")])]);
		await sweepAsServer();
		const firstAttempt = await admissionsOf(thing, (all) =>
			all.reservations.some((one) => one.id === secondId && one.state === "reserved"),
		);
		const oldFence = firstAttempt.reservations.find((one) => one.id === secondId)!.dispatchId!;
		assert.equal(oldFence, `start:${secondId}:1`);
		// Let the reservation lease expire; the sweep requeues and promotes it again under a fresh fence.
		await sleep(260);
		h.respond([fauxAssistantMessage([fauxText("Promoted again.")])]);
		await sweepAsServer();
		const newFence = `start:${secondId}:2`;
		const secondAttempt = await admissionsOf(
			thing,
			(all) =>
				all.queue.find((one) => one.id === secondId)?.dispatchId === newFence &&
				all.reservations.find((one) => one.id === secondId)?.state === "reserved",
		);
		const attempt = secondAttempt.queue.find((one) => one.id === secondId)!;
		assert.equal(attempt.generation, 2);
		assert.equal(attempt.attempts, 1);
		assert.equal(attempt.state, "reserved");
		const reservation = secondAttempt.reservations.find((one) => one.id === secondId)!;
		assert.equal(reservation.dispatchId, newFence);
		assert.equal(reservation.claimedAt, undefined);
		// The old attempt's attach, fail, release and cancel RPCs are all refused and leave the new attempt untouched.
		assert.deepEqual(
			await writeProject(thing, (write, ctx) =>
				write.attachAdmission({ id: secondId, dispatchId: oldFence, conversation: "999" as ConversationKey }, ctx),
			),
			{ attached: false },
		);
		assert.deepEqual(
			await writeProject(thing, (write, ctx) =>
				write.failAdmission({ id: secondId, dispatchId: oldFence, reason: "old attempt failed" }, ctx),
			),
			{ failed: false },
		);
		assert.deepEqual(
			await writeProject(thing, (write, ctx) =>
				write.releaseAdmission({ id: secondId, dispatchId: oldFence, reason: "old release" }, ctx),
			),
			{ released: false },
		);
		const staleCancel = await writeProject(thing, (write, ctx) =>
			write.cancelIntent({ id: secondId, dispatchId: oldFence, reason: "old cancel" }, ctx),
		);
		assert.equal(staleCancel.cancelled, false);
		const untouched = await admissionsOf(thing);
		const stillIntent = untouched.queue.find((one) => one.id === secondId)!;
		assert.equal(stillIntent.state, "reserved");
		assert.equal(stillIntent.dispatchId, newFence);
		assert.equal(stillIntent.generation, 2);
		const stillReservation = untouched.reservations.find((one) => one.id === secondId)!;
		assert.equal(stillReservation.state, "reserved");
		assert.equal(stillReservation.dispatchId, newFence);
		assert.equal(stillReservation.conversation, undefined);
		// The new attempt's own attach works with its fence.
		assert.deepEqual(
			await writeProject(thing, (write, ctx) =>
				write.attachAdmission({ id: secondId, dispatchId: newFence, conversation: "77" as ConversationKey }, ctx),
			),
			{ attached: true },
		);
		const attached = await admissionsOf(thing, (all) =>
			all.reservations.some((one) => one.id === secondId && one.state === "attached" && one.conversation === "77"),
		);
		assert.equal(attached.queue.find((one) => one.id === secondId)?.state, "attached");
		assert.deepEqual(h.errors, []);
	} finally {
		if (previousLease === undefined) delete process.env.PROJECT_ORCHESTRATOR_ADMISSION_LEASE_MS;
		else process.env.PROJECT_ORCHESTRATOR_ADMISSION_LEASE_MS = previousLease;
	}
});

it("fences the direct retry and start_intent on one promoted attempt: one winner, the loser neither spawns nor fails it", async () => {
	const thing = await makeProject();
	await setLimit(thing, 1);
	h.respond([
		script(
			'const spawn = tools.pi__subagents__tools__spawn; const out = {}; await spawn({ name: "First", task: "Start." }); try { await spawn({ name: "Second", task: "Trim it." }); out.second = "started"; } catch (error) { out.second = String(error); } return out;',
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("First started.")]),
		fauxAssistantMessage([fauxText("More.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const before = await admissionsOf(thing, (all) =>
		all.queue.some((one) => one.name === "Second" && one.state === "waiting"),
	);
	const secondId = before.queue.find((one) => one.name === "Second")!.id;
	await setLimit(thing, 2);
	h.respond([fauxAssistantMessage([fauxText("Noted.")])]);
	await sweepAsServer();
	await admissionsOf(thing, (all) =>
		all.reservations.some((one) => one.id === secondId && one.state === "reserved" && one.claimedAt === undefined),
	);
	// A direct spawn retry of the queued spawn (its operation id is the intent id) claims the promoted attempt atomically.
	const direct = await writeProject(thing, (write, ctx) =>
		write.admitSpawn(
			{
				id: secondId,
				name: "Second",
				caller: "1" as ConversationKey,
				task: "Trim it.",
				context: "fresh",
				dependsOn: [],
				priority: 0,
				claim: "spawn",
				observedOpen: 0,
				observedNames: [],
				observedBusy: [],
				observedConversations: [],
			},
			ctx,
		),
	);
	assert.equal(direct.admitted, true);
	assert.equal(direct.dispatchId, `start:${secondId}:1`);
	// start_intent now loses the claim: it spawns nothing and fails or releases nothing.
	h.respond([
		script(
			`return await tools.apo__project_orchestrator__project__start_intent({ id: ${JSON.stringify(secondId)} }).then(() => "started", (error) => String(error));`,
		),
		fauxAssistantMessage([fauxText("The direct retry has it.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Start it.", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /already being started/);
	let state = await admissionsOf(thing, (all) =>
		all.reservations.some((one) => one.id === secondId && one.state === "reserved"),
	);
	const reservation = state.reservations.find((one) => one.id === secondId)!;
	assert.equal(reservation.claimedBy, "spawn");
	assert.equal(state.queue.find((one) => one.id === secondId)?.state, "reserved");
	assert.equal(
		(await agentRows()).open.filter((row) => row.name === "Second").length,
		0,
		"the losing start_intent spawned no thread",
	);
	// The winner's own attach succeeds with its fence.
	assert.deepEqual(
		await writeProject(thing, (write, ctx) =>
			write.attachAdmission(
				{ id: secondId, dispatchId: direct.dispatchId, conversation: "41" as ConversationKey },
				ctx,
			),
		),
		{ attached: true },
	);
	state = await admissionsOf(thing, (all) =>
		all.reservations.some((one) => one.id === secondId && one.state === "attached"),
	);
	assert.equal(state.reservations.find((one) => one.id === secondId)?.conversation, "41");
	// A repeated start_intent answers the existing conversation without spawning a thread.
	h.respond([
		script(
			`return await tools.apo__project_orchestrator__project__start_intent({ id: ${JSON.stringify(secondId)} });`,
		),
		fauxAssistantMessage([fauxText("Already started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Start it again.", context)).status, "done");
	const repeated = lastOutput<{ started: boolean; conversation: string }>();
	assert.equal(repeated.started, true);
	assert.equal(repeated.conversation, "41");
	assert.equal((await agentRows()).open.filter((row) => row.name === "Second").length, 0);
	// Queue a third thread behind the open First and the attached receipt (two open slots of two).
	h.respond([
		script(
			'try { await tools.pi__subagents__tools__spawn({ name: "Third", task: "Start." }); return "started"; } catch (error) { return String(error); }',
		),
		fauxAssistantMessage([fauxText("Queued.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Queue a third.", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /"Third" was not started yet: all 2 open thread slots are in use/);
	const queued = await admissionsOf(thing, (all) =>
		all.queue.some((one) => one.name === "Third" && one.state === "waiting"),
	);
	const thirdId = queued.queue.find((one) => one.name === "Third")!.id;
	// Release the first attempt's slot; the sweep promotes Third into an unclaimed reserved attempt.
	assert.deepEqual(
		await writeProject(thing, (write, ctx) =>
			write.releaseAdmission({ id: secondId, dispatchId: direct.dispatchId, reason: "done" }, ctx),
		),
		{ released: true },
	);
	h.respond([fauxAssistantMessage([fauxText("Promoted the third.")])]);
	await sweepAsServer();
	await admissionsOf(thing, (all) =>
		all.reservations.some((one) => one.id === thirdId && one.state === "reserved" && one.claimedAt === undefined),
	);
	// start_intent claims and starts Third; the direct retry afterwards loses and fails nothing.
	h.respond([
		script(
			`return await tools.apo__project_orchestrator__project__start_intent({ id: ${JSON.stringify(thirdId)} });`,
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started the third.")]),
		fauxAssistantMessage([fauxText("More.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Start the third.", context)).status, "done");
	const started = lastOutput<{ started: boolean; id: string; conversation: string }>();
	assert.equal(started.started, true);
	assert.equal(started.id, thirdId);
	const afterStart = await admissionsOf(thing, (all) =>
		all.reservations.some((one) => one.id === thirdId && one.state === "attached" && one.claimedBy === "start"),
	);
	assert.equal(afterStart.reservations.find((one) => one.id === thirdId)?.conversation, started.conversation);
	assert.equal((await agentRows()).open.filter((row) => row.name === "Third").length, 1);
	const retryLoser = await writeProject(thing, (write, ctx) =>
		write.admitSpawn(
			{
				id: thirdId,
				name: "Third",
				caller: "1" as ConversationKey,
				task: "Start.",
				context: "fresh",
				dependsOn: [],
				priority: 0,
				claim: "spawn",
				observedOpen: 0,
				observedNames: [],
				observedBusy: [],
				observedConversations: [],
			},
			ctx,
		),
	);
	assert.equal(retryLoser.admitted, false);
	assert.equal(retryLoser.state, "attached");
	assert.equal(retryLoser.conversation, started.conversation);
	const intact = await admissionsOf(thing, (all) =>
		all.reservations.some((one) => one.id === thirdId && one.state === "attached"),
	);
	const intactReservation = intact.reservations.find((one) => one.id === thirdId)!;
	assert.equal(intactReservation.state, "attached");
	assert.equal(intactReservation.conversation, started.conversation);
	assert.equal(intactReservation.claimedBy, "start");
	assert.equal((await agentRows()).open.filter((row) => row.name === "Third").length, 1);
	assert.deepEqual(h.errors, []);
});
