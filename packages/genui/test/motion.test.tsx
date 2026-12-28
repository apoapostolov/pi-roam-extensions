import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { isNumbersKind, itemsFor, kindOfMotion, readBoard } from "../blocks.ts";
import { Board, type BoardProps } from "../board.tsx";
import type { GenuiInput } from "../contract.ts";

const RACE = {
	type: "motion",
	kind: "race",
	title: "Reach over time",
	unit: "M",
	items: ["Alpha", "Beta", "Gamma"],
	frames: [
		{ label: "2020", values: [3, 5, 2] },
		{ label: "2022", values: [9, 7, 6] },
		{ label: "2024", values: [14, 11, 12] },
	],
};
const BUBBLES = {
	type: "motion",
	kind: "bubbles",
	x: { label: "Income" },
	y: { label: "Life", log: true },
	items: ["A", "B"],
	frames: [
		{ label: "1990", values: [[1, 2, 3], { x: 4, y: 5, size: 2 }] },
		{ label: "2000", values: [[2, 3, 4], { x: 6, y: 7 }] },
	],
};

it("motion helpers: kind inference, item ranges, number kinds", () => {
	assert.equal(kindOfMotion({ frames: [{ values: [1, 2] }] }), "race");
	assert.equal(kindOfMotion({ frames: [{ values: [[1, 2]] }] }), "bubbles");
	assert.equal(kindOfMotion({ kind: "Donut" }), "donut");
	assert.equal(kindOfMotion({ kind: "pie" }), null);
	assert.deepEqual(itemsFor("lines"), { fewest: 1, most: 8 });
	assert.deepEqual(itemsFor("donut"), { fewest: 2, most: 8 });
	assert.deepEqual(itemsFor("race"), { fewest: 2, most: 12 });
	assert.equal(isNumbersKind("stack"), true);
	assert.equal(isNumbersKind("bubbles"), false);
});

it("reads motion: numbers and bubbles, canonical, refusals", () => {
	const read = readBoard([RACE]);
	assert.deepEqual(read.problems, []);
	const race = read.blocks[0] as Extract<(typeof read.blocks)[number], { type: "motion" }>;
	assert.equal(race.kind, "race");
	assert.deepEqual(race.frames[0], { label: "2020", values: [3, 5, 2] });
	assert.deepEqual(readBoard(read.blocks).blocks, read.blocks);
	const b = readBoard([BUBBLES]);
	assert.deepEqual(b.problems, []);
	const bubbles = b.blocks[0] as Extract<(typeof b.blocks)[number], { type: "motion" }>;
	assert.deepEqual(bubbles.frames[0]?.values[1], { x: 4, y: 5, size: 2 });
	assert.deepEqual(bubbles.frames[1]?.values[1], { x: 6, y: 7, size: 0 });
	assert.equal(bubbles.y.log, true);
	assert.deepEqual(readBoard(b.blocks).blocks, b.blocks);
	assert.match(readBoard([{ ...RACE, frames: [RACE.frames[0]] }]).problems[0] ?? "", /motion needs 2-40 frames/);
	assert.match(readBoard([{ ...RACE, items: ["Only"] }]).problems[0] ?? "", /race needs at least 2 items/);
	const inferred = readBoard([{ ...RACE, kind: "pie" }]);
	assert.deepEqual(inferred.problems, []);
	assert.equal((inferred.blocks[0] as { kind?: string }).kind, "race");
	assert.match(
		readBoard([{ ...RACE, kind: undefined, frames: [{ values: [] }, { values: [] }] }]).problems[0] ?? "",
		/motion needs a kind/,
	);
});

it("draws a race and plays it frame by frame", async () => {
	const read = readBoard([RACE]);
	assert.deepEqual(read.problems, []);
	const input: GenuiInput = { title: "", blocks: [RACE] as never, follow_ups: [] };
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
	const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
	const page = await componentPage({ as: "editor" });
	page.render(<Board {...props} />);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-motion]") !== null));
	const root = document.querySelector("[data-genui-motion]") as HTMLElement;
	assert.equal(root.getAttribute("data-genui-motion"), "race");
	assert.match(root.textContent ?? "", /Reach over time/);
	assert.match(root.textContent ?? "", /2020 · 1 \/ 3/);
	assert.match(root.textContent ?? "", /Alpha/);
	const play = [...root.querySelectorAll("button")].find((b) => b.textContent === "Play") as HTMLElement;
	await page.user.click(play);
	await pause(1000);
	assert.match(root.textContent ?? "", /2022 · 2 \/ 3/);
	await pause(1000);
	assert.match(root.textContent ?? "", /2024 · 3 \/ 3/);
});
