import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { cleanSvg, readBoard } from "../blocks.ts";
import { Board, type BoardProps } from "../board.tsx";
import type { GenuiInput } from "../contract.ts";

const GOOD = {
	type: "drawing",
	title: "Day and night",
	caption: "Two halves of a circle",
	svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200"><rect x="0" y="0" width="200" height="200" fill="#1c2a3a"/><circle cx="320" cy="110" r="26" fill="none" stroke="#d99a3a" stroke-width="2"/></svg>',
};

it("cleanSvg keeps allowed marks and refuses scripts, handlers, links, styles and bad shapes", () => {
	const cleaned = cleanSvg(GOOD.svg);
	assert.ok(cleaned !== null);
	assert.equal(cleaned.width, 400);
	assert.equal(cleaned.height, 200);
	assert.equal(
		cleanSvg('<svg viewBox="0 0 10 10"><circle r="4"/></svg>')?.svg,
		'<svg viewBox="0 0 10 10"><circle r="4"/></svg>',
	);
	assert.equal(
		cleanSvg('<svg viewBox="0 0 10 10"><text x="1" y="5">Hi there</text><path d="M0 0 L5 5"/></svg>')?.svg,
		'<svg viewBox="0 0 10 10"><text x="1" y="5">Hi there</text><path d="M0 0 L5 5"/></svg>',
	);
	assert.equal(cleanSvg('<svg viewBox="0 0 10 10"><script>alert(1)</script></svg>'), null);
	assert.equal(cleanSvg('<svg viewBox="0 0 10 10" onload="alert(1)"><circle r="4"/></svg>'), null);
	assert.equal(cleanSvg('<svg viewBox="0 0 10 10"><foreignObject><div>x</div></foreignObject></svg>'), null);
	assert.equal(cleanSvg('<svg viewBox="0 0 10 10"><a href="https://example.com"><circle r="4"/></a></svg>'), null);
	assert.equal(cleanSvg('<svg viewBox="0 0 10 10"><rect style="fill:url(x)" width="4" height="4"/></svg>'), null);
	assert.equal(cleanSvg('<svg viewBox="0 0 10 10"><circle r="4" fill="javascript:alert(1)"/></svg>'), null);
	assert.equal(cleanSvg('<svg><circle r="4"/></svg>'), null);
	assert.equal(cleanSvg('<svg viewBox="0 0 0 10"><circle r="4"/></svg>'), null);
	assert.equal(cleanSvg('<svg viewBox="0 0 10 10"><circle r="4"/></svg><svg viewBox="0 0 10 10"></svg>'), null);
	assert.equal(cleanSvg('<svg viewBox="0 0 10 10"><circle r="4"></svg>'), null);
	assert.equal(cleanSvg('<svg viewBox="0 0 10 10">text</svg>'), null);
	assert.equal(cleanSvg('<svg viewBox="0 0 10 10"><!-- x --><circle r="4"/></svg>'), null);
	assert.equal(cleanSvg("x".repeat(20001)), null);
});

it("reads a drawing: cleaned svg, ratio, caption cut; refusals; canonical", () => {
	const read = readBoard([GOOD]);
	assert.deepEqual(read.problems, []);
	const drawing = read.blocks[0] as Extract<(typeof read.blocks)[number], { type: "drawing" }>;
	assert.equal(drawing.ratio, 2);
	assert.equal(drawing.title, "Day and night");
	assert.match(drawing.svg, /viewBox="0 0 400 200"/);
	assert.deepEqual(readBoard(read.blocks).blocks, read.blocks);
	assert.match(readBoard([{ type: "drawing", svg: "" }]).problems[0] ?? "", /drawing needs svg/);
	assert.match(
		readBoard([{ type: "drawing", svg: "<div>x</div>" }]).problems[0] ?? "",
		/drawing needs one well-formed/,
	);
	const long = readBoard([{ ...GOOD, caption: "word ".repeat(100) }]);
	const cut = long.blocks[0] as Extract<(typeof long.blocks)[number], { type: "drawing" }>;
	assert.ok(cut.caption.length <= 241);
	assert.ok(cut.caption.endsWith("\u2026"));
	assert.deepEqual(readBoard(long.blocks).blocks, long.blocks);
});

it("draws the picture with its title and caption", async () => {
	const read = readBoard([GOOD]);
	assert.deepEqual(read.problems, []);
	const input: GenuiInput = { title: "", blocks: [GOOD] as never, follow_ups: [] };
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
	await waitFor(() => assert.ok(document.querySelector("[data-genui-drawing]") !== null));
	const root = document.querySelector("[data-genui-drawing]") as HTMLElement;
	assert.match(root.textContent ?? "", /Day and night/);
	assert.match(root.textContent ?? "", /Two halves of a circle/);
	assert.ok(root.querySelector("svg circle") !== null);
});
