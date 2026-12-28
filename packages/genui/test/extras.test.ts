// The envelope fields every block shares (align, text_align) and the extras items carry: icons and the details
// behind an info mark (info / info_title), on blocks and on the items of list, timeline, checklist, kpis and photos.

import assert from "node:assert/strict";
import { it } from "node:test";
import { type Block, readBoard } from "../blocks.ts";

it("reads align and text_align on any block, keeping canonical blocks the same twice", () => {
	const read = readBoard([
		{ type: "text", text: "Centred", align: " Center ", text_align: "RIGHT" },
		{ type: "callout", text: "Left", tone: "info" },
	]);
	assert.deepEqual(read.problems, []);
	assert.equal(read.blocks[0]?.align, "center");
	assert.equal(read.blocks[0]?.text_align, "right");
	assert.equal(read.blocks[1]?.align, undefined);
	assert.deepEqual(readBoard(read.blocks).blocks, read.blocks);
	for (const bad of [{ align: "middle" }, { text_align: "justify" }, { align: 3 }]) {
		const refused = readBoard([{ type: "text", text: "Hi", ...bad }]);
		assert.match(refused.problems[0] ?? "", /is left, center or right/);
	}
});

it("reads icons on list rows, timeline stops and figures; an unknown icon name is left out", () => {
	const read = readBoard([
		{
			type: "list",
			items: [
				{ title: "Plane", icon: "plane" },
				{ title: "Unknown", icon: "spaceship" },
			],
		},
		{ type: "timeline", items: [{ title: "Dinner", icon: "food", time: "19:00" }] },
		{ type: "kpis", items: [{ label: "Bills", value: 3, icon: "mail" }] },
	]);
	assert.deepEqual(read.problems, []);
	const list = read.blocks[0] as Extract<Block, { type: "list" }>;
	assert.equal(list.items[0]?.icon, "plane");
	assert.equal(list.items[1]?.icon, undefined);
	const timeline = read.blocks[1] as Extract<Block, { type: "timeline" }>;
	assert.equal(timeline.groups[0]?.items[0]?.icon, "food");
	const kpis = read.blocks[2] as Extract<Block, { type: "kpis" }>;
	assert.equal(kpis.items[0]?.icon, "mail");
	assert.deepEqual(readBoard(read.blocks).blocks, read.blocks);
});

it("reads details (info + info_title) on blocks and items, refusing what cannot sit there", () => {
	const about = [
		{ type: "text", text: "Open 9-5" },
		{ type: "callout", text: "Free on Sundays", tone: "tip" },
	];
	const read = readBoard([
		{ type: "callout", text: "Heads up", info: about, info_title: "About the shop" },
		{
			type: "list",
			items: [{ title: "Row", info: [{ type: "table", columns: ["A"], rows: [["1"]] }], info_title: "Row facts" }],
		},
		{
			type: "timeline",
			items: [{ title: "Stop", info: [{ type: "link", text: "Map", url: "https://example.org/m" }] }],
		},
		{ type: "checklist", items: [{ text: "Pack", id: "pack", info: [{ type: "text", text: "Passport first" }] }] },
		{ type: "kpis", items: [{ label: "Now", value: 1, info: [{ type: "text", text: "Measured today" }] }] },
		{
			type: "images",
			images: [{ url: "https://example.org/a.jpg", caption: "A", info: [{ type: "text", text: "Taken in May" }] }],
		},
	]);
	assert.deepEqual(read.problems, []);
	const callout = read.blocks[0] as Extract<Block, { type: "callout" }>;
	assert.equal(callout.info_title, "About the shop");
	assert.deepEqual(
		callout.info?.map((block) => block.type),
		["text", "callout"],
	);
	const list = read.blocks[1] as Extract<Block, { type: "list" }>;
	assert.equal(list.items[0]?.info?.[0]?.type, "table");
	const checklist = read.blocks[3] as Extract<Block, { type: "checklist" }>;
	assert.equal(checklist.items[0]?.info?.[0]?.type, "text");
	const kpis = read.blocks[4] as Extract<Block, { type: "kpis" }>;
	assert.equal(kpis.items[0]?.info?.[0]?.type, "text");
	const images = read.blocks[5] as Extract<Block, { type: "images" }>;
	assert.equal(images.images[0]?.info?.[0]?.type, "text");
	assert.deepEqual(readBoard(read.blocks).blocks, read.blocks);

	// What cannot sit in details, or be nested, is refused with the reason.
	const refused = readBoard([{ type: "callout", text: "Hi", info: [{ type: "checklist", items: ["a"] }] }]);
	assert.match(refused.problems[0] ?? "", /checklist cannot sit in info/);
	const nested = readBoard([
		{
			type: "callout",
			text: "Hi",
			info: [{ type: "callout", text: "Inner", info: [{ type: "text", text: "Too deep" }] }],
		},
	]);
	assert.match(nested.problems[0] ?? "", /info inside info is not allowed/);
	const noOwn = readBoard([{ type: "text", text: "Hi", info: [{ type: "text", text: "x" }] }]);
	assert.match(noOwn.problems[0] ?? "", /text takes no info of its own/);
	const noInfo = readBoard([{ type: "callout", text: "Hi", info_title: "Orphan" }]);
	assert.match(noInfo.problems[0] ?? "", /info_title needs info/);
	const tooMany = readBoard([
		{ type: "callout", text: "Hi", info: Array.from({ length: 7 }, (_, i) => ({ type: "text", text: `Line ${i}` })) },
	]);
	assert.match(tooMany.problems[0] ?? "", /at most 6 blocks/);
});
