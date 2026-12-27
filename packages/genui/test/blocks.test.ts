// The board reader: a valid board of every block kind reads whole, reads the same twice (the page reads the canonical
// blocks again), and each kind's wrong shape answers a problem the model can fix.

import assert from "node:assert/strict";
import { it } from "node:test";
import { describeBoard, hasCollector, isInteractive, readBoard } from "../blocks.ts";

const BOARD = [
	{ type: "heading", text: "Trip" },
	{
		type: "kpis",
		items: [
			{ label: "Days", value: 3 },
			{ label: "Cost", value: 420, unit: "$", previous: 380 },
			{ label: "Churn", value: 2.1, unit: "%", previous: 2.9, invert_tone: true, trend: [2.5, 2.9, 2.1] },
		],
	},
	{ type: "chart", kind: "bar", x: ["A", "B"], series: [{ name: "S", data: [1, 2] }], height: 240 },
	{
		type: "table",
		columns: ["K", "V"],
		rows: [
			["a", 1],
			[{ text: "b", tone: "good" }, null],
		],
	},
	{ type: "list", title: "Top", ranked: true, items: ["One", { title: "Two", value: "2", bar: 4 }] },
	{ type: "timeline", groups: [{ label: "Day 1", items: [{ time: "09:00", title: "Go", place: "Here" }] }] },
	{ type: "progress", title: "Raised", value: 10, goal: 100, unit: "$" },
	{ type: "callout", tone: "tip", title: "Heads up", text: "Hi" },
	{ type: "steps", items: [{ title: "A", text: "one" }, { title: "B" }] },
	{ type: "flip", cards: [{ front: "Q", back: "A" }] },
	{ type: "quote", text: "Nice", source: "Me", rating: 4 },
	{ type: "source", text: "From the report", url: "https://example.org/r" },
	{ type: "checklist", title: "Pack", items: ["A", { text: "B", id: "b", group: "Docs", done: true }] },
	{
		type: "form",
		title: "Prefs",
		fields: [
			{ id: "where", kind: "radio", label: "Where", options: ["Hills", "Beach"] },
			{ id: "days", kind: "slider", label: "Days", min: 1, max: 14, value: 5 },
			{ id: "notes", kind: "text", label: "Notes", multiline: true },
			{ id: "seen", kind: "checkbox", label: "Seen", options: [{ value: "a", label: "A" }, "B"] },
			{ id: "stay", kind: "select", label: "Stay", options: ["Inn", "Hotel"], value: "Hotel" },
		],
	},
	{
		type: "calculator",
		title: "Loan",
		inputs: [{ id: "p", label: "Loan", max: 100000, value: 40000, unit: "$" }],
		outputs: [{ label: "Half", formula: "p / 2", unit: "$" }],
	},
	{ type: "actions", items: [{ label: "Go", run: "Go ahead" }] },
	{ type: "suggestions", items: [{ text: "Do it", reason: "Because" }] },
	{
		type: "images",
		title: "Snaps",
		images: [
			{ url: "https://example.org/one.jpg", caption: "One", source: "Wikimedia Commons" },
			{ url: "https://example.org/two.jpg", credit: "NASA" },
			{ url: "http://example.org/dropped.jpg", caption: "No https" },
			{ url: "https://example.org/three.jpg", alt: "Three" },
		],
	},
	{
		type: "row",
		children: [
			{ type: "stat", label: "A", value: 1 },
			{ type: "bar", label: "B", value: 2, max: 10 },
		],
	},
	{
		type: "grid",
		children: [
			{ type: "badge", text: "New", tone: "good" },
			{ type: "divider" },
			{ type: "link", text: "Docs", url: "https://example.org" },
			{ type: "image", url: "https://example.org/a.jpg", caption: "A" },
			{ type: "button", label: "Send", run: "Yes please" },
			{ type: "text", text: "**bold** text" },
		],
	},
	{
		type: "tabs",
		tabs: [
			{ label: "One", children: [{ type: "text", text: "Hi" }] },
			{
				label: "Two",
				badge: 3,
				children: [
					{
						type: "section",
						title: "S",
						collapsed: true,
						children: [
							{
								type: "columns",
								children: [
									{ type: "text", text: "a" },
									{ type: "text", text: "b" },
								],
							},
						],
					},
				],
			},
		],
	},
];

it("reads a board of every block kind and reads its canonical blocks the same twice", () => {
	const first = readBoard(BOARD);
	assert.deepEqual(first.problems, []);
	assert.equal(first.blocks.length, BOARD.length);
	const second = readBoard(first.blocks);
	assert.deepEqual(second.problems, []);
	assert.deepEqual(second.blocks, first.blocks);
});

it("accepts one block on its own and JSON text", () => {
	const one = readBoard({ type: "heading", text: "Hi" });
	assert.deepEqual(one.problems, []);
	assert.equal(one.blocks.length, 1);
	const parsed = readBoard(JSON.stringify([{ type: "divider" }]));
	assert.deepEqual(parsed.problems, []);
	assert.equal(parsed.blocks[0]?.type, "divider");
});

it("refuses an unknown type, naming the types there are", () => {
	const read = readBoard([{ type: "sundial" }]);
	assert.equal(read.blocks.length, 0);
	assert.match(read.problems[0] ?? "", /unknown block type "sundial".*chart/);
});

it("checks each block's shape with a path and a fixable reason", () => {
	const read = readBoard([
		{ type: "chart", kind: "bar", x: ["A"] },
		{ type: "table", columns: ["A", "B"], rows: [["1", "2", "3"]] },
		{ type: "form", fields: [{ id: "two words", kind: "text", label: "X" }] },
		{ type: "button", label: "Go", run: "/reset" },
	]);
	assert.equal(read.problems.length, 4);
	assert.match(read.problems[0] ?? "", /^0: chart needs series/);
	assert.match(read.problems[1] ?? "", /row has 3 cells, table has 2 columns/);
	assert.match(read.problems[2] ?? "", /field id must be a word/);
	assert.match(read.problems[3] ?? "", /can't start with \/ @ or !/);
});

it("refuses tabs inside a container and containers too deep", () => {
	const tabs = readBoard([{ type: "section", title: "S", children: [{ type: "tabs", tabs: [] }] }]);
	assert.match(tabs.problems[0] ?? "", /tabs sit at the top level only/);
	let deep: Record<string, unknown> = { type: "text", text: "deep" };
	for (let i = 0; i < 8; i += 1) deep = { type: "row", children: [deep, { type: "text", text: "x" }] };
	const read = readBoard([deep]);
	assert.match(read.problems[0] ?? "", /nested too deep/);
});

it("refuses a board over forty blocks and one with no blocks", () => {
	const many = Array.from({ length: 41 }, () => ({ type: "divider" }));
	assert.match(readBoard(many).problems[0] ?? "", /too many blocks \(max 40\)/);
	assert.match(readBoard([]).problems[0] ?? "", /give at least one block/);
});

it("reads a chart's series to the x labels' length and keeps gaps", () => {
	const read = readBoard([
		{ type: "chart", kind: "line", x: ["A", "B", "C"], series: [{ name: "S", data: [1, null] }] },
	]);
	assert.deepEqual(read.problems, []);
	const chart = read.blocks[0];
	assert.equal(chart?.type, "chart");
	if (chart?.type === "chart") {
		assert.deepEqual(chart.series[0]?.data, [1, null, null]);
		assert.equal(chart.height, 220);
	}
});

it("describes a board by its stated title, else its count and leading kinds", () => {
	assert.equal(describeBoard([{ type: "heading", text: "Trip" }], "Stated"), "Stated");
	assert.equal(describeBoard([{ type: "heading", text: "Trip" }]), "1 block");
	assert.equal(
		describeBoard([{ type: "chart", kind: "line", x: ["A"], series: [{ name: "S", data: [1] }], title: "Sales" }]),
		"1 blocks · chart",
	);
	assert.equal(describeBoard([{ type: "divider" }]), "1 block");
});

it("tells which boards collect an answer and which send at once", () => {
	const collect = readBoard([{ type: "checklist", items: ["A"] }]).blocks;
	assert.equal(hasCollector(collect), true);
	assert.equal(isInteractive(collect), false);
	const send = readBoard([{ type: "actions", items: [{ label: "Go", run: "Go" }] }]).blocks;
	assert.equal(hasCollector(send), false);
	assert.equal(isInteractive(send), true);
	const nested = readBoard([
		{
			type: "tabs",
			tabs: [
				{ label: "A", children: [{ type: "form", fields: [{ id: "x", kind: "text" }] }] },
				{ label: "B", children: [{ type: "text", text: "x" }] },
			],
		},
	]).blocks;
	assert.equal(hasCollector(nested), true);
});

it("reads a photo strip: keeps the https photos with caption and credit, lets go the rest, needs one", () => {
	const read = readBoard([
		{
			type: "images",
			images: [
				{ url: "https://example.org/a.jpg", caption: "Fushimi Inari", source: "Wikimedia Commons" },
				{ src: "https://example.org/b.jpg", alt: "Arashiyama", credit: "Wikimedia Commons" },
				{ url: "http://example.org/c.jpg" },
				{ caption: "No url" },
			],
		},
	]);
	assert.deepEqual(read.problems, []);
	assert.deepEqual(read.blocks[0], {
		type: "images",
		title: "",
		images: [
			{ url: "https://example.org/a.jpg", caption: "Fushimi Inari", source: "Wikimedia Commons" },
			{ url: "https://example.org/b.jpg", caption: "Arashiyama", source: "Wikimedia Commons" },
		],
	});
	const none = readBoard([{ type: "images", images: [{ url: "http://example.org/c.jpg", caption: "No https" }] }]);
	assert.equal(none.blocks.length, 0);
	assert.match(none.problems[0] ?? "", /https/);
	// Twelve photos are kept, a thirteenth let go.
	const many = readBoard([
		{ type: "images", images: Array.from({ length: 14 }, (_, i) => ({ url: `https://example.org/${i}.jpg` })) },
	]);
	assert.equal(many.blocks[0]?.type === "images" ? many.blocks[0].images.length : 0, 12);
});
