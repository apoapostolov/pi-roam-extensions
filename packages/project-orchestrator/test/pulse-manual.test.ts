import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, defineFacet, type ThingId } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer } from "@earendil-works/pi-roam/v1/testing";
import { ProjectKind } from "../contract.ts";
import { projectsPlugin } from "../plugin.ts";
import { projectServer as server } from "../server.ts";
import { createPulseDispatcher } from "../src/pulse/dispatch.ts";
import {
	PULSE_LEASE_MS,
	PULSE_RUNS_KEPT,
	type PulseOccurrence,
	PulseStore,
	servePulseStore,
} from "../src/pulse/store.ts";
import { observedGoal } from "./pulse-evidence-fixture.ts";

const facet = defineFacet((host, self) => {
	server.setup(host, self);
	servePulseStore(host);
});
const root = fileURLToPath(new URL("../", import.meta.url));
const due = 1_800_000_000_000;

let k: KindServer<typeof ProjectKind>;
let project: ThingId;
beforeEach(async () => {
	k = await kindServer({ name: projectsPlugin.name, root, server: facet }, ProjectKind, context);
	project = await k.thingIn(k.pi);
});
afterEach(() => k?.close());

it("coalesces requests, reclaims the same manual check after reload, and leaves its scheduled slot due", async () => {
	const card = { project, card: "one" };
	const scheduled = { ...card, revision: 1, slotAt: due + 10 };
	const requested = { ...card, revision: 1, now: due };
	const { key, token } = await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		await store.setEnabled({ project, enabled: true, now: due, replacements: [] }, ctx);
		await store.replacePlan({ ...card, expectedRevision: 0, nextAt: scheduled.slotAt }, ctx);
		const ids = await Promise.all([store.requestCheck(requested, ctx), store.requestCheck(requested, ctx)]);
		assert.ok(ids[0]);
		assert.equal(ids[0], ids[1]);
		const key = { ...card, revision: 1, requestId: ids[0] };
		assert.equal(await store.nextWake({ now: due }, ctx), due);
		assert.deepEqual(await store.due({ now: due }, ctx), [key]);
		const token = await store.claim({ key, now: due }, ctx);
		assert.ok(token);
		assert.equal(await store.claim({ key: scheduled, now: scheduled.slotAt }, ctx), null);
		return { key, token };
	}, context);
	await k.reload();
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		const now = due + PULSE_LEASE_MS;
		assert.equal(await store.nextWake({ now: now - 1 }, ctx), now);
		assert.deepEqual(await store.due({ now }, ctx), [key]);
		assert.equal(await store.claim({ key: scheduled, now }, ctx), null);
		const recovered = await store.claim({ key, now }, ctx);
		assert.ok(recovered);
		assert.notEqual(recovered, token);
		assert.equal(await store.renew({ key, token: recovered, now: now + 1 }, ctx), true);
		const settled = { key, now: now + 1, nextAt: 0, outcome: "silent" } as const;
		assert.equal(await store.settle({ ...settled, token }, ctx), false);
		assert.equal(await store.settle({ ...settled, token: recovered, nextAt: now + 300_000 }, ctx), false);
		assert.equal(await store.settle({ ...settled, token: recovered }, ctx), true);
		assert.equal(await store.settle({ ...settled, token: recovered }, ctx), false);
		assert.deepEqual(await store.history(card, ctx), [{ ...key, finishedAt: now + 1, outcome: "silent" }]);
		assert.deepEqual(await store.due({ now: now + 1 }, ctx), [scheduled]);
		assert.ok(await store.claim({ key: scheduled, now: now + 1 }, ctx));
	}, context);
});

it("queues a manual request behind a scheduled claim without stealing its identity", async () => {
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		const card = { project, card: "busy" };
		const scheduled = { ...card, revision: 1, slotAt: due };
		await store.setEnabled({ project, enabled: true, now: due - 10, replacements: [] }, ctx);
		await store.replacePlan({ ...card, expectedRevision: 0, nextAt: due }, ctx);
		const token = await store.claim({ key: scheduled, now: due }, ctx);
		assert.ok(token);
		// Even a request stamped earlier by a clock correction cannot take over the scheduled lease.
		const manualAt = due - 1;
		const requestId = await store.requestCheck({ ...card, revision: 1, now: manualAt }, ctx);
		assert.ok(requestId);
		const manual = { ...card, revision: 1, requestId };
		const expiry = due + PULSE_LEASE_MS;
		assert.equal(await store.claim({ key: manual, now: due + 1 }, ctx), null);
		assert.deepEqual(await store.due({ now: expiry }, ctx), [scheduled]);
		const recovered = await store.claim({ key: scheduled, now: expiry }, ctx);
		assert.ok(recovered);
		assert.equal(
			await store.settle(
				{ key: scheduled, token: recovered, now: expiry, nextAt: expiry + 1, outcome: "silent" },
				ctx,
			),
			true,
		);
		assert.equal(await store.nextWake({ now: expiry }, ctx), manualAt);
		assert.deepEqual(await store.due({ now: expiry }, ctx), [manual]);
	}, context);
});

it("refuses manual checks while off and revokes queued or leased requests on edit and disable", async () => {
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		const card = { project, card: "paused" };
		const requested = { ...card, revision: 1, now: due };
		await store.replacePlan({ ...card, expectedRevision: 0, nextAt: 0 }, ctx);
		assert.equal(await store.requestCheck(requested, ctx), null);
		const enable = { project, enabled: true, now: due, replacements: [] };
		await store.setEnabled(enable, ctx);
		assert.ok(await store.requestCheck(requested, ctx));
		assert.equal(await store.replacePlan({ ...card, expectedRevision: 1, nextAt: 0 }, ctx), 2);
		assert.equal(await store.requestCheck(requested, ctx), null);
		assert.deepEqual(await store.due({ now: due }, ctx), []);
		const requestId = await store.requestCheck({ ...requested, revision: 2 }, ctx);
		assert.ok(requestId);
		const key = { ...card, revision: 2, requestId };
		const token = await store.claim({ key, now: due }, ctx);
		assert.ok(token);
		await store.setEnabled({ ...enable, enabled: false }, ctx);
		await store.setEnabled(enable, ctx);
		assert.equal(await store.renew({ key, token, now: due + 1 }, ctx), false);
		assert.equal(await store.settle({ key, token, now: due + 1, nextAt: 0, outcome: "active" }, ctx), false);
		assert.deepEqual(await store.history(card, ctx), []);
		assert.equal(await store.nextWake({ now: due + 1 }, ctx), null);
	}, context);
});

it("dispatches Check now through the clock without invoking scheduled advancement", async () => {
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		const now = Date.now();
		const card = { project, card: "future" };
		const slotAt = now + 300_000;
		const errors: unknown[] = [];
		let advanced = 0;
		const dispatcher = createPulseDispatcher({
			store,
			ctx,
			async check(key) {
				assert.ok("requestId" in key);
				return observedGoal("pass");
			},
			nextSlot() {
				advanced++;
				return 0;
			},
			onError(error) {
				errors.push(error);
			},
		});
		try {
			await store.setEnabled({ project, enabled: true, now, replacements: [] }, ctx);
			await store.replacePlan({ ...card, expectedRevision: 0, nextAt: slotAt }, ctx);
			const requestId = await store.requestCheck({ ...card, revision: 1, now }, ctx);
			assert.ok(requestId);
			dispatcher.request();
			for (const deadline = Date.now() + 2_500; (await store.history(card, ctx)).length === 0; ) {
				assert.ok(Date.now() < deadline, "manual check did not settle");
				await delay(10);
			}
			const [receipt] = await store.history(card, ctx);
			assert.equal(receipt?.outcome, "active");
			assert.ok(receipt && "requestId" in receipt);
			assert.equal(receipt.requestId, requestId);
			assert.equal(advanced, 0);
			assert.equal(await store.nextWake({ now }, ctx), slotAt);
			assert.deepEqual(errors, []);
		} finally {
			dispatcher.close();
		}
	}, context);
});

it("retains one combined history bound and cannot reclaim pruned manual identities", async () => {
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		const card = { project, card: "bound" };
		await store.setEnabled({ project, enabled: true, now: due - 10, replacements: [] }, ctx);
		await store.replacePlan({ ...card, expectedRevision: 0, nextAt: due + 1 }, ctx);
		const firstId = await store.requestCheck({ ...card, revision: 1, now: due }, ctx);
		assert.ok(firstId);
		const oldest = { ...card, revision: 1, requestId: firstId };
		let key: PulseOccurrence = oldest;
		for (let run = 0; run <= PULSE_RUNS_KEPT; run++) {
			const now = due + run;
			const token = await store.claim({ key, now }, ctx);
			assert.ok(token);
			assert.equal(
				await store.settle({ key, token, now, nextAt: "slotAt" in key ? now + 1 : 0, outcome: "silent" }, ctx),
				true,
			);
			key = { ...card, revision: 1, slotAt: now + 1 };
		}
		const history = await store.history(card, ctx);
		assert.equal(history.length, PULSE_RUNS_KEPT);
		assert.ok(history.every((receipt) => "slotAt" in receipt));
		assert.equal(await store.claim({ key: oldest, now: due + 100 }, ctx), null);
	}, context);
});
