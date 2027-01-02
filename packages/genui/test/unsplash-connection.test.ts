import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type ThingId } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { owner, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { fetchUnsplashConnection, UnsplashConnectionKind } from "../unsplash-connection.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const ENDPOINT = "https://api.unsplash.com/search/photos";

it("declares the fixed Unsplash endpoint and cancels a search when policy denies it", async () => {
	const admin = await mkdtemp(join(tmpdir(), "genui-unsplash-policy-"));
	const file = join(admin, "pi.json");
	await writeFile(file, JSON.stringify({ kinds: {} }));
	const server = await testServer({ plugins: [ROOT], admin: { folder: admin } }, context);
	const original = globalThis.fetch;
	let calls = 0;
	try {
		const me = await owner(server, context);
		const pi = (await thingsStore(server.host, context)).pi;
		const make = (endpoint: "unsplash") =>
			server.host.root(
				async (ctx) =>
					makeThing(
						await ctx.get(Things, {}),
						UnsplashConnectionKind,
						{
							workspace: pi,
							name: "Unsplash",
							input: { endpoint },
							by: { kind: "person", person: me.person },
						},
						ctx,
					),
				context,
			);
		await assert.rejects(() => make("https://example.com/" as "unsplash"));
		const thing = (await make("unsplash")).thing as unknown as ThingId;
		globalThis.fetch = async (input, init) => {
			const target = new URL(String(input));
			assert.equal(`${target.origin}${target.pathname}`, ENDPOINT);
			assert.equal(target.searchParams.get("query"), "Pena Palace");
			assert.equal(init?.redirect, "error");
			assert.equal(new Headers(init?.headers).get("authorization"), "Client-ID test-key");
			calls++;
			return new Response("ok");
		};
		assert.equal(
			await server.host.root((ctx) => fetchUnsplashConnection(thing, "Pena Palace", "test-key", ctx), context),
			"ok",
		);
		let started!: () => void;
		const running = new Promise<void>((resolve) => {
			started = resolve;
		});
		globalThis.fetch = async (_input, init) => {
			calls++;
			started();
			return await new Promise<Response>((_resolve, reject) => {
				init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
			});
		};
		const refused = assert.rejects(
			server.host.root((ctx) => fetchUnsplashConnection(thing, "Pena Palace", "test-key", ctx), context),
			/aborted/,
		);
		await running;
		await writeFile(
			file,
			JSON.stringify({ kinds: { "apo.genui.unsplash-connection": { deny: [{ url: ENDPOINT }] } } }),
		);
		await server.apply(context);
		await refused;
		await assert.rejects(() =>
			server.host.root((ctx) => fetchUnsplashConnection(thing, "Pena Palace", "test-key", ctx), context),
		);
		await assert.rejects(() => make("unsplash"));
		assert.equal(calls, 2);
	} finally {
		globalThis.fetch = original;
		await server.close(context);
		await rm(admin, { recursive: true, force: true });
	}
});
