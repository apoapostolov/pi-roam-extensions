import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type IdOf,
	type PiRoamPrincipal,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer } from "@earendil-works/pi-roam/v1/testing";
import { ProjectKind } from "../contract.ts";
import { projectsPlugin } from "../plugin.ts";
import { projectServer as server } from "../server.ts";
import { servePulseCards } from "../src/pulse/cards.ts";
import { PulseCards } from "../src/pulse/cards-contract.ts";
import { PulseStore } from "../src/pulse/store.ts";

const facet = defineFacet((host, self) => {
	server.setup(host, self);
	servePulseCards(host);
});
const root = fileURLToPath(new URL("../", import.meta.url));
const input = {
	name: "  Release pulse  ",
	goal: {
		instruction: "  Check the release.  ",
		condition: { kind: "pull-checks-failed" as const, url: "https://github.com/acme/film/pull/42" },
		review: [],
		completion: [],
	},
	schedule: { kind: "repeat", zone: "UTC", mode: "standard", amount: 5, unit: "minute" } as const,
};

let k: KindServer<typeof ProjectKind>;
beforeEach(async () => {
	k = await kindServer({ name: projectsPlugin.name, root, server: facet }, ProjectKind, context);
});
afterEach(() => k?.close());

function near(project: IdOf<typeof ProjectKind>, principal: PiRoamPrincipal, workspace: WorkspaceId = k.pi) {
	// Use the casing of a real remote call bound to the named project, with no server/root edit fallback.
	return <T>(
		run: (
			ref: import("@earendil-works/pi-roam/v1").Reference<typeof PulseCards>,
			ctx: import("@earendil-works/pi-roam/v1").Ctx<PiRoamPrincipal>,
		) => Promise<T>,
	) =>
		k.host.root(
			async (ctx) => {
				const ref = await ctx.get(PulseCards, { workspace, project });
				try {
					return await run(ref, ctx);
				} finally {
					ref.release();
				}
			},
			context,
			{ principal },
		);
}

it("stores the complete draft, preserves it across reload, and fences a stale editor", async () => {
	const editor = await k.person("Pulse editor");
	const project = await k.thingIn(k.pi);
	const edit = near(project, editor);
	const saved = await edit((ref, ctx) => ref.save({ kind: "create", ...input }, ctx));
	assert.ok(saved);
	assert.equal(saved.revision, 1);
	await k.reload();
	const original = await edit((ref, ctx) => ref.list({}, ctx));
	assert.equal(original.enabled, false);
	assert.equal(original.canEdit, true);
	assert.equal(original.cards[0]?.card, saved.card);
	assert.equal(original.cards[0]?.name, "Release pulse");
	assert.equal(original.cards[0]?.goal.instruction, "Check the release.");
	assert.deepEqual(original.cards[0]?.goal.condition, input.goal.condition);
	assert.equal(original.cards[0]?.slotAt, 0);
	await assert.rejects(
		edit((ref, ctx) => ref.save({ kind: "edit", card: saved.card, expectedRevision: 1, ...input, name: "   " }, ctx)),
		/name/i,
	);
	assert.equal(await edit((ref, ctx) => ref.arm({ card: saved.card, revision: 1 }, ctx)), null);
	assert.equal(await edit((ref, ctx) => ref.setEnabled({ enabled: true }, ctx)), true);
	assert.equal(await edit((ref, ctx) => ref.arm({ card: saved.card, revision: 1 }, ctx)), 2);
	assert.equal(
		await edit((ref, ctx) =>
			ref.save({ kind: "edit", card: saved.card, expectedRevision: 1, ...input, name: "Stale edit" }, ctx),
		),
		null,
	);
	const edited = await edit((ref, ctx) =>
		ref.save(
			{
				kind: "edit",
				card: saved.card,
				expectedRevision: 2,
				...input,
				name: "New release pulse",
				schedule: { ...input.schedule, amount: 7 },
			},
			ctx,
		),
	);
	assert.deepEqual(edited, { card: saved.card, revision: 3 });
	const current = (await edit((ref, ctx) => ref.list({}, ctx))).cards[0];
	assert.equal(current?.name, "New release pulse");
	assert.equal(current?.rule.kind, "repeat");
	assert.equal(current.rule.amount, 7);
	assert.ok(current.slotAt > Date.now());
	const request = await edit((ref, ctx) => ref.checkNow({ card: saved.card, revision: 3 }, ctx));
	assert.ok(request);
	assert.equal(await edit((ref, ctx) => ref.checkNow({ card: saved.card, revision: 3 }, ctx)), request);
	assert.equal(await edit((ref, ctx) => ref.pause({ card: saved.card, revision: 3 }, ctx)), 4);
	await k.reload();
	const paused = (await edit((ref, ctx) => ref.list({}, ctx))).cards[0];
	assert.equal(paused?.paused, "manual");
	assert.equal(paused.slotAt, 0);
	assert.equal(await edit((ref, ctx) => ref.checkNow({ card: saved.card, revision: 3 }, ctx)), null);
	assert.equal(await edit((ref, ctx) => ref.arm({ card: saved.card, revision: 4 }, ctx)), 5);
	assert.equal(await edit((ref, ctx) => ref.remove({ card: saved.card, revision: 4 }, ctx)), false);
	assert.equal(await edit((ref, ctx) => ref.remove({ card: saved.card, revision: 5 }, ctx)), true);
	assert.deepEqual((await edit((ref, ctx) => ref.list({}, ctx))).cards, []);
	assert.deepEqual(await edit((ref, ctx) => ref.history({ card: saved.card }, ctx)), []);
});

it("lets project viewers read, refuses every write after downgrade, and isolates another project's cards", async () => {
	const editor = await k.person("Pulse owner");
	const collaborator = await k.person("Pulse collaborator");
	const project = await k.thingIn(k.pi);
	const other = await k.thingIn(k.pi);
	const party = { kind: "person", person: collaborator.person } as const;
	const saved = await near(project, editor)((ref, ctx) => ref.save({ kind: "create", ...input }, ctx));
	assert.ok(saved);
	await near(project, editor)((ref, ctx) => ref.setEnabled({ enabled: true }, ctx));
	await k.role(k.pi, project, party, "editor");
	const view = near(project, collaborator);
	assert.equal((await view((ref, ctx) => ref.list({}, ctx))).canEdit, true);
	await k.role(k.pi, project, party, "viewer");
	const list = await view((ref, ctx) => ref.list({}, ctx));
	assert.equal(list.canEdit, false);
	assert.deepEqual(
		list.cards.map(({ card }) => card),
		[saved.card],
	);
	assert.deepEqual(await view((ref, ctx) => ref.history({ card: saved.card }, ctx)), []);
	const denied = { code: "forbidden" };
	await assert.rejects(
		view((ref, ctx) => ref.pause(saved, ctx)),
		denied,
	);
	await assert.rejects(
		view((ref, ctx) => ref.remove(saved, ctx)),
		denied,
	);
	await assert.rejects(
		view((ref, ctx) => ref.save({ kind: "create", ...input }, ctx)),
		denied,
	);
	await assert.rejects(
		view((ref, ctx) => ref.arm({ card: saved.card, revision: 1 }, ctx)),
		denied,
	);
	await assert.rejects(
		view((ref, ctx) => ref.checkNow({ card: saved.card, revision: 1 }, ctx)),
		denied,
	);
	await assert.rejects(
		view((ref, ctx) => ref.setEnabled({ enabled: false }, ctx)),
		denied,
	);
	const elsewhere = near(other, editor);
	assert.deepEqual((await elsewhere((ref, ctx) => ref.list({}, ctx))).cards, []);
	assert.equal(
		await elsewhere((ref, ctx) => ref.save({ kind: "edit", ...input, card: saved.card, expectedRevision: 1 }, ctx)),
		null,
	);
	await k.role(k.pi, project, party, "none");
	await assert.rejects(
		view((ref, ctx) => ref.list({}, ctx)),
		denied,
	);
	await k.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		assert.deepEqual(await store.due({ now: Date.now() }, ctx), []);
	}, context);
});
