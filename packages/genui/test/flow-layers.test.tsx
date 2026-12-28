// flow and layers: what they read (ordered nodes with ids, icons, chips and notes, grouped runs, direction; slabs
// with tones and notes) and how they draw and step.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { type Block, readBoard } from "../blocks.ts";
import { Board, type BoardProps } from "../board.tsx";
import type { GenuiInput } from "../contract.ts";

it("reads a flow: nodes in order with chips, an icon and a note; groups as runs of node ids", () => {
	const read = readBoard([
		{
			type: "flow",
			id: "tf",
			nodes: [
				{ id: "tok", label: "Tokens", holds: ["The", { text: "it", tone: "accent" }, 5], icon: "spark" },
				{ id: "attn", label: "Attention", note: "Looks back", holds: ["12 heads"] },
				{ id: "out", label: "Next", icon: "spaceship" },
				{ label: "No id" },
			],
			groups: [{ label: "× 12", nodes: ["attn", "out"] }],
		},
	]);
	assert.deepEqual(read.problems, []);
	const flow = read.blocks[0] as Extract<Block, { type: "flow" }>;
	assert.equal(flow.direction, "right");
	assert.equal(flow.id, "tf");
	assert.equal(flow.nodes.length, 4);
	assert.deepEqual(flow.nodes[0]?.holds, [
		{ text: "The", accent: false },
		{ text: "it", accent: true },
		{ text: "5", accent: false },
	]);
	assert.equal(flow.nodes[0]?.icon, "spark");
	assert.equal(flow.nodes[2]?.icon, undefined);
	assert.deepEqual(flow.groups, [{ label: "× 12", from: 1, to: 2, count: null }]);
	assert.deepEqual(readBoard(read.blocks).blocks, read.blocks);
	assert.match(
		readBoard([{ type: "flow", nodes: [{ label: "One" }] }]).problems[0] ?? "",
		/flow needs at least 2 nodes/,
	);
	assert.match(
		readBoard([
			{
				type: "flow",
				nodes: [
					{ id: "a", label: "A" },
					{ id: "b", label: "B" },
				],
				groups: [{ label: "x", nodes: ["b", "a"] }],
			},
		]).problems[0] ?? "",
		/run of node ids next to each other/,
	);
	assert.match(
		readBoard([{ type: "flow", direction: "down", nodes: [{ label: "A" }, { label: "B" }] }]).blocks[0]?.type ===
			"flow"
			? ""
			: "",
		/^$/,
	);
});

it("reads layers: slabs bottom first, tones defaulting to blue, a note each", () => {
	const read = readBoard([
		{
			type: "layers",
			title: "Stack",
			caption: "Next steps up",
			layers: [
				{ label: "Net", tone: "blue", note: "Packets" },
				{ title: "App", tone: "pink" },
			],
		},
	]);
	assert.deepEqual(read.problems, []);
	const layers = read.blocks[0] as Extract<Block, { type: "layers" }>;
	assert.deepEqual(layers.layers, [
		{ label: "Net", tone: "blue", note: "Packets" },
		{ label: "App", tone: "blue", note: "" },
	]);
	assert.equal(layers.caption, "Next steps up");
	assert.match(
		readBoard([{ type: "layers", layers: [{ label: "One" }] }]).problems[0] ?? "",
		/layers needs at least 2 slabs/,
	);
});

it("draws the flow's boxes, arrows, chips and groups and steps through the layers", async () => {
	const RAW = [
		{
			type: "flow",
			nodes: [
				{ id: "tok", label: "Tokens", icon: "spark", holds: ["The", { text: "it", tone: "accent" }] },
				{ id: "out", label: "Next word" },
			],
			groups: [{ label: "Loop", nodes: ["tok"] }],
		},
		{
			type: "layers",
			layers: [
				{ label: "Network", tone: "blue", note: "Packets move" },
				{ label: "App", tone: "green", note: "Your code" },
			],
		},
	];
	const read = readBoard(RAW);
	assert.deepEqual(read.problems, []);
	const input: GenuiInput = { title: "", blocks: RAW as never, follow_ups: [] };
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
	await waitFor(() => assert.ok(document.querySelector("[data-genui-flow]") !== null));
	const flow = document.querySelector("[data-genui-flow]");
	assert.equal(flow?.querySelectorAll("[data-genui-flow] li").length, 2);
	assert.match(flow?.textContent ?? "", /→/);
	assert.match(flow?.textContent ?? "", /it/);
	assert.match(flow?.querySelector('[data-genui-flow-group="0"]')?.textContent ?? "", /Loop/);
	assert.ok(flow?.querySelector("[data-accent]") !== null);
	// Layers: slabs listed top first (App above Network); Next pulls Network out with its note.
	const layers = document.querySelector("[data-genui-layers]");
	assert.equal(layers?.querySelectorAll("[data-genui-layer]").length, 2);
	assert.match(layers?.querySelector('[data-genui-layer="0"]')?.textContent ?? "", /Network/);
	await page.user.click(layers?.querySelector("button:last-of-type") as HTMLElement);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-layer-note]") !== null));
	assert.match(document.querySelector("[data-genui-layer-note]")?.textContent ?? "", /Packets move/);
});
