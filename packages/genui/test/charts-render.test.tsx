// The 14 new chart kinds drawn in a page: every one renders its SVG with shapes inside the Elanor frame, the counts
// match the data (scatter points, funnel stages, treemap tiles), and a gauge prints its value.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { readBoard } from "../blocks.ts";
import { Board, type BoardProps } from "../board.tsx";
import type { GenuiInput } from "../contract.ts";

const BLOCKS = [
	{
		type: "chart",
		kind: "combo",
		x: ["Q1", "Q2"],
		series: [
			{ name: "Rev", data: [12, 15] },
			{ name: "Margin", data: [20, 25], unit: "%" },
		],
	},
	{
		type: "chart",
		kind: "scatter",
		series: [
			{
				name: "Cars",
				points: [
					{ x: 62, y: 1.2, label: "A" },
					{ x: 70, y: 2 },
				],
			},
		],
	},
	{
		type: "chart",
		kind: "bubble",
		x: ["A", "B"],
		series: [
			{ name: "Y", data: [4, 7] },
			{ name: "Size", data: [2, 5] },
		],
	},
	{
		type: "chart",
		kind: "waterfall",
		points: [
			{ label: "Rev", value: 120, total: true },
			{ label: "Ret", value: -8 },
		],
	},
	{ type: "chart", kind: "histogram", x: ["0-10", "10-20"], series: [{ data: [4, 9] }] },
	{ type: "chart", kind: "range", x: ["Mon", "Tue"], series: [{ low: [18, 30], high: [34, 22], now: [26, 25] }] },
	{ type: "chart", kind: "gauge", series: [{ data: [62] }], min: 0, max: 100, target: 80, bands: [50, 80, 100] },
	{
		type: "chart",
		kind: "bullet",
		x: ["Sales"],
		series: [{ data: [70] }, { data: [90] }],
		min: 0,
		max: 100,
		bands: [50, 80, 100],
	},
	{ type: "chart", kind: "funnel", x: ["Visits", "Sign-ups", "Paid"], series: [{ data: [1000, 240, 60] }] },
	{ type: "chart", kind: "pareto", x: ["A", "B", "C"], series: [{ data: [50, 30, 5] }] },
	{ type: "chart", kind: "radar", x: ["Speed", "Cost", "Quality"], series: [{ name: "Us", data: [4, 3, 5] }] },
	{ type: "chart", kind: "control", x: ["1", "2", "3", "4"], series: [{ data: [10, 12, 11, 40] }] },
	{
		type: "chart",
		kind: "box",
		series: [
			{ name: "A", data: [1, 2, 3, 4, 9] },
			{ name: "B", data: [3, 5, 6] },
		],
	},
	{ type: "chart", kind: "treemap", x: ["CPU", "DB", "Web"], series: [{ data: [70, 20, 10] }], change: [2, -4, 1] },
];

it("draws every new chart kind with shapes inside its frame", async () => {
	const read = readBoard(BLOCKS);
	assert.deepEqual(read.problems, []);
	const input: GenuiInput = { title: "", blocks: BLOCKS as never, follow_ups: [] };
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
	await waitFor(() => assert.equal(document.querySelectorAll("[data-genui-chart]").length, BLOCKS.length));
	for (const block of BLOCKS) {
		const frame = document.querySelector<HTMLElement>(`[data-genui-chart="${block.kind}"]`);
		assert.ok(frame !== null, `${block.kind} is drawn`);
		const svg = frame.querySelector("svg");
		assert.ok(svg !== null, `${block.kind} has an svg`);
		assert.ok((svg.querySelectorAll("rect,circle,path,line,polygon").length ?? 0) > 0, `${block.kind} has shapes`);
	}
	const count = (kind: string, selector: string) =>
		document.querySelector(`[data-genui-chart="${kind}"]`)?.querySelectorAll(selector).length ?? 0;
	assert.equal(count("scatter", "circle"), 2);
	assert.ok(count("combo", "rect") >= 2 && count("combo", "path") >= 1, "combo bars and lines");
	assert.equal(count("funnel", "rect"), 3);
	assert.equal(count("treemap", "rect"), 3);
	assert.ok(count("waterfall", "rect") >= 1 && count("waterfall", "line") >= 1, "waterfall bars and connectors");
	assert.equal(count("box", "rect"), 2);
	assert.equal(count("radar", "polygon"), 4 + 1, "four web rings and one series");
	assert.equal(count("gauge", "path"), 4, "track, two bands and the value arc");
	assert.match(document.querySelector('[data-genui-chart="gauge"]')?.textContent ?? "", /62/);
	assert.equal(count("control", "circle"), 4);
	assert.equal(count("pareto", "circle"), 3);
	assert.equal(count("range", "circle"), 2);
});

it("draws stepped and tone lines, sorted bars, and opens chart point details on a label chip", async () => {
	const RAW = [
		{
			type: "chart",
			kind: "line",
			x: ["Jan", "Feb", "Mar"],
			series: [{ data: [1, 3, 2] }],
			stepped: true,
			tone: "change",
		},
		{ type: "chart", kind: "line", x: ["Jan", "Feb", "Mar"], series: [{ data: [1, 3, 2] }] },
		{ type: "chart", kind: "bar", x: ["Small", "Large", "Mid"], series: [{ data: [1, 9, 4] }], sortDesc: true },
		{
			type: "chart",
			kind: "bar",
			x: ["Q1", "Q2"],
			series: [{ data: [1, 2] }],
			point_info: { Q1: [{ type: "text", text: "Launch quarter" }] },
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
	await waitFor(() => assert.equal(document.querySelectorAll("[data-genui-chart]").length, RAW.length));
	const lines = document.querySelectorAll('[data-genui-chart="line"]');
	const steppedPath = lines[0]?.querySelector("path");
	const plainPath = lines[1]?.querySelector("path");
	const steppedD = steppedPath?.getAttribute("d") ?? "";
	assert.notEqual(steppedD, plainPath?.getAttribute("d") ?? "");
	assert.match(steppedD, /L\d+(\.\d+)? [\d.]+ L\d+(\.\d+)? /);
	assert.match(steppedPath?.getAttribute("stroke") ?? "", /positive/);
	const sortedBar = document.querySelectorAll('[data-genui-chart="bar"]')[0];
	const ticks = [...(sortedBar?.querySelectorAll("text") ?? [])].map((node) => node.textContent ?? "");
	assert.ok(
		ticks.indexOf("Large") >= 0 && ticks.indexOf("Small") >= 0 && ticks.indexOf("Large") < ticks.indexOf("Small"),
		ticks.join(","),
	);
	await page.user.click(document.querySelector('[data-genui-point="Q1"]') as HTMLElement);
	await waitFor(() => assert.ok(document.querySelector('[data-genui-point-info="Q1"]') !== null));
	assert.match(document.querySelector('[data-genui-point-info="Q1"]')?.textContent ?? "", /Launch quarter/);
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.equal(document.querySelector('[data-genui-point-info="Q1"]'), null));
});
