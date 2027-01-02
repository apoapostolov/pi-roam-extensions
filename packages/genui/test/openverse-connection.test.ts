// find_photos end to end with an agent on a faux model: the worker's tool calls the server's photo search remote,
// which asks the photo providers from a stand-in fetch (no real network). Without a key the search asks Wikimedia
// Commons; once the owner saves an Unsplash access key in Settings it asks Unsplash too, with the key.

import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	ManagedThingsList,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { GenuiConnectionKind } from "../connection.ts";
import {
	OPENVERSE_SEARCH_URL,
	OPENVERSE_TOKEN_URL,
	OpenverseSearchKind,
	OpenverseTokenKind,
} from "../connection-contract.ts";
import { GenuiPhotosKind } from "../contract.ts";
import { GENUI_FIND_PHOTOS } from "../names.ts";
import { checkOpenverseConnections, openverseSearch, openverseToken } from "../openverse-connection.ts";
import { UnsplashConnectionKind } from "../unsplash-connection.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

const WIKIMEDIA = {
	query: {
		pages: [
			{
				index: 1,
				title: "File:Pena Palace.jpg",
				imageinfo: [
					{
						mime: "image/jpeg",
						thumburl: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Pena.jpg/1280px-Pena.jpg",
						extmetadata: {
							ImageDescription: { value: "Pena Palace" },
							Artist: { value: "Jane" },
							LicenseShortName: { value: "CC BY-SA 4.0" },
						},
					},
				],
			},
		],
	},
};
const OPENVERSE = {
	results: [
		{
			url: "https://upload.wikimedia.org/a/openverse.jpg",
			title: "Openverse Commons",
			creator: "Ana",
			license: "cc0",
			provider: "wikimedia",
		},
		{
			url: "https://images.unsplash.com/openverse.jpg",
			title: "Openverse Unsplash",
			creator: "Sam",
			license: "cc-by",
			provider: "unsplash",
		},
		{ url: "https://93.184.216.34/ok.jpg", title: "Untrusted host", license: "cc0", provider: "flickr" },
		{ url: "https://upload.wikimedia.org.attacker.invalid/a.jpg", title: "Impostor", license: "cc0" },
		{ url: "https://user@upload.wikimedia.org/a.jpg", title: "Credentials", license: "cc0" },
	],
};

const UNSPLASH = {
	results: [
		{
			urls: { regular: "https://images.unsplash.com/photo-1?w=1080" },
			alt_description: "a palace in the mist",
			user: { name: "Sam" },
		},
	],
};

const realFetch = globalThis.fetch;
const asked: string[] = [];
const unsplashAuths: (string | null)[] = [];
const openverseAuths: (string | null)[] = [];
const tokenBodies: string[] = [];

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

const standIn = (async (input: string | URL | Request, init?: RequestInit) => {
	const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
	asked.push(url);
	if (url.startsWith("https://commons.wikimedia.org/")) return json(WIKIMEDIA);
	if (url === OPENVERSE_TOKEN_URL) {
		assert.equal(init?.method, "POST");
		assert.equal(init?.redirect, "error");
		tokenBodies.push(String(init?.body));
		return json({ access_token: "test-bearer" });
	}
	if (url.startsWith(OPENVERSE_SEARCH_URL)) {
		assert.equal(init?.redirect, "error");
		openverseAuths.push(new Headers(init?.headers).get("authorization"));
		return json(OPENVERSE);
	}
	if (url.startsWith("https://api.unsplash.com/")) {
		unsplashAuths.push(new Headers(init?.headers).get("authorization"));
		return json(UNSPLASH);
	}
	if (url.startsWith("https://93.184.216.34/ok.jpg"))
		return new Response(null, { status: 200, headers: { "content-type": "image/jpeg" } });
	return new Response(null, { status: 404 });
}) as typeof fetch;

let t: TestServer;
let h: TestHarness;
let photos: ThingId;
let admin: string;

beforeEach(async () => {
	asked.length = 0;
	unsplashAuths.length = 0;
	openverseAuths.length = 0;
	tokenBodies.length = 0;
	globalThis.fetch = standIn;
	admin = await mkdtemp(join(tmpdir(), "genui-photo-policy-"));
	await writeFile(join(admin, "pi.json"), JSON.stringify({ kinds: {} }));
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER], admin: { folder: admin } }, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
	const things = await thingsStore(t.host, context);
	const seeded = (await things.placesIn(things.pi, context)).find((row) => row.kind === GenuiPhotosKind.name);
	assert.ok(seeded !== undefined, "the GenUI Photos thing is seeded in Pi");
	photos = seeded.thing;
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		globalThis.fetch = realFetch;
		await rm(admin, { recursive: true, force: true });
	}
});

async function connection(workspace: WorkspaceId): Promise<ThingId> {
	const me = await owner(t, context);
	const made = await t.host.root(
		async (ctx) =>
			makeThing(
				await ctx.get(Things, {}),
				GenuiConnectionKind,
				{
					workspace,
					name: "Wikimedia",
					input: { endpoint: "wikimedia" },
					by: { kind: "person", person: me.person },
				},
				ctx,
			),
		context,
	);
	return made.thing as unknown as ThingId;
}

/** Asks the agent for a codemode script calling find_photos and answers the parsed result JSON. */
async function find(
	query: string,
	limit: number,
): Promise<{ photos: { url: string; caption: string; source: string; licence: string }[]; text: string }> {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code: `return await tools.${GENUI_FIND_PHOTOS}({ query: ${JSON.stringify(query)}, limit: ${limit} });`,
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Found them.")]),
	]);
	assert.equal((await h.ask("Find photos", context)).status, "done");
	const result = h.results().at(-1);
	assert.ok(result !== undefined && !result.isError, result?.text);
	return JSON.parse(result.text.slice(result.text.indexOf("{"))) as {
		photos: { url: string; caption: string; source: string; licence: string }[];
		text: string;
	};
}

async function openverseConnection(kind: "search" | "token", workspace: WorkspaceId): Promise<ThingId> {
	const me = await owner(t, context);
	return await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person" as const, person: me.person };
		const made =
			kind === "search"
				? await makeThing(
						things,
						OpenverseSearchKind,
						{ workspace, name: "Openverse search", input: { endpoint: "search" }, by },
						ctx,
					)
				: await makeThing(
						things,
						OpenverseTokenKind,
						{ workspace, name: "Openverse token", input: { endpoint: "token" }, by },
						ctx,
					);
		return made.thing as unknown as ThingId;
	}, context);
}
async function credentials(remove = false) {
	const principal = await owner(t, context);
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(GenuiPhotosKind.contract, {
				workspace: (await thingsStore(t.host, context)).pi,
				thing: photos,
			});
			try {
				if (remove) await ref.removeOpenverseKey!({}, ctx);
				else await ref.setOpenverseKey!({ id: "test-client", secret: "test-secret" }, ctx);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal },
	);
}
async function refused() {
	h.respond([
		fauxAssistantMessage(
			[fauxToolCall("codemode", { code: `return await tools.${GENUI_FIND_PHOTOS}({ query: "Pena Palace" });` })],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask("Find photos", context)).status, "done");
	assert.equal(h.results().at(-1)?.isError, true);
	assert.deepEqual(asked, []);
}
async function policy(kind: string, url: string) {
	await writeFile(join(admin, "pi.json"), JSON.stringify({ kinds: { [kind]: { deny: [{ url }] } } }));
	await t.apply(context);
}
it("no search connection skips Openverse without affecting Wikimedia", async () => {
	await connection((await thingsStore(t.host, context)).pi);
	await credentials();
	const answer = await find("Pena Palace", 8);
	assert.equal(answer.photos[0]?.caption, "Pena Palace");
	assert.ok(!asked.some((url) => url.startsWith("https://api.openverse.org/")));
});
it("anonymous Openverse search returns only approved provider hosts without probes", async () => {
	const pi = (await thingsStore(t.host, context)).pi;
	await connection(pi);
	await openverseConnection("search", pi);
	const answer = await find("Pena Palace", 8);
	const captions = answer.photos.map((p) => p.caption);
	assert.ok(captions.includes("Openverse Commons"));
	assert.ok(captions.includes("Openverse Unsplash"));
	assert.ok(!captions.some((caption) => ["Untrusted host", "Impostor", "Credentials"].includes(caption)));
	assert.deepEqual(openverseAuths, [null]);
	assert.equal(tokenBodies.length, 0);
	assert.equal(asked.length, 2);
	assert.equal(
		new URL(asked.find((url) => url.startsWith(OPENVERSE_SEARCH_URL))!).searchParams.get("q"),
		"Pena Palace",
	);
});
it("saved credentials use the independently gated token endpoint and remain usable after reload", async () => {
	const pi = (await thingsStore(t.host, context)).pi;
	await connection(pi);
	await openverseConnection("search", pi);
	await openverseConnection("token", pi);
	await credentials();
	await t.apply(context);
	const answer = await find("Pena Palace", 8);
	assert.ok(answer.photos.some((p) => p.caption === "Openverse Commons"));
	assert.deepEqual(openverseAuths, ["Bearer test-bearer"]);
	assert.equal(tokenBodies.length, 1);
	const body = new URLSearchParams(tokenBodies[0]!);
	assert.equal(body.get("grant_type"), "client_credentials");
	assert.equal(body.get("client_id"), "test-client");
	assert.equal(body.get("client_secret"), "test-secret");
	await credentials(true);
	await find("Pena Palace", 8);
	assert.deepEqual(openverseAuths, ["Bearer test-bearer", null]);
	assert.equal(tokenBodies.length, 1);
});
it("saved credentials require a token connection before any request", async () => {
	const pi = (await thingsStore(t.host, context)).pi;
	await connection(pi);
	await openverseConnection("search", pi);
	await credentials();
	await refused();
});
it("a globally denied Openverse connection is omitted from the worker listing and is never contacted", async () => {
	const pi = (await thingsStore(t.host, context)).pi;
	await connection(pi);
	const selected = await openverseConnection("search", pi);
	await openverseConnection("token", pi);
	await credentials();
	const workerRows = async () =>
		h.host.root(async (ctx) => {
			const list = await ctx.get(ManagedThingsList, {
				workspace: h.workspace,
				kind: OpenverseSearchKind.name,
				from: "",
			});
			const watch = await list.list.watch(ctx);
			try {
				return [...watch.value.rows];
			} finally {
				await watch.stop();
			}
		}, context);
	assert.ok((await workerRows()).some((row) => row.thing === selected && !row.hidden));
	await policy("apo.genui.openverse-search", OPENVERSE_SEARCH_URL);
	await assert.rejects(() => t.host.root((ctx) => checkOpenverseConnections(selected, undefined, ctx), context));
	await assert.rejects(() =>
		t.host.root((ctx) => openverseSearch(selected, undefined, "Pena Palace", "", ctx), context),
	);
	assert.deepEqual([...asked], []);
	assert.ok((await (await thingsStore(t.host, context)).placesIn(pi, context)).some((row) => row.thing === selected));
	assert.equal(
		(await workerRows()).some((row) => row.thing === selected),
		false,
	);
	const answer = await find("Pena Palace", 8);
	assert.equal(answer.photos[0]?.caption, "Pena Palace");
	assert.equal(asked.length, 1);
	assert.ok(asked[0]?.startsWith("https://commons.wikimedia.org/"));
	assert.deepEqual(tokenBodies, []);
	assert.deepEqual(openverseAuths, []);
});

it("denied token blocks all providers before network when credentials are set", async () => {
	const pi = (await thingsStore(t.host, context)).pi;
	await connection(pi);
	await openverseConnection("search", pi);
	await openverseConnection("token", pi);
	await credentials();
	await policy("apo.genui.openverse-token", OPENVERSE_TOKEN_URL);
	await refused();
});
it("a blocked nearer search shadows the allowed ancestor", async () => {
	const pi = (await thingsStore(t.host, context)).pi;
	await connection(pi);
	await openverseConnection("search", pi);
	const near = await openverseConnection("search", h.workspace);
	await t.host.root(async (ctx) => (await ctx.get(Things, {})).markRuns({ thing: near }, ctx), context);
	await refused();
});
it("ambiguous nearest search refuses before requests", async () => {
	const pi = (await thingsStore(t.host, context)).pi;
	await connection(pi);
	await openverseConnection("search", h.workspace);
	await openverseConnection("search", h.workspace);
	await refused();
});
it("failed OAuth does not fall back to anonymous search", async () => {
	const pi = (await thingsStore(t.host, context)).pi;
	await connection(pi);
	await openverseConnection("search", pi);
	await openverseConnection("token", pi);
	await credentials();
	globalThis.fetch = async (input, init) => {
		if (String(input) === OPENVERSE_TOKEN_URL) {
			asked.push(String(input));
			return new Response("no", { status: 503 });
		}
		return standIn(input, init);
	};
	const answer = await find("Pena Palace", 8);
	assert.deepEqual(
		answer.photos.map((p) => p.caption),
		["Pena Palace"],
	);
	assert.deepEqual(openverseAuths, []);
	assert.equal(asked.length, 2);
});
it("search policy revocation cancels an active anonymous search", async () => {
	const pi = (await thingsStore(t.host, context)).pi;
	const search = await openverseConnection("search", pi);
	let started!: () => void;
	const running = new Promise<void>((resolve) => {
		started = resolve;
	});
	globalThis.fetch = async (input, init) => {
		asked.push(String(input));
		started();
		return await new Promise<Response>((_resolve, reject) =>
			init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true }),
		);
	};
	const stopped = assert.rejects(t.host.root((ctx) => openverseSearch(search, undefined, "test", "", ctx), context));
	await running;
	await policy("apo.genui.openverse-search", OPENVERSE_SEARCH_URL);
	await stopped;
	assert.equal(asked.length, 1);
});
it("token policy revocation cancels an active token exchange", async () => {
	const pi = (await thingsStore(t.host, context)).pi;
	const search = await openverseConnection("search", pi);
	const token = await openverseConnection("token", pi);
	let started!: () => void;
	const running = new Promise<void>((resolve) => {
		started = resolve;
	});
	globalThis.fetch = async (input, init) => {
		asked.push(String(input));
		started();
		return await new Promise<Response>((_resolve, reject) =>
			init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true }),
		);
	};
	const stopped = assert.rejects(
		t.host.root((ctx) => openverseToken(token, search, { id: "test-client", secret: "test-secret" }, ctx), context),
	);
	await running;
	await policy("apo.genui.openverse-token", OPENVERSE_TOKEN_URL);
	await stopped;
	assert.equal(asked.length, 1);
});

it("a blocked nearer token shadows the ancestor before any request", async () => {
	const pi = (await thingsStore(t.host, context)).pi;
	await connection(pi);
	await openverseConnection("search", pi);
	await openverseConnection("token", pi);
	const near = await openverseConnection("token", h.workspace);
	await credentials();
	await t.host.root(async (ctx) => (await ctx.get(Things, {})).markRuns({ thing: near }, ctx), context);
	await refused();
});
it("an ambiguous token refuses before any request", async () => {
	const pi = (await thingsStore(t.host, context)).pi;
	await connection(pi);
	await openverseConnection("search", pi);
	await openverseConnection("token", h.workspace);
	await openverseConnection("token", h.workspace);
	await credentials();
	await refused();
});
it("cannot use a bearer token without a token connection", async () => {
	const pi = (await thingsStore(t.host, context)).pi;
	const search = await openverseConnection("search", pi);
	await assert.rejects(() =>
		t.host.root((ctx) => openverseSearch(search, undefined, "test", "test-bearer", ctx), context),
	);
	assert.deepEqual(asked, []);
});
it("revoking token policy cancels an active authenticated search", async () => {
	const pi = (await thingsStore(t.host, context)).pi;
	const search = await openverseConnection("search", pi);
	const token = await openverseConnection("token", pi);
	let started!: () => void;
	const running = new Promise<void>((resolve) => {
		started = resolve;
	});
	globalThis.fetch = async (input, init) => {
		asked.push(String(input));
		started();
		return await new Promise<Response>((_resolve, reject) =>
			init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true }),
		);
	};
	const stopped = assert.rejects(
		t.host.root((ctx) => openverseSearch(search, token, "test", "test-bearer", ctx), context),
	);
	await running;
	await policy("apo.genui.openverse-token", OPENVERSE_TOKEN_URL);
	await stopped;
	assert.equal(asked.length, 1);
});

it("returns eligible Openverse photos when Wikimedia is unavailable", async () => {
	const pi = (await thingsStore(t.host, context)).pi;
	await connection(pi);
	await openverseConnection("search", pi);
	globalThis.fetch = async (input, init) => {
		if (String(input).startsWith("https://commons.wikimedia.org/")) {
			asked.push(String(input));
			return new Response("busy", { status: 503 });
		}
		return standIn(input, init);
	};
	const answer = await find("Pena Palace", 8);
	assert.ok(answer.photos.some((p) => p.caption === "Openverse Commons"));
	assert.ok(answer.photos.some((p) => p.caption === "Openverse Unsplash"));
	assert.equal(asked.length, 2);
	assert.ok(asked.some((url) => url.startsWith(OPENVERSE_SEARCH_URL)));
});

for (const provider of ["Wikimedia", "Unsplash"] as const) {
	it(`revoking finished ${provider} cancels the shared search before the token can start Openverse search`, async () => {
		const pi = (await thingsStore(t.host, context)).pi;
		await connection(pi);
		await openverseConnection("search", pi);
		await openverseConnection("token", pi);
		await credentials();
		if (provider === "Unsplash") {
			const me = await owner(t, context);
			await t.host.root(
				async (ctx) =>
					makeThing(
						await ctx.get(Things, {}),
						UnsplashConnectionKind,
						{
							workspace: pi,
							name: "Unsplash",
							input: { endpoint: "unsplash" },
							by: { kind: "person", person: me.person },
						},
						ctx,
					),
				context,
			);
			await t.host.root(
				async (ctx) => {
					const ref = await ctx.get(GenuiPhotosKind.contract, { workspace: pi, thing: photos });
					try {
						await ref.setUnsplashKey!({ key: "test-unsplash-key" }, ctx);
					} finally {
						ref.release();
					}
				},
				context,
				{ principal: me },
			);
		}
		let finished!: () => void;
		const firstDone = new Promise<void>((resolve) => {
			finished = resolve;
		});
		let started!: () => void;
		const tokenStarted = new Promise<void>((resolve) => {
			started = resolve;
		});
		let aborted!: () => void;
		const tokenAborted = new Promise<void>((resolve) => {
			aborted = resolve;
		});
		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		globalThis.fetch = async (input, init) => {
			const url = String(input);
			if (url === OPENVERSE_TOKEN_URL) {
				asked.push(url);
				assert.equal(init?.redirect, "error");
				init?.signal?.addEventListener("abort", aborted, { once: true });
				started();
				// Deliberately ignore cancellation until released to prove no next request is made.
				await gate;
				return json({ access_token: "test-bearer" });
			}
			const response = await standIn(input, init);
			if (
				(provider === "Wikimedia" && url.startsWith("https://commons.wikimedia.org/")) ||
				(provider === "Unsplash" && url.startsWith("https://api.unsplash.com/"))
			) {
				const read = response.text.bind(response);
				response.text = async () => {
					const body = await read();
					finished();
					return body;
				};
			}
			return response;
		};
		h.respond([
			fauxAssistantMessage(
				[fauxToolCall("codemode", { code: `return await tools.${GENUI_FIND_PHOTOS}({ query: "Pena Palace" });` })],
				{ stopReason: "toolUse" },
			),
			fauxAssistantMessage([fauxText("Done.")]),
		]);
		const pending = h.ask("Find photos", context);
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			await Promise.all([firstDone, tokenStarted]);
			await new Promise<void>((resolve) => setImmediate(resolve));
			const kind = provider === "Wikimedia" ? "apo.genui.connection" : "apo.genui.unsplash-connection";
			const url =
				provider === "Wikimedia"
					? "https://commons.wikimedia.org/w/api.php"
					: "https://api.unsplash.com/search/photos";
			await policy(kind, url);
			await Promise.race([
				tokenAborted,
				new Promise<never>((_, reject) => {
					timer = setTimeout(() => reject(new Error("shared search was not cancelled")), 3000);
				}),
			]);
			// A later allowance must not revive work already canceled by a denial.
			if (provider === "Wikimedia") {
				await writeFile(join(admin, "pi.json"), JSON.stringify({ kinds: {} }));
				await t.apply(context);
			}
		} finally {
			if (timer !== undefined) clearTimeout(timer);
			release();
		}
		assert.equal((await pending).status, "done");
		assert.equal(h.results().at(-1)?.isError, true);
		assert.ok(!asked.some((url) => url.startsWith(OPENVERSE_SEARCH_URL)));
		await writeFile(join(admin, "pi.json"), JSON.stringify({ kinds: {} }));
		await t.apply(context);
		globalThis.fetch = standIn;
		asked.length = 0;
		const answer = await find("Pena Palace", 8);
		assert.ok(answer.photos.some((photo) => photo.caption === "Openverse Commons"));
		assert.ok(asked.some((url) => url.startsWith(OPENVERSE_SEARCH_URL)));
	});
}

it("globally denied Openverse connections cannot fall back to an ancestor or contact either endpoint", async () => {
	const pi = (await thingsStore(t.host, context)).pi;
	await connection(pi);
	const far = await openverseConnection("search", pi);
	const near = await openverseConnection("search", h.workspace);
	await openverseConnection("token", pi);
	await credentials();
	await policy("apo.genui.openverse-search", OPENVERSE_SEARCH_URL);
	await assert.rejects(() => t.host.root((ctx) => checkOpenverseConnections(far, undefined, ctx), context));
	await assert.rejects(() => t.host.root((ctx) => checkOpenverseConnections(near, undefined, ctx), context));
	const nearRow = await h.host.root(async (ctx) => {
		const list = await ctx.get(ManagedThingsList, {
			workspace: h.workspace,
			kind: OpenverseSearchKind.name,
			from: "",
		});
		const watch = await list.list.watch(ctx);
		try {
			return watch.value.rows.find((row) => row.thing === near);
		} finally {
			await watch.stop();
		}
	}, context);
	assert.ok(nearRow !== undefined && !nearRow.hidden && nearRow.blocked !== null && !nearRow.letIn);
	h.respond([
		fauxAssistantMessage(
			[fauxToolCall("codemode", { code: `return await tools.${GENUI_FIND_PHOTOS}({ query: "Pena Palace" });` })],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask("Find photos", context)).status, "done");
	assert.equal(h.results().at(-1)?.isError, true);
	assert.deepEqual(asked, []);
	assert.deepEqual(tokenBodies, []);
	assert.deepEqual(openverseAuths, []);
});
