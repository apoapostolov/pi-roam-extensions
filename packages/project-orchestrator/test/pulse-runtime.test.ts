import assert from "node:assert/strict";
import { it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { kindServer } from "@earendil-works/pi-roam/v1/testing";
import { ProjectKind } from "../contract.ts";
import { projectsPlugin } from "../plugin.ts";
import server from "../server.ts";
import { PulseStore } from "../src/pulse/store.ts";

it("runs a saved one-off with current project evidence after reload, without needing a page", async (test) => {
	const k = await kindServer(
		{ name: projectsPlugin.name, root: fileURLToPath(new URL("../", import.meta.url)), server },
		ProjectKind,
		context,
	);
	test.after(() => k.close());
	const project = await k.thingIn(k.pi);
	const editor = await k.person("Pulse editor");
	const due = Math.floor(Date.now() / 60_000) * 60_000;
	const savedAt = due - 60_000;
	const card = "watch-release";
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		try {
			assert.equal(
				await store.saveCalendar(
					{
						project,
						card,
						actor: editor.person,
						expectedRevision: 0,
						now: savedAt,
						config: {
							workspace: k.pi,
							name: "Watch the release",
							goal: {
								instruction: "Check the release",
								condition: { kind: "pull-checks-failed", url: "https://github.com/acme/film/pull/42" },
								review: [],
								completion: [],
							},
						},
						schedule: { kind: "once", zone: "UTC", date: { local: new Date(due).toISOString().slice(0, 16) } },
					},
					ctx,
				),
				1,
			);
			assert.equal(await store.setEnabled({ project, enabled: true, now: savedAt, replacements: [] }, ctx), true);
			assert.equal(await store.armCalendar({ project, card, expectedRevision: 1, now: savedAt }, ctx), 2);
		} finally {
			store.release();
		}
	}, context);
	await k.reload();
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		try {
			const limit = Date.now() + 4_000;
			for (;;) {
				const rows = await store.history({ project, card }, ctx);
				if (rows.length === 0) {
					assert.ok(Date.now() < limit, "saved one-off did not settle");
					await delay(15);
					continue;
				}
				assert.equal(rows.length, 1);
				const [receipt] = rows;
				assert.equal(receipt?.outcome, "needs-input");
				assert.equal(receipt.evidence?.goal.verdict, "unknown");
				assert.equal("slotAt" in receipt && receipt.slotAt, due);
				assert.equal(receipt.delivery, undefined);
				assert.equal(await store.nextWake({ now: Date.now() }, ctx), null);
				assert.equal(await store.deliveryWake({}, ctx), null);
				break;
			}
		} finally {
			store.release();
		}
	}, context);
});
