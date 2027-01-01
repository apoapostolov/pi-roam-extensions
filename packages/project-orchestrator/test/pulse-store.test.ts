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
import { PULSE_LEASE_MS, PULSE_RUNS_KEPT, PulseStore, servePulseStore } from "../src/pulse/store.ts";
import { observedGoal } from "./pulse-evidence-fixture.ts";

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
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		assert.equal(await store.setEnabled({ project, enabled: true, now: due - 100, replacements: [] }, ctx), true);
	}, context);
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
		assert.equal(await store.nextWake({ now: due }, ctx), due - 10);
		const keys = await store.due({ now: due }, ctx);
		assert.deepEqual(
			keys.map(({ card }) => card),
			["first"],
		);
		const [key] = keys;
		assert.ok(key);
		const claims = await Promise.all([store.claim({ key, now: due }, ctx), store.claim({ key, now: due }, ctx)]);
		assert.equal(claims.filter((claim) => claim !== null).length, 1);
		assert.equal(await store.claim({ key: { ...key, card: "second", slotAt: due }, now: due }, ctx), null);
		assert.deepEqual(await store.due({ now: due }, ctx), []);
		assert.equal(await store.nextWake({ now: due }, ctx), due + PULSE_LEASE_MS);
	}, context);
});

it("reserves capacity across projects atomically and admits another project after a claim releases", async () => {
	const projects = [project, ...(await Promise.all(Array.from({ length: 5 }, () => k.thingIn(k.pi))))];
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		const keys = projects.map((project, index) => ({ project, card: "one", revision: 1, slotAt: due + index }));
		for (const key of keys) {
			await store.setEnabled({ project: key.project, enabled: true, now: due - 100, replacements: [] }, ctx);
			await store.replacePlan(
				{ project: key.project, card: key.card, expectedRevision: 0, nextAt: key.slotAt },
				ctx,
			);
		}
		await store.replacePlan({ project, card: "same-project", expectedRevision: 0, nextAt: due }, ctx);
		const now = due + 10;
		const offered = await store.due({ now }, ctx);
		assert.equal(new Set(offered.map(({ project }) => project)).size, 4);
		const outcomes = await Promise.all(
			keys.map(async (key) => ({ key, token: await store.claim({ key, now }, ctx) })),
		);
		assert.equal(outcomes.filter(({ token }) => token !== null).length, 4);
		assert.deepEqual(await store.due({ now }, ctx), []);
		assert.equal(await store.nextWake({ now }, ctx), now + PULSE_LEASE_MS);
		const taken = outcomes.find(({ key, token }) => key.project !== project && token !== null);
		assert.ok(taken?.token);
		await store.settle({ key: taken.key, token: taken.token, now, nextAt: 0, outcome: "silent" }, ctx);
		const candidates = await store.due({ now }, ctx);
		assert.equal(candidates.length, 1);
		const blocked = outcomes
			.filter(({ key, token }) => key !== taken.key && token !== null)
			.map(({ key }) => key.project);
		assert.ok(
			blocked.every((project) => project !== candidates[0]?.project),
			"a project with a live lease cannot take the free global slot",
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
		assert.equal(await store.nextWake({ now: due }, ctx), expiry);
		assert.equal(await store.claim({ key, now: expiry - 1 }, ctx), null);
		const successor = await store.claim({ key, now: expiry }, ctx);
		assert.ok(successor);
		assert.notEqual(successor, token);
		const settlement = { key, now: expiry + 1, nextAt: 0, outcome: "silent" } as const;
		assert.equal(await store.settle({ ...settlement, token }, ctx), false);
		assert.equal(await store.settle({ ...settlement, token: successor }, ctx), true);
		assert.equal(await store.settle({ ...settlement, token: successor }, ctx), false);
		assert.equal(await store.nextWake({ now: expiry + 1 }, ctx), null);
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
		assert.equal(await store.nextWake({ now }, ctx), now + PULSE_LEASE_MS);
		assert.equal(await store.replacePlan({ project, card: key.card, expectedRevision: 0, nextAt: 0 }, ctx), null);
		assert.equal(await store.replacePlan({ project, card: key.card, expectedRevision: 1, nextAt: 0 }, ctx), 2);
		assert.equal(await store.replacePlan({ project, card: key.card, expectedRevision: 2, nextAt: due }, ctx), 3);
		assert.equal(await store.renew({ key, token, now }, ctx), false);
		assert.equal(await store.settle({ key, token, now, nextAt: 0, outcome: "active" }, ctx), false);
		assert.deepEqual(await store.history({ project, card: key.card }, ctx), []);
		assert.equal((await store.due({ now }, ctx))[0]?.revision, 3);
	}, context);
});

it("defaults a project off and fences in-flight work when disabled, even after re-enable", async () => {
	const disabled = await k.thingIn(k.pi);
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		const key = { project: disabled, card: "gate", revision: 1, slotAt: due };
		await store.replacePlan({ project: disabled, card: key.card, expectedRevision: 0, nextAt: due }, ctx);
		assert.equal(await store.nextWake({ now: due }, ctx), null);
		assert.equal(await store.claim({ key, now: due }, ctx), null);
		assert.equal(
			await store.setEnabled({ project: disabled, enabled: true, now: due - 1, replacements: [] }, ctx),
			true,
		);
		const token = await store.claim({ key, now: due }, ctx);
		assert.ok(token);
		assert.equal(
			await store.setEnabled({ project: disabled, enabled: false, now: due + 1, replacements: [] }, ctx),
			true,
		);
		assert.equal(await store.nextWake({ now: due + 1 }, ctx), null);
		assert.equal(await store.renew({ key, token, now: due + 1 }, ctx), false);
		assert.equal(await store.settle({ key, token, now: due + 1, nextAt: 0, outcome: "active" }, ctx), false);
		assert.equal(
			await store.setEnabled({ project: disabled, enabled: true, now: due + 2, replacements: [] }, ctx),
			false,
		);
		assert.equal(
			await store.setEnabled(
				{
					project: disabled,
					enabled: true,
					now: due + 2,
					replacements: [{ card: key.card, revision: 2, nextAt: due + 10 }],
				},
				ctx,
			),
			false,
		);
		assert.equal(await store.nextWake({ now: due + 2 }, ctx), null);
		assert.equal(
			await store.setEnabled(
				{
					project: disabled,
					enabled: true,
					now: due + 2,
					replacements: [{ card: key.card, revision: 1, nextAt: due + 10 }],
				},
				ctx,
			),
			true,
		);
		assert.deepEqual(await store.due({ now: due + 2 }, ctx), []);
		assert.deepEqual(await store.history({ project: disabled, card: key.card }, ctx), []);
		assert.equal(await store.nextWake({ now: due + 2 }, ctx), due + 10);
	}, context);
});

async function observe<T>(read: () => Promise<T | undefined>): Promise<T> {
	const deadline = Date.now() + 2_500;
	for (;;) {
		const found = await read();
		if (found !== undefined) return found;
		if (Date.now() >= deadline) assert.fail("Pulse dispatch did not settle");
		await delay(10);
	}
}

it("runs through the real clock and store while a slow project leaves another project free", async () => {
	const other = await k.thingIn(k.pi);
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		const evaluation = Promise.withResolvers<ReturnType<typeof observedGoal>>();
		const entered = Promise.withResolvers<void>();
		const errors: unknown[] = [];
		const dispatcher = createPulseDispatcher({
			store,
			ctx,
			async check(key) {
				if (key.project !== project) return observedGoal("fail");
				entered.resolve();
				return evaluation.promise;
			},
			nextSlot() {
				return 0;
			},
			onError(error) {
				errors.push(error);
			},
		});
		try {
			const now = Date.now();
			await store.replacePlan({ project, card: "slow", expectedRevision: 0, nextAt: now }, ctx);
			dispatcher.request();
			await entered.promise;
			await store.setEnabled({ project: other, enabled: true, now, replacements: [] }, ctx);
			await store.replacePlan({ project: other, card: "quick", expectedRevision: 0, nextAt: now }, ctx);
			dispatcher.request();
			assert.equal(
				(await observe(async () => (await store.history({ project: other, card: "quick" }, ctx))[0])).outcome,
				"silent",
			);
			assert.deepEqual(await store.history({ project, card: "slow" }, ctx), []);
			evaluation.resolve(observedGoal("fail"));
			await observe(async () => (await store.history({ project, card: "slow" }, ctx))[0]);
			assert.deepEqual(errors, []);
		} finally {
			dispatcher.close();
			evaluation.resolve(observedGoal("fail"));
		}
	}, context);
});

it("drops a late evaluation after disable and re-enable, then dispatches fresh work", async () => {
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		const entered = Promise.withResolvers<void>();
		const late = Promise.withResolvers<ReturnType<typeof observedGoal>>();
		const errors: unknown[] = [];
		const dispatcher = createPulseDispatcher({
			store,
			ctx,
			async check(key) {
				if (key.card === "fresh") return observedGoal("fail");
				entered.resolve();
				return late.promise;
			},
			nextSlot() {
				return 0;
			},
			onError(error) {
				errors.push(error);
			},
		});
		try {
			const now = Date.now();
			await store.replacePlan({ project, card: "stale", expectedRevision: 0, nextAt: now }, ctx);
			dispatcher.request();
			await entered.promise;
			assert.equal(await store.setEnabled({ project, enabled: false, now, replacements: [] }, ctx), true);
			assert.equal(
				await store.setEnabled(
					{ project, enabled: true, now, replacements: [{ card: "stale", revision: 1, nextAt: now + 300_000 }] },
					ctx,
				),
				true,
			);
			await store.replacePlan({ project, card: "fresh", expectedRevision: 0, nextAt: now }, ctx);
			dispatcher.request();
			late.resolve(observedGoal("pass"));
			await observe(async () => (await store.history({ project, card: "fresh" }, ctx))[0]);
			assert.deepEqual(await store.history({ project, card: "stale" }, ctx), []);
			assert.deepEqual(errors, []);
		} finally {
			dispatcher.close();
			late.resolve(observedGoal("pass"));
		}
	}, context);
});

it("records a bounced check as Failed and leaves advancement to the original schedule", async () => {
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		const now = Date.now();
		const errors: unknown[] = [];
		const failure = new Error("snapshot temporarily unavailable");
		const dispatcher = createPulseDispatcher({
			store,
			ctx,
			async check() {
				throw failure;
			},
			nextSlot(key, outcome) {
				assert.equal(outcome, "failed");
				return key.slotAt + 300_000;
			},
			onError(error) {
				errors.push(error);
			},
		});
		try {
			await store.replacePlan({ project, card: "flaky", expectedRevision: 0, nextAt: now }, ctx);
			dispatcher.request();
			assert.equal(
				(await observe(async () => (await store.history({ project, card: "flaky" }, ctx))[0])).outcome,
				"failed",
			);
			assert.equal(await store.nextWake({ now }, ctx), now + 300_000);
			assert.equal(errors.length, 1);
		} finally {
			dispatcher.close();
		}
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
		const oldest = history.at(-1);
		assert.ok(oldest && "slotAt" in oldest);
		assert.equal(oldest.slotAt, due + 2 * 300_000);
		assert.equal(
			await store.claim({ key: { project, card, revision: 1, slotAt: due }, now: due + 99_000_000 }, ctx),
			null,
		);
	}, context);
});
