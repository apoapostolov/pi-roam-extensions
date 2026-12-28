import assert from "node:assert/strict";
import { it } from "node:test";
import { GENUI_VIDEOS } from "../names.ts";
import { videosTool } from "../tools.ts";
import { askVideo, factsFrom, factsText, oembedUrl, videosAnswer } from "../videos.ts";

const YT_JSON = {
	title: "Big Buck Bunny",
	author_name: "Blender Foundation",
	thumbnail_width: 1280,
	thumbnail_height: 720,
	thumbnail_url: "https://i.ytimg.com/vi/x/hq.jpg",
};
const VIMEO_JSON = {
	title: "A film",
	author_name: "Someone",
	thumbnail_width: 1280,
	thumbnail_height: 720,
	thumbnail_url: "https://i.vimeocdn.com/video/1.jpg",
};

it("oembedUrl builds the site address, and null for files or non-videos", () => {
	assert.equal(
		oembedUrl("https://youtu.be/aqz-KE-bpKQ"),
		"https://www.youtube.com/oembed?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Daqz-KE-bpKQ&format=json",
	);
	assert.equal(
		oembedUrl("https://vimeo.com/76979871"),
		"https://vimeo.com/api/oembed.json?url=https%3A%2F%2Fvimeo.com%2F76979871&format=json&width=1280",
	);
	assert.equal(oembedUrl("https://x.org/tide.mp4"), null);
	assert.equal(oembedUrl("https://example.com/page"), null);
});

it("factsFrom trims, clamps and keeps only Vimeo posters", () => {
	assert.deepEqual(factsFrom(YT_JSON, "youtube"), {
		name: "Big Buck Bunny",
		by: "Blender Foundation",
		ratio: 1.7778,
		poster: "",
	});
	assert.deepEqual(factsFrom(VIMEO_JSON, "vimeo"), {
		name: "A film",
		by: "Someone",
		ratio: 1.7778,
		poster: "https://i.vimeocdn.com/video/1.jpg",
	});
	assert.equal(
		factsFrom(
			{
				title: "x".repeat(200),
				thumbnail_width: 100,
				thumbnail_height: 300,
				thumbnail_url: "https://evil.example/p.jpg",
			},
			"vimeo",
		).name.length,
		100,
	);
	assert.equal(factsFrom({ thumbnail_width: 100, thumbnail_height: 300 }, "youtube").ratio, 1.7778);
	assert.equal(factsFrom({ thumbnail_width: 900, thumbnail_height: 900 }, "youtube").ratio, 1);
	assert.equal(factsFrom({ thumbnail_url: "https://i.vimeocdn.com/x.jpg" }, "youtube").poster, "");
	assert.equal(
		factsText("https://youtu.be/aqz-KE-bpKQ", { name: "Big Buck Bunny", by: "Blender", ratio: 1.7778, poster: "" }),
		"Big Buck Bunny · by Blender · ratio 1.7778",
	);
});

it("askVideo answers facts or the reason there are none", async () => {
	const ok = (async () => new Response(JSON.stringify(yt()), { status: 200 })) as unknown as typeof fetch;
	function yt() {
		return {
			title: "Big Buck Bunny",
			author_name: "Blender",
			thumbnail_width: 1280,
			thumbnail_height: 720,
			thumbnail_url: "https://i.ytimg.com/x.jpg",
		};
	}
	const facts = await askVideo("https://youtu.be/aqz-KE-bpKQ", { fetchImpl: ok });
	assert.ok(typeof facts !== "string");
	if (typeof facts === "string") return;
	assert.equal(facts.name, "Big Buck Bunny");
	const notFound = (async () => new Response("", { status: 404 })) as unknown as typeof fetch;
	assert.match(
		String(await askVideo("https://youtu.be/aqz-KE-bpKQ", { fetchImpl: notFound })),
		/YouTube has no such video/,
	);
	const priv = (async () => new Response("", { status: 401 })) as unknown as typeof fetch;
	assert.match(
		String(await askVideo("https://vimeo.com/76979871", { fetchImpl: priv })),
		/can't be played outside Vimeo/,
	);
	const down = (async () => {
		throw new Error("down");
	}) as unknown as typeof fetch;
	assert.match(String(await askVideo("https://vimeo.com/76979871", { fetchImpl: down })), /did not answer/);
	const limited = (async () => new Response("", { status: 429 })) as unknown as typeof fetch;
	assert.match(String(await askVideo("https://vimeo.com/76979871", { fetchImpl: limited })), /HTTP 429/);
	assert.match(String(await askVideo("https://example.com/x", { fetchImpl: ok })), /Not a video link/);
	assert.match(String(await askVideo("https://x.org/tide.mp4", { fetchImpl: ok })), /nothing to look up/);
	assert.match(await videosAnswer([]), /at least one/);
	const all = await videosAnswer(["https://youtu.be/aqz-KE-bpKQ", "https://example.com/x"], { fetchImpl: ok });
	assert.match(all, /Big Buck Bunny · by Blender/);
	assert.match(all, /Not a video link/);
});

it("the tool is named videos", () => {
	assert.equal(GENUI_VIDEOS, "apo__genui__tools__videos");
	assert.equal(videosTool().name, GENUI_VIDEOS);
});
