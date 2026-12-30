// The project's peer intercom on a real worker with the subagents plugin beside it: the safe roster, explicit
// bounded follow-ups through Pi's input path, admission-only receipts, failure isolation, duplicate/rate refusal,
// wildcard refusal, status scoping and the sweep's durable retry.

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
import { Intercom, ProjectKind } from "../contract.ts";
import { IntercomService } from "../src/server/intercom.ts";
import { pass as sweepPass } from "../src/sweep.ts";
import { installed, pluginCopy } from "./plugin-copy.ts";

let t: TestServer;
let h: TestHarness;
let copy: Awaited<ReturnType<typeof pluginCopy>>;
const SUBAGENTS = join(installed("@earendil-works/pi-roam"), "plugins", "subagents");

let previousRetryMs: string | undefined;
let previousWakeTtl: string | undefined;
let previousWakeGrace: string | undefined;
beforeEach(async () => {
	previousRetryMs = process.env.PROJECT_ORCHESTRATOR_INTERCOM_RETRY_MS;
	previousWakeTtl = process.env.PROJECT_ORCHESTRATOR_INTERCOM_WAKE_TTL_MS;
	previousWakeGrace = process.env.PROJECT_ORCHESTRATOR_INTERCOM_WAKE_GRACE_MS;
	process.env.PROJECT_ORCHESTRATOR_INTERCOM_RETRY_MS = "100";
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
		if (previousRetryMs === undefined) delete process.env.PROJECT_ORCHESTRATOR_INTERCOM_RETRY_MS;
		else process.env.PROJECT_ORCHESTRATOR_INTERCOM_RETRY_MS = previousRetryMs;
		if (previousWakeTtl === undefined) delete process.env.PROJECT_ORCHESTRATOR_INTERCOM_WAKE_TTL_MS;
		else process.env.PROJECT_ORCHESTRATOR_INTERCOM_WAKE_TTL_MS = previousWakeTtl;
		if (previousWakeGrace === undefined) delete process.env.PROJECT_ORCHESTRATOR_INTERCOM_WAKE_GRACE_MS;
		else process.env.PROJECT_ORCHESTRATOR_INTERCOM_WAKE_GRACE_MS = previousWakeGrace;
	}
});

const script = (code: string) => fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" });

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

type AgentRows = {
	readonly open: readonly SubagentRow[];
	readonly archived: readonly SubagentRow[];
};

async function agentRows(): Promise<AgentRows> {
	return asOwner(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: AgentKind.name, from: "" });
		const rows = (await until(list.list, ({ rows }) => rows.length > 0, within("the agent thing", ctx))).rows;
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
	assert.equal(result?.isError, false, result?.text);
	return JSON.parse(result!.text.split("Output:\n").at(-1)!) as T;
}

async function eventually<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
	const deadline = Date.now() + 5_000;
	for (;;) {
		const value = await read();
		if (done(value)) return value;
		if (Date.now() > deadline) throw new Error("timed out waiting for what was expected");
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
}

async function spawnThread(name: string, task: string): Promise<SubagentRow> {
	h.respond([
		script(
			`return await tools.pi__subagents__tools__spawn({ name: ${JSON.stringify(name)}, task: ${JSON.stringify(task)} });`,
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText(`Started ${name}.`)]),
	]);
	assert.equal((await h.ask(`Start ${name}.`, context)).status, "done");
	const row = (await eventually(
		async () => (await agentRows()).open.find((one) => one.name === name),
		(one) => one !== undefined,
	)) as SubagentRow;
	await eventually(
		async () => (await agentRows()).open.find((one) => one.conversation === row.conversation),
		(one) => one === undefined || one.run.kind !== "busy",
	);
	return row;
}

async function transcriptOf(conversation: ConversationKey): Promise<string> {
	const open = await h.harness(context);
	const found = await open.durable.conversation(conversationId(conversation), context);
	assert.ok(found !== undefined, "the thread conversation exists");
	return await eventually(
		async () => JSON.stringify((await found.context(context)).messages),
		(text) => text.length > 0,
	);
}

it("lists a safe roster of open siblings and sends an explicit follow-up with admission receipts", async () => {
	const thing = await makeProject();
	const alpha = await spawnThread("Alpha", "Private task text with SECRET_TASK_SENTENCE.");
	const beta = await spawnThread("Beta", "Fix the parser.");

	// Alpha's shareable note (with a credential-like token that the roster must redact).
	const authorNote = "Halfway with token=supersecret123";
	await t.host.root(
		async (ctx) => {
			const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
			try {
				await withTicks(project, "write")!.setNote!({ conversation: alpha.conversation, line: authorNote }, ctx);
			} finally {
				project.release();
			}
		},
		context,
		{ principal: { kind: "worker", session: h.session } },
	);
	// The orchestrator lists the roster.
	h.respond([
		script("return await tools.apo__project_orchestrator__project__intercom_list({});"),
		fauxAssistantMessage([fauxText("Listed.")]),
	]);
	assert.equal((await h.ask("Who is here?", context)).status, "done");
	const roster = lastOutput<{
		readonly caller: string;
		readonly main: string;
		readonly count: number;
		readonly threads: readonly {
			readonly conversation: string;
			readonly name: string;
			readonly role: string | null;
			readonly roleKnown: boolean;
			readonly modelSource: string;
			readonly assignment: { readonly summary: string | null; readonly source: string };
			readonly run: string;
			readonly status: string | null;
			readonly reviewReady: boolean | null;
			readonly needsPerson: boolean | null;
			readonly worktree: unknown;
			readonly worktreeKnown: boolean;
			readonly lastActivityAt: number | null;
			readonly messageable: boolean;
			readonly messageableReason: string;
			readonly observedAt: number;
		}[];
	}>();
	assert.equal(roster.caller, roster.main);
	assert.equal(roster.count, 2);
	assert.deepEqual(
		roster.threads.map((row) => row.name),
		["Alpha", "Beta"],
	);
	const alphaEntry = roster.threads.find((row) => row.name === "Alpha")!;
	assert.equal(alphaEntry.assignment.source, "thread-note");
	assert.equal(alphaEntry.assignment.summary, "Halfway with token=[redacted]");
	assert.doesNotMatch(JSON.stringify(roster), /SECRET_TASK_SENTENCE|supersecret123|Fix the parser/);
	assert.equal(alphaEntry.messageable, true);
	assert.match(alphaEntry.messageableReason, /idle/);
	assert.equal(alphaEntry.status, null);
	assert.equal(alphaEntry.worktree, null);
	assert.equal(alphaEntry.worktreeKnown, true);
	assert.ok(alphaEntry.observedAt > 0);

	// The orchestrator sends one explicit follow-up to Alpha and an unknown name: failure isolation.
	h.respond([
		script(
			'return await tools.apo__project_orchestrator__project__intercom_send({ to: ["Alpha", "Ghost"], text: "Please check the parser edge case.", request_id: "first" });',
		),
		fauxAssistantMessage([fauxText("Sent.")]),
		fauxAssistantMessage([fauxText("Alpha heard it.")]),
	]);
	assert.equal((await h.ask("Ask Alpha.", context)).status, "done");
	const sent = lastOutput<{
		readonly batch: string;
		readonly results: readonly {
			readonly to: string;
			readonly id: string | null;
			readonly conversation: string | null;
			readonly requestId: string | null;
			readonly state: string;
			readonly reason: string | null;
		}[];
	}>();
	assert.equal(sent.batch, "intercom:1:first");
	assert.equal(sent.results[0]!.to, "Alpha");
	assert.equal(sent.results[0]!.state, "admitted");
	assert.equal(sent.results[0]!.conversation, alpha.conversation);
	assert.match(sent.results[0]!.requestId ?? "", /^projects:intercom:1:first:/);
	assert.equal(sent.results[1]!.to, "Ghost");
	assert.equal(sent.results[1]!.state, "refused");
	assert.match(sent.results[1]!.reason ?? "", /no open thread/);

	// Alpha's transcript now carries the follow-up with the orchestrator's attribution, and not Beta's.
	const alphaTranscript = await eventually(
		() => transcriptOf(alpha.conversation),
		(text) => text.includes("Please check the parser edge case."),
	);
	assert.match(alphaTranscript, /name=\\"main\\"/);
	assert.doesNotMatch(alphaTranscript, /Fix the parser\./);
	const betaTranscript = await transcriptOf(beta.conversation);
	assert.doesNotMatch(betaTranscript, /Please check the parser edge case\./);

	// Sending the same request id again replays the batch instead of duplicating the message.
	h.respond([
		script(
			'return await tools.apo__project_orchestrator__project__intercom_send({ to: ["Alpha"], text: "Please check the parser edge case.", request_id: "first" });',
		),
		fauxAssistantMessage([fauxText("Same.")]),
	]);
	assert.equal((await h.ask("Say it again.", context)).status, "done");
	const replay = lastOutput<typeof sent>();
	assert.equal(replay.results[0]!.state, "admitted");
	assert.equal(replay.results[0]!.id, sent.results[0]!.id);
	const afterReplay = await eventually(
		() => transcriptOf(alpha.conversation),
		(text) => (text.match(/Please check the parser edge case\./g) ?? []).length === 1,
	);
	assert.equal((afterReplay.match(/Please check the parser edge case\./g) ?? []).length, 1);

	// Status shows the sender's own batch only; another conversation's sender is refused by the server.
	h.respond([
		script(`return await tools.apo__project_orchestrator__project__intercom_status({ batch: "intercom:1:first" });`),
		fauxAssistantMessage([fauxText("Status.")]),
	]);
	assert.equal((await h.ask("Status?", context)).status, "done");
	const status = lastOutput<{
		readonly batch: string | null;
		readonly results: readonly { readonly state: string; readonly to: string }[];
	}>();
	assert.equal(status.batch, "intercom:1:first");
	assert.equal(status.results.length, 2);
	assert.equal(status.results.find((one) => one.to === "Alpha")?.state, "admitted");
	assert.equal(status.results.find((one) => one.to === "Ghost")?.state, "refused");
	assert.doesNotMatch(JSON.stringify(status), /parser edge case/);

	// Wildcards and broadcast words are refused plainly, with nothing enqueued.
	for (const target of ["all", "*", "ALL"]) {
		h.respond([
			script(
				`try { await tools.apo__project_orchestrator__project__intercom_send({ to: [${JSON.stringify(target)}], text: "Everyone stop." }); return "sent"; } catch (error) { return String(error); }`,
			),
			fauxAssistantMessage([fauxText("Refused.")]),
		]);
		assert.equal((await h.ask("Broadcast?", context)).status, "done");
		assert.match(h.results().at(-1)?.text ?? "", /broadcast and wildcard recipients are not supported/);
	}
	// No rows were added by the refused wildcard calls.
	const rowsAfter = await t.host.root(
		async (ctx) => {
			const store = await ctx.get(IntercomService, {});
			return await store.status({ session: h.session, sender: "1" as ConversationKey }, ctx);
		},
		context,
		{ principal: { kind: "server" } },
	);
	assert.equal(rowsAfter.results.length, 2);

	// Another sender's status read is refused by the store.
	await assert.rejects(
		t.host.root(
			async (ctx) => {
				const store = await ctx.get(IntercomService, {});
				return await store.status(
					{ session: h.session, sender: "2" as ConversationKey, batch: "intercom:1:first" },
					ctx,
				);
			},
			context,
			{ principal: { kind: "server" } },
		),
		/belongs to another sender/,
	);
	assert.deepEqual(h.errors, []);
});

async function writeProject<V>(
	thing: string,
	work: (write: WithTicks<(typeof ProjectKind)["contract"], ["write"]>, ctx: Context) => Promise<V>,
): Promise<V> {
	return t.host.root(
		async (ctx) => {
			const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
			try {
				const write = withTicks(project, "write");
				if (write === undefined) throw new Error("projects: no write tick");
				return await work(write, ctx);
			} finally {
				project.release();
			}
		},
		context,
		{ principal: { kind: "worker", session: h.session } },
	);
}

async function peerStatus(sender: ConversationKey): Promise<{
	readonly results: readonly {
		readonly to: string;
		readonly state: string;
		readonly reason: string | null;
		readonly requestId: string | null;
	}[];
}> {
	return t.host.root(
		async (ctx) => {
			const store = await ctx.get(IntercomService, {});
			return await store.status({ session: h.session, sender }, ctx);
		},
		context,
		{ principal: { kind: "server" } },
	);
}

it("lets a thread see only its siblings, send a worker-to-worker follow-up without auto-return, and respects not-waking", async () => {
	const thing = await makeProject();
	const alpha = await spawnThread("Alpha", "Alpha private prompt.");
	const beta = await spawnThread("Beta", "Beta private prompt.");

	// Alpha's own turn: roster (Beta only), a note with the names, and a follow-up to Beta.
	h.respond([
		script('return await tools.pi__subagents__tools__send({ to: "Alpha", message: "Coordinate with Beta." });'),
		script(
			'const roster = await tools.apo__project_orchestrator__project__intercom_list({}); await tools.apo__project_orchestrator__project__note({ line: "roster:" + roster.threads.map((t) => t.name).join(",") }); const sent = await tools.apo__project_orchestrator__project__intercom_send({ to: ["Beta"], text: "From Alpha: check the parser edge case", request_id: "a2b" }); return { caller: roster.caller, sent };',
		),
		fauxAssistantMessage([fauxText("ok")]),
		fauxAssistantMessage([fauxText("ok")]),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await h.ask("Ask Alpha to coordinate.", context)).status, "done");
	const rows = await eventually(
		() => peerStatus(alpha.conversation),
		(status) => status.results.some((row) => row.to === "Beta" && row.state === "admitted"),
	);
	const row = rows.results.find((one) => one.to === "Beta")!;
	assert.match(row.requestId ?? "", /^projects:intercom:/);
	assert.equal(rows.results.length, 1, "only the peer row; no Ghost");

	// Alpha's note proves the worker roster excluded itself and main and listed Beta.
	const notes = await asOwner(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			return withTicks(project, "read")!.notes.value;
		} finally {
			project.release();
		}
	});
	assert.equal(notes[alpha.conversation]?.line, "roster:Beta");

	const betaTranscript = await eventually(
		() => transcriptOf(beta.conversation),
		(text) => text.includes("From Alpha: check the parser edge case"),
	);
	assert.match(betaTranscript, /name=\\"Alpha\\"/);
	const alphaTranscript = await transcriptOf(alpha.conversation);
	assert.doesNotMatch(
		alphaTranscript,
		new RegExp(`conversation=\\\\"${beta.conversation}\\\\"`),
		"no automatic outcome/report came back to Alpha",
	);
});

it("delivers a durably enqueued peer follow-up once from the server sweep and retries with the same request id", async () => {
	await makeProject();
	const beta = await spawnThread("Beta", "Wait for a follow-up.");

	const requestId = `projects:intercom:1:sweep:${beta.conversation}`;
	const mainAuthor = {
		kind: "conversation" as const,
		conversation: "1" as ConversationKey,
		name: "main",
		main: true as const,
	};
	const projectList = await asOwner(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: ProjectKind.name, from: "" });
		return (await until(list.list, ({ rows }) => rows.length > 0, within("the project row", ctx))).rows;
	});
	const projectId = idOf(ProjectKind, projectList[0]!)!;
	// Simulate a worker crash after enqueue but before its own submit: the row is pending in the private store.
	await t.host.root(
		async (ctx) => {
			const store = await ctx.get(IntercomService, {});
			await store.enqueue(
				{
					session: h.session,
					project: projectId as unknown as string,
					batch: "intercom:1:sweep",
					sender: "1" as ConversationKey,
					senderName: "main",
					author: mainAuthor,
					text: "From the sweep: check the parser edge case",
					targets: [{ to: "Beta", target: beta.conversation, refusal: null, wakes: true }],
					maxExecuting: 0,
					executingBase: 0,
				},
				ctx,
			);
		},
		context,
		{ principal: { kind: "server" } },
	);
	h.respond([fauxAssistantMessage([fauxText("ok")])]);
	await t.host.root(async (ctx) => await sweepPass(ctx), context, { principal: { kind: "server" } });
	const status = await eventually(
		() => peerStatus("1" as ConversationKey),
		(now) => now.results.some((row) => row.requestId === requestId && row.state === "admitted"),
	);
	const row = status.results.find((one) => one.requestId === requestId)!;
	assert.equal(row.state, "admitted");
	const transcript = await eventually(
		() => transcriptOf(beta.conversation),
		(text) => text.includes("From the sweep: check the parser edge case"),
	);
	assert.equal((transcript.match(/From the sweep: check the parser edge case/g) ?? []).length, 1);
	// A second sweep of the settled row sends nothing again.
	await t.host.root(async (ctx) => await sweepPass(ctx), context, { principal: { kind: "server" } });
	const after = await transcriptOf(beta.conversation);
	assert.equal((after.match(/From the sweep: check the parser edge case/g) ?? []).length, 1);
	assert.deepEqual(h.errors, []);
});

it("refuses waking a ready-for-review thread, too many recipients and an oversized message", async () => {
	const thing = await makeProject();
	const beta = await spawnThread("Beta", "Wait for a follow-up.");
	await writeProject(thing, (write, ctx) =>
		write.setNote({ conversation: beta.conversation, line: "Ready for review", status: "ready" }, ctx),
	);
	await h.held(
		thing as never,
		({ ref }) =>
			(ref as { outputs?: { value: Record<string, { status?: string }> } }).outputs?.value?.[beta.conversation]
				?.status === "ready",
		context,
	);
	const many = Array.from({ length: 9 }, (_, at) => `T${at}`);
	h.respond([
		script(
			`const out = {}; out.wake = await tools.apo__project_orchestrator__project__intercom_send({ to: ["Beta"], text: "One more thing", request_id: "wake-refused" }); try { await tools.apo__project_orchestrator__project__intercom_send({ to: ${JSON.stringify(many)}, text: "Too many." }); out.many = "sent"; } catch (error) { out.many = String(error); } try { await tools.apo__project_orchestrator__project__intercom_send({ to: ["Beta"], text: "x".repeat(2500) }); out.long = "sent"; } catch (error) { out.long = String(error); } return out;`,
		),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await h.ask("Check refusals.", context)).status, "done");
	const out = lastOutput<{
		readonly wake: { readonly results: readonly { readonly state: string; readonly reason: string | null }[] };
		readonly many: string;
		readonly long: string;
	}>();
	assert.equal(out.wake.results[0]!.state, "refused");
	assert.match(out.wake.results[0]!.reason ?? "", /ready for review/);
	assert.match(out.many, /at most 8 recipients/);
	assert.match(out.long, /message is too long \(max 2000 characters\)/);
	const betaAfter = await transcriptOf(beta.conversation);
	assert.doesNotMatch(betaAfter, /One more thing/);
	assert.deepEqual(h.errors, []);
});

it("refuses a replayed request id with a different body and preserves the original pending body", async () => {
	await makeProject();
	const beta = await spawnThread("Beta", "Wait for a follow-up.");
	const projectList = await asOwner(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: ProjectKind.name, from: "" });
		return (await until(list.list, ({ rows }) => rows.length > 0, within("the project row", ctx))).rows;
	});
	const projectId = idOf(ProjectKind, projectList[0]!)!;
	const mainAuthor = {
		kind: "conversation" as const,
		conversation: "1" as ConversationKey,
		name: "main",
		main: true as const,
	};
	await t.host.root(
		async (ctx) => {
			const store = await ctx.get(IntercomService, {});
			await store.enqueue(
				{
					session: h.session,
					project: projectId as unknown as string,
					batch: "intercom:1:replay-pending",
					sender: "1" as ConversationKey,
					senderName: "main",
					author: mainAuthor,
					text: "original pending body",
					targets: [{ to: "Beta", target: beta.conversation, refusal: null, wakes: true }],
					maxExecuting: 0,
					executingBase: 0,
				},
				ctx,
			);
		},
		context,
		{ principal: { kind: "server" } },
	);
	h.respond([
		script(
			'try { await tools.apo__project_orchestrator__project__intercom_send({ to: ["Beta"], text: "MISMATCHED NEW BODY", request_id: "replay-pending" }); return "sent"; } catch (error) { return String(error); }',
		),
		fauxAssistantMessage([fauxText("ok")]),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await h.ask("Replay with a different body.", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /already used with a different message/);
	const transcript = await eventually(
		() => transcriptOf(beta.conversation),
		(text) => text.includes("original pending body"),
	);
	assert.doesNotMatch(transcript, /MISMATCHED NEW BODY/);
	const status = await eventually(
		() => peerStatus("1" as ConversationKey),
		(now) =>
			now.results.some(
				(row) =>
					row.requestId === `projects:intercom:1:replay-pending:${beta.conversation}` && row.state === "admitted",
			),
	);
	assert.equal(status.results.length, 1, "no extra row from the mismatched replay");
});

it("rechecks full wake eligibility on worker retries: a waiting thread is dead-lettered, not woken", async () => {
	const thing = await makeProject();
	const beta = await spawnThread("Beta", "Wait for a waking check.");
	await writeProject(thing, (write, ctx) =>
		write.setNote({ conversation: beta.conversation, line: "Waiting on a build", status: "waiting" }, ctx),
	);
	await h.held(
		thing as never,
		({ ref }) =>
			(ref as { outputs?: { value: Record<string, { status?: string }> } }).outputs?.value?.[beta.conversation]
				?.status === "waiting",
		context,
	);
	const projectList = await asOwner(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: ProjectKind.name, from: "" });
		return (await until(list.list, ({ rows }) => rows.length > 0, within("the project row", ctx))).rows;
	});
	const projectId = idOf(ProjectKind, projectList[0]!)!;
	const mainAuthor = {
		kind: "conversation" as const,
		conversation: "1" as ConversationKey,
		name: "main",
		main: true as const,
	};
	await t.host.root(
		async (ctx) => {
			const store = await ctx.get(IntercomService, {});
			await store.enqueue(
				{
					session: h.session,
					project: projectId as unknown as string,
					batch: "intercom:1:retry-wait",
					sender: "1" as ConversationKey,
					senderName: "main",
					author: mainAuthor,
					text: "Should not wake a waiting thread",
					targets: [{ to: "Beta", target: beta.conversation, refusal: null, wakes: true }],
					maxExecuting: 0,
					executingBase: 0,
				},
				ctx,
			);
		},
		context,
		{ principal: { kind: "server" } },
	);
	const status = await eventually(
		() => peerStatus("1" as ConversationKey),
		(now) =>
			now.results.some(
				(row) => row.requestId === `projects:intercom:1:retry-wait:${beta.conversation}` && row.state === "failed",
			),
	);
	const row = status.results.find((one) => one.requestId === `projects:intercom:1:retry-wait:${beta.conversation}`)!;
	assert.match(row.reason ?? "", /waiting/);
	const transcript = await transcriptOf(beta.conversation);
	assert.doesNotMatch(transcript, /Should not wake a waiting thread/);
});

it("serializes concurrent sends for one executing slot and reserves atomically", async () => {
	await makeProject();
	const beta = await spawnThread("Beta", "Wait.");
	const gamma = await spawnThread("Gamma", "Wait.");
	const projectList = await asOwner(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: ProjectKind.name, from: "" });
		return (await until(list.list, ({ rows }) => rows.length > 0, within("the project row", ctx))).rows;
	});
	const projectId = idOf(ProjectKind, projectList[0]!)!;
	const mainAuthor = {
		kind: "conversation" as const,
		conversation: "1" as ConversationKey,
		name: "main",
		main: true as const,
	};
	const enqueueOne = (to: string, target: ConversationKey, batch: string) =>
		t.host.root(
			async (ctx) => {
				const store = await ctx.get(IntercomService, {});
				return await store.enqueue(
					{
						session: h.session,
						project: projectId as unknown as string,
						batch,
						sender: "1" as ConversationKey,
						senderName: "main",
						author: mainAuthor,
						text: `Wake ${to} once`,
						targets: [{ to, target, refusal: null, wakes: true }],
						maxExecuting: 1,
						executingBase: 0,
					},
					ctx,
				);
			},
			context,
			{ principal: { kind: "server" } },
		);
	const [first, second] = await Promise.all([
		enqueueOne("Beta", beta.conversation, "intercom:1:concurrent-beta"),
		enqueueOne("Gamma", gamma.conversation, "intercom:1:concurrent-gamma"),
	]);
	const states = [first.results[0]!.state, second.results[0]!.state].sort();
	assert.deepEqual(states, ["queued", "refused"], "only one concurrent idle wake takes the single slot");
	const refused = [first, second].find((out) => out.results[0]!.state === "refused")!;
	assert.match(refused.results[0]!.reason ?? "", /executing limit/);
});

it("authenticates the remote boundary: forged sender, cross-session and due body exposure", async () => {
	await makeProject();
	const beta = await spawnThread("Beta", "Wait for auth checks.");
	const projectList = await asOwner(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: ProjectKind.name, from: "" });
		return (await until(list.list, ({ rows }) => rows.length > 0, within("the project row", ctx))).rows;
	});
	const projectId = idOf(ProjectKind, projectList[0]!)!;
	const mainAuthor = {
		kind: "conversation" as const,
		conversation: "1" as ConversationKey,
		name: "main",
		main: true as const,
	};
	// Wait until the worker's project part has bound its intercom secret.
	await eventually(
		async () => {
			try {
				return await h.host.root(
					async (ctx) => {
						const intercom = await ctx.get(Intercom, { session: h.session });
						try {
							await intercom.send(
								{
									project: projectId as unknown as string,
									sender: "1" as ConversationKey,
									senderToken: "forged-token",
									op: "auth-probe",
									to: ["Beta"],
									text: "forged",
								},
								ctx,
							);
							return "accepted";
						} catch (error) {
							return String(error);
						}
					},
					context,
					{ principal: { kind: "worker", session: h.session } },
				);
			} catch (error) {
				return String(error);
			}
		},
		(text) => /sender capability does not match/.test(text),
	);
	// With a bound worker incarnation, a forged sender token is rejected through the remote itself.
	const forged = await h.host.root(
		async (ctx) => {
			const intercom = await ctx.get(Intercom, { session: h.session });
			try {
				await intercom.send(
					{
						project: projectId as unknown as string,
						sender: "1" as ConversationKey,
						senderToken: "forged-token",
						op: "auth-forged",
						to: ["Beta"],
						text: "forged body",
					},
					ctx,
				);
				return "accepted";
			} catch (error) {
				return String(error);
			}
		},
		context,
		{ principal: { kind: "worker", session: h.session } },
	);
	assert.match(forged, /sender capability does not match the sender/);
	const rowsAfterForged = await peerStatus("1" as ConversationKey);
	assert.equal(rowsAfterForged.results.length, 0, "no row was created by the forged send");
	// A local server-host call posing as the worker is refused by incarnation.
	const local = await t.host.root(
		async (ctx) => {
			const intercom = await ctx.get(Intercom, { session: h.session });
			try {
				await intercom.send(
					{
						project: projectId as unknown as string,
						sender: "1" as ConversationKey,
						senderToken: "forged-token",
						op: "auth-local",
						to: ["Beta"],
						text: "local forged body",
					},
					ctx,
				);
				return "accepted";
			} catch (error) {
				return String(error);
			}
		},
		context,
		{ principal: { kind: "worker", session: h.session } },
	);
	assert.match(local, /must come from the session's worker/);
	// Another session's worker principal is refused at admission.
	await assert.rejects(
		t.host.root(
			async (ctx) => {
				const intercom = await ctx.get(Intercom, { session: h.session });
				return await intercom.status({ sender: "1" as ConversationKey, senderToken: "forged-token" }, ctx);
			},
			context,
			{ principal: { kind: "worker", session: "other-session" as never } },
		),
	);
	// Pending bodies are never exposed by due without the retry capability.
	await t.host.root(
		async (ctx) => {
			const store = await ctx.get(IntercomService, {});
			await store.enqueue(
				{
					session: h.session,
					project: projectId as unknown as string,
					batch: "intercom:1:due-secret",
					sender: "1" as ConversationKey,
					senderName: "main",
					author: mainAuthor,
					text: "SECRET_DUE_BODY",
					targets: [{ to: "Beta", target: beta.conversation, refusal: null, wakes: false }],
					maxExecuting: 0,
					executingBase: 0,
				},
				ctx,
			);
		},
		context,
		{ principal: { kind: "server" } },
	);
	const dueError = await h.host.root(
		async (ctx) => {
			const intercom = await ctx.get(Intercom, { session: h.session });
			try {
				await intercom.due(
					{ project: projectId as unknown as string, limit: 10, retryToken: "forged-retry-token" },
					ctx,
				);
				return "leaked";
			} catch (error) {
				return String(error);
			}
		},
		context,
		{ principal: { kind: "worker", session: h.session } },
	);
	assert.match(dueError, /retry capability does not match/);
	assert.doesNotMatch(dueError, /SECRET_DUE_BODY/);
	assert.deepEqual(h.errors, []);
});

it("revalidates a pending same-body replay and does not wake a waiting or review-ready recipient", async () => {
	// Keep the worker retry pass slow so this test exercises the tool replay/claim path deterministically.
	process.env.PROJECT_ORCHESTRATOR_INTERCOM_RETRY_MS = "10000";
	const thing = await makeProject();
	const beta = await spawnThread("Beta", "Wait for replay check.");
	const gamma = await spawnThread("Gamma", "Wait for replay check.");
	await writeProject(thing, async (write, ctx) => {
		await write.setNote({ conversation: beta.conversation, line: "Waiting on a build", status: "waiting" }, ctx);
		await write.setNote({ conversation: gamma.conversation, line: "Ready for review", status: "ready" }, ctx);
	});
	await h.held(
		thing as never,
		({ ref }) => {
			const outputs = (ref as { outputs?: { value: Record<string, { status?: string }> } }).outputs?.value;
			return outputs?.[beta.conversation]?.status === "waiting" && outputs?.[gamma.conversation]?.status === "ready";
		},
		context,
	);
	const projectList = await asOwner(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: ProjectKind.name, from: "" });
		return (await until(list.list, ({ rows }) => rows.length > 0, within("the project row", ctx))).rows;
	});
	const projectId = idOf(ProjectKind, projectList[0]!)!;
	const mainAuthor = {
		kind: "conversation" as const,
		conversation: "1" as ConversationKey,
		name: "main",
		main: true as const,
	};
	await t.host.root(
		async (ctx) => {
			const store = await ctx.get(IntercomService, {});
			for (const [batch, name, target, text] of [
				["intercom:1:replay-wait", "Beta", beta.conversation, "Same waiting body"],
				["intercom:1:replay-ready", "Gamma", gamma.conversation, "Same ready body"],
			] as const) {
				await store.enqueue(
					{
						session: h.session,
						project: projectId as unknown as string,
						batch,
						sender: "1" as ConversationKey,
						senderName: "main",
						author: mainAuthor,
						text,
						targets: [{ to: name, target, refusal: null, wakes: true }],
						maxExecuting: 0,
						executingBase: 0,
					},
					ctx,
				);
			}
		},
		context,
		{ principal: { kind: "server" } },
	);
	h.respond([
		script(
			'const out = {}; out.wait = await tools.apo__project_orchestrator__project__intercom_send({ to: ["Beta"], text: "Same waiting body", request_id: "replay-wait" }); out.ready = await tools.apo__project_orchestrator__project__intercom_send({ to: ["Gamma"], text: "Same ready body", request_id: "replay-ready" }); return out;',
		),
		fauxAssistantMessage([fauxText("ok")]),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await h.ask("Replay while blocked.", context)).status, "done");
	const out = lastOutput<{
		readonly wait: { readonly results: readonly { readonly state: string; readonly reason: string | null }[] };
		readonly ready: { readonly results: readonly { readonly state: string; readonly reason: string | null }[] };
	}>();
	assert.equal(out.wait.results[0]?.state, "failed");
	assert.match(out.wait.results[0]?.reason ?? "", /waiting/);
	assert.equal(out.ready.results[0]?.state, "failed");
	assert.match(out.ready.results[0]?.reason ?? "", /ready for review/);
	const betaTranscript = await transcriptOf(beta.conversation);
	const gammaTranscript = await transcriptOf(gamma.conversation);
	assert.doesNotMatch(betaTranscript, /Same waiting body/);
	assert.doesNotMatch(gammaTranscript, /Same ready body/);
	const status = await peerStatus("1" as ConversationKey);
	assert.equal(status.results.find((row) => row.to === "Beta")?.state, "failed");
	assert.equal(status.results.find((row) => row.to === "Gamma")?.state, "failed");
});

it("rechecks retry capacity per item after an ack releases the first wake slot at maxExecuting 1", async () => {
	await makeProject();
	const beta = await spawnThread("Beta", "Wait.");
	const gamma = await spawnThread("Gamma", "Wait.");
	const projectList = await asOwner(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: ProjectKind.name, from: "" });
		return (await until(list.list, ({ rows }) => rows.length > 0, within("the project row", ctx))).rows;
	});
	const projectId = idOf(ProjectKind, projectList[0]!)!;
	const mainAuthor = {
		kind: "conversation" as const,
		conversation: "1" as ConversationKey,
		name: "main",
		main: true as const,
	};
	const pending = await t.host.root(
		async (ctx) => {
			const store = await ctx.get(IntercomService, {});
			const first = await store.enqueue(
				{
					session: h.session,
					project: projectId as unknown as string,
					batch: "intercom:1:sweep-cap-beta",
					sender: "1" as ConversationKey,
					senderName: "main",
					author: mainAuthor,
					text: "First wake",
					targets: [{ to: "Beta", target: beta.conversation, refusal: null, wakes: true }],
					maxExecuting: 0,
					executingBase: 0,
				},
				ctx,
			);
			const second = await store.enqueue(
				{
					session: h.session,
					project: projectId as unknown as string,
					batch: "intercom:1:sweep-cap-gamma",
					sender: "1" as ConversationKey,
					senderName: "main",
					author: mainAuthor,
					text: "Second wake",
					targets: [{ to: "Gamma", target: gamma.conversation, refusal: null, wakes: true }],
					maxExecuting: 0,
					executingBase: 0,
				},
				ctx,
			);
			return { firstId: first.results[0]!.id!, secondId: second.results[0]!.id! };
		},
		context,
		{ principal: { kind: "server" } },
	);
	await t.host.root(
		async (ctx) => {
			const store = await ctx.get(IntercomService, {});
			const claimed = await store.claimRetry(
				{
					session: h.session,
					id: pending.firstId,
					eligible: true,
					reason: null,
					wakes: true,
					maxExecuting: 1,
					executingBase: 0,
				},
				ctx,
			);
			assert.equal(claimed.ok, true);
			await store.ack({ session: h.session, sender: "1" as ConversationKey, id: pending.firstId }, ctx);
			// Fresh snapshot after the first thread starts: one executing slot is now busy.
			const second = await store.claimRetry(
				{
					session: h.session,
					id: pending.secondId,
					eligible: true,
					reason: null,
					wakes: true,
					maxExecuting: 1,
					executingBase: 1,
				},
				ctx,
			);
			assert.equal(second.ok, false, "a second idle wake must not reuse the released slot from a stale snapshot");
			assert.equal(second.state, "queued");
			assert.match(second.reason ?? "", /executing limit/);
		},
		context,
		{ principal: { kind: "server" } },
	);
	const status = await peerStatus("1" as ConversationKey);
	assert.equal(status.results.find((row) => row.requestId?.includes("sweep-cap-beta"))?.state, "admitted");
	assert.equal(status.results.find((row) => row.requestId?.includes("sweep-cap-gamma"))?.state, "queued");
});

it("migrates intercom document v1–v3 to v4 preserving wake reservations, binding, replay identity and hold deadlines", async () => {
	const { migrateIntercomDoc } = await import("../src/server/intercom.ts");
	const v2 = migrateIntercomDoc(
		{
			messages: [
				{ id: "intercom:1:op:2", batch: "intercom:1:op", bodyHash: "abc123", sender: "1", state: "refused" },
			],
			wakeReservations: [{ target: "2", rows: ["intercom:1:op:2"], at: 10, expiresAt: 20 }],
			worker: { incarnation: "inc", secret: "sec" },
		},
		2,
	);
	assert.equal(v2.replay["intercom:1:op"]?.bodyHash, "abc123");
	assert.equal(v2.replay["intercom:1:op"]?.sender, "1");
	assert.equal(v2.wakeReservations.length, 1);
	assert.equal(v2.worker?.secret, "sec");
	// Real v3 shape: an admitted hold was rows:[] plus expiresAt, without heldUntil.
	const v3 = migrateIntercomDoc(
		{
			messages: [],
			wakeReservations: [{ target: "2", rows: [], at: 10, expiresAt: 99 }],
			replay: { "intercom:1:v3": { sender: "1", bodyHash: "h3", at: 3 } },
			worker: { incarnation: "inc3", secret: "sec3" },
		},
		3,
	);
	assert.equal(v3.wakeReservations[0]?.heldUntil, 99, "v3 empty-row hold deadline seeds heldUntil");
	assert.equal(v3.replay["intercom:1:v3"]?.bodyHash, "h3");
	assert.equal(v3.worker?.secret, "sec3");
	const v1 = migrateIntercomDoc(
		{
			messages: [
				{ id: "intercom:1:old:2", batch: "intercom:1:old", textHash: "oldhash", sender: "1", state: "pending" },
			],
		},
		1,
	);
	assert.equal(v1.messages[0]?.bodyHash, "oldhash");
	assert.equal(v1.messages[0]?.wakes, false);
	assert.equal(v1.replay["intercom:1:old"]?.bodyHash, "oldhash");
	assert.deepEqual(v1.wakeReservations, []);

	// Version 1 pending text recomputes the exact body hash, so an identical retry after migration matches.
	const v1Text = migrateIntercomDoc(
		{
			messages: [
				{
					id: "intercom:1:txt:3",
					batch: "intercom:1:txt",
					sender: "1",
					target: "3",
					targetName: "Beta",
					text: "Hello   World",
					textHash: "normalized-old-hash",
					state: "pending",
					createdAt: 1,
				},
			],
		},
		1,
	);
	assert.notEqual(v1Text.messages[0]?.bodyHash, "normalized-old-hash");
	const { enqueueIntercomBatch } = await import("../src/shared/intercom.ts");
	const mainAuthor = {
		kind: "conversation" as const,
		conversation: "1" as ConversationKey,
		name: "main",
		main: true as const,
	};
	const retried = enqueueIntercomBatch(
		v1Text.messages,
		[],
		{
			project: "p",
			batch: "intercom:1:txt",
			sender: "1" as ConversationKey,
			senderName: "main",
			author: mainAuthor,
			text: "Hello   World",
			targets: [{ to: "Beta", target: "3" as ConversationKey, refusal: null, wakes: false }],
			maxExecuting: 0,
			executingBase: 0,
		},
		2,
		undefined,
		v1Text.replay,
	);
	assert.ok(retried.ok, retried.ok ? "" : retried.error);
	if (retried.ok) {
		assert.equal(retried.changed, false);
		assert.equal(retried.results[0]?.state, "queued");
	}

	// The migrated v3 hold blocks a second target until expiry or busy observation, not dropped on load.
	const v3Request = (batch: string, observedBusy?: ConversationKey[]) => ({
		project: "p",
		batch,
		sender: "1" as ConversationKey,
		senderName: "main",
		author: mainAuthor,
		text: `Wake ${batch}`,
		targets: [{ to: "Beta", target: "3" as ConversationKey, refusal: null, wakes: true }],
		maxExecuting: 1,
		executingBase: 0,
		...(observedBusy === undefined ? {} : { observedBusy }),
	});
	const blockedByV3Hold = enqueueIntercomBatch(
		v3.messages,
		v3.wakeReservations,
		v3Request("intercom:1:v3-blocked"),
		50,
	);
	assert.ok(blockedByV3Hold.ok);
	if (!blockedByV3Hold.ok) return;
	assert.equal(blockedByV3Hold.results[0]?.state, "refused");
	assert.match(blockedByV3Hold.results[0]?.reason ?? "", /executing limit/);
	// Busy observation releases the migrated hold (the busy count now covers the slot).
	const afterObservedBusy = enqueueIntercomBatch(
		v3.messages,
		v3.wakeReservations,
		v3Request("intercom:1:v3-busy", ["2" as ConversationKey]),
		51,
		{},
		{},
	);
	assert.ok(afterObservedBusy.ok);
	if (!afterObservedBusy.ok) return;
	assert.equal(afterObservedBusy.results[0]?.state, "queued");
	assert.equal(afterObservedBusy.wakeReservations.length, 1);
	assert.equal(afterObservedBusy.wakeReservations[0]?.target, "3");
	// Past the migrated deadline the hold expires and the target may be queued.
	const afterExpiry = enqueueIntercomBatch(v3.messages, v3.wakeReservations, v3Request("intercom:1:v3-expired"), 100);
	assert.ok(afterExpiry.ok);
	if (!afterExpiry.ok) return;
	assert.equal(afterExpiry.results[0]?.state, "queued");
});

it("holds a delivered wake slot until busy is observed: real worker inventory never wakes two idle targets at maxExecuting 1", async () => {
	process.env.PROJECT_ORCHESTRATOR_INTERCOM_WAKE_GRACE_MS = "60000";
	const thing = await makeProject();
	const beta = await spawnThread("Beta", "Wait for the first wake.");
	const gamma = await spawnThread("Gamma", "Wait for a blocked wake.");
	await asOwner(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			await withTicks(project, "edit")!.setExecutingLimit!({ limit: 1 }, ctx);
		} finally {
			project.release();
		}
	});
	await h.held(
		thing as never,
		({ ref }) => (ref as { maxExecuting?: { value: number } }).maxExecuting?.value === 1,
		context,
	);
	const projectList = await asOwner(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: ProjectKind.name, from: "" });
		return (await until(list.list, ({ rows }) => rows.length > 0, within("the project row", ctx))).rows;
	});
	const projectId = idOf(ProjectKind, projectList[0]!)!;
	const mainAuthor = {
		kind: "conversation" as const,
		conversation: "1" as ConversationKey,
		name: "main",
		main: true as const,
	};
	await t.host.root(
		async (ctx) => {
			const store = await ctx.get(IntercomService, {});
			await store.enqueue(
				{
					session: h.session,
					project: projectId as unknown as string,
					batch: "intercom:1:real-cap-beta",
					sender: "1" as ConversationKey,
					senderName: "main",
					author: mainAuthor,
					text: "First real wake",
					targets: [{ to: "Beta", target: beta.conversation, refusal: null, wakes: true }],
					maxExecuting: 0,
					executingBase: 0,
				},
				ctx,
			);
			await store.enqueue(
				{
					session: h.session,
					project: projectId as unknown as string,
					batch: "intercom:1:real-cap-gamma",
					sender: "1" as ConversationKey,
					senderName: "main",
					author: mainAuthor,
					text: "Second real wake",
					targets: [{ to: "Gamma", target: gamma.conversation, refusal: null, wakes: true }],
					maxExecuting: 0,
					executingBase: 0,
				},
				ctx,
			);
		},
		context,
		{ principal: { kind: "server" } },
	);
	h.respond([fauxAssistantMessage([fauxText("ok")]), fauxAssistantMessage([fauxText("ok")])]);
	await eventually(
		() => peerStatus("1" as ConversationKey),
		(now) => now.results.some((row) => row.requestId?.includes("real-cap-beta") && row.state === "admitted"),
	);
	await new Promise((resolve) => setTimeout(resolve, 400));
	const status = await peerStatus("1" as ConversationKey);
	const gammaRow = status.results.find((row) => row.requestId?.includes("real-cap-gamma"))!;
	assert.notEqual(
		gammaRow.state,
		"admitted",
		"the second idle target must not be woken while the held commitment is live",
	);
	assert.match(gammaRow.reason ?? "", /executing limit/);
	const betaTranscript = await eventually(
		() => transcriptOf(beta.conversation),
		(text) => text.includes("First real wake"),
	);
	assert.doesNotMatch(betaTranscript, /Second real wake/);
	const gammaTranscript = await transcriptOf(gamma.conversation);
	assert.doesNotMatch(gammaTranscript, /Second real wake/);
});

it("server sweep with real inventory at maxExecuting 1 never claims both idle rows", async () => {
	// Slow the worker retry pass so the server sweep alone drives the two-row capacity check.
	process.env.PROJECT_ORCHESTRATOR_INTERCOM_RETRY_MS = "10000";
	process.env.PROJECT_ORCHESTRATOR_INTERCOM_WAKE_GRACE_MS = "60000";
	const thing = await makeProject();
	const beta = await spawnThread("Beta", "Wait.");
	const gamma = await spawnThread("Gamma", "Wait.");
	await asOwner(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			await withTicks(project, "edit")!.setExecutingLimit!({ limit: 1 }, ctx);
		} finally {
			project.release();
		}
	});
	await h.held(
		thing as never,
		({ ref }) => (ref as { maxExecuting?: { value: number } }).maxExecuting?.value === 1,
		context,
	);
	const projectList = await asOwner(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: ProjectKind.name, from: "" });
		return (await until(list.list, ({ rows }) => rows.length > 0, within("the project row", ctx))).rows;
	});
	const projectId = idOf(ProjectKind, projectList[0]!)!;
	const mainAuthor = {
		kind: "conversation" as const,
		conversation: "1" as ConversationKey,
		name: "main",
		main: true as const,
	};
	let betaId = "";
	let gammaId = "";
	await t.host.root(
		async (ctx) => {
			const store = await ctx.get(IntercomService, {});
			const betaEnqueued = await store.enqueue(
				{
					session: h.session,
					project: projectId as unknown as string,
					batch: "intercom:1:sweep-real-beta",
					sender: "1" as ConversationKey,
					senderName: "main",
					author: mainAuthor,
					text: "Sweep first",
					targets: [{ to: "Beta", target: beta.conversation, refusal: null, wakes: true }],
					maxExecuting: 0,
					executingBase: 0,
				},
				ctx,
			);
			betaId = betaEnqueued.results[0]!.id!;
			const gammaEnqueued = await store.enqueue(
				{
					session: h.session,
					project: projectId as unknown as string,
					batch: "intercom:1:sweep-real-gamma",
					sender: "1" as ConversationKey,
					senderName: "main",
					author: mainAuthor,
					text: "Sweep second",
					targets: [{ to: "Gamma", target: gamma.conversation, refusal: null, wakes: true }],
					maxExecuting: 0,
					executingBase: 0,
				},
				ctx,
			);
			gammaId = gammaEnqueued.results[0]!.id!;
		},
		context,
		{ principal: { kind: "server" } },
	);
	await t.host.root(async (ctx) => await sweepPass(ctx), context, { principal: { kind: "server" } });
	const beforeAck = await peerStatus("1" as ConversationKey);
	const betaBefore = beforeAck.results.find((row) => row.requestId?.includes("sweep-real-beta"))!;
	const gammaBefore = beforeAck.results.find((row) => row.requestId?.includes("sweep-real-gamma"))!;
	assert.notEqual(
		betaBefore.state,
		"admitted",
		"the test harness server sweep cannot deliver through its phantom worker",
	);
	assert.match(gammaBefore.reason ?? "", /executing limit/);
	// A real server-side success acknowledgement now keeps its held capacity commitment even though the busy report
	// has not arrived: real inventory still shows both threads idle.
	await t.host.root(
		async (ctx) => {
			const store = await ctx.get(IntercomService, {});
			await store.ack({ session: h.session, sender: "1" as ConversationKey, id: betaId }, ctx);
			const { readSessionAgents, readServerProjectState, sourceOf } = await import("../src/server/intercom.ts");
			const { intercomBusyKeys, intercomExecutingBase, intercomWakeFor } = await import("../src/shared/intercom.ts");
			const agents = await readSessionAgents(h.session, ctx);
			assert.ok(agents !== undefined);
			const projectState = await readServerProjectState(h.session, projectId as unknown as string, ctx);
			const source = sourceOf(agents!, "1" as ConversationKey, projectState, Date.now());
			assert.deepEqual(intercomBusyKeys(source), [], "the busy report has not arrived yet");
			const wake = intercomWakeFor(source, gamma.conversation);
			const retry = await store.claimRetry(
				{
					session: h.session,
					sender: "1" as ConversationKey,
					id: gammaId,
					eligible: wake.eligible,
					reason: wake.reason,
					wakes: wake.wakes,
					observedBusy: intercomBusyKeys(source),
					maxExecuting: source.maxExecuting,
					executingBase: intercomExecutingBase(source),
				},
				ctx,
			);
			assert.equal(retry.ok, false, "the held commitment blocks a second idle wake before busy is reported");
			assert.match(retry.reason ?? "", /executing limit/);
		},
		context,
		{ principal: { kind: "server" } },
	);
	const status = await peerStatus("1" as ConversationKey);
	assert.equal(status.results.find((row) => row.requestId?.includes("sweep-real-beta"))?.state, "admitted");
	assert.notEqual(status.results.find((row) => row.requestId?.includes("sweep-real-gamma"))?.state, "admitted");
});
