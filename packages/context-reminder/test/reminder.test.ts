// The hooks on Durable itself, with windows of a million and of 250 thousand tokens.

import assert from "node:assert/strict";
import { it } from "node:test";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { type AssistantMessage, MemoryStorage } from "@earendil-works/pi-roam/v1/worker";
import type { ReminderData } from "../reminder.ts";
import { bench, context, folder, KIND, MILLION, QUARTER, reminders } from "./bench.ts";

const K = 1000;
/** Pi's own compaction off, where a test wants to pass every mark. */
const WHOLE = { compaction: { enabled: false } };
const answers = (entries: readonly { readonly model?: readonly { readonly role: string }[] }[]) =>
	entries.flatMap(({ model }) => (model ?? []).filter(({ role }) => role === "assistant") as AssistantMessage[]);

it("reminds at 250 and every 50 thousand of a million, each once, at the end of the conversation", async () => {
	const b = await bench(new MemoryStorage());
	await b.run([
		{ grow: 240 * K },
		{ grow: 2 * K },
		{ grow: 20 * K },
		{ grow: 10 * K },
		{ grow: 40 * K },
		{ say: "ok" },
	]);
	assert.deepEqual(await b.marks(), [250 * K, 300 * K]);
	assert.deepEqual(b.asked.map(reminders), [0, 0, 0, 1, 1, 2]);
	// The next run remembers both and gets no third.
	await b.run([{ say: "ok" }]);
	assert.equal(reminders(b.asked.at(-1)!), 2);
	// Every request reads all of the one before it from the cache: nothing before the end changed.
	const used = answers(await b.kept()).map(({ usage }) => usage);
	for (let at = 1; at < used.length; at++) {
		const before = used[at - 1]!;
		assert.ok(used[at]!.cacheRead >= before.cacheRead + before.cacheWrite - 1, `request ${at}`);
	}
	assert.deepEqual([b.failures, b.reports], [[], []]);
	await b.harness.close(context);
});

it("skips to the highest mark when one result passes several", async () => {
	const b = await bench(new MemoryStorage());
	await b.run([{ grow: 410 * K }, { say: "ok" }]);
	assert.deepEqual(await b.marks(), [400 * K]);
	await b.harness.close(context);
});

it("reminds at 190, 205, 220 and 235 thousand of 250", async () => {
	const b = await bench(new MemoryStorage(), { model: QUARTER, settings: WHOLE });
	await b.run([{ grow: 180 * K }, ...Array.from({ length: 11 }, () => ({ grow: 5 * K })), { say: "ok" }]);
	assert.deepEqual(await b.marks(), [190 * K, 205 * K, 220 * K, 235 * K]);
	await b.harness.close(context);
});

it("comes before Pi compacts by itself, and counts again after it", async () => {
	const b = await bench(new MemoryStorage(), { model: QUARTER });
	await b.run([
		{ grow: 180 * K },
		{ grow: 12 * K },
		{ grow: 1 * K },
		{ grow: 15 * K },
		{ grow: 1 * K },
		{ say: "ok" },
	]);
	const kinds = (await b.kept()).map(({ kind }) => kind);
	const first = kinds.indexOf(KIND);
	const compacted = (await b.kept()).findIndex(({ head }) => head !== undefined);
	assert.ok(first !== -1 && compacted !== -1 && first < compacted, kinds.join());
	const before = await b.marks();
	await b.run([{ grow: 185 * K }, { say: "ok" }]);
	assert.deepEqual((await b.marks()).slice(before.length), [190 * K]);
	await b.harness.close(context);
});

it("takes a reminder out once Pi compacted, though the compaction kept it word for word", async () => {
	const b = await bench(new MemoryStorage(), { model: QUARTER });
	await b.run([180, 12, 3, 8, 3, 3].map((tokens) => ({ grow: tokens * K })));
	await b.run([{ grow: K }, { say: "ok" }]);
	await b.run([{ say: "ok" }]);
	const kept = await b.kept();
	const head = kept.findLast((entry) => entry.head !== undefined)!;
	const reminder = kept.find(({ kind }) => kind === KIND)!;
	assert.ok(head.head! <= reminder.id && reminder.id < head.id, "the compaction kept it");
	const held = b.asked.map(reminders);
	const last = held.lastIndexOf(1);
	assert.ok(last !== -1);
	const from = b.asked.findIndex((messages) => JSON.stringify(messages).includes("SUMMARY"));
	assert.ok(from > 0 && from < held.length - 2 && last < from, held.join());
	// Taken out of the conversation too, once: Pi's own view of it is what the model was sent.
	assert.equal(kept.filter(({ kind }) => kind === `${KIND}-cleared`).length, 1);
	// After a final answer, never amid a run: there it would split the run's steps in the chat.
	const cleared = kept.findIndex(({ kind }) => kind === `${KIND}-cleared`);
	const [answer] = answers(kept.slice(0, cleared)).slice(-1);
	assert.ok(answer!.stopReason === "stop", kept.map(({ kind }) => kind).join());
	assert.equal(reminders((await b.root.context(context)).messages), 0);
	// And the cache holds from the first request after the compaction on.
	const used = answers(kept.filter(({ id }) => id > head.id)).map(({ usage }) => usage);
	for (let at = 1; at < used.length; at++) {
		const before = used[at - 1]!;
		assert.ok(used[at]!.cacheRead >= before.cacheRead + before.cacheWrite - 1, `request ${at}`);
	}
	assert.deepEqual([b.failures, b.reports], [[], []]);
	await b.harness.close(context);
});

it("reminds a fork by its own count, and leaves the start of its requests as its source's", async () => {
	const b = await bench(new MemoryStorage());
	await b.run([{ grow: 255 * K }, { say: "ok" }]);
	const at = (await b.root.context(context)).entries.at(-1)!.id;
	const fork = await b.root.fork(at, { ownership: { kind: "ownerless" } }, context);
	const before = b.asked.length;
	const source = b.asked.at(-1)!;
	await b.run([{ grow: K }, { grow: K }, { say: "ok" }], fork);
	assert.deepEqual(b.asked.slice(before).map(reminders), [1, 2, 2]);
	// The provider's cache goes by the start of a request, which is all of the source's last one.
	assert.deepEqual(b.asked[before]!.slice(0, source.length), source);
	// The source keeps its own.
	await b.run([{ say: "ok" }]);
	assert.equal(reminders(b.asked.at(-1)!), 1);
	assert.deepEqual(b.failures, []);
	await b.harness.close(context);
});

it("takes back a permission to hand off, from the next request on, and says it anew", async () => {
	let permits = true;
	const b = await bench(new MemoryStorage(), { host: { permits: () => permits } });
	await b.run([{ grow: 255 * K }, { say: "ok" }]);
	permits = false;
	await b.run([{ grow: K }, { grow: K }, { say: "ok" }]);
	assert.deepEqual(b.asked.map(reminders), [0, 1, 0, 1, 1]);
	const said = (await b.kept()).filter(({ kind }) => kind === KIND).map(({ data }) => data as ReminderData);
	assert.deepEqual(
		said.map(({ mark, permits }) => [mark, permits]),
		[
			[250 * K, true],
			[250 * K, undefined],
		],
	);
	// Given again: what was said without it holds until the next mark.
	permits = true;
	await b.run([{ grow: K }, { say: "ok" }]);
	assert.deepEqual(await b.marks(), [250 * K, 250 * K]);
	assert.equal(reminders(b.asked.at(-1)!), 1);
	assert.deepEqual([b.failures, b.reports], [[], []]);
	await b.harness.close(context);
});

it("tells of a failure that comes after the turn went on", async () => {
	const failures: unknown[] = [];
	const b = await bench(new MemoryStorage(), {
		host: {
			mostMs: 20,
			failed: (error) => failures.push(error),
			harness: () =>
				({
					conversation: async () => {
						await new Promise((done) => setTimeout(done, 100));
						throw new Error("late");
					},
				}) as never,
		},
	});
	assert.equal((await b.run([{ say: "ok" }])).status, "done");
	assert.deepEqual(failures, []);
	await new Promise((done) => setTimeout(done, 200));
	assert.match(String(failures[0]), /late/);
	await b.harness.close(context);
});

it("counts again after a handoff, and never puts the reminder into the fresh context", async () => {
	const b = await bench(new MemoryStorage());
	await b.run([{ grow: 240 * K }, { handoff: 11 * K }, { say: "ok" }]);
	const reset = (await b.kept()).findIndex(({ head }) => head !== undefined);
	assert.ok(reset !== -1);
	assert.equal(reminders(b.asked.at(-1)!), 0);
	assert.deepEqual(await b.marks(), []);
	await b.run([{ grow: 260 * K }, { say: "ok" }]);
	assert.deepEqual(await b.marks(), [250 * K]);
	await b.harness.close(context);
});

it("gives the permission once where a fresh context begins past the first mark", async () => {
	const gives: boolean[] = [];
	const content = (_tokens: number, _main: boolean, permits: boolean) => {
		gives.push(permits);
		return [{ type: "text" as const, text: `REMINDER ${gives.length}` }];
	};
	const rules = () => ({ large: { first: 10, step: 20 * K }, small: { first: 10, step: 20 * K } });
	const b = await bench(new MemoryStorage(), { host: { content, rules, permits: () => true } });
	await b.run([{ grow: 1 * K }, { handoff: 1 }, { grow: 1 * K }, { say: "ok" }]);
	assert.deepEqual(gives, [true, false]);
	// The same where its first request failed before the provider measured it.
	gives.length = 0;
	const failing = await bench(new MemoryStorage(), { host: { content, rules, permits: () => true } });
	await failing.run([{ grow: 1 * K }, { handoff: 1 }, { fail: "refused" }]);
	const failed = answers(await failing.kept()).at(-1)!;
	assert.deepEqual([failed.stopReason, failed.usage.totalTokens], ["error", 0]);
	await failing.run([{ grow: 1 * K }, { say: "ok" }]);
	assert.deepEqual(gives, [true, false]);
	await failing.harness.close(context);
	await b.harness.close(context);
	// A fresh context below the mark, filled again: the permission comes again.
	gives.length = 0;
	const far = await bench(new MemoryStorage(), { host: { content, permits: () => true } });
	await far.run([{ grow: 255 * K }, { handoff: 1 }, { grow: 255 * K }, { say: "ok" }]);
	assert.deepEqual(gives, [true, true]);
	await far.harness.close(context);
});

it("counts again when the model changes, by the new model's window", async () => {
	const b = await bench(new MemoryStorage(), { model: QUARTER, settings: WHOLE });
	await b.run([{ grow: 206 * K }, { say: "ok" }]);
	assert.deepEqual(await b.marks(), [205 * K]);
	await b.root.configure({ model: MILLION }, context);
	await b.run([{ grow: 46 * K }, { say: "ok" }]);
	assert.deepEqual(await b.marks(), [205 * K, 250 * K]);
	// The one about the smaller window went with its model.
	assert.deepEqual(b.asked.map(reminders), [0, 1, 0, 1]);
	await b.harness.close(context);
});

it("remembers across a restart", async () => {
	const file = `${folder()}/session.sqlite`;
	const first = await bench(await openNodeSqliteStorage(file));
	await first.run([{ grow: 255 * K }, { say: "ok" }]);
	assert.deepEqual(await first.marks(), [250 * K]);
	await first.harness.close(context);
	const again = await bench(await openNodeSqliteStorage(file));
	await again.run([{ grow: 1 * K }, { say: "ok" }]);
	assert.deepEqual(await again.marks(), [250 * K]);
	assert.equal(reminders(again.asked[0]!), 1);
	await again.run([{ grow: 50 * K }, { say: "ok" }]);
	assert.deepEqual(await again.marks(), [250 * K, 300 * K]);
	await again.harness.close(context);
});

it("wakes nobody: a mark passed by the final answer waits for the next input", async () => {
	const b = await bench(new MemoryStorage());
	await b.run([{ grow: 249_000 }, { say: "y".repeat(8 * K) }]);
	assert.deepEqual(await b.marks(), [250 * K]);
	const calls = b.calls();
	await new Promise((done) => setTimeout(done, 300));
	await b.harness.waitForIdle(context);
	assert.equal(b.calls(), calls);
	await b.run([{ say: "ok" }]);
	assert.equal(reminders(b.asked.at(-1)!), 1);
	await b.harness.close(context);
});

it("keeps a count of its own for each conversation", async () => {
	const b = await bench(new MemoryStorage());
	const owned = await b.harness.createConversation(
		{ ownership: { kind: "ownerless" }, agent: { model: MILLION } },
		context,
	);
	await b.run([{ grow: 255 * K }, { say: "ok" }], owned);
	assert.deepEqual(await b.marks(owned), [250 * K]);
	assert.deepEqual(await b.marks(), []);
	await b.harness.close(context);
});

it("says nothing while switched off, and begins when switched on", async () => {
	let on = false;
	const { RULES } = await import("../rules.ts");
	const b = await bench(new MemoryStorage(), { host: { rules: () => (on ? RULES : undefined) } });
	await b.run([{ grow: 255 * K }, { say: "ok" }]);
	assert.deepEqual(await b.marks(), []);
	on = true;
	await b.run([{ grow: 1 * K }, { say: "ok" }]);
	assert.deepEqual(await b.marks(), [250 * K]);
	await b.harness.close(context);
});

for (const [name, host] of [
	["the rules", { rules: () => assert.fail("broken") }],
	["the text", { content: () => assert.fail("broken") }],
	["the harness", { harness: () => assert.fail("broken") }],
	["the report too", { content: () => assert.fail("broken"), failed: () => assert.fail("broken") }],
	["the text's shape", { content: () => undefined as never }],
] as const) {
	it(`lets the turn go on when it fails: ${name}`, async () => {
		const b = await bench(new MemoryStorage(), { host });
		const settled = await b.run([{ grow: 255 * K }, { grow: K }, { say: "ok" }]);
		assert.equal(settled.status, "done");
		assert.equal(b.asked.length, 3);
		assert.deepEqual(await b.marks(), []);
		await b.harness.close(context);
	});
}
