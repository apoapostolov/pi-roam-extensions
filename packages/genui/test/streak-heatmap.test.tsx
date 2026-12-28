// streak and heatmap: what they read (a numeric count and days; rows, cols, values and the scale) and how they draw.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { type Block, readBoard } from "../blocks.ts";
import { Board, type BoardProps } from "../board.tsx";
import type { GenuiInput } from "../contract.ts";

it("reads a streak and a heatmap, with their defaults and refusals", () => {
	const read = readBoard([
		{ type: "streak", count: 3, days: [{ label: "Thu", date: "12", done: true, today: true }, { label: "Fri" }] },
		{
			type: "heatmap",
			rows: ["JPM", "GS"],
			cols: ["Q1", "Q2"],
			values: [
				[4.1, -1.2],
				[7.5, 2.2],
			],
			unit: "%",
		},
	]);
	assert.deepEqual(read.problems, []);
	const streak = read.blocks[0] as Extract<Block, { type: "streak" }>;
	assert.equal(streak.count, 3);
	assert.equal(streak.label, "");
	assert.equal(streak.unit, "");
	assert.deepEqual(streak.days[0], { label: "Thu", date: "12", done: true, today: true });
	const heatmap = read.blocks[1] as Extract<Block, { type: "heatmap" }>;
	assert.equal(heatmap.scale, "diverging");
	assert.deepEqual(heatmap.values, [
		[4.1, -1.2],
		[7.5, 2.2],
	]);
	assert.deepEqual(readBoard(read.blocks).blocks, read.blocks);
	assert.match(readBoard([{ type: "streak", label: "x" }]).problems[0] ?? "", /streak needs a numeric count/);
	assert.match(readBoard([{ type: "streak", count: 1, days: [{ date: "1" }] }]).problems[0] ?? "", /day has no label/);
	assert.match(
		readBoard([{ type: "heatmap", rows: ["A"], cols: ["x", "y"], values: [[1]] }]).problems[0] ?? "",
		/row has 1 values, the heatmap has 2 columns/,
	);
	assert.match(
		readBoard([{ type: "heatmap", rows: ["A"], cols: ["x"], values: [[1]], scale: "rainbow" }]).problems[0] ?? "",
		/scale is diverging or sequential/,
	);
	assert.equal(
		(
			readBoard([{ type: "heatmap", rows: ["A"], cols: ["x"], values: [[1]] }]).blocks[0] as Extract<
				Block,
				{ type: "heatmap" }
			>
		).scale,
		"sequential",
	);
});

it("draws the streak count, its day pips and the heatmap's tinted cells", async () => {
	const RAW = [
		{
			type: "streak",
			count: 12,
			label: "Days walked",
			days: [
				{ label: "Mon", date: "9", done: true },
				{ label: "Tue", done: false, today: true },
			],
		},
		{
			type: "heatmap",
			rows: ["JPM", "GS"],
			cols: ["Q1", "Q2"],
			values: [
				[4.1, -1.2],
				[7.5, null],
			],
			unit: "%",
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
	await waitFor(() => assert.ok(document.querySelector("[data-genui-streak]") !== null));
	const streak = document.querySelector("[data-genui-streak]");
	assert.match(streak?.textContent ?? "", /12/);
	assert.match(streak?.textContent ?? "", /Days walked/);
	assert.equal(streak?.querySelectorAll("li").length, 2);
	assert.ok(streak?.querySelector("[data-today]") !== null);
	assert.equal(document.querySelectorAll("[data-genui-heat]").length, 4);
	assert.match(document.querySelector('[data-genui-heat="0-0"]')?.textContent ?? "", /4\.1/);
	const tint = document.querySelector(
		'[data-genui-heat="0-1"] .heatTint, [data-genui-heat="0-1"] span',
	) as HTMLElement;
	assert.ok(tint !== null);
	assert.match(document.querySelector("[data-genui-heatmap]")?.textContent ?? "", /%|JPM|Q1/);
});
