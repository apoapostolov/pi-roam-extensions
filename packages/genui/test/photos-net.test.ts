// The photo search over the network with a stand-in fetch (no real network): which providers are asked and with
// what headers, a failing provider costing nothing, and each photo checked to load — an image, a public address,
// https only, redirects followed a few hops at a time.

import assert from "node:assert/strict";
import { it } from "node:test";
import { isPublicAddress, loadsAsImage, safeToFetch, searchPhotos } from "../photos-net.ts";

type Call = { readonly url: string; readonly method: string; readonly headers: Headers };

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const WIKIMEDIA_ANSWER = {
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

const OPENVERSE_ANSWER = {
	results: [
		{
			url: "https://93.184.216.34/ok.jpg",
			title: "Okay",
			creator: "Ana",
			license: "cc0",
			license_version: "1.0",
			provider: "flickr",
		},
		{ url: "https://93.184.216.34/page.jpg", title: "Not an image", provider: "flickr" },
		{ url: "https://93.184.216.34/dead.jpg", title: "Dead link", provider: "flickr" },
		{ url: "https://93.184.216.34/hop.jpg", title: "Redirects", provider: "flickr" },
		{ url: "https://10.0.0.5/private.jpg", title: "Private", provider: "flickr" },
		{ url: "https://93.184.216.34/sneaky.jpg", title: "Redirects to http", provider: "flickr" },
	],
};

const UNSPLASH_ANSWER = {
	results: [
		{
			urls: { regular: "https://images.unsplash.com/photo-1?w=1080" },
			alt_description: "a cup",
			user: { name: "Sam" },
		},
	],
};

/** A stand-in fetch: the three search APIs answer from fixtures; HEAD checks answer by path. Every call is kept. */
function standIn(options: { readonly failWikimedia?: boolean } = {}) {
	const calls: Call[] = [];
	const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
		const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
		const method = init?.method ?? "GET";
		calls.push({ url, method, headers: new Headers(init?.headers) });
		if (url.startsWith("https://commons.wikimedia.org/")) {
			if (options.failWikimedia === true) return new Response("busy", { status: 503 });
			return json(WIKIMEDIA_ANSWER);
		}
		if (url.startsWith("https://api.openverse.org/")) return json(OPENVERSE_ANSWER);
		if (url.startsWith("https://api.unsplash.com/")) return json(UNSPLASH_ANSWER);
		if (url === "https://93.184.216.34/ok.jpg")
			return new Response(null, { status: 200, headers: { "content-type": "image/jpeg" } });
		if (url === "https://93.184.216.34/page.jpg")
			return new Response(null, { status: 200, headers: { "content-type": "text/html" } });
		if (url === "https://93.184.216.34/hop.jpg")
			return new Response(null, { status: 302, headers: { location: "/final.jpg" } });
		if (url === "https://93.184.216.34/final.jpg")
			return new Response(null, { status: 200, headers: { "content-type": "image/jpeg" } });
		if (url === "https://93.184.216.34/sneaky.jpg")
			return new Response(null, { status: 302, headers: { location: "http://93.184.216.34/ok.jpg" } });
		return new Response(null, { status: 404 });
	}) as typeof fetch;
	return { calls, fetchImpl };
}

it("asks Wikimedia without a key, Unsplash only with one, and never asks Openverse", async () => {
	const plain = standIn();
	const without = await searchPhotos("Pena Palace", { limit: 3, fetchImpl: plain.fetchImpl });
	const asked = plain.calls.filter((call) => call.method === "GET").map((call) => new URL(call.url).host);
	assert.ok(asked.includes("commons.wikimedia.org"));
	assert.ok(!asked.includes("api.openverse.org"));
	assert.ok(!asked.includes("api.unsplash.com"));
	// Mixed: Wikimedia first for a named place; the trusted Wikimedia photo is kept without a load check.
	assert.equal(without[0]?.caption, "Pena Palace");
	assert.equal(plain.calls.filter((call) => call.url.startsWith("https://upload.wikimedia.org/")).length, 0);

	const withKey = standIn();
	const keyed = await searchPhotos("Pena Palace", {
		limit: 8,
		unsplashKey: "  my-key  ",
		fetchImpl: withKey.fetchImpl,
	});
	const unsplash = withKey.calls.find((call) => call.url.startsWith("https://api.unsplash.com/"));
	assert.equal(unsplash?.headers.get("authorization"), "Client-ID my-key");
	assert.ok(keyed.some((photo) => photo.url.startsWith("https://images.unsplash.com/")));
	assert.match(withKey.calls[0]?.headers.get("user-agent") ?? "", /pi-roam-genui/);
});

it("returns trusted provider images without probing any returned image URLs", async () => {
	const fake = standIn();
	const photos = await searchPhotos("Pena Palace", { limit: 8, fetchImpl: fake.fetchImpl });
	assert.deepEqual(
		photos.map((photo) => photo.caption),
		["Pena Palace"],
	);
	assert.ok(
		fake.calls.every((call) => ["commons.wikimedia.org", "api.openverse.org"].includes(new URL(call.url).host)),
	);
	assert.ok(fake.calls.every((call) => call.method === "GET"));
	const few = await searchPhotos("Pena Palace", { limit: 1, fetchImpl: fake.fetchImpl });
	assert.equal(few.length, 1);
});

it("a source that fails costs nothing: the others still answer", async () => {
	const fake = standIn({ failWikimedia: true });
	const photos = await searchPhotos("Pena Palace", { limit: 8, fetchImpl: fake.fetchImpl });
	assert.deepEqual(
		photos.map((photo) => photo.caption),
		[],
	);
	assert.deepEqual(await searchPhotos("   ", { fetchImpl: fake.fetchImpl }), []);
	const empty = (async (input: string | URL | Request) => {
		const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
		if (url.startsWith("https://commons.wikimedia.org/")) return new Response("busy", { status: 503 });
		if (url.startsWith("https://api.openverse.org/")) return json({ results: [] });
		return new Response(null, { status: 404 });
	}) as typeof fetch;
	assert.deepEqual(await searchPhotos("nothing", { fetchImpl: empty }), []);
});

it("refuses local or plain-http addresses, and follows a few https redirects of load checks", async () => {
	assert.equal(isPublicAddress("93.184.216.34"), true);
	assert.equal(isPublicAddress("10.0.0.5"), false);
	assert.equal(isPublicAddress("169.254.169.254"), false);
	assert.equal(isPublicAddress("::ffff:127.0.0.1"), false);
	assert.equal(isPublicAddress("fe80::1"), false);
	assert.equal(isPublicAddress("not an ip"), false);
	assert.equal(await safeToFetch("https://93.184.216.34/a.jpg"), true);
	assert.equal(await safeToFetch("https://127.0.0.1/a.jpg"), false);
	assert.equal(await safeToFetch("http://93.184.216.34/a.jpg"), false);
	assert.equal(await safeToFetch("https://user:pass@93.184.216.34/a.jpg"), false);
	const fake = standIn();
	assert.equal(await loadsAsImage(fake.fetchImpl, "https://93.184.216.34/hop.jpg"), true);
	assert.equal(await loadsAsImage(fake.fetchImpl, "https://93.184.216.34/sneaky.jpg"), false);
	assert.equal(await loadsAsImage(fake.fetchImpl, "https://93.184.216.34/page.jpg"), false);
	// Too many redirects: the fourth hop is never asked.
	let asked = 0;
	const loop = (async () => {
		asked++;
		return new Response(null, { status: 302, headers: { location: "https://93.184.216.34/again.jpg" } });
	}) as typeof fetch;
	assert.equal(await loadsAsImage(loop, "https://93.184.216.34/again.jpg"), false);
	assert.equal(asked, 4);
});

it("fails closed on hostnames, normalized mapped addresses, non-default ports and redirect targets", async () => {
	for (const address of ["::ffff:127.0.0.1", "::ffff:7f00:1", "0:0:0:0:0:ffff:a00:1", "::ffff:a9fe:a9fe"]) {
		assert.equal(isPublicAddress(address), false, address);
	}
	assert.equal(isPublicAddress("::ffff:5db8:d822"), true);
	for (const url of [
		"https://example.com/image.jpg",
		"https://[::ffff:127.0.0.1]/image.jpg",
		"https://[::ffff:5db8:d822]/image.jpg",
		"https://93.184.216.34:8443/image.jpg",
	]) {
		assert.equal(await safeToFetch(url), false, url);
		let calls = 0;
		const fetchImpl = (async () => {
			calls++;
			return new Response();
		}) as typeof fetch;
		assert.equal(await loadsAsImage(fetchImpl, url), false);
		assert.equal(calls, 0);
	}
	const calls: string[] = [];
	const redirect = (async (input: string | URL | Request) => {
		calls.push(String(input));
		return new Response(null, { status: 302, headers: { location: "https://rebind.example/image.jpg" } });
	}) as typeof fetch;
	assert.equal(await loadsAsImage(redirect, "https://93.184.216.34/image.jpg"), false);
	assert.deepEqual(calls, ["https://93.184.216.34/image.jpg"]);
});

it("disables redirects on provider searches and skips the unused token exchange", async () => {
	const calls: { url: string; redirect: RequestRedirect | undefined }[] = [];
	const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
		calls.push({ url: String(input), redirect: init?.redirect });
		return new Response(null, { status: 302, headers: { location: "https://127.0.0.1/" } });
	}) as typeof fetch;
	await searchPhotos("test", { unsplashKey: "key", fetchImpl });
	assert.equal(calls.length, 2);
	assert.ok(calls.every((call) => !call.url.startsWith("https://api.openverse.org/")));
	assert.ok(calls.every((call) => call.redirect === "error"));
});

it("accepts only approved image hosts from an already-authorized Openverse answer without probes", async () => {
	const fake = standIn();
	const answer = {
		results: [
			{
				url: "https://upload.wikimedia.org/a/from-openverse.jpg",
				title: "Commons via Openverse",
				creator: "Ana",
				license: "cc0",
				provider: "wikimedia",
			},
			{ url: "https://images.unsplash.com/from-openverse.jpg", title: "Unsplash via Openverse", license: "cc0" },
			{ url: "https://93.184.216.34/ok.jpg", title: "Third party", license: "cc0" },
			{ url: "https://user@upload.wikimedia.org/a.jpg", title: "Credentialed", license: "cc0" },
			{ url: "https://upload.wikimedia.org.evil.example/a.jpg", title: "Impostor", license: "cc0" },
			{ url: "https://upload.wikimedia.org/a/file.jpg", title: "Vector", filetype: "svg", license: "cc0" },
			{ url: "https://upload.wikimedia.org/a/page", title: "Unknown type", license: "cc0" },
		],
	};
	const result = await searchPhotos("Pena Palace", { openverseAnswer: answer, fetchImpl: fake.fetchImpl });
	assert.ok(result.some((photo) => photo.caption === "Commons via Openverse"));
	assert.ok(result.some((photo) => photo.caption === "Unsplash via Openverse"));
	assert.ok(
		!result.some((photo) =>
			["Third party", "Credentialed", "Impostor", "Vector", "Unknown type"].includes(photo.caption),
		),
	);
	assert.ok(fake.calls.every((call) => call.url.startsWith("https://commons.wikimedia.org/")));
});
