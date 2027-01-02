import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type ThingId } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { owner, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { fetchConnection, GenuiConnectionKind } from "../connection.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const ENDPOINT = "https://commons.wikimedia.org/w/api.php";

it("provisions a fixed endpoint and refuses a live policy denial before fetching", async () => {
	const admin = await mkdtemp(join(tmpdir(), "genui-policy-"));
	const file = join(admin, "pi.json");
	await writeFile(file, JSON.stringify({ kinds: {} }));
	const server = await testServer({ plugins: [ROOT], admin: { folder: admin } }, context);
	const original = globalThis.fetch;
	let calls = 0;
	try {
		const me = await owner(server, context);
		const store = await thingsStore(server.host, context);
		const pi = store.pi;
		assert.equal(
			(await store.placesIn(pi, context)).some((row) => row.kind === GenuiConnectionKind.name),
			false,
		);
		await assert.rejects(() =>
			server.host.root(
				async (ctx) =>
					makeThing(
						await ctx.get(Things, {}),
						GenuiConnectionKind,
						{
							workspace: pi,
							name: "Arbitrary URL",
							input: { endpoint: "https://example.com/" as "wikimedia" },
							by: { kind: "person", person: me.person },
						},
						ctx,
					),
				context,
			),
		);
		const made = await server.host.root(
			async (ctx) =>
				makeThing(
					await ctx.get(Things, {}),
					GenuiConnectionKind,
					{
						workspace: pi,
						name: "Wikimedia",
						input: { endpoint: "wikimedia" },
						by: { kind: "person", person: me.person },
					},
					ctx,
				),
			context,
		);
		const thing = made.thing as unknown as ThingId;
		globalThis.fetch = async (input, init) => {
			assert.equal(String(input), ENDPOINT);
			assert.equal(init?.redirect, "error");
			calls++;
			return new Response("ok");
		};
		assert.equal(await server.host.root((ctx) => fetchConnection(thing, ctx), context), "ok");
		assert.equal(calls, 1);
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
		const attempt = server.host.root((ctx) => fetchConnection(thing, ctx), context);
		const refused = assert.rejects(attempt, /aborted/);
		await running;
		await writeFile(file, JSON.stringify({ kinds: { "apo.genui.connection": { deny: [{ url: ENDPOINT }] } } }));
		await server.apply(context);
		await refused;
		await assert.rejects(() => server.host.root((ctx) => fetchConnection(thing, ctx), context));
		assert.equal(calls, 2);
		await assert.rejects(() =>
			server.host.root(
				async (ctx) =>
					makeThing(
						await ctx.get(Things, {}),
						GenuiConnectionKind,
						{
							workspace: pi,
							name: "Blocked",
							input: { endpoint: "wikimedia" },
							by: { kind: "person", person: me.person },
						},
						ctx,
					),
				context,
			),
		);
	} finally {
		globalThis.fetch = original;
		await server.close(context);
		await rm(admin, { recursive: true, force: true });
	}
});
