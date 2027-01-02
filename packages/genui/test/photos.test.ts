// The photo search's pure parts: each provider's answer read into photos with captions, credits and licences; how
// providers' answers mix and repeat pictures collapse; which queries are places; and the network-free checks (https
// only, no stock previews, a provider's own image host trusted).

import assert from "node:assert/strict";
import { it } from "node:test";
import {
	blockPhoto,
	fromItsApi,
	isPlaceLike,
	isStockPreview,
	mixPhotos,
	openverseLicence,
	parseOpenverse,
	parseUnsplash,
	parseWikimedia,
	photoAnswer,
	photoKey,
	photoLine,
	plain,
	trustedUrls,
} from "../photos.ts";

const WIKIMEDIA = {
	query: {
		pages: [
			{
				index: 2,
				title: "File:Pena Palace.jpg",
				imageinfo: [
					{
						mime: "image/jpeg",
						thumburl:
							"https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Pena_Palace.jpg/1280px-Pena_Palace.jpg",
						extmetadata: {
							ImageDescription: { value: "The <b>Pena Palace</b> at Sintra" },
							Artist: { value: '<a href="/u/Jane">Jane&nbsp;Doe</a>' },
							LicenseShortName: { value: "CC BY-SA 4.0" },
						},
					},
				],
			},
			{
				index: 1,
				title: "File:Coat of arms.svg",
				imageinfo: [{ mime: "image/svg+xml", thumburl: "https://upload.wikimedia.org/x.svg" }],
			},
			{
				index: 3,
				title: "File:No description.jpg",
				imageinfo: [
					{
						mime: "image/jpeg",
						thumburl:
							"https://upload.wikimedia.org/wikipedia/commons/thumb/c/cd/No_description.jpg/1280px-No_description.jpg",
						extmetadata: { Artist: { value: "Ana" } },
					},
				],
			},
		],
	},
};

it("reads a Wikimedia Commons answer: search order, raster images only, credit and licence", () => {
	assert.deepEqual(parseWikimedia(WIKIMEDIA), [
		{
			url: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Pena_Palace.jpg/1280px-Pena_Palace.jpg",
			caption: "The Pena Palace at Sintra",
			source: "Jane Doe, Wikimedia Commons",
			licence: "CC BY-SA 4.0",
		},
		{
			url: "https://upload.wikimedia.org/wikipedia/commons/thumb/c/cd/No_description.jpg/1280px-No_description.jpg",
			caption: "No description",
			source: "Ana, Wikimedia Commons",
			licence: "",
		},
	]);
	// The older formatversion=1 shape, keyed by page id, reads alike.
	const v1 = parseWikimedia({ query: { pages: { "1": WIKIMEDIA.query.pages[0] as object } } });
	assert.equal(v1.length, 1);
});

it("reads an Openverse answer and its licence names", () => {
	assert.equal(openverseLicence("by-sa", "2.0"), "CC BY-SA 2.0");
	assert.equal(openverseLicence("cc0", "1.0"), "CC0 1.0");
	assert.equal(openverseLicence("pdm", "1.0"), "Public Domain Mark 1.0");
	assert.equal(openverseLicence("", "1.0"), "");
	assert.deepEqual(
		parseOpenverse({
			results: [
				{
					url: "https://live.staticflickr.com/1.jpg",
					title: "Dusk over the valley",
					creator: "Ana",
					license: "by-sa",
					license_version: "2.0",
					provider: "flickr",
				},
				{ url: "http://insecure.example/a.jpg", title: "No https" },
				{ url: "https://images.example/b.jpg", title: "No provider" },
			],
		}),
		[
			{
				url: "https://live.staticflickr.com/1.jpg",
				caption: "Dusk over the valley",
				source: "Ana, Openverse (flickr)",
				licence: "CC BY-SA 2.0",
			},
			{ url: "https://images.example/b.jpg", caption: "No provider", source: "Openverse", licence: "" },
		],
	);
});

it("reads an Unsplash answer: the regular url, the alt description, the photographer's credit", () => {
	assert.deepEqual(
		parseUnsplash({
			results: [
				{
					urls: { regular: "https://images.unsplash.com/photo-1?w=1080" },
					alt_description: "a cup of coffee on a wooden table",
					description: "ignored when there is an alt",
					user: { name: "Sam" },
				},
				{ urls: { regular: "https://images.unsplash.com/photo-2?w=1080" }, alt_description: null, user: null },
				{ alt_description: "no urls" },
			],
		}),
		[
			{
				url: "https://images.unsplash.com/photo-1?w=1080",
				caption: "a cup of coffee on a wooden table",
				source: "Photo by Sam on Unsplash",
				licence: "Unsplash License",
			},
			{
				url: "https://images.unsplash.com/photo-2?w=1080",
				caption: "",
				source: "Unsplash",
				licence: "Unsplash License",
			},
		],
	);
});

it("mixes providers: a place puts Wikimedia first, a theme Unsplash, in turns, each picture once", () => {
	const wikimedia = [
		{
			url: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Pena.jpg/1280px-Pena.jpg",
			caption: "Pena",
			source: "Commons",
			licence: "",
		},
		{
			url: "https://upload.wikimedia.org/wikipedia/commons/thumb/b/bc/Park.jpg/1280px-Park.jpg",
			caption: "Park",
			source: "Commons",
			licence: "",
		},
	];
	const openverse = [
		{ url: "https://live.staticflickr.com/1.jpg", caption: "One", source: "Openverse", licence: "" },
		{ url: "https://live.staticflickr.com/2.jpg", caption: "Two", source: "Openverse", licence: "" },
	];
	const unsplash = [
		{
			url: "https://images.unsplash.com/photo-1?w=1080",
			caption: "Cafe",
			source: "Unsplash",
			licence: "Unsplash License",
		},
	];
	const placed = mixPhotos("Pena Palace", { wikimedia, openverse, unsplash });
	assert.deepEqual(
		placed.map((photo) => photo.caption),
		["Pena", "One", "Cafe", "Park", "Two"],
	);
	const themed = mixPhotos("cozy cafe", { wikimedia, openverse, unsplash });
	assert.deepEqual(
		themed.map((photo) => photo.caption),
		["Cafe", "One", "Pena", "Two", "Park"],
	);
	// The same Wikimedia file at another size is the same picture.
	const again = mixPhotos("Pena Palace", {
		wikimedia: [
			{
				url: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Pena.jpg/640px-Pena.jpg",
				caption: "Small",
				source: "Commons",
				licence: "",
			},
			wikimedia[0]!,
		],
	});
	assert.deepEqual(
		again.map((photo) => photo.caption),
		["Small"],
	);
});

it("tells places from themes", () => {
	assert.equal(isPlaceLike("Lisbon"), true);
	assert.equal(isPlaceLike("Pena Palace"), true);
	assert.equal(isPlaceLike("rainy street in Lisbon"), true);
	assert.equal(isPlaceLike("kyoto temples"), true);
	assert.equal(isPlaceLike("cozy cafe"), false);
	assert.equal(isPlaceLike("Cozy cafe"), false);
	assert.equal(isPlaceLike("rainy street"), false);
	assert.equal(isPlaceLike("autumn leaves"), false);
});

it("keeps the network-free checks: https only, no stock previews, a provider's own image host trusted", () => {
	assert.equal(isStockPreview("https://thumbs.dreamstime.com/b/gangtok.jpg"), true);
	assert.equal(isStockPreview("https://stock.adobe.com/in/x"), true);
	assert.equal(isStockPreview("https://images.unsplash.com/photo-1"), false);
	assert.equal(isStockPreview("https://notalamy.com/a.jpg"), false);
	assert.equal(fromItsApi("wikimedia", "https://upload.wikimedia.org/a.jpg"), true);
	assert.equal(fromItsApi("wikimedia", "https://upload.wikimedia.org.evil.example/a.jpg"), false);
	assert.equal(fromItsApi("openverse", "https://upload.wikimedia.org/a.jpg"), true);
	assert.equal(fromItsApi("openverse", "https://user@upload.wikimedia.org/a.jpg"), false);
	assert.equal(fromItsApi("openverse", "https://upload.wikimedia.org.evil.example/a.jpg"), false);
	assert.equal(fromItsApi("unsplash", "https://images.unsplash.com/photo-1?w=1080"), true);
	assert.equal(fromItsApi("unsplash", "http://images.unsplash.com/photo-1"), false);
	const trusted = trustedUrls({
		wikimedia: [{ url: "https://upload.wikimedia.org/a.jpg", caption: "", source: "", licence: "" }],
		openverse: [{ url: "https://live.staticflickr.com/1.jpg", caption: "", source: "", licence: "" }],
	});
	assert.deepEqual([...trusted], ["https://upload.wikimedia.org/a.jpg"]);
	assert.equal(
		photoKey("https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Some_File.jpg/640px-Some_File.jpg"),
		"some_file.jpg",
	);
	assert.equal(photoKey("https://example.org/pics/Beach.JPG?w=800"), "example.org/pics/beach.jpg");
});

it("cleans HTML-ish text to one plain line and answers photos as lines and as a block", () => {
	assert.equal(plain('<a href="/u/Jane">Jane&nbsp;Doe</a>', 40), "Jane Doe");
	assert.equal(plain("A<br>B &amp; C", 80), "A B & C");
	assert.equal(plain("&#8217;quoted&#8217;", 80), "’quoted’");
	assert.equal(plain(undefined, 40), "");
	assert.equal(plain("one two three four", 10), "one two…");
	const photo = {
		url: "https://images.unsplash.com/photo-1",
		caption: "a cup",
		source: "Photo by Sam on Unsplash",
		licence: "Unsplash License",
	};
	assert.equal(
		photoLine(photo),
		"https://images.unsplash.com/photo-1 | a cup | Photo by Sam on Unsplash | Unsplash License",
	);
	assert.deepEqual(blockPhoto(photo), {
		url: "https://images.unsplash.com/photo-1",
		caption: "a cup",
		source: "Photo by Sam on Unsplash · Unsplash License",
	});
	assert.deepEqual(
		blockPhoto({ url: "https://x.example/a.jpg", caption: "", source: "Wikimedia Commons", licence: "" }),
		{
			url: "https://x.example/a.jpg",
			caption: "",
			source: "Wikimedia Commons",
		},
	);
	const answer = photoAnswer("Pena Palace", [photo]);
	assert.equal(answer.photos.length, 1);
	assert.match(answer.text, /Found 1 photos for "Pena Palace"/);
	assert.match(answer.text, /a cup/);
	assert.match(photoAnswer("nowhere at all", []).text, /No photos found for "nowhere at all"/);
});
