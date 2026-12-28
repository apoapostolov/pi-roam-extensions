// story: what it reads (slides with titles, points, blocks, cover, button, theme; refusals) and how it draws: Back and
// Next walk the slides, Present opens the full-screen deck, arrow keys move and Play pauses.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { type Block, readBoard } from "../blocks.ts";
import { Board, type BoardProps } from "../board.tsx";
import type { GenuiInput } from "../contract.ts";

const STORY = {
	type: "story",
	title: "Review",
	theme: "ink",
	slides: [
		{ title: "Quarterly review", by: "Team", cover: true },
		{
			title: "Revenue",
			points: [{ head: "Up 18%", detail: "New plans" }, "Churn down"],
			children: [{ type: "text", text: "Inline note" }],
		},
		{ title: "Next", button: { label: "Open", run: "Show the plan" } },
	],
};

it("reads a story: slides, points, children, cover, button, theme; refusals", () => {
	const read = readBoard([STORY]);
	assert.deepEqual(read.problems, []);
	const story = read.blocks[0] as Extract<Block, { type: "story" }>;
	assert.equal(story.theme, "ink");
	assert.equal(story.slides.length, 3);
	assert.equal(story.slides[0]?.cover, true);
	assert.deepEqual(story.slides[1]?.points, [
		{ head: "Up 18%", detail: "New plans" },
		{ head: "Churn down", detail: "" },
	]);
	assert.equal(story.slides[1]?.children[0]?.type, "text");
	assert.deepEqual(story.slides[2]?.button, { label: "Open", run: "Show the plan" });
	assert.deepEqual(readBoard(read.blocks).blocks, read.blocks);
	assert.match(readBoard([{ ...STORY, slides: [STORY.slides[0]] }]).problems[0] ?? "", /story needs 2-12 slides/);
	assert.match(
		readBoard([{ ...STORY, slides: [{ text: "no title" }, STORY.slides[0]] }]).problems[0] ?? "",
		/slide needs a title/,
	);
	assert.match(
		readBoard([{ ...STORY, slides: [STORY.slides[0], { title: "X", button: { label: "Go", run: "/reset" } }] }])
			.problems[0] ?? "",
		/can't start with/,
	);
});

it("draws the story, walks the slides, sends a slide button and presents full screen", async () => {
	const read = readBoard([STORY]);
	assert.deepEqual(read.problems, []);
	const sent: string[] = [];
	const input: GenuiInput = { title: "", blocks: [STORY] as never, follow_ups: [] };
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
		onSend: (answer) => void sent.push(answer.text),
		onDismiss: () => undefined,
	};
	const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
	const page = await componentPage({ as: "editor" });
	page.render(<Board {...props} />);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-story]") !== null));
	const story = document.querySelector("[data-genui-story]") as HTMLElement;
	const inline = () => [...story.querySelectorAll("button")] as HTMLElement[];
	const click = async (label: string) => {
		await page.user.click(inline().find((b) => b.textContent === label) as HTMLElement);
		await pause(250);
	};
	assert.equal(story.getAttribute("data-theme"), "ink");
	assert.match(story.textContent ?? "", /Quarterly review/);
	assert.ok((story.textContent ?? "").includes("1 / 3"));
	await click("Next");
	assert.ok((story.textContent ?? "").includes("2 / 3"));
	assert.match(story.textContent ?? "", /Up 18%/);
	assert.match(story.textContent ?? "", /Inline note/);
	await click("Next");
	assert.ok((story.textContent ?? "").includes("3 / 3"));
	await click("Open");
	assert.deepEqual(sent, ["Show the plan"]);
	await click("Present");
	const dialog = document.querySelector("[role='dialog']");
	assert.ok(dialog !== null);
	assert.equal(dialog?.getAttribute("data-theme"), "ink");
	// In the deck the slide's points reveal one at a time with the arrow keys; Escape exits.
	await page.user.keyboard("{Escape}");
	await pause(250);
	assert.equal(document.querySelector("[role='dialog']"), null);
});
