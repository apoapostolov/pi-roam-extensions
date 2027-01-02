import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, defineFacet, type EpochMs, type ThingId } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer } from "@earendil-works/pi-roam/v1/testing";
import { ProjectKind } from "../contract.ts";
import { projectsPlugin } from "../plugin.ts";
import { projectServer as server } from "../server.ts";
import { createPulseDispatcher } from "../src/pulse/dispatch.ts";
import { evaluatePulseGoal } from "../src/pulse/evaluate.ts";
import { PULSE_RUNS_KEPT, PulseStore, servePulseStore } from "../src/pulse/store.ts";

const facet = defineFacet((host, self) => {
	server.setup(host, self);
	servePulseStore(host);
});
const root = fileURLToPath(new URL("../", import.meta.url));
const url = "https://github.com/acme/film/pull/42";
const other = "https://github.com/acme/film/pull/43";
const due = 1_800_000_000_000;

function check(now: number, options?: { readonly active?: boolean; readonly missing?: boolean }) {
	const first = { kind: "pull-state", url, state: "merged" } as const;
	const second = { kind: "pull-state", url: other, state: "merged" } as const;
	const goal = {
		instruction: "Watch the release.",
		condition: options?.active === true ? first : { ...first, state: "open" as const },
		review: [],
		completion: [
			{ instruction: "Release PR merged", condition: first },
			{ instruction: "Notes PR merged", condition: second },
		],
	};
	const observed = { at: now as EpochMs, is: { state: "merged", checks: "none", title: "Remote title" } } as const;
	return evaluatePulseGoal(goal, {
		now,
		outputs: { release: { files: [], pulls: [url, other] } },
		pulls: options?.missing === true ? { [url]: observed } : { [url]: observed, [other]: observed },
	});
}

let k: KindServer<typeof ProjectKind>;
let project: ThingId;
beforeEach(async () => {
	k = await kindServer({ name: projectsPlugin.name, root, server: facet }, ProjectKind, context);
	project = await k.thingIn(k.pi);
});
afterEach(() => k?.close());

it("settles Silent completion through the clock before pause becomes visible, then survives reload without pausing a sibling", async () => {
	const card = { project, card: "release" };
	const sibling = { project, card: "another" };
	const now = Date.now();
	const siblingAt = now + 300_000;
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		const errors: unknown[] = [];
		const started = Promise.withResolvers<void>();
		const result = Promise.withResolvers<ReturnType<typeof check>>();
		const dispatcher = createPulseDispatcher({
			store,
			ctx,
			async check(key) {
				assert.ok("slotAt" in key);
				started.resolve();
				return result.promise;
			},
			nextSlot() {
				return assert.fail("the calendar must not rearm a completed card");
			},
			onError(error) {
				errors.push(error);
			},
		});
		try {
			await store.setEnabled({ project, enabled: true, now, replacements: [] }, ctx);
			await store.replacePlan({ ...sibling, expectedRevision: 0, nextAt: siblingAt }, ctx);
			await store.replacePlan({ ...card, expectedRevision: 0, nextAt: now }, ctx);
			dispatcher.request();
			await started.promise;
			assert.ok(await store.requestCheck({ ...card, revision: 1, now }, ctx));
			result.resolve(check(now));
			for (const deadline = Date.now() + 2_500; (await store.history(card, ctx)).length === 0; ) {
				assert.ok(Date.now() < deadline, "completion did not settle");
				await delay(10);
			}
			const completed = await store.completionState(card, ctx);
			assert.equal(completed?.paused, true);
			assert.deepEqual(errors, []);
		} finally {
			dispatcher.close();
			result.resolve(check(now));
		}
	}, context);
	await k.reload();
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		const completed = await store.completionState(card, ctx);
		const [receipt] = await store.history(card, ctx);
		assert.equal(completed?.outcome, "silent");
		assert.deepEqual(completed?.origin, { slotAt: now });
		assert.deepEqual(
			completed?.evidence.completion.map(({ verdict }) => verdict),
			["pass", "pass"],
		);
		assert.deepEqual(receipt?.evidence, completed?.evidence);
		assert.equal(await store.completionState(sibling, ctx), null);
		assert.equal(await store.nextWake({ now }, ctx), siblingAt);
		assert.equal((await store.history(card, ctx)).length, 1, "completion revokes an already queued manual request");
	}, context);
});

it("retains completion after history pruning, records paused manual previews and requires explicit resume", async () => {
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		const card = { project, card: "release" };
		await store.setEnabled({ project, enabled: true, now: due, replacements: [] }, ctx);
		await store.replacePlan({ ...card, expectedRevision: 0, nextAt: due + 300_000 }, ctx);
		const manualId = await store.requestCheck({ ...card, revision: 1, now: due }, ctx);
		assert.ok(manualId);
		const manual = { ...card, revision: 1, requestId: manualId };
		const token = await store.claim({ key: manual, now: due }, ctx);
		assert.ok(token);
		const { goal, review, completion } = check(due, { active: true });
		const evidence = { goal, review, completion };
		assert.equal(
			await store.settle({ key: manual, token, now: due, outcome: "active", nextAt: 0, evidence }, ctx),
			true,
		);
		assert.equal((await store.completionState(card, ctx))?.outcome, "active");
		assert.equal(await store.nextWake({ now: due }, ctx), null);
		assert.equal(await store.replacePlan({ ...card, expectedRevision: 1, nextAt: due + 300_000 }, ctx), null);
		assert.equal(await store.replacePlan({ ...card, expectedRevision: 1, nextAt: 0 }, ctx), 2);
		for (let offset = 1; offset <= PULSE_RUNS_KEPT; offset++) {
			const now = due + offset;
			const requestId = await store.requestCheck({ ...card, revision: 2, now }, ctx);
			assert.ok(requestId);
			const key = { ...card, revision: 2, requestId };
			const preview = await store.claim({ key, now }, ctx);
			assert.ok(preview);
			assert.equal(
				await store.settle({ key, token: preview, now, outcome: "active", nextAt: 0, evidence }, ctx),
				true,
			);
		}
		const receipts = await store.history(card, ctx);
		assert.equal(receipts.length, PULSE_RUNS_KEPT);
		assert.ok(receipts.every((receipt) => receipt.revision === 2 && receipt.preview === true));
		const paused = await store.completionState(card, ctx);
		assert.equal(paused?.revision, 1);
		assert.equal(paused?.paused, true);
		assert.deepEqual(paused?.origin, { requestId: manualId });
		const now = due + 100;
		assert.equal(await store.resumeCompleted({ ...card, expectedRevision: 1, now, nextAt: now + 1 }, ctx), null);
		assert.equal(await store.resumeCompleted({ ...card, expectedRevision: 2, now, nextAt: now }, ctx), null);
		await store.setEnabled({ project, enabled: false, now, replacements: [] }, ctx);
		assert.equal(await store.resumeCompleted({ ...card, expectedRevision: 2, now, nextAt: now + 1 }, ctx), null);
		await store.setEnabled({ project, enabled: true, now, replacements: [] }, ctx);
		assert.deepEqual(
			await store.completionState(card, ctx),
			paused,
			"the project switch does not clear a goal pause",
		);
		const requestId = await store.requestCheck({ ...card, revision: 2, now }, ctx);
		assert.ok(requestId);
		const key = { ...card, revision: 2, requestId };
		const preview = await store.claim({ key, now }, ctx);
		assert.ok(preview);
		assert.equal(await store.resumeCompleted({ ...card, expectedRevision: 2, now, nextAt: now + 1 }, ctx), 3);
		assert.equal(
			await store.settle({ key, token: preview, now, outcome: "active", nextAt: 0, evidence }, ctx),
			false,
		);
		assert.deepEqual(await store.completionState(card, ctx), { ...paused, paused: false });
		assert.equal(await store.nextWake({ now }, ctx), now + 1);
	}, context);
});

it("fences completion from an old revision and keeps the new card running if evidence is incomplete", async () => {
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		const card = { project, card: "release" };
		await store.setEnabled({ project, enabled: true, now: due, replacements: [] }, ctx);
		await store.replacePlan({ ...card, expectedRevision: 0, nextAt: due }, ctx);
		const old = { ...card, revision: 1, slotAt: due };
		const stale = await store.claim({ key: old, now: due }, ctx);
		assert.ok(stale);
		await store.replacePlan({ ...card, expectedRevision: 1, nextAt: due }, ctx);
		const complete = check(due);
		assert.equal(
			await store.settle(
				{
					key: old,
					token: stale,
					now: due,
					outcome: "silent",
					nextAt: 0,
					evidence: { goal: complete.goal, review: complete.review, completion: complete.completion },
				},
				ctx,
			),
			false,
		);
		const key = { ...old, revision: 2 };
		const token = await store.claim({ key, now: due }, ctx);
		assert.ok(token);
		const { goal, review, completion } = check(due, { missing: true });
		const evidence = { goal, review, completion };
		assert.equal(
			await store.settle({ key, token, now: due, outcome: "active", nextAt: due + 1, evidence }, ctx),
			false,
			"an outcome cannot contradict its evidence",
		);
		assert.equal(
			await store.settle({ key, token, now: due, outcome: "silent", nextAt: due + 1, evidence }, ctx),
			true,
		);
		assert.equal(await store.completionState(card, ctx), null);
		assert.equal(await store.nextWake({ now: due }, ctx), due + 1);
		assert.equal((await store.history(card, ctx)).length, 1);
	}, context);
});
