// The settings on the server: what a new one starts with, two changes at once, who may change them.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type SessionId, type Source, until } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { DEFAULTS, type ReminderId, ReminderKind, type SomeSettings } from "../contract.ts";
import { thisPlugin } from "../plugin.ts";
import reminderServer from "../server.ts";

const OWNER_ONLY = /only an owner of this Pi/;
const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof ReminderKind>;
let thing: ReminderId;
beforeEach(async () => {
	k = await kindServer({ name: thisPlugin.name, root: ROOT, server: reminderServer }, ReminderKind, context);
	thing = await k.thingIn(k.pi);
});
afterEach(() => k.close());

it("starts with the owner's marks, and keeps two changes made at once", async () => {
	const ann = await k.person("Ann");
	await k.role(k.pi, thing, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, k.pi, thing, async (ref, ctx) => {
		await until(ref.settings!, (now) => JSON.stringify(now) === JSON.stringify(DEFAULTS), within("defaults", ctx));
		await Promise.all([ref.set!({ on: false }, ctx), ref.set!({ smallFirst: 170_000 }, ctx)]);
		await until(ref.settings!, (now) => !now.on && now.smallFirst === 170_000, within("both", ctx));
		assert.equal(ref.settings!.value.largeFirst, 250_000);
		await assert.rejects(ref.set!({ largeStep: 0 }, ctx));
	});
});

it("lets an owner alone choose the handoff: an Editor and an Admin agent are refused", async () => {
	const [ann, olga] = [await k.person("Ann"), await k.person("Olga")];
	await k.things.setOwner({ person: olga.person, owner: true }, context);
	const session = "s1" as SessionId;
	const agent = { kind: "worker", session } as const;
	const place = await k.workspace(session);
	await k.role(k.pi, thing, { kind: "person", person: ann.person }, "editor");
	await k.role(k.pi, thing, { kind: "agent", session }, "admin");
	await k.holding(olga, k.pi, thing, async (owned, ctx) => {
		const now = (handoff: string, first: number) =>
			until(
				owned.settings!,
				(is) => is.handoff === handoff && is.largeFirst === first,
				within(`${handoff} ${first}`, ctx),
			);
		await owned.set!({ handoff: "self" }, ctx);
		await now("self", 250_000);
		let first = 250_000;
		for (const [who, at] of [
			[ann, k.pi],
			[agent, place],
		] as const) {
			await k.holding(who, at, thing, async (ref, ctx) => {
				for (const handoff of ["self", "ask"] as const)
					await assert.rejects(ref.set!({ handoff, largeFirst: 500_000 }, ctx), OWNER_ONLY);
				// The marks and the switch are theirs as before; the refused call changed none.
				first += 50_000;
				await ref.set!({ largeFirst: first }, ctx);
			});
			await now("self", first);
		}
		await owned.set!({ handoff: "ask" }, ctx);
		await now("ask", first);
		// Two choices, one right after the other: the last one holds.
		await Promise.all([owned.set!({ handoff: "self" }, ctx), owned.set!({ handoff: "ask" }, ctx)]);
		await now("ask", first);
		await Promise.all([owned.set!({ handoff: "ask" }, ctx), owned.set!({ handoff: "self" }, ctx)]);
		await now("self", first);
		await assert.rejects(owned.set!({ handoff: "never" as never }, ctx));
		// No longer an owner, no longer theirs.
		await k.things.setOwner({ person: olga.person, owner: false }, context);
		await k.role(k.pi, thing, { kind: "person", person: olga.person }, "admin");
	});
	await k.holding(olga, k.pi, thing, (ref, ctx) => assert.rejects(ref.set!({ handoff: "self" }, ctx), OWNER_ONLY));
});

it("begins without the permission, and lets an owner alone give it to a new one", async () => {
	const [ann, olga] = [await k.person("Ann"), await k.person("Olga")];
	await k.things.setOwner({ person: olga.person, owner: true }, context);
	const place = await k.workspace("s1" as SessionId);
	const make = (by: Source, input: SomeSettings) =>
		k.things.make({ kind: ReminderKind.name, name: "Nearer", workspace: place, input, by }, context);
	const editor = { kind: "person", person: ann.person } as const;
	const agent = { kind: "agent", session: "s1" as SessionId } as const;
	for (const by of [editor, agent]) await assert.rejects(make(by, { handoff: "self" }), OWNER_ONLY);
	const owner = { kind: "person", person: olga.person } as const;
	for (const [by, input, handoff] of [
		[agent, {}, "ask"],
		[editor, {}, "ask"],
		[owner, {}, "ask"],
		[owner, { handoff: "self" }, "self"],
	] as const) {
		const made = (await make(by, { largeFirst: 300_000, ...input })) as ReminderId;
		await k.holding(olga, place, made, async (ref, ctx) => {
			await until(ref.settings!, (now) => now.largeFirst === 300_000, within("made", ctx));
			assert.equal(ref.settings!.value.handoff, handoff);
		});
		await k.things.remove({ thing: made, workspace: place }, context);
	}
});

it("lets a Viewer read, not change", async () => {
	const vic = await k.person("Vic");
	await k.role(k.pi, thing, { kind: "person", person: vic.person }, "viewer");
	assert.deepEqual(await k.granted(vic, k.pi, thing), ["read", "settings"]);
});
