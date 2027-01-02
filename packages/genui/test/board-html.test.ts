import assert from "node:assert/strict";
import { it } from "node:test";
import { readBoard } from "../blocks.ts";
import { boardHtml, escapeHtml, markdownToHtml, safeHref } from "../board-html.ts";
import { GENUI_BOARD_PAGE } from "../names.ts";
import { boardPageTool } from "../tools.ts";

it("escapes text and cuts links down to http(s) and mailto", () => {
	assert.equal(escapeHtml("<b a=\"1\">'&'</b>"), "&lt;b a=&quot;1&quot;&gt;&#39;&amp;&#39;&lt;/b&gt;");
	assert.equal(safeHref("https://example.com/a?b=1"), "https://example.com/a?b=1");
	assert.equal(safeHref("mailto:a@b.c"), "mailto:a@b.c");
	assert.equal(safeHref("javascript:alert(1)"), null);
	assert.equal(safeHref("data:text/html,x"), null);
	assert.equal(safeHref("/relative"), null);
});

it("writes the board Markdown as HTML: headings, lists, checks, tables, quotes and links", () => {
	assert.equal(markdownToHtml("## Plan"), "<h2>Plan</h2>");
	assert.equal(markdownToHtml("> Careful\n> now"), "<blockquote><p>Careful<br>now</p></blockquote>");
	assert.equal(
		markdownToHtml("- One\n- [x] Done\n- [ ] Todo"),
		'<ul><li>One</li><li class="check">\u2611 Done</li><li class="check">\u2610 Todo</li></ul>',
	);
	assert.equal(markdownToHtml("1. A\n2. B"), "<ol><li>A</li><li>B</li></ol>");
	assert.equal(
		markdownToHtml("Name | Age\n--- | ---\nAda | 36"),
		"<table><thead><tr><th>Name</th><th>Age</th></tr></thead><tbody><tr><td>Ada</td><td>36</td></tr></tbody></table>",
	);
	assert.equal(markdownToHtml("**Now**\nHello **world**"), "<p><strong>Now</strong> Hello <strong>world</strong></p>");
	assert.equal(
		markdownToHtml("[Docs](https://example.com) and [bad](javascript:x)"),
		'<p><a href="https://example.com" rel="noreferrer">Docs</a> and bad</p>',
	);
	assert.equal(markdownToHtml("---"), "<hr>");
	assert.equal(markdownToHtml("<script>alert(1)</script>"), "<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>");
});

it("boardHtml makes one self-contained page with title, blocks, follow-ups and a footer", () => {
	const board = {
		title: "Plan & <go>",
		blocks: readBoard([
			{ type: "heading", text: "Steps" },
			{ type: "checklist", items: [{ text: "Book", done: true }, { text: "Pack" }] },
			{ type: "callout", text: "Bring <water>" },
		]).blocks,
		follow_ups: [{ label: "Dig in" }],
	};
	const html = boardHtml(board);
	assert.match(html, /^<!doctype html>/);
	assert.match(html, /<title>Plan &amp; &lt;go&gt;<\/title>/);
	assert.match(html, /<style>body/);
	assert.match(html, /<h1>Plan &amp; &lt;go&gt;<\/h1>/);
	assert.match(html, /<h2>Steps<\/h2>/);
	assert.match(html, /\u2611 Book/);
	assert.match(html, /\u2610 Pack/);
	assert.match(html, /<blockquote><p>Bring &lt;water&gt;<\/p><\/blockquote>/);
	assert.match(html, /<h2>Next<\/h2><ul><li>Dig in<\/li><\/ul>/);
	assert.match(html, /Made with GenUI/);
	assert.ok(!html.includes("<script>"));
	assert.equal(boardHtml({ blocks: [] }).includes("<h1>Board</h1>"), true);
});

it("keeps chart readings in the exported HTML page", () => {
	const blocks = readBoard([
		{ type: "chart", kind: "scatter", series: [{ name: "Samples", points: [{ x: 1, y: 2, label: "A" }] }] },
		{ type: "chart", kind: "line", x: ["Mon", "Tue"], series: [{ data: [1, null] }] },
	]).blocks;
	const html = boardHtml({ blocks });
	assert.match(html, /Samples: A: 1 → 2/);
	assert.match(html, /\[1, –\]/);
});

it("board_page tool is named and takes blocks like show", () => {
	assert.equal(GENUI_BOARD_PAGE, "apo__genui__tools__board_page");
	assert.equal(boardPageTool().name, GENUI_BOARD_PAGE);
});

it("exports nested content and single-column tables in HTML", () => {
	const read = readBoard([
		{ type: "story", slides: [{ title: "One", text: "Slide text" }, { title: "Two" }] },
		{
			type: "notes",
			title: "Notes",
			sections: [
				{ title: "A", text: "Prose", rule: "Rule", figures: [{ type: "text", text: "Figure" }] },
				{ title: "B", text: "More" },
			],
		},
		{
			type: "chart",
			kind: "line",
			x: ["A"],
			series: [{ data: [1] }],
			caveat: "Estimate",
			point_info: { A: [{ type: "text", text: "Point detail" }] },
		},
		{
			type: "tabs",
			tabs: [
				{ label: "First tab", children: [{ type: "text", text: "First body" }] },
				{ label: "Second tab", children: [{ type: "text", text: "Second body" }] },
			],
		},
		{ type: "table", title: "People", columns: [{ label: "Name" }], rows: [[{ text: "Ada" }], [{ text: "Bob" }]] },
	]);
	assert.deepEqual(read.problems, []);
	const html = boardHtml({ blocks: read.blocks });
	for (const part of ["Slide text", "Rule", "Figure", "Estimate", "Point detail", "First tab", "Second tab"])
		assert.ok(html.includes(part), part);
	assert.match(
		html,
		/<table><thead><tr><th>Name<\/th><\/tr><\/thead><tbody><tr><td>Ada<\/td><\/tr><tr><td>Bob<\/td><\/tr><\/tbody><\/table>/,
	);
});
