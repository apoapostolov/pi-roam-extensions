// The worker facet with an agent on a faux model (`testHarness`): an answered run arms a durable sleeping timer,
// the next request cancels and replaces it, and a compaction of a cache-warm conversation is summarized through the
// captured request prefix (observable as the document's last warm task id and the summary placed in the transcript).

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, ROOT_CONVERSATION_ID, type TaskId } from "@earendil-works/pi-roam/v1/worker";
import type { HeldThing, OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { IdleSettingsKind } from "../contract.ts";
import { IdleCompactDoc, type IdleCompactState } from "../state.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let server: TestServer;
let h: TestHarness;

beforeEach(async () => {
	server = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(server, { plugins: [ROOT] }, context);
});

afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await server?.close(context);
	}
});

async function openHarness(): Promise<OpenHarness> {
	return h.harness(context);
}

async function doc(harness: OpenHarness): Promise<IdleCompactState | undefined> {
	return harness.durable.snapshot(IdleCompactDoc, ROOT_CONVERSATION_ID, context);
}

/** Asks the conversation document until it exists and passes `done` (the async schedule commits a moment after the answer). */
async function waitDoc(harness: OpenHarness, done: (value: IdleCompactState) => boolean): Promise<IdleCompactState> {
	const started = Date.now();
	for (;;) {
		const value = await harness.durable.snapshot(IdleCompactDoc, ROOT_CONVERSATION_ID, context);
		if (value !== undefined && done(value)) return value;
		if (Date.now() - started > 10_000) throw new Error("the idle-compact document did not reach the expected state");
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
}

async function waitTerminal(harness: OpenHarness, taskId: number) {
	const started = Date.now();
	for (;;) {
		const task = await harness.durable.getTask(taskId as TaskId, context);
		if (task?.state.status === "terminal") return task;
		if (Date.now() - started > 10_000) throw new Error("the timer task did not become terminal");
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
}

it("holds the seeded settings thing with its defaults (automatic on, 60%)", async () => {
	const principal = await owner(server, context);
	const thing = await server.host.root(
		async (ctx) => {
			const one = await ctx.get(OneThing, { kind: IdleSettingsKind.name });
			try {
				return await until(one.thing, (value) => value !== "", ctx);
			} finally {
				one.release();
			}
		},
		context,
		{ principal },
	);
	const held = await h.held(thing, (entry) => entry.kind === IdleSettingsKind.name, context);
	assert.equal(held.kind, IdleSettingsKind.name);
	const use = withTicks((held as unknown as HeldThing<typeof IdleSettingsKind>).ref, "use");
	assert.ok(use !== undefined);
	assert.equal(use.enabled.value, true);
	assert.equal(use.autoCompactPercent.value, 60);
});

it("arms a durable timer after an answered run and replaces it on the next run", async () => {
	h.respond([fauxAssistantMessage([fauxText("first answer")])]);
	assert.equal((await h.ask("hello", context)).status, "done");
	const harness = await openHarness();
	const first = await waitDoc(harness, (value) => value.timerTaskId > 0);
	assert.ok(first.epoch >= 1);
	assert.ok(first.deadline > Date.now());
	assert.ok(first.lastTtlMs > first.deadline - Date.now() - 60_000);
	const task = await harness.durable.getTask(first.timerTaskId as TaskId, context);
	assert.equal(task?.kind, "apo.idle-compact.timer");
	assert.equal(task?.state.status, "sleeping");

	h.respond([fauxAssistantMessage([fauxText("second answer")])]);
	assert.equal((await h.ask("again", context)).status, "done");
	const second = await waitDoc(harness, (value) => value.timerTaskId > 0 && value.timerTaskId !== first.timerTaskId);
	assert.ok(second.epoch > first.epoch);
	const old = await waitTerminal(harness, first.timerTaskId);
	assert.equal(old.state.status === "terminal" ? old.state.outcome.status : "", "aborted");
});

it("summarizes a cache-warm compaction from the captured request prefix", async () => {
	h.respond([fauxAssistantMessage([fauxText("ack one")])]);
	assert.equal((await h.ask("Start", context)).status, "done");
	// Enough recent text (about 21.7K estimated tokens) that Durable's keep-recent-tokens cut leaves a real prefix.
	h.respond([fauxAssistantMessage([fauxText("ack two")])]);
	assert.equal((await h.ask("x".repeat(76_000), context)).status, "done");
	const harness = await openHarness();
	await waitDoc(harness, (value) => value.timerTaskId > 0);

	h.respond([fauxAssistantMessage([fauxText("## Goal\nWarm summary from the cached prefix")])]);
	const root = await harness.durable.root(context);
	const taskId = await root.compact(undefined, context);
	const settled = await harness.durable.waitForTask(taskId, context);
	assert.equal(settled.state.status, "terminal");
	assert.equal(settled.state.status === "terminal" ? settled.state.outcome.status : "", "completed");
	const after = await doc(harness);
	assert.ok(after !== undefined);
	assert.equal(after.lastWarmTaskId, Number(taskId));
	assert.equal(after.lastWarmModelId, "faux-1");
	assert.ok(after.lastWarmProvider.length > 0);
	const view = await root.context(context);
	assert.match(JSON.stringify(view.messages), /Warm summary from the cached prefix/);
});
