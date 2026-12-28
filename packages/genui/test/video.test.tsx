import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { readBoard, secondsOf, videoAt } from "../blocks.ts";
import { Board, type BoardProps } from "../board.tsx";
import type { GenuiInput } from "../contract.ts";

const YT = {
	type: "video",
	url: "https://youtu.be/aqz-KE-bpKQ?t=30",
	title: "Big Buck Bunny",
	caption: "A rabbit and three rodents",
};

it("videoAt and secondsOf: YouTube, Vimeo, files; not other addresses", () => {
	assert.equal(secondsOf("90"), 90);
	assert.equal(secondsOf("1m30s"), 90);
	assert.equal(secondsOf("1h"), 3600);
	assert.equal(secondsOf("soon"), 0);
	const yt = videoAt("https://youtu.be/aqz-KE-bpKQ?t=30");
	assert.deepEqual(yt, {
		site: "youtube",
		id: "aqz-KE-bpKQ",
		key: "",
		page: "https://www.youtube.com/watch?v=aqz-KE-bpKQ",
		start: 30,
		upright: false,
	});
	const short = videoAt("https://www.youtube.com/shorts/aqz-KE-bpKQ");
	assert.equal(short?.upright, true);
	assert.equal(videoAt("https://www.youtube.com/@NASA"), null);
	assert.equal(videoAt("http://x.org/tide.mp4"), null);
	assert.equal(videoAt("javascript:alert(1)"), null);
	const vimeo = videoAt("https://vimeo.com/76979871/8272103f6e");
	assert.deepEqual(vimeo, {
		site: "vimeo",
		id: "76979871",
		key: "8272103f6e",
		page: "https://vimeo.com/76979871/8272103f6e",
		start: 0,
		upright: false,
	});
	const file = videoAt("https://x.org/tide.webm");
	assert.equal(file?.site, "file");
});

it("reads a video: canonical fields, defaults and refusals", () => {
	const read = readBoard([YT]);
	assert.deepEqual(read.problems, []);
	const video = read.blocks[0] as Extract<(typeof read.blocks)[number], { type: "video" }>;
	assert.equal(video.start, 30);
	assert.equal(video.video.start, 30);
	assert.equal(video.ratio, 1.7778);
	assert.deepEqual(readBoard(read.blocks).blocks, read.blocks);
	const up = readBoard([
		{ type: "video", url: "https://www.youtube.com/shorts/aqz-KE-bpKQ", poster: "https://evil.example/p.jpg" },
	]);
	const upright = up.blocks[0] as Extract<(typeof up.blocks)[number], { type: "video" }>;
	assert.equal(upright.ratio, 0.5625);
	assert.equal(upright.poster, "");
	const vp = readBoard([
		{
			type: "video",
			url: "https://vimeo.com/76979871/8272103f6e",
			poster: "https://i.vimeocdn.com/video/1.jpg",
			ratio: 2,
		},
	]);
	assert.equal((vp.blocks[0] as { poster?: string }).poster, "https://i.vimeocdn.com/video/1.jpg");
	assert.equal((vp.blocks[0] as { ratio?: number }).ratio, 2);
	assert.match(readBoard([{ type: "video", url: "https://example.com/page" }]).problems[0] ?? "", /video needs url/);
	assert.match(readBoard([{ type: "video" }]).problems[0] ?? "", /video needs url/);
});

it("draws a poster with Play, then the YouTube player", async () => {
	const read = readBoard([YT]);
	assert.deepEqual(read.problems, []);
	const input: GenuiInput = { title: "", blocks: [YT] as never, follow_ups: [] };
	const props: BoardProps = {
		input,
		blocks: read.blocks,
		draft: undefined,
		onDraft: () => undefined,
		active: true,
		pending: false,
		failed: false,
		closed: false,
		mine: null,
		onSend: () => undefined,
		onDismiss: () => undefined,
	};
	const page = await componentPage({ as: "editor" });
	page.render(<Board {...props} />);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-video]") !== null));
	const root = document.querySelector("[data-genui-video]") as HTMLElement;
	assert.equal(root.getAttribute("data-genui-video"), "youtube");
	assert.match(root.textContent ?? "", /Big Buck Bunny/);
	assert.equal(root.querySelector("iframe"), null);
	const link = root.querySelector("a");
	assert.equal(link?.getAttribute("href"), "https://www.youtube.com/watch?v=aqz-KE-bpKQ");
	await page.user.click(root.querySelector("button") as HTMLElement);
	await waitFor(() => assert.ok(root.querySelector("iframe") !== null));
	assert.match(
		root.querySelector("iframe")?.getAttribute("src") ?? "",
		/youtube-nocookie\.com\/embed\/aqz-KE-bpKQ\?autoplay=1&rel=0&start=30/,
	);
});
