// The timer path end to end on a bare Durable Harness with a fake clock: after a run the timer sleeps until just
// before the prompt cache expires; when the clock reaches it the timer wakes, sees the idle conversation over the gate,
// starts a background compaction, the warm summary hook answers from the captured prefix, and the ledger is recorded.
// A bare Harness is the right tier here: the rule is the plugin's own task lifecycle and it needs a clock we control.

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

it("wakes at the cache deadline, compacts with a warm summary and records the ledger", async (t) => {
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

	// First run: a short seed so a later mid-history cut has something to compact before the kept tail.
	faux.setResponses([fauxAssistantMessage([fauxText("seed answer")])]);
	const firstInput = await root.submit(
		{ type: "input", content: [{ type: "text", text: "Start" }], requestId: "seed" },
		context,
	);
	assert.equal((await firstInput.wait(context)).status, "done");
	await pump(async () => ((await snapshot())?.timerTaskId ?? 0) > 0);

	// Second run: about 20K estimated tokens, over the 15.5K gate.
	faux.setResponses([fauxAssistantMessage([fauxText("big answer")])]);
	const secondInput = await root.submit(
		{ type: "input", content: [{ type: "text", text: "x".repeat(80_000) }], requestId: "big" },
		context,
	);
	assert.equal((await secondInput.wait(context)).status, "done");
	const armed = await (async () => {
		let found: IdleCompactState | undefined;
		await pump(async () => {
			const now = await snapshot();
			if (now !== undefined && now.timerTaskId > 0 && now.epoch >= 2) {
				found = now;
				return true;
			}
			return false;
		});
		return found!;
	})();
	assert.equal(armed.lastTtlMs, 300_000);
	assert.equal(armed.deadline, clock.now + 270_000);

	// At the deadline the cache is still inside its 300 s lifetime; the warm summary returns a clean answer.
	faux.setResponses([fauxAssistantMessage([fauxText("## Goal\nWarm summary at the deadline")])]);
	clock.now = armed.deadline;
	let compacted: IdleCompactState | undefined;
	await pump(async () => {
		const now = await snapshot();
		if (now !== undefined && now.compactions >= 1) {
			compacted = now;
			return true;
		}
		return false;
	});
	assert.ok(compacted !== undefined);
	assert.equal(compacted.compactions, 1);
	assert.ok(compacted.lastBefore > 15_488, `before ${compacted.lastBefore}`);
	assert.ok(
		compacted.lastAfter < compacted.lastBefore,
		`after ${compacted.lastAfter} < before ${compacted.lastBefore}`,
	);
	assert.ok(compacted.lastWarmTaskId > 0, "the summary came through the warm hook");
	const view = await root.context(context);
	assert.match(JSON.stringify(view.messages), /Warm summary at the deadline/);
	const task = await harness.getTask(compacted.lastWarmTaskId as TaskId, context);
	assert.equal(task?.kind, "pi.compaction");
});
