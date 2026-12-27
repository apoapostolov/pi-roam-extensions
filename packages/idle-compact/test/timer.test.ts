// The timer path end to end on a bare Durable Harness with a fake clock: below the gate the timer sleeps until just
// before the prompt cache expires and then skips; a run that leaves the context over the gate triggers the compaction
// at once, the warm summary hook answers from the captured prefix, and the ledger is recorded. A bare Harness is the
// right tier here: the rule is the plugin's own task lifecycle and it needs a clock we control.

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	createModels,
	createRegistry,
	fauxAssistantMessage,
	fauxProvider,
	fauxText,
	Harness,
	MemoryStorage,
	ROOT_CONVERSATION_ID,
	type TaskId,
} from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { IdleCompactController } from "../controller.ts";
import { IdleCompactDoc, type IdleCompactState } from "../state.ts";

type FakeTimer = { at: number; callback: () => void; cancelled: boolean };

it("waits at the cache deadline below the gate, compacts at once over it, and records the ledger", async (t) => {
	const clock = { now: 1_700_000_000_000 };
	const timers: FakeTimer[] = [];
	const setTimer = (callback: () => void, delayMs: number): (() => void) => {
		const timer: FakeTimer = { at: clock.now + Math.max(0, delayMs), callback, cancelled: false };
		timers.push(timer);
		return () => {
			timer.cancelled = true;
		};
	};
	let harness: Harness | undefined;
	const registryValue: { value: OpenHarness | undefined } = { value: undefined };
	const controller = new IdleCompactController(registryValue);
	const registry = createRegistry();
	registry.install(controller.extension());

	const faux = fauxProvider({
		provider: "faux",
		models: [
			{
				id: "faux-1",
				name: "Faux",
				cost: { input: 10, output: 30, cacheRead: 1, cacheWrite: 0 },
				contextWindow: 32_000,
				maxTokens: 4096,
			},
		],
	});
	const model = faux.getModel("faux-1");
	assert.ok(model);
	model.promptCache = { short: 300, long: 3600 };
	const models = createModels();
	models.setProvider(faux.provider);

	harness = await Harness.open(
		new MemoryStorage(),
		{
			models,
			registry,
			now: () => clock.now,
			setTimer,
			// keepRecentTokens 0 makes the cut keep only the final answer, so the test's large input is summarized away.
			settings: { compaction: { reserveTokens: 1024, keepRecentTokens: 0, backgroundTokens: 0 } },
		},
		context,
	);
	registryValue.value = { durable: harness, closing: false } as unknown as OpenHarness;
	t.after(async () => {
		controller.close();
		await harness?.close(context);
		harness = undefined;
	});
	harness.resume();
	const root = await harness.root(context, { agent: { model: { provider: "faux", modelId: "faux-1" } } });

	const snapshot = async (): Promise<IdleCompactState | undefined> =>
		harness!.snapshot(IdleCompactDoc, ROOT_CONVERSATION_ID, context);

	const pump = async (done: () => Promise<boolean> | boolean): Promise<void> => {
		for (let step = 0; step < 20_000; step++) {
			await new Promise((resolve) => setImmediate(resolve));
			const due = timers.filter((timer) => !timer.cancelled && timer.at <= clock.now).sort((a, b) => a.at - b.at);
			for (const timer of due) {
				if (timer.cancelled) continue;
				timer.cancelled = true;
				timer.callback();
				await new Promise((resolve) => setImmediate(resolve));
			}
			if (await done()) return;
		}
		throw new Error("pump: condition did not become true");
	};

	// First run: a short seed so a later mid-history cut has something to compact before the kept tail; below the
	// 19.2K gate the timer sleeps until just before the 300 s cache expires.
	faux.setResponses([fauxAssistantMessage([fauxText("seed answer")])]);
	const firstInput = await root.submit(
		{ type: "input", content: [{ type: "text", text: "Start" }], requestId: "seed" },
		context,
	);
	assert.equal((await firstInput.wait(context)).status, "done");
	const armed = await (async () => {
		let found: IdleCompactState | undefined;
		await pump(async () => {
			const now = await snapshot();
			if (now !== undefined && now.timerTaskId > 0) {
				found = now;
				return true;
			}
			return false;
		});
		return found!;
	})();
	assert.equal(armed.lastTtlMs, 300_000);
	assert.equal(armed.deadline, clock.now + 270_000);

	// At the cache deadline the idle conversation is still below the gate, so the timer skips it.
	clock.now = armed.deadline;
	await pump(async () => {
		const now = await snapshot();
		return now !== undefined && now.timerTaskId === 0 && now.lastSkipReason === "below-gate";
	});

	// Second run: about 23K estimated tokens, over the 19.2K gate (60% of 32K). The next timer is due now, not at the
	// cache deadline, so the compaction runs with the clock still at the previous deadline; the warm summary returns a
	// clean answer from the captured prefix.
	faux.setResponses([
		fauxAssistantMessage([fauxText("big answer")]),
		fauxAssistantMessage([fauxText("## Goal\nWarm summary over the gate")]),
	]);
	const beforeCompaction = clock.now;
	const secondInput = await root.submit(
		{ type: "input", content: [{ type: "text", text: "x".repeat(80_000) }], requestId: "big" },
		context,
	);
	assert.equal((await secondInput.wait(context)).status, "done");
	let compacted: IdleCompactState | undefined;
	await pump(async () => {
		const now = await snapshot();
		if (now !== undefined && now.compactions >= 1) {
			compacted = now;
			return true;
		}
		return false;
	});
	assert.equal(clock.now, beforeCompaction, "the over-gate compaction did not wait for the cache deadline");
	assert.ok(compacted !== undefined);
	assert.equal(compacted.compactions, 1);
	assert.ok(compacted.lastBefore > 19_200, `before ${compacted.lastBefore}`);
	assert.ok(
		compacted.lastAfter < compacted.lastBefore,
		`after ${compacted.lastAfter} < before ${compacted.lastBefore}`,
	);
	assert.ok(compacted.lastWarmTaskId > 0, "the summary came through the warm hook");
	const view = await root.context(context);
	assert.match(JSON.stringify(view.messages), /Warm summary over the gate/);
	const task = await harness.getTask(compacted.lastWarmTaskId as TaskId, context);
	assert.equal(task?.kind, "pi.compaction");
});
