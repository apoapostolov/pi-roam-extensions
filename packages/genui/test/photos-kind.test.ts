// The photo search settings on the server, on a real Pi (testServer): the seeded GenUI Photos thing, an owner saving
// the Unsplash access key into Pi's vault (only its last 4 characters kept as a hint), replacing it, removing it —
// and a person who is no owner refused the write.

import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type ThingId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	owner,
	type PagePerson,
	person,
	type TestServer,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { GenuiPhotosKind } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let server: TestServer;
let pi: WorkspaceId;
let photos: ThingId;

before(async () => {
	server = await testServer({ plugins: [ROOT] }, context);
	const store = await thingsStore(server.host, context);
	pi = store.pi;
	const found = (await store.placesIn(pi, context)).find((row) => row.kind === GenuiPhotosKind.name);
	assert.ok(found !== undefined, "the photos settings thing is seeded in Pi");
	photos = found.thing;
	// Pi's file vault is seeded as the server goes live: wait for it before a key is put into it.
	await server.host.root(async (ctx) => {
		const vault = (await ctx.get(OneThing, { kind: FileVaultKind.name })).thing;
		await until(vault, (id) => id !== "", within("the file vault", ctx));
	}, context);
});

after(async () => {
	await server.close(context);
});

/** Runs `fn` as the machine's owner, over a link signed in as them, as their page does. */
async function asOwner<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	const me: PagePerson = await owner(server, context);
	const client = await server.client(me, context);
	return client.root(fn, context);
}

it("lets the owner save the Unsplash access key, keep only its hint, replace it and remove it", async () => {
	await asOwner(async (ctx) => {
		const ref = await ctx.get(GenuiPhotosKind.contract, { workspace: pi, thing: photos });
		try {
			assert.equal(ref.unsplashKeySet?.value, false);
			assert.equal(ref.unsplashKeyHint?.value, "");
			await ref.setUnsplashKey!({ key: "  key-abcdefg-1234  " }, ctx);
			await until(ref.unsplashKeySet!, (on) => on === true, within("the key saved", ctx));
			assert.equal(ref.unsplashKeyHint!.value, "1234");
			await ref.setUnsplashKey!({ key: "another-key-5678" }, ctx);
			await until(ref.unsplashKeyHint!, (hint) => hint === "5678", within("the key replaced", ctx));
			await ref.removeUnsplashKey!({}, ctx);
			await until(ref.unsplashKeySet!, (on) => on === false, within("the key removed", ctx));
			assert.equal(ref.unsplashKeyHint!.value, "");
			assert.equal(ref.openverseKeySet?.value, false);
			assert.equal(ref.openverseKeyHint?.value, "");
			await ref.setOpenverseKey!({ id: "  client-abc-1234  ", secret: "  secret-abcdef  " }, ctx);
			await until(ref.openverseKeySet!, (on) => on === true, within("the credentials saved", ctx));
			assert.equal(ref.openverseKeyHint!.value, "1234");
			await ref.removeOpenverseKey!({}, ctx);
			await until(ref.openverseKeySet!, (on) => on === false, within("the credentials removed", ctx));
		} finally {
			ref.release();
		}
	});
});

it("gives a person who is no owner the read only: the key's methods are an owner's", async () => {
	const ann = await person(server, { name: "Ann", in: [pi], role: "editor" }, context);
	const client = await server.client(ann, context);
	await client.root(async (ctx) => {
		const ref = await ctx.get(GenuiPhotosKind.contract, { workspace: pi, thing: photos });
		try {
			assert.equal(ref.unsplashKeySet?.value, false, "the editor reads whether a key is set");
			assert.equal(ref.setUnsplashKey, undefined, "an editor is not given the key's method");
			assert.equal(ref.removeUnsplashKey, undefined, "an editor is not given the remove method");
			assert.equal(ref.openverseKeySet?.value, false, "the editor reads whether Openverse credentials are set");
			assert.equal(ref.setOpenverseKey, undefined, "an editor is not given the Openverse save");
			assert.equal(ref.removeOpenverseKey, undefined, "an editor is not given the Openverse remove");
		} finally {
			ref.release();
		}
	}, context);
});
