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
import { ProjectKind } from "../contract.ts";
import { IntercomService } from "../src/server/intercom.ts";
import { pass as sweepPass } from "../src/sweep.ts";
import { installed, pluginCopy } from "./plugin-copy.ts";

let t: TestServer;
let h: TestHarness;
let copy: Awaited<ReturnType<typeof pluginCopy>>;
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
					targets: [{ to: "Beta", target: beta.conversation, refusal: null }],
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
