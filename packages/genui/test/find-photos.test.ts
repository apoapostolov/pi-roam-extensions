// find_photos end to end with an agent on a faux model: the worker's tool calls the server's photo search remote,
// which asks the photo providers from a stand-in fetch (no real network). Without a key the search asks Wikimedia
// Commons and Openverse; once the owner saves an Unsplash access key in Settings it asks Unsplash too, with the key.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type ThingId } from "@earendil-works/pi-roam/v1";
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
import { GenuiPhotosKind } from "../contract.ts";
import { GENUI_FIND_PHOTOS } from "../names.ts";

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

beforeEach(async () => {
	asked.length = 0;
	unsplashAuths.length = 0;
	globalThis.fetch = standIn;
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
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
	}
});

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

it("finds photos without a key from Wikimedia Commons and Openverse, and never asks Unsplash", async () => {
	const answer = await find("Pena Palace", 4);
	assert.deepEqual(
		answer.photos.map((photo) => photo.caption),
		["Pena Palace", "Okay"],
	);
	assert.ok(!asked.some((url) => url.startsWith("https://api.unsplash.com/")));
	assert.match(answer.text, /Found 2 photos/);
});

it("asks Unsplash with the access key once the owner saves one in Settings", async () => {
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
	const answer = await find("Pena Palace", 8);
	assert.equal(unsplashAuths[0], "Client-ID unsplash-key-1234");
	const captions = answer.photos.map((photo) => photo.caption);
	assert.equal(captions[0], "Pena Palace", "a named place puts Wikimedia first");
	assert.ok(captions.includes("a palace in the mist"), "the Unsplash photo is among them");
	assert.ok(captions.includes("Okay"));
});
