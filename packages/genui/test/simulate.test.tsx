// simulate: what it reads (a time variable, sliders, fixed values, formula-checked piles, dots or chart) and how it
// draws: the run, the sliders, the dots and the chart.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { type Block, readBoard } from "../blocks.ts";
import { Board, type BoardProps } from "../board.tsx";
import type { GenuiInput } from "../contract.ts";

it("reads a simulate: time, sliders, values, checked piles and the view", () => {
	const read = readBoard([
		{
			type: "simulate",
			title: "Savings",
			t: { name: "y", to: 30, speed: 3, unit: "years" },
			values: { P: 100 },
			inputs: [{ id: "p", label: "Start", min: 0, max: 5000, value: 1000, unit: "$" }],
			view: { kind: "chart", per: 50, piles: [{ name: "Grows", formula: "p * 1.1 ^ y + P" }] },
		},
	]);
	assert.deepEqual(read.problems, []);
	const sim = read.blocks[0] as Extract<Block, { type: "simulate" }>;
	assert.equal(sim.t.step, 1);
	assert.equal(sim.t.seconds, 10);
	assert.deepEqual(sim.values, [["P", 100]]);
	assert.equal(sim.inputs[0]?.id, "p");
	assert.equal(sim.view, "chart");
	assert.equal(sim.per, 50);
	assert.deepEqual(sim.piles, [{ name: "Grows", formula: "p * 1.1 ^ y + P", adds: "" }]);
	assert.deepEqual(readBoard(read.blocks).blocks, read.blocks);
	assert.match(
		readBoard([{ type: "simulate", t: { name: "emi", to: 3 }, view: { piles: [{ name: "A", formula: "1" }] } }])
			.problems[0] ?? "",
		/t needs a name/,
	);
	assert.match(
		readBoard([{ type: "simulate", t: { name: "y", to: 3 }, view: { piles: [{ name: "A", formula: "q + 1" }] } }])
			.problems[0] ?? "",
		/formula uses q, which nothing gives/,
	);
	assert.match(
		readBoard([{ type: "simulate", t: { name: "y", to: 3 }, view: { piles: [{ name: "A", formula: "1 +" }] } }])
			.problems[0] ?? "",
		/formula can't be read/,
	);
	assert.match(readBoard([{ type: "simulate", t: { name: "y", to: 3 } }]).problems[0] ?? "", /simulate has no pile/);
});

it("plays a simulate: the time runs, the dots grow and a slider changes the result", async () => {
	const RAW = [
		{
			type: "simulate",
			title: "Doubling",
			t: { name: "y", to: 3, speed: 30, unit: "years" },
			values: { p: 100 },
			view: { piles: [{ name: "Money", formula: "p * 2 ^ y" }] },
			unit: "$",
		},
		{
			type: "simulate",
			title: "Chart",
			t: { name: "y", to: 3 },
			inputs: [{ id: "p", label: "Start", min: 1, max: 10, value: 4 }],
			view: { kind: "chart", piles: [{ name: "Line", formula: "p + y" }] },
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
	await waitFor(() => assert.ok(document.querySelector("[data-genui-sim-time]") !== null));
	const time = () => document.querySelector("[data-genui-sim-time]")?.textContent ?? "";
	assert.equal(time(), "y = 0 years");
	assert.match(document.querySelector("[data-genui-sim-pile='0']")?.textContent ?? "", /100 \$/);
	// Play runs the time to the end: y = 3, the pile reads 800 $ with 40 dots at most.
	await page.user.click(document.querySelector("[data-genui-sim-play]") as HTMLElement);
	await waitFor(() => assert.equal(time(), "y = 3 years"), { timeout: 4000 });
	assert.match(document.querySelector("[data-genui-sim-pile='0']")?.textContent ?? "", /800 \$/);
	// The chart simulation draws a polyline; moving its slider redraws.
	const chart = document.querySelector("[data-genui-simulate] svg");
	assert.ok(chart?.querySelector("polyline") !== null);
	assert.match(document.body.textContent ?? "", /Line/);
	const slider = document.querySelector("[data-genui-sim-input='p']") as HTMLInputElement;
	// React listens to the native value setter's change: set through the prototype setter so its onChange runs.
	const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
	setValue?.call(slider, "10");
	slider.dispatchEvent(new Event("input", { bubbles: true }));
	await waitFor(() => assert.match(document.body.textContent ?? "", /Line 10/));
});
