// The plugin where it runs: a real session's worker, an agent and its subagent on a faux model of 128 thousand tokens
// (first reminder at 70 thousand, then every 7), the owner's switch, a restart.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, idOf, until, withTicks } from "@earendil-works/pi-roam/v1";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import {
	type AssistantMessage,
	type Conversation,
	type EntryRecord,
	fauxAssistantMessage,
	fauxToolCall,
} from "@earendil-works/pi-roam/v1/worker";
import type { HeldThing } from "@earendil-works/pi-roam/v1/worker/harness";
import { ReminderKind, type Settings, type SomeSettings } from "../contract.ts";
import { ReminderEntry } from "../entry.ts";
import type { ReminderData } from "../reminder.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
// The built-in subagents, loaded into the test's worker too.
const PI = "/@earendil-works/pi-roam/";
const entry = fileURLToPath(import.meta.resolve("@earendil-works/pi-roam/v1"));
const BUILT_IN = (name: string) => `${entry.slice(0, entry.lastIndexOf(PI) + PI.length)}plugins/${name}`;
const SUBAGENTS = BUILT_IN("subagents");
const CONTEXT_TOOLS = BUILT_IN("context");

type ReminderRef = HeldThing<typeof ReminderKind>["ref"];

let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT, SUBAGENTS, CONTEXT_TOOLS], settings: "agent thing" }, context);
	await change({ handoff: "self" });
	await held(({ handoff }) => handoff === "self");
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

const script = (code: string) => fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" });
/** A step that fills the context by so many tokens. */
const grow = (tokens: number): AssistantMessage => script(`return 1; // ${"p".repeat(tokens * 4)}`);
const say = (text: string) => fauxAssistantMessage(text);

async function change(settings: SomeSettings) {
	await t.host.root(
		async (ctx) => {
			const one = await ctx.get(OneThing, { kind: ReminderKind.name });
			const thing = await until(one.thing, (id) => id !== "", within("the reminder", ctx));
			const workspace = await (await ctx.get(Things, {})).pi({}, ctx);
			const ref = await ctx.get(ReminderKind.contract, {
				workspace,
				thing: idOf(ReminderKind, { thing, kind: ReminderKind.name })!,
			});
			await withTicks(ref, "edit")!.set(settings, ctx);
		},
		context,
		{ principal: await owner(t, context) },
	);
}

/** Waits until the agents hold the settings as changed. */
async function held(as: (settings: Settings) => boolean) {
	const one = await t.host.root(async (ctx) => {
		const { thing } = await ctx.get(OneThing, { kind: ReminderKind.name });
		return until(thing, (id) => id !== "", within("the reminder", ctx));
	}, context);
	await h.held(
		one,
		({ ref }) => {
			const read = withTicks(ref as never as ReminderRef, "read");
			return read !== undefined && as(read.settings.value);
		},
		within("the change", context),
	);
	// The part is given again a moment after its value.
	await new Promise((done) => setTimeout(done, 200));
}

const said = async (conversation: Conversation): Promise<EntryRecord[]> =>
	(await conversation.entries({ order: "ascending" }, 300, undefined, context)).items.filter(
		({ kind }) => kind === ReminderEntry.kind,
	);
const main = async () => (await h.harness(context)).durable.root(context);
const textOf = (entry: EntryRecord) => JSON.stringify(entry.model);

it("tells the main agent to hand off by itself, once a mark, in words marked as nobody's, also after a restart", async () => {
	h.respond([grow(71_000), grow(100), say("ok")]);
	assert.equal((await h.ask("go", context)).status, "done");
	const [first, ...more] = await said(await main());
	assert.deepEqual(more, []);
	assert.equal((first!.data as ReminderData).mark, 70_000);
	assert.match(textOf(first!), /<sender kind=\\"plugin\\"/);
	assert.match(
		textOf(first!),
		/Automatic reminder: your context.*by your own memory rules.*Once it is saved, not before, call handoff yourself\. The owner of this Pi allowed/,
	);
	await h.restart(context);
	h.respond([grow(100), say("ok")]);
	assert.equal((await h.ask("go", context)).status, "done");
	assert.equal((await said(await main())).length, 1);
});

/** Everything the subagents were told; their conversations come a few ids after the root's. */
async function saidToSubagents() {
	const { durable } = await h.harness(context);
	const root = await main();
	const all: { conversation: Conversation; entry: EntryRecord }[] = [];
	for (let id = 2; id < 120; id++) {
		const conversation = await durable.conversation(id as never, context).catch(() => undefined);
		if (conversation === undefined || conversation.id === root.id) continue;
		all.push(...(await said(conversation)).map((entry) => ({ conversation, entry })));
	}
	return all;
}
const SPAWN = 'return await tools.pi__subagents__tools__spawn({ name: "sub", task: "dig", once: true });';

it("has a subagent hand off by itself, and its report still comes; its main agent is told nothing", async () => {
	h.respond([
		script(SPAWN),
		grow(71_000),
		fauxAssistantMessage([fauxToolCall("handoff", { text: "carry on digging" })], { stopReason: "toolUse" }),
		say("dug it all"),
		say("ok"),
	]);
	assert.equal((await h.ask("go", context)).status, "done");
	assert.deepEqual(await said(await main()), []);
	const [only, ...more] = await saidToSubagents();
	assert.deepEqual(more, []);
	assert.match(
		textOf(only!.entry),
		/Automatic reminder: your .*If your task is done, .*call handoff yourself.*allowed/,
	);
	assert.equal((only!.entry.data as ReminderData).permits, true);
	// Its fresh context has the handoff and no reminder, and the main agent its report.
	const { head, messages } = await only!.conversation.context(context);
	assert.ok(head !== undefined, "a fresh context");
	assert.match(JSON.stringify(messages), /carry on digging/);
	assert.doesNotMatch(JSON.stringify(messages), /Automatic reminder/);
	assert.match(JSON.stringify((await (await main()).context(context)).messages), /dug it all/);
});

it("has a subagent hand in its report where the owner is asked first", async () => {
	await change({ handoff: "ask" });
	await held(({ handoff }) => handoff === "ask");
	h.respond([script(SPAWN), grow(71_000), grow(100), say("dug"), say("ok")]);
	assert.equal((await h.ask("go", context)).status, "done");
	assert.deepEqual(await said(await main()), []);
	const [only, ...more] = await saidToSubagents();
	assert.deepEqual(more, []);
	assert.match(
		textOf(only!.entry),
		/Automatic reminder, not a person's words: .*Hand in your report.*and end\. This permits nothing/,
	);
	assert.doesNotMatch(textOf(only!.entry), /call handoff|allowed/);
});

it("puts the reminder before the next task, which its words let the agent do", async () => {
	// The final answer itself passes the mark, so what it leaves is read with the next task alone.
	h.respond([grow(69_900), say("y".repeat(4_000)), say("ok")]);
	await h.ask("first", context);
	assert.equal((await h.ask("the next task", context)).status, "done");
	const all = JSON.stringify((await (await main()).context(context)).messages);
	const [reminder, task] = [all.indexOf("Automatic reminder"), all.indexOf("the next task")];
	assert.ok(reminder !== -1 && reminder < task, `${reminder} ${task}`);
	assert.match(all, /A new task given after this reminder is fine/);
});

it("asks the person first where its owner chose so", async () => {
	await change({ handoff: "ask" });
	await held(({ handoff }) => handoff === "ask");
	h.respond([grow(71_000), say("ok")]);
	await h.ask("go", context);
	const [only] = await said(await main());
	assert.match(textOf(only!), /not a person's words.*Ask the person in one line.*end your turn.*This permits nothing/);
	assert.doesNotMatch(textOf(only!), /allowed|call handoff/);
});

it("hands off by itself where it is told to, and the fresh context has no reminder", async () => {
	h.respond([
		grow(71_000),
		fauxAssistantMessage([fauxToolCall("handoff", { text: "carry on" })], { stopReason: "toolUse" }),
		say("ok"),
	]);
	assert.equal((await h.ask("go", context)).status, "done");
	const { head, messages } = await (await main()).context(context);
	assert.ok(head !== undefined, "a fresh context");
	assert.match(JSON.stringify(messages), /carry on/);
	assert.doesNotMatch(JSON.stringify(messages), /Automatic reminder/);
});

it("follows the owner's switch and marks at once", async () => {
	await change({ on: false });
	await held(({ on }) => !on);
	h.respond([grow(71_000), say("ok")]);
	await h.ask("go", context);
	assert.deepEqual(await said(await main()), []);
	await change({ on: true });
	await held(({ on }) => on);
	h.respond([grow(100), say("ok")]);
	await h.ask("go", context);
	assert.equal((await said(await main())).length, 1);
});

it("follows the nearest reminder: one of the session's own instead of the one above", async () => {
	await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "agent", session: h.session } as const;
		const input = { smallFirst: 20_000, largeFirst: 20_000, largeStep: 5_000 };
		await makeThing(things, ReminderKind, { workspace: h.workspace, name: "Own", input, by }, ctx);
	}, context);
	await new Promise((done) => setTimeout(done, 1000));
	h.respond([grow(30_000), say("ok")]);
	assert.equal((await h.ask("go", context)).status, "done");
	const [only, ...more] = await said(await main());
	assert.deepEqual(more, []);
	assert.ok((only!.data as ReminderData).mark < 70_000);
	// Made by no owner, it permits nothing, though the one above does.
	assert.match(textOf(only!), /This permits nothing/);
});
