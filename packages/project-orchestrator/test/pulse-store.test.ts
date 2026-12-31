import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, defineFacet, type ThingId } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer } from "@earendil-works/pi-roam/v1/testing";
import { ProjectKind } from "../contract.ts";
import { projectsPlugin } from "../plugin.ts";
import server from "../server.ts";
import { PULSE_LEASE_MS, PULSE_RUNS_KEPT, PulseStore, servePulseStore } from "../src/pulse/store.ts";

// Exercise the real store and real facet reload, without registering a Pulse clock or public methods.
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

it("selects ripe rows in due order and keeps a claimed row out of a second dispatch", async () => {
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		for (const [card, nextAt] of [
			["quiet", 0],
			["later", due + 10],
			["second", due],
			["first", due - 10],
		] as const) {
			assert.equal(await store.replacePlan({ project, card, expectedRevision: 0, nextAt }, ctx), 1);
		}
		assert.equal(await store.nextWake({}, ctx), due - 10);
		const keys = await store.due({ now: due }, ctx);
		assert.deepEqual(
			keys.map(({ card }) => card),
			["first", "second"],
		);
		const [key] = keys;
		assert.ok(key);
		const claims = await Promise.all([store.claim({ key, now: due }, ctx), store.claim({ key, now: due }, ctx)]);
		assert.equal(claims.filter((claim) => claim !== null).length, 1);
		assert.deepEqual(
			(await store.due({ now: due }, ctx)).map(({ card }) => card),
			["second"],
		);
	}, context);
});

it("recovers an expired lease across facet reload and accepts only its successor's settlement", async () => {
	const key = { project, card: "one", revision: 1, slotAt: due };
	const token = await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		await store.replacePlan({ project, card: key.card, expectedRevision: 0, nextAt: due }, ctx);
		const token = await store.claim({ key, now: due }, ctx);
		assert.ok(token);
		return token;
	}, context);
	await k.reload();
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		const expiry = due + PULSE_LEASE_MS;
		assert.equal(await store.nextWake({}, ctx), expiry);
		assert.equal(await store.claim({ key, now: expiry - 1 }, ctx), null);
		const successor = await store.claim({ key, now: expiry }, ctx);
		assert.ok(successor);
		assert.notEqual(successor, token);
		const settlement = { key, now: expiry + 1, nextAt: 0, outcome: "silent" } as const;
		assert.equal(await store.settle({ ...settlement, token }, ctx), false);
		assert.equal(await store.settle({ ...settlement, token: successor }, ctx), true);
		assert.equal(await store.settle({ ...settlement, token: successor }, ctx), false);
		assert.equal(await store.nextWake({}, ctx), null);
		assert.deepEqual(
			(await store.history({ project, card: key.card }, ctx)).map(({ outcome }) => outcome),
			["silent"],
		);
	}, context);
});

it("renews only the live claim and fences revision changes including pause at the same slot", async () => {
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		const key = { project, card: "revise", revision: 1, slotAt: due };
		await store.replacePlan({ project, card: key.card, expectedRevision: 0, nextAt: due }, ctx);
		const token = await store.claim({ key, now: due }, ctx);
		assert.ok(token);
		const now = due + PULSE_LEASE_MS - 1;
		assert.equal(await store.renew({ key, token, now }, ctx), true);
		assert.equal(await store.nextWake({}, ctx), now + PULSE_LEASE_MS);
		assert.equal(await store.replacePlan({ project, card: key.card, expectedRevision: 0, nextAt: 0 }, ctx), null);
		assert.equal(await store.replacePlan({ project, card: key.card, expectedRevision: 1, nextAt: 0 }, ctx), 2);
		assert.equal(await store.replacePlan({ project, card: key.card, expectedRevision: 2, nextAt: due }, ctx), 3);
		assert.equal(await store.renew({ key, token, now }, ctx), false);
		assert.equal(await store.settle({ key, token, now, nextAt: 0, outcome: "active" }, ctx), false);
		assert.deepEqual(await store.history({ project, card: key.card }, ctx), []);
		assert.equal((await store.due({ now }, ctx))[0]?.revision, 3);
	}, context);
});

it("caps retained history without making a completed slot eligible again", async () => {
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		const card = "retention";
		await store.replacePlan({ project, card, expectedRevision: 0, nextAt: due }, ctx);
		for (let run = 0; run < PULSE_RUNS_KEPT + 2; run++) {
			const now = due + run * 300_000;
			const key = { project, card, revision: 1, slotAt: now };
			const token = await store.claim({ key, now }, ctx);
			assert.ok(token);
			assert.equal(await store.settle({ key, token, now, nextAt: now + 300_000, outcome: "silent" }, ctx), true);
		}
		const history = await store.history({ project, card }, ctx);
		assert.equal(history.length, PULSE_RUNS_KEPT);
		assert.equal(history.at(-1)?.slotAt, due + 2 * 300_000);
		assert.equal(
			await store.claim({ key: { project, card, revision: 1, slotAt: due }, now: due + 99_000_000 }, ctx),
			null,
		);
	}, context);
});
