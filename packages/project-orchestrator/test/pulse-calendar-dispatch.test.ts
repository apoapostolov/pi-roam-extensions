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
import { PulseStore, servePulseStore } from "../src/pulse/store.ts";
import { observedGoal } from "./pulse-evidence-fixture.ts";

const facet = defineFacet((host, self) => {
	server.setup(host, self);
	servePulseStore(host);
});
const root = fileURLToPath(new URL("../", import.meta.url));
const minute = 60_000;
const anchor = Math.floor(Date.now() / minute) * minute;
const repeat = { kind: "repeat", zone: "UTC", mode: "smart", amount: 5, unit: "minute" } as const;

let k: KindServer<typeof ProjectKind>;
let project: ThingId;
beforeEach(async () => {
	k = await kindServer({ name: projectsPlugin.name, root, server: facet }, ProjectKind, context);
	project = await k.thingIn(k.pi);
});
afterEach(() => k?.close());

async function waitFor(probe: () => Promise<boolean>) {
	for (const deadline = Date.now() + 2_500; !(await probe()); ) {
		assert.ok(Date.now() < deadline, "calendar dispatch did not settle");
		await delay(10);
	}
}

it("stores a validated draft off, explicitly arms it, and reloads the same normalized rule", async () => {
	const card = { project, card: "repeat" };
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		assert.equal(await store.saveCalendar({ ...card, expectedRevision: 0, now: anchor, schedule: repeat }, ctx), 1);
		assert.equal(await store.armCalendar({ ...card, expectedRevision: 1, now: anchor }, ctx), null);
		assert.equal(await store.setEnabled({ project, enabled: true, now: anchor, replacements: [] }, ctx), true);
		assert.equal(await store.nextWake({ now: anchor }, ctx), null);
		assert.equal(await store.armCalendar({ ...card, expectedRevision: 1, now: anchor + minute }, ctx), 2);
		assert.equal(await store.nextWake({ now: anchor }, ctx), anchor + 5 * minute);
		await assert.rejects(
			store.saveCalendar(
				{ ...card, expectedRevision: 2, now: anchor + minute, schedule: { ...repeat, amount: 4 } },
				ctx,
			),
			/interval/,
		);
	}, context);
	await k.reload();
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		assert.deepEqual(await store.calendarState(card, ctx), {
			revision: 2,
			rule: { ...repeat, anchorAt: anchor },
			slotAt: anchor + 5 * minute,
			silentStreak: 0,
		});
		assert.equal(
			await store.saveCalendar({ ...card, expectedRevision: 1, now: anchor, schedule: repeat }, ctx),
			null,
		);
		assert.equal(
			await store.saveCalendar(
				{ ...card, expectedRevision: 2, now: anchor + minute, schedule: { ...repeat, amount: 7 } },
				ctx,
			),
			3,
		);
		assert.equal(
			await store.nextWake({ now: anchor }, ctx),
			anchor + 8 * minute,
			"editing an armed card replans from its new grid",
		);
		assert.equal(
			await store.setEnabled({ project, enabled: false, now: anchor + minute, replacements: [] }, ctx),
			true,
		);
		assert.equal(
			await store.setEnabled({ project, enabled: true, now: anchor + 25 * minute, replacements: [] }, ctx),
			true,
		);
		assert.equal(
			await store.nextWake({ now: anchor + 25 * minute }, ctx),
			anchor + 29 * minute,
			"enablement does not replay paused time",
		);
	}, context);
});

it("persists Smart progress and lets a manual Active check pull a relaxed calendar forward", async () => {
	const card = { project, card: "smart" };
	let now = anchor;
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		await store.setEnabled({ project, enabled: true, now, replacements: [] }, ctx);
		await store.saveCalendar({ ...card, expectedRevision: 0, now, schedule: repeat }, ctx);
		await store.armCalendar({ ...card, expectedRevision: 1, now }, ctx);
		const dispatcher = createPulseDispatcher({
			store,
			ctx,
			now: () => now,
			async check() {
				return observedGoal("fail");
			},
			onError(error) {
				assert.fail(String(error));
			},
		});
		try {
			now = anchor + 5 * minute;
			dispatcher.request();
			await waitFor(async () => (await store.calendarState(card, ctx))?.silentStreak === 1);
			now = anchor + 10 * minute;
			dispatcher.request();
			await waitFor(async () => (await store.calendarState(card, ctx))?.silentStreak === 2);
			assert.equal((await store.calendarState(card, ctx))?.slotAt, anchor + 20 * minute);
		} finally {
			dispatcher.close();
		}
	}, context);
	await k.reload();
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		now = anchor + 11 * minute;
		assert.equal((await store.calendarState(card, ctx))?.silentStreak, 2);
		assert.ok(await store.requestCheck({ ...card, revision: 2, now }, ctx));
		const dispatcher = createPulseDispatcher({
			store,
			ctx,
			now: () => now,
			async check() {
				return observedGoal("pass");
			},
			onError(error) {
				assert.fail(String(error));
			},
		});
		try {
			dispatcher.request();
			await waitFor(async () => (await store.history(card, ctx)).length === 3);
			assert.equal((await store.calendarState(card, ctx))?.slotAt, anchor + 15 * minute);
			assert.equal((await store.calendarState(card, ctx))?.silentStreak, 0);
			assert.equal((await store.history(card, ctx))[0]?.outcome, "active");
		} finally {
			dispatcher.close();
		}
	}, context);
});

it("coalesces a repeating backlog into one check and records the covered interval", async () => {
	const card = { project, card: "catch-up" };
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		await store.setEnabled({ project, enabled: true, now: anchor, replacements: [] }, ctx);
		await store.saveCalendar({ ...card, expectedRevision: 0, now: anchor, schedule: repeat }, ctx);
		await store.armCalendar({ ...card, expectedRevision: 1, now: anchor }, ctx);
		const now = anchor + 32 * minute;
		let checked = 0;
		const dispatcher = createPulseDispatcher({
			store,
			ctx,
			now: () => now,
			async check() {
				checked++;
				return observedGoal("fail");
			},
			onError(error) {
				assert.fail(String(error));
			},
		});
		try {
			dispatcher.request();
			await waitFor(async () => (await store.history(card, ctx)).length === 1);
			assert.equal(checked, 1);
			const [receipt] = await store.history(card, ctx);
			assert.deepEqual(receipt?.catchUp, { from: anchor + 10 * minute, through: now });
			assert.equal((await store.calendarState(card, ctx))?.silentStreak, 0);
			assert.equal(await store.nextWake({ now }, ctx), anchor + 35 * minute);
		} finally {
			dispatcher.close();
		}
	}, context);
});

it("marks a one-off beyond grace Missed without invoking the evaluator and runs one within grace once", async () => {
	const old = { project, card: "old" };
	const within = { project, card: "within" };
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		const now = anchor - 40 * minute;
		await store.setEnabled({ project, enabled: true, now, replacements: [] }, ctx);
		for (const [card, at] of [
			[old, anchor - 31 * minute],
			[within, anchor - 30 * minute],
		] as const) {
			const date = new Date(at).toISOString().slice(0, 16);
			await store.saveCalendar(
				{ ...card, expectedRevision: 0, now, schedule: { kind: "once", zone: "UTC", date: { local: date } } },
				ctx,
			);
			await store.armCalendar({ ...card, expectedRevision: 1, now }, ctx);
		}
		const checked: string[] = [];
		const dispatcher = createPulseDispatcher({
			store,
			ctx,
			now: () => anchor,
			async check(key) {
				checked.push(key.card);
				return observedGoal("pass");
			},
			onError(error) {
				assert.fail(String(error));
			},
		});
		try {
			dispatcher.request();
			await waitFor(async () => (await store.history(within, ctx)).length === 1);
			assert.deepEqual(checked, [within.card]);
			assert.equal((await store.history(old, ctx))[0]?.outcome, "missed");
			assert.equal((await store.history(within, ctx))[0]?.outcome, "active");
			assert.equal(await store.nextWake({ now: anchor }, ctx), null);
		} finally {
			dispatcher.close();
		}
	}, context);
});
