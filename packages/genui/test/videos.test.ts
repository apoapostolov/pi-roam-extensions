import assert from "node:assert/strict";
import { it } from "node:test";
import { GENUI_VIDEOS } from "../names.ts";
import { videosTool } from "../tools.ts";
import { askVideo, factsFrom, factsText, oembedUrl, videosAnswer, videoTarget } from "../videos.ts";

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
		"https://www.youtube.com/oembed?url=https%3A%2F%2Fyoutu.be%2Faqz-KE-bpKQ&format=json",
	);
	assert.equal(
		oembedUrl("https://vimeo.com/76979871"),
		"https://vimeo.com/api/oembed.json?url=https%3A%2F%2Fvimeo.com%2F76979871&format=json&width=1280",
	);
	assert.equal(oembedUrl("https://x.org/tide.mp4"), null);
	assert.equal(oembedUrl("https://example.com/page"), null);
});

it("normalizes public targets and rejects credentialed or unlisted addresses", () => {
	assert.deepEqual(videoTarget("https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=30"), {
		site: "youtube",
		target: "https://youtu.be/aqz-KE-bpKQ",
	});
	assert.deepEqual(videoTarget("https://player.vimeo.com/video/76979871"), {
		site: "vimeo",
		target: "https://vimeo.com/76979871",
	});
	for (const url of [
		"http://youtu.be/aqz-KE-bpKQ",
		"https://user:pass@youtu.be/aqz-KE-bpKQ",
		"https://youtu.be:8443/aqz-KE-bpKQ",
		"https://vimeo.com/76979871/aabbcc",
		"https://example.com/aqz-KE-bpKQ",
	])
		assert.equal(videoTarget(url), null);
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

it("video lookup fails closed without a scoped lookup", async () => {
	assert.match(String(await askVideo("https://youtu.be/aqz-KE-bpKQ")), /unavailable/);
	assert.match(String(await askVideo("https://vimeo.com/76979871")), /unavailable/);
	assert.match(String(await askVideo("https://example.com/x")), /Not a video link/);
	assert.match(String(await askVideo("https://x.org/tide.mp4")), /nothing to look up/);
	assert.match(String(await askVideo("https://vimeo.com/76979871/8272103f6e")), /cannot be used/);
	assert.match(await videosAnswer([]), /at least one/);
	const all = await videosAnswer(["https://youtu.be/aqz-KE-bpKQ", "https://vimeo.com/76979871"]);
	assert.equal((all.match(/unavailable/g) ?? []).length, 2);
});

it("the tool is named videos", () => {
	assert.equal(GENUI_VIDEOS, "apo__genui__tools__videos");
	assert.equal(videosTool().name, GENUI_VIDEOS);
});

it("labels every unsuccessful video in a mixed batch with its input URL", async () => {
	const first = "https://youtu.be/aqz-KE-bpKQ";
	const second = "https://vimeo.com/76979871";
	const third = "https://youtu.be/abcdefghijk";
	const invalid = "https://example.com/not-video";
	const file = "https://example.com/file.mp4";
	const result = await videosAnswer([first, second, third, invalid, file], {
		video: async (target) =>
			target === third
				? { name: "Title", by: "Author", ratio: 1.7778, poster: "" }
				: "Video metadata is unavailable.",
	});
	const lines = result.split("\n");
	assert.deepEqual(lines, [
		`${first}: Video metadata is unavailable.`,
		`${second}: Video metadata is unavailable.`,
		"Title · by Author · ratio 1.7778",
		`Not a video link: ${invalid}`,
		`${file}: A file plays as it is: nothing to look up.`,
	]);
});
