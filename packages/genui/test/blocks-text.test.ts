import assert from "node:assert/strict";
import { it } from "node:test";
import { readBoard } from "../blocks.ts";
import { boardMarkdown, describeBlock } from "../blocks-text.ts";

const mark = (blocks: unknown[], title = "") => boardMarkdown({ title, blocks: readBoard(blocks).blocks });
const one = (block: unknown) => {
	const read = readBoard([block]);
	if (read.blocks[0] === undefined)
		throw new Error(`refused ${JSON.stringify(block)}: ${JSON.stringify(read.problems)}`);
	return describeBlock(read.blocks[0] as never);
};

it("writes headings, text, charts, kpis, lists and tables as Markdown", () => {
	assert.equal(one({ type: "heading", text: "Plan" }), "## Plan");
	assert.equal(one({ type: "text", text: "Hello *there*" }), "Hello *there*");
	assert.equal(one({ type: "link", text: "Docs", url: "https://example.com" }), "[Docs](https://example.com)");
	assert.equal(one({ type: "divider" }), "---");
	assert.equal(
		one({ type: "chart", kind: "bar", title: "Sales", x: ["Q1", "Q2"], series: [{ name: "A", data: [3, 5] }] }),
		"**Sales**\nChart (bar) — Q1, Q2: A: [3, 5]",
	);
	assert.equal(one({ type: "kpis", items: [{ label: "Users", value: "120", unit: "k" }] }), "- Users: 120 k");
	assert.equal(
		one({ type: "list", items: [{ title: "One" }, { title: "Two", subtitle: "more" }] }),
		"- One\n- Two — more",
	);
	assert.equal(
		one({ type: "table", columns: [{ label: "Name" }, { label: "Age" }], rows: [[{ text: "Ada" }, { text: "36" }]] }),
		"**Name | Age**\n--- | ---\nAda | 36".replace("**Name | Age**", "Name | Age"),
	);
});

it("keeps chart readings, missing values and range bounds in text", () => {
	assert.match(
		one({ type: "chart", kind: "line", x: ["Mon", "Tue", "Wed"], series: [{ name: "High", data: [29, null, 27] }] }),
		/High: \[29, –, 27\]/,
	);
	assert.match(
		one({
			type: "chart",
			kind: "scatter",
			series: [
				{
					name: "Samples",
					points: [
						{ x: 1, y: 2, label: "A" },
						{ x: 3, y: 4 },
					],
				},
			],
		}),
		/Samples:.*A.*1 → 2.*3 → 4/,
	);
	assert.match(
		one({
			type: "chart",
			kind: "range",
			x: ["Mon"],
			series: [{ name: "Forecast", spans: [{ low: 3, high: 9, now: 5 }] }],
		}),
		/Forecast:.*Mon.*3.*9.*5/,
	);
});

it("writes interactive and explainer blocks, nested blocks and follow-ups", () => {
	assert.equal(one({ type: "callout", text: "Careful\nnow" }), "> Careful\n> now");
	assert.equal(one({ type: "quote", text: "Soon", author: "Someone", source: "A Book" }), "> Soon\n— Someone");
	assert.equal(
		one({ type: "steps", title: "Go", items: [{ title: "A", text: "first" }, { title: "B" }] }),
		"**Go**\n1. A — first\n2. B",
	);
	assert.equal(
		one({ type: "checklist", title: "Do", items: [{ text: "A", done: true }, { text: "B" }] }),
		"**Do**\n- [x] A\n- [ ] B",
	);
	assert.equal(
		one({ type: "tasks", title: "Work", items: [{ title: "Ship", owner: "Ada", status: "doing" }] }),
		"**Work**\n- [ ] Ship (Ada, doing)",
	);
	assert.equal(one({ type: "bar", label: "Fill", value: 30, max: 60 }), "**Fill**: 50% (30)");
	assert.equal(one({ type: "progress", title: "Goal", value: 5, goal: 10, unit: "km" }), "**Goal**: 50% (5 km)");
	assert.equal(
		one({ type: "source", text: "Report", url: "https://example.com/r" }),
		"[Report](https://example.com/r)",
	);
	assert.equal(one({ type: "flip", title: "Terms", cards: [{ front: "A", back: "B" }] }), "**Terms**\n- A → B");
	assert.equal(
		one({
			type: "timeline",
			title: "History",
			groups: [{ label: "Early", items: [{ time: "1900", title: "Start", note: "First" }] }],
		}),
		"**History**\n**Early**\n- 1900 — Start — First",
	);
	assert.equal(
		one({
			type: "calendar",
			title: "Week",
			date: "2024-05-06",
			events: [{ title: "Standup", start: "2024-05-06T09:00" }],
		}),
		"**Week**\n- 09:00 — Standup",
	);
	assert.equal(
		mark([{ type: "section", title: "Part", children: [{ type: "text", text: "Inner" }] }], "Doc"),
		"# Doc\n\n**Part**\nInner",
	);
	const withFollow = boardMarkdown({
		title: "T",
		blocks: readBoard([{ type: "text", text: "A" }]).blocks,
		follow_ups: [{ label: "Dig in" }],
	});
	assert.equal(withFollow, "# T\n\nA\n\n- Dig in");
});

it("describes notes, story, motion, video, drawing, weather, flow and layers", () => {
	assert.equal(
		one({
			type: "notes",
			title: "Pumps",
			sections: [
				{ title: "One", text: "First para" },
				{ title: "Two", text: "Second para" },
			],
		}),
		"# Pumps\n\n## One\nFirst para\n\n## Two\nSecond para",
	);
	assert.equal(
		one({ type: "story", title: "Deck", slides: [{ title: "A", cover: true }, { title: "B" }] }),
		"# Deck\n1. A\n2. B",
	);
	assert.equal(
		one({
			type: "motion",
			kind: "race",
			items: ["A", "B"],
			frames: [
				{ label: "1", values: [1, 2] },
				{ label: "2", values: [2, 3] },
			],
		}),
		"Motion (race): A, B, 2 frames",
	);
	assert.match(
		one({ type: "video", url: "https://youtu.be/aqz-KE-bpKQ", caption: "A film" }),
		/\(video: https:\/\/www\.youtube\.com\/watch\?v=aqz-KE-bpKQ\)/,
	);
	assert.equal(
		one({ type: "drawing", title: "Sun", svg: '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="3"/></svg>' }),
		"**Sun**\n(drawing)",
	);
	assert.equal(one({ type: "weather", place: "Lisbon", temp: 21, condition: "Sunny" }), "Lisbon: 21° Sunny");
	assert.equal(one({ type: "flow", title: "Steps", nodes: [{ label: "A" }, { label: "B" }] }), "**Steps**\nA → B");
	assert.equal(
		one({ type: "layers", title: "Stack", layers: [{ label: "Top", note: "thin" }, { label: "Base" }] }),
		"**Stack**\n- Top — thin\n- Base",
	);
	assert.equal(
		one({ type: "image", url: "https://example.com/a.jpg", caption: "A" }),
		"![A](https://example.com/a.jpg)",
	);
	assert.equal(one({ type: "result", title: "Answer", body: "42" }), "**Answer**\n42");
});

it("exports story and notes content, chart caveats and details, and tab labels", () => {
	const text = mark([
		{
			type: "story",
			title: "Deck",
			slides: [
				{
					title: "First",
					text: "Slide prose",
					by: "Ada",
					points: [{ head: "Point", detail: "Explanation" }],
					children: [{ type: "text", text: "Slide child" }],
				},
				{ title: "Second" },
			],
		},
		{
			type: "notes",
			title: "Book",
			by: "Writer",
			cover: { type: "text", text: "Cover text" },
			sections: [
				{ title: "One", text: "Prose", rule: "Remember this", figures: [{ type: "text", text: "Figure text" }] },
				{ title: "Two", text: "More" },
			],
		},
		{
			type: "chart",
			kind: "line",
			x: ["A"],
			series: [{ data: [1] }],
			caveat: "Estimated",
			point_info: { A: [{ type: "text", text: "Point detail" }] },
			info: [{ type: "text", text: "Chart detail" }],
			info_title: "Chart context",
		},
		{ type: "list", items: [{ title: "Item", info: [{ type: "text", text: "Item detail" }] }] },
		{
			type: "tabs",
			tabs: [
				{ label: "Alpha", children: [{ type: "text", text: "A content" }] },
				{ label: "Beta", children: [{ type: "text", text: "B content" }] },
			],
		},
	]);
	for (const part of [
		"Slide prose",
		"Ada",
		"Point",
		"Explanation",
		"Slide child",
		"Writer",
		"Cover text",
		"Remember this",
		"Figure text",
		"Estimated",
		"Point detail",
		"Chart context",
		"Chart detail",
		"Item detail",
		"Alpha",
		"Beta",
	])
		assert.ok(text.includes(part), part);
});

it("marks a one-column table unambiguously", () => {
	assert.equal(
		one({ type: "table", columns: [{ label: "Name" }], rows: [[{ text: "Ada" }]] }),
		"| Name |\n| --- |\n| Ada |",
	);
});
