// find_photos end to end with an agent on a faux model: the worker's tool calls the server's photo search remote,
// which asks the photo providers from a stand-in fetch (no real network). Without a key the search asks Wikimedia
// Commons; once the owner saves an Unsplash access key in Settings it asks Unsplash too, with the key.

import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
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
import { OpenverseSearchKind } from "../connection-contract.ts";
import { GenuiPhotosKind } from "../contract.ts";
import { GENUI_FIND_PHOTOS } from "../names.ts";
import { PhotosStore, UNSPLASH as UNSPLASH_PROVIDER } from "../photos-server.ts";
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
			url: "https://93.184.216.34/ok.jpg",
			title: "Okay",
			creator: "Ana",
			license: "cc0",
			license_version: "1.0",
			provider: "flickr",
		},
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

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

const standIn = (async (input: string | URL | Request, init?: RequestInit) => {
	const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
	asked.push(url);
	if (url.startsWith("https://commons.wikimedia.org/")) return json(WIKIMEDIA);
	if (url.startsWith("https://api.openverse.org/")) return json(OPENVERSE);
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

async function unsplashConnection(workspace: WorkspaceId): Promise<ThingId> {
	const me = await owner(t, context);
	const made = await t.host.root(
		async (ctx) =>
			makeThing(
				await ctx.get(Things, {}),
				UnsplashConnectionKind,
				{
					workspace,
					name: "Unsplash",
					input: { endpoint: "unsplash" },
					by: { kind: "person", person: me.person },
				},
				ctx,
			),
		context,
	);
	return made.thing as unknown as ThingId;
}

async function setUnsplashKey(): Promise<void> {
	const principal = await owner(t, context);
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(GenuiPhotosKind.contract, {
				workspace: (await thingsStore(t.host, context)).pi,
				thing: photos,
			});
			try {
				await ref.setUnsplashKey!({ key: "unsplash-key-1234" }, ctx);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal },
	);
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

it("finds photos from Wikimedia without asking Openverse or Unsplash", async () => {
	await connection((await thingsStore(t.host, context)).pi);
	const answer = await find("Pena Palace", 4);
	assert.deepEqual(
		answer.photos.map((photo) => photo.caption),
		["Pena Palace"],
	);
	assert.ok(!asked.some((url) => url.startsWith("https://api.unsplash.com/")));
	assert.ok(!asked.some((url) => url.startsWith("https://api.openverse.org/")));
	assert.match(answer.text, /Found 1 photo/);
	assert.ok(!asked.some((url) => url.startsWith("https://93.184.216.34/")));
});

it("asks Unsplash with the access key once the owner saves one in Settings", async () => {
	await connection((await thingsStore(t.host, context)).pi);
	await unsplashConnection((await thingsStore(t.host, context)).pi);
	const principal = await owner(t, context);
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(GenuiPhotosKind.contract, {
				workspace: (await thingsStore(t.host, context)).pi,
				thing: photos,
			});
			try {
				await ref.setUnsplashKey!({ key: "unsplash-key-1234" }, ctx);
				await ref.setOpenverseKey!({ id: "test-client", secret: "test-secret" }, ctx);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal },
	);
	const answer = await find("Pena Palace", 8);
	assert.equal(unsplashAuths[0], "Client-ID unsplash-key-1234");
	const captions = answer.photos.map((photo) => photo.caption);
	assert.equal(captions[0], "Pena Palace", "a named place puts Wikimedia first");
	assert.ok(captions.includes("a palace in the mist"), "the Unsplash photo is among them");
	assert.ok(!captions.includes("Okay"));
	assert.ok(!asked.some((url) => url.startsWith("https://api.openverse.org/")));
	assert.ok(!asked.some((url) => url.startsWith("https://93.184.216.34/")));
});

async function refused(): Promise<void> {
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

it("refuses without a connection before any request, even with an Unsplash key", async () => {
	const principal = await owner(t, context);
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(GenuiPhotosKind.contract, {
				workspace: (await thingsStore(t.host, context)).pi,
				thing: photos,
			});
			try {
				await ref.setUnsplashKey!({ key: "unsplash-key-1234" }, ctx);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal },
	);
	await refused();
});

it("refuses ambiguous nearest connections before any request", async () => {
	await connection((await thingsStore(t.host, context)).pi);
	await connection(h.workspace);
	await connection(h.workspace);
	await refused();
});

it("uses a nearest inherited connection", async () => {
	await connection((await thingsStore(t.host, context)).pi);
	await connection(h.workspace);
	const answer = await find("Pena Palace", 4);
	assert.equal(answer.photos[0]?.caption, "Pena Palace");
	assert.equal(asked.length, 1);
	assert.equal(new URL(asked[0]!).searchParams.get("gsrsearch"), "Pena Palace");
});

it("refuses a denied nearer connection without falling back or making requests", async () => {
	await connection((await thingsStore(t.host, context)).pi);
	await connection(h.workspace);
	await writeFile(
		join(admin, "pi.json"),
		JSON.stringify({
			kinds: { "apo.genui.connection": { deny: [{ url: "https://commons.wikimedia.org/w/api.php" }] } },
		}),
	);
	await t.apply(context);
	await refused();
});

it("does not fall back when only the nearer connection is blocked", async () => {
	await connection((await thingsStore(t.host, context)).pi);
	const near = await connection(h.workspace);
	await t.host.root(async (ctx) => (await ctx.get(Things, {})).markRuns({ thing: near }, ctx), context);
	await refused();
});

it("uses the nearer connection when the inherited one is blocked", async () => {
	const far = await connection((await thingsStore(t.host, context)).pi);
	await connection(h.workspace);
	await t.host.root(async (ctx) => (await ctx.get(Things, {})).markRuns({ thing: far }, ctx), context);
	const answer = await find("Pena Palace", 4);
	assert.equal(answer.photos[0]?.caption, "Pena Palace");
	assert.equal(asked.length, 1);
});

it("refuses an absent Unsplash connection before contacting either provider", async () => {
	await connection((await thingsStore(t.host, context)).pi);
	await setUnsplashKey();
	await refused();
});

it("refuses ambiguous nearest Unsplash connections before contacting either provider", async () => {
	await connection((await thingsStore(t.host, context)).pi);
	await unsplashConnection((await thingsStore(t.host, context)).pi);
	await unsplashConnection(h.workspace);
	await unsplashConnection(h.workspace);
	await setUnsplashKey();
	await refused();
});

it("does not fall back past a blocked nearer Unsplash connection", async () => {
	await connection((await thingsStore(t.host, context)).pi);
	await unsplashConnection((await thingsStore(t.host, context)).pi);
	const near = await unsplashConnection(h.workspace);
	await setUnsplashKey();
	await t.host.root(async (ctx) => (await ctx.get(Things, {})).markRuns({ thing: near }, ctx), context);
	await refused();
});

it("uses a nearer Unsplash connection over a blocked inherited one", async () => {
	await connection((await thingsStore(t.host, context)).pi);
	const far = await unsplashConnection((await thingsStore(t.host, context)).pi);
	await unsplashConnection(h.workspace);
	await setUnsplashKey();
	await t.host.root(async (ctx) => (await ctx.get(Things, {})).markRuns({ thing: far }, ctx), context);
	const answer = await find("Pena Palace", 8);
	assert.ok(answer.photos.some((photo) => photo.caption === "a palace in the mist"));
	assert.equal(unsplashAuths[0], "Client-ID unsplash-key-1234");
});

it("refuses a policy-denied Unsplash connection before contacting either provider", async () => {
	await connection((await thingsStore(t.host, context)).pi);
	await unsplashConnection((await thingsStore(t.host, context)).pi);
	await setUnsplashKey();
	await writeFile(
		join(admin, "pi.json"),
		JSON.stringify({
			kinds: { "apo.genui.unsplash-connection": { deny: [{ url: "https://api.unsplash.com/search/photos" }] } },
		}),
	);
	await t.apply(context);
	await refused();
});

it("keeps Wikimedia results if the allowed Unsplash search fails", async () => {
	await connection((await thingsStore(t.host, context)).pi);
	await unsplashConnection((await thingsStore(t.host, context)).pi);
	await setUnsplashKey();
	globalThis.fetch = async (input, init) => {
		if (String(input).startsWith("https://api.unsplash.com/")) return new Response("busy", { status: 503 });
		return standIn(input, init);
	};
	const answer = await find("Pena Palace", 8);
	assert.deepEqual(
		answer.photos.map((photo) => photo.caption),
		["Pena Palace"],
	);
});

it("uses Unsplash when Wikimedia returns an outage, malformed JSON or a transport error", async () => {
	const pi = (await thingsStore(t.host, context)).pi;
	await connection(pi);
	await unsplashConnection(pi);
	await setUnsplashKey();
	for (const failure of ["http", "json", "transport"]) {
		asked.length = 0;
		globalThis.fetch = async (input, init) => {
			if (String(input).startsWith("https://commons.wikimedia.org/")) {
				asked.push(String(input));
				if (failure === "http") return new Response("busy", { status: 503 });
				if (failure === "json") return new Response("not json", { status: 200 });
				throw new Error("offline");
			}
			return standIn(input, init);
		};
		const answer = await find("Pena Palace", 8);
		assert.deepEqual(
			answer.photos.map((p) => p.caption),
			["a palace in the mist"],
		);
		assert.equal(asked.length, 2);
		assert.ok(asked.some((url) => url.startsWith("https://api.unsplash.com/search/photos")));
	}
});

it("reports a saved but unreadable Unsplash credential before contacting providers", async () => {
	const pi = (await thingsStore(t.host, context)).pi;
	await connection(pi);
	await unsplashConnection(pi);
	await t.host.root(
		async (ctx) =>
			(await ctx.get(PhotosStore, {})).setKey(
				{ id: UNSPLASH_PROVIDER, hint: "0000", token: "missing-vault-token", thing: photos },
				ctx,
			),
		context,
	);
	h.respond([
		fauxAssistantMessage(
			[fauxToolCall("codemode", { code: `return await tools.${GENUI_FIND_PHOTOS}({ query: "Pena Palace" });` })],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask("Find photos", context)).status, "done");
	const result = h.results().at(-1)!;
	assert.equal(result.isError, true);
	assert.match(result.text, /Unsplash credential cannot be read/);
	assert.deepEqual(asked, []);
});

it("Wikimedia policy revocation cancels concurrent requests and refuses results", async () => {
	const pi = (await thingsStore(t.host, context)).pi;
	await connection(pi);
	await unsplashConnection(pi);
	await setUnsplashKey();
	let started!: () => void;
	const both = new Promise<void>((resolve) => {
		started = resolve;
	});
	const aborted: string[] = [];
	globalThis.fetch = async (input, init) => {
		const url = String(input);
		asked.push(url);
		if (asked.length === 2) started();
		return await new Promise<Response>((_resolve, reject) =>
			init?.signal?.addEventListener(
				"abort",
				() => {
					aborted.push(url);
					reject(new Error("aborted"));
				},
				{ once: true },
			),
		);
	};
	h.respond([
		fauxAssistantMessage(
			[fauxToolCall("codemode", { code: `return await tools.${GENUI_FIND_PHOTOS}({ query: "Pena Palace" });` })],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	const pending = h.ask("Find photos", context);
	await both;
	await writeFile(
		join(admin, "pi.json"),
		JSON.stringify({
			kinds: { "apo.genui.connection": { deny: [{ url: "https://commons.wikimedia.org/w/api.php" }] } },
		}),
	);
	await t.apply(context);
	assert.equal((await pending).status, "done");
	assert.equal(h.results().at(-1)?.isError, true);
	assert.equal(asked.length, 2);
	assert.equal(aborted.length, 2);
	assert.ok(asked.some((url) => url.startsWith("https://commons.wikimedia.org/")));
	assert.ok(asked.some((url) => url.startsWith("https://api.unsplash.com/")));
});

it("starts all configured provider searches before any response completes", async () => {
	const pi = (await thingsStore(t.host, context)).pi;
	await connection(pi);
	await unsplashConnection(pi);
	await setUnsplashKey();
	const me = await owner(t, context);
	await t.host.root(
		async (ctx) =>
			makeThing(
				await ctx.get(Things, {}),
				OpenverseSearchKind,
				{
					workspace: pi,
					name: "Openverse",
					input: { endpoint: "search" },
					by: { kind: "person", person: me.person },
				},
				ctx,
			),
		context,
	);
	let release!: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	let allStarted!: () => void;
	const started = new Promise<void>((resolve) => {
		allStarted = resolve;
	});
	const starts = new Set<string>();
	globalThis.fetch = async (input, init) => {
		const url = String(input);
		const origin = new URL(url).origin;
		starts.add(origin);
		if (starts.size === 3) allStarted();
		await gate;
		return standIn(input, init);
	};
	const result = find("Pena Palace", 8);
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		await Promise.race([
			started,
			new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(new Error("providers did not start concurrently")), 3000);
			}),
		]);
	} finally {
		if (timer !== undefined) clearTimeout(timer);
		release();
	}
	const answer = await result;
	assert.equal(starts.size, 3);
	assert.ok(answer.photos.some((p) => p.caption === "Pena Palace"));
	assert.ok(answer.photos.some((p) => p.caption === "a palace in the mist"));
	assert.equal(asked.length, 3);
});

it("rechecks an early provider after its policy changes while another is still running", async () => {
	const pi = (await thingsStore(t.host, context)).pi;
	await connection(pi);
	await unsplashConnection(pi);
	await setUnsplashKey();
	let earlyDone!: () => void;
	const wiki = new Promise<void>((resolve) => {
		earlyDone = resolve;
	});
	let release!: () => void;
	const gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	let lateStarted!: () => void;
	const unsplash = new Promise<void>((resolve) => {
		lateStarted = resolve;
	});
	globalThis.fetch = async (input, init) => {
		const url = String(input);
		if (url.startsWith("https://commons.wikimedia.org/")) {
			const response = await standIn(input, init);
			earlyDone();
			return response;
		}
		if (url.startsWith("https://api.unsplash.com/")) {
			lateStarted();
			await gate;
			return standIn(input, init);
		}
		return standIn(input, init);
	};
	h.respond([
		fauxAssistantMessage(
			[fauxToolCall("codemode", { code: `return await tools.${GENUI_FIND_PHOTOS}({ query: "Pena Palace" });` })],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	const pending = h.ask("Find photos", context);
	try {
		await Promise.all([wiki, unsplash]);
		await writeFile(
			join(admin, "pi.json"),
			JSON.stringify({
				kinds: { "apo.genui.connection": { deny: [{ url: "https://commons.wikimedia.org/w/api.php" }] } },
			}),
		);
		await t.apply(context);
	} finally {
		release();
	}
	assert.equal((await pending).status, "done");
	assert.equal(h.results().at(-1)?.isError, true);
	assert.equal(asked.length, 2);
});
