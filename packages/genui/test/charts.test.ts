// The new chart kinds (combo, scatter, waterfall, histogram, range, gauge, bullet, funnel, pareto, radar, control,
// bubble, box, treemap/heatmap) and the chart options (stepped, sortDesc, tone, second axis, labels, caveat,
// point_info): what each reads into canonical blocks, what is refused, and that canonical blocks read the same twice.

import assert from "node:assert/strict";
import { it } from "node:test";
import { type Block, type ChartBlock, readBoard } from "../blocks.ts";

const one = (block: unknown): ChartBlock => {
	const read = readBoard([block]);
	assert.deepEqual(read.problems, []);
	const chart = read.blocks[0] as Extract<Block, { type: "chart" }>;
	assert.deepEqual(readBoard(read.blocks).blocks, read.blocks);
	return chart;
};
const refused = (block: unknown): string => readBoard([block]).problems[0] ?? "";

it("reads a gauge: one number on a scale with its target and bands", () => {
	const chart = one({
		type: "chart",
		kind: "gauge",
		title: "Goal",
		series: [{ data: [62] }],
		min: 0,
		max: 100,
		target: 80,
		bands: [50, 80, 100],
	});
	assert.equal(chart.kind, "gauge");
	assert.deepEqual(chart.series, [{ name: "Value", data: [62] }]);
	assert.equal(chart.min, 0);
	assert.equal(chart.max, 100);
	assert.equal(chart.target, 80);
	assert.deepEqual(chart.bands, [50, 80, 100]);
	assert.match(refused({ type: "chart", kind: "gauge", series: [{ data: ["x"] }] }), /gauge needs one number/);
	assert.match(
		refused({ type: "chart", kind: "gauge", series: [{ data: [5] }], min: 10, max: 5 }),
		/max must be above its min/,
	);
});

it("reads a scatter and a bubble; a third series, a point without y or a point with no number is handled", () => {
	const scatter = one({
		type: "chart",
		kind: "scatter",
		series: [
			{
				name: "Cars",
				points: [
					{ x: 62, y: 1.2, label: "Maruti 800" },
					{ x: 90, y: null },
					{ x: 70, y: 2 },
				],
			},
		],
	});
	assert.deepEqual(scatter.series[0]?.points, [
		{ x: 62, y: 1.2, size: null, label: "Maruti 800" },
		{ x: 70, y: 2, size: null, label: "" },
	]);
	assert.deepEqual(scatter.series[0]?.data, []);
	assert.match(refused({ type: "chart", kind: "scatter", series: [{ points: [{ x: 1, y: null }] }] }), /numeric y/);
	assert.match(
		refused({
			type: "chart",
			kind: "scatter",
			series: [{ points: [{ x: 1, y: 1 }] }, { points: [{ x: 1, y: 1 }] }, { points: [{ x: 1, y: 1 }] }],
		}),
		/1-2 series/,
	);

	const bubble = one({
		type: "chart",
		kind: "bubble",
		x: ["2019", "2020", "2021"],
		series: [
			{ name: "Users", data: [10, 20, 40] },
			{ name: "Size", data: [2, 3, 5] },
		],
		xLabel: "Year",
		yLabel: "Millions",
	});
	assert.equal(bubble.series.length, 2);
	assert.equal(bubble.x_label, "Year");
	assert.equal(bubble.y_label, "Millions");
	assert.match(
		refused({ type: "chart", kind: "bubble", x: ["a"], series: [{ data: [1] }, { data: [1] }, { data: [1] }] }),
		/at most 2 series/,
	);
});

it("reads a waterfall and a range from points or arrays", () => {
	const wf = one({
		type: "chart",
		kind: "waterfall",
		points: [
			{ label: "Revenue", value: 120, total: true },
			{ label: "Returns", value: -8 },
			{ value: 112, total: true },
		],
	});
	assert.deepEqual(wf.x, ["Revenue", "Returns", "Step 3"]);
	assert.deepEqual(wf.series, [{ name: "Value", data: [120, -8, 112] }]);
	assert.deepEqual(wf.totals, [true, false, true]);

	const fromSeries = one({ type: "chart", kind: "waterfall", series: [{ points: [{ label: "A", value: 5 }] }] });
	assert.deepEqual(fromSeries.series[0]?.data, [5]);

	const rng = one({
		type: "chart",
		kind: "range",
		x: ["Mon", "Tue"],
		series: [{ low: [18, 30], high: [34, 22], now: [26, 25] }],
	});
	assert.deepEqual(rng.series[0]?.spans, [
		{ low: 18, high: 34, now: 26 },
		{ low: 22, high: 30, now: 25 },
	]);
	assert.deepEqual(rng.series[0]?.data, [26, 25]);
	const fromPoints = one({
		type: "chart",
		kind: "range",
		series: [{ points: [{ label: "Mon", low: 18, high: 34, now: 26 }] }],
	});
	assert.deepEqual(fromPoints.x, ["Mon"]);
	assert.deepEqual(fromPoints.series[0]?.spans, [{ low: 18, high: 34, now: 26 }]);
	assert.match(refused({ type: "chart", kind: "range", x: ["Mon"] }), /range needs x labels and series low\/high/);
});

it("reads histogram, funnel, pareto, radar, control, bullet and box", () => {
	for (const kind of ["histogram", "funnel", "pareto", "radar", "control"] as const) {
		const chart = one({ type: "chart", kind, x: ["A", "B"], series: [{ data: [4, 6] }] });
		assert.equal(chart.kind, kind);
	}
	assert.match(
		refused({ type: "chart", kind: "funnel", x: ["A"], series: [{ data: [-1] }] }),
		/needs values of 0 or more/,
	);
	assert.match(
		refused({ type: "chart", kind: "pareto", x: ["A"], series: [{ data: [1] }, { data: [2] }] }),
		/at most 1 series/,
	);
	const bullet = one({
		type: "chart",
		kind: "bullet",
		x: ["Sales"],
		series: [{ data: [70] }, { data: [90] }],
		min: 0,
		max: 100,
		bands: [50, 80, 100],
	});
	assert.equal(bullet.series.length, 2);
	assert.deepEqual(bullet.bands, [50, 80, 100]);
	const box = one({
		type: "chart",
		kind: "box",
		series: [
			{ name: "A", data: [1, 2, 3] },
			{ name: "B", data: [4, 5, 6, 9] },
		],
	});
	assert.deepEqual(box.x, ["A", "B"]);
	assert.deepEqual(
		box.series.map((s) => s.data),
		[
			[1, 2, 3],
			[4, 5, 6, 9],
		],
	);
	const named = one({ type: "chart", kind: "box", x: ["First"], series: [{ name: "A", data: [1] }] });
	assert.deepEqual(named.x, ["First"]);
});

it("reads a treemap and its heatmap alias: sizes, change, changeUnit and |change| when no sizes", () => {
	const tree = one({
		type: "chart",
		kind: "treemap",
		x: ["CPU", "DB"],
		series: [{ data: [70, 30] }],
		change: [2.5, -4],
	});
	assert.equal(tree.kind, "treemap");
	assert.deepEqual(tree.change, [2.5, -4]);
	assert.equal(tree.change_unit, "%");
	const heatmap = one({
		type: "chart",
		kind: "heatmap",
		x: ["A", "B"],
		series: [{ data: [null, null] }],
		change: [3, -2],
		changeUnit: "pt",
	});
	assert.equal(heatmap.kind, "treemap");
	assert.equal(heatmap.change_unit, "pt");
	assert.deepEqual(heatmap.series[0]?.data, [3, 2]);
});

it("reads combo, stepped, sortDesc, tone, the right axis and the chart labels", () => {
	const combo = one({
		type: "chart",
		kind: "combo",
		x: ["Q1", "Q2"],
		unit: "$M",
		series: [
			{ name: "Revenue", data: [12, 15] },
			{ name: "Margin", data: [20, 25], unit: "%" },
		],
		stepped: true,
	});
	assert.equal(combo.series[1]?.right, true);
	assert.equal(combo.right_unit, "%");
	assert.equal(combo.stepped, true);
	const ranked = one({
		type: "chart",
		kind: "bar",
		x: ["A", "B"],
		series: [{ data: [1, 2] }],
		sortDesc: true,
		caveat: "Estimates only",
	});
	assert.equal(ranked.sort_desc, true);
	assert.equal(ranked.caveat, "Estimates only");
	const trend = one({ type: "chart", kind: "line", x: ["Jan", "Feb"], series: [{ data: [1, 2] }], tone: "change" });
	assert.equal(trend.tone, "change");
	const barTone = one({ type: "chart", kind: "bar", x: ["A"], series: [{ data: [1] }], tone: "change" });
	assert.equal(barTone.tone, undefined);
});

it("reads point_info details by x label and refuses unknown labels or kinds that cannot sit in details", () => {
	const chart = one({
		type: "chart",
		kind: "bar",
		x: ["Q1", "Q2"],
		series: [{ data: [1, 2] }],
		point_info: { Q1: [{ type: "text", text: "Launch quarter" }] },
	});
	assert.deepEqual(chart.point_info, { Q1: [{ type: "text", text: "Launch quarter" }] });
	assert.match(
		refused({
			type: "chart",
			kind: "bar",
			x: ["Q1"],
			series: [{ data: [1] }],
			point_info: { Zz: [{ type: "text", text: "x" }] },
		}),
		/no such x label: Zz/,
	);
	assert.match(
		refused({
			type: "chart",
			kind: "bar",
			x: ["Q1"],
			series: [{ data: [1] }],
			point_info: { Q1: [{ type: "checklist", items: ["a"] }] },
		}),
		/checklist cannot sit in info/,
	);
});
