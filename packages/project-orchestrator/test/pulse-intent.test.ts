import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, defineFacet } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { kindServer } from "@earendil-works/pi-roam/v1/testing";
import { ProjectKind } from "../contract.ts";
import { projectsPlugin } from "../plugin.ts";
import { projectServer as server } from "../server.ts";
import { PulseStore, servePulseStore } from "../src/pulse/store.ts";

it("stores only granted Active intents, including final completion, and never replays across disable", async (test) => {
	const facet = defineFacet((host, self) => {
		server.setup(host, self);
		servePulseStore(host);
	});
	const k = await kindServer(
		{ name: projectsPlugin.name, root: fileURLToPath(new URL("../", import.meta.url)), server: facet },
		ProjectKind,
		context,
	);
	test.after(() => k.close());
	const project = await k.thingIn(k.pi);
	const actor = await k.person("Pulse editor");
	const destination = "1" as ConversationKey;
	const pull = "https://github.com/acme/film/pull/42";
	const now = 1_800_000_000_000;
	const grant = { person: actor.person, destination };
	const decision = { verdict: "pass", url: pull, observedAt: now, value: "merged" } as const;
	const goal = {
		instruction: "Check the release",
		condition: { kind: "pull-state", state: "merged", url: pull },
		review: [],
		completion: [],
	} as const;
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		await store.setEnabled({ project, enabled: true, now, replacements: [] }, ctx);
		for (const card of ["silent", "no-grant", "preview", "final"] as const) {
			assert.equal(
				await store.saveCalendar(
					{
						project,
						card,
						expectedRevision: 0,
						now,
						schedule: { kind: "repeat", zone: "UTC", mode: "standard", amount: 5, unit: "minute" },
						config: { workspace: k.pi, name: card, goal: { ...goal, review: [], completion: [] } },
						...(card === "no-grant" ? {} : { grant }),
					},
					ctx,
				),
				1,
			);
			const revision =
				card === "preview" ? 1 : await store.armCalendar({ project, card, expectedRevision: 1, now }, ctx);
			assert.ok(revision);
			const requestId = await store.requestCheck({ project, card, revision, now }, ctx);
			assert.ok(requestId);
			const key = { project, card, revision, requestId };
			const token = await store.claim({ key, now }, ctx);
			assert.ok(token);
			assert.equal(
				await store.settle(
					{
						key,
						token,
						now,
						nextAt: 0,
						outcome: card === "silent" ? "silent" : "active",
						evidence: {
							goal: card === "silent" ? { ...decision, verdict: "fail" } : decision,
							review: [],
							completion: card === "final" ? [decision] : [],
						},
					},
					ctx,
				),
				true,
			);
		}
		assert.equal((await store.completionState({ project, card: "final" }, ctx))?.paused, true);
		assert.equal((await store.history({ project, card: "no-grant" }, ctx))[0]?.delivery, "blocked");
	}, context);
	await k.reload();
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		const intent = await store.takeDelivery({ now }, ctx);
		assert.equal(intent?.key.card, "final");
		assert.ok(intent);
		assert.equal(intent.pull, pull);
		assert.deepEqual(intent.grant, grant);
		assert.deepEqual(await store.deliveryLease({ key: intent.key, token: intent.token, now }, ctx), intent);
		assert.equal(await store.takeDelivery({ now }, ctx), null);
		const later = now + 60_001;
		const recovered = await store.takeDelivery({ now: later }, ctx);
		assert.ok(recovered);
		assert.equal(recovered.resultId, intent.resultId);
		assert.notEqual(recovered.token, intent.token);
		assert.equal(
			await store.finishDelivery({ key: intent.key, token: intent.token, now: later, outcome: "admitted" }, ctx),
			false,
		);
		await store.setEnabled({ project, enabled: false, now: later, replacements: [] }, ctx);
		await store.setEnabled({ project, enabled: true, now: later + 1, replacements: [] }, ctx);
		assert.equal(
			await store.deliveryLease({ key: recovered.key, token: recovered.token, now: later + 1 }, ctx),
			null,
		);
		assert.equal(await store.takeDelivery({ now: later + 60_001 }, ctx), null);
		assert.equal((await store.history({ project, card: "final" }, ctx))[0]?.delivery, "blocked");
		assert.equal(await store.remove({ project, card: "final", revision: recovered.key.revision }, ctx), true);
		assert.equal(await store.completionState({ project, card: "final" }, ctx), null);
		assert.deepEqual(await store.history({ project, card: "final" }, ctx), []);
	}, context);
});
