// upnext and weather: what they read (dated items with kinds, states, amounts, details; a temperature and place) and
// how they draw.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { type Block, readBoard } from "../blocks.ts";
import { Board, type BoardProps } from "../board.tsx";
import type { GenuiInput } from "../contract.ts";

it("reads upnext: dated items, kind aliases, states, amounts and details; bad items refused", () => {
	const read = readBoard([
		{
			type: "upnext",
			title: "This week",
			compact: true,
			events: [
				{
					date: "2026-11-24",
					name: "Flight to Austin",
					kind: "flight",
					time: "09:40",
					state: "soon",
					info: [{ type: "text", text: "Gate 12" }],
				},
				{
					date: "2026-11-21",
					title: "Electricity bill",
					kind: "invoice",
					amount: 84,
					state: "overdue",
					stateText: "2 days late",
					source: "mail",
				},
				{ date: "2026-11-25", title: "Coffee", kind: "nonsense" },
			],
		},
	]);
	assert.deepEqual(read.problems, []);
	const up = read.blocks[0] as Extract<Block, { type: "upnext" }>;
	assert.equal(up.compact, true);
	assert.equal(up.items[0]?.kind, "travel");
	assert.equal(up.items[0]?.info?.[0]?.type, "text");
	assert.equal(up.items[1]?.kind, "bill");
	assert.equal(up.items[1]?.amount, "84");
	assert.equal(up.items[1]?.state_text, "2 days late");
	assert.equal(up.items[1]?.source, "mail");
	assert.equal(up.items[2]?.kind, "general");
	assert.deepEqual(readBoard(read.blocks).blocks, read.blocks);
	assert.match(
		readBoard([{ type: "upnext", items: [{ date: "2026-02-30", title: "X" }] }]).problems[0] ?? "",
		/item needs a date and a title/,
	);
	assert.match(
		readBoard([{ type: "upnext", items: [{ date: "2026-11-21", title: "X", state: "late" }] }]).problems[0] ?? "",
		/state is overdue, today or soon/,
	);
});

it("reads weather: a temperature and a place, the sky and the day's range", () => {
	const read = readBoard([{ type: "weather", temp: 17.4, city: "Pune", sky: "Cloudy", high: 24, low: 14 }]);
	assert.deepEqual(read.problems, []);
	assert.deepEqual(read.blocks[0], {
		type: "weather",
		temp: 17.4,
		place: "Pune",
		condition: "Cloudy",
		high: 24,
		low: 14,
	});
	assert.deepEqual(readBoard(read.blocks).blocks, read.blocks);
	assert.match(readBoard([{ type: "weather", temp: 12 }]).problems[0] ?? "", /weather needs a temp and a place/);
	assert.match(readBoard([{ type: "weather", place: "Pune" }]).problems[0] ?? "", /weather needs a temp and a place/);
});

it("draws the upnext cards and the weather strip", async () => {
	const RAW = [
		{
			type: "upnext",
			title: "This week",
			items: [
				{
					date: "2026-11-24",
					title: "Flight to Austin",
					kind: "flight",
					time: "09:40",
					state: "overdue",
					stateText: "2 days late",
					amount: "84 €",
				},
				{ date: "2026-11-25", title: "Dinner", kind: "dinner", ask: "Suggest a place" },
			],
		},
		{ type: "weather", temp: 17.4, city: "Pune", sky: "Sunny", high: 24, low: 14 },
	];
	const read = readBoard(RAW);
	assert.deepEqual(read.problems, []);
	const sent: string[] = [];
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
		onSend: (answer) => void sent.push(answer.text),
		onDismiss: () => undefined,
	};
	const page = await componentPage({ as: "editor" });
	page.render(<Board {...props} />);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-genui-upnext-card]").length, 2));
	const text = document.querySelector("[data-genui-upnext]")?.textContent ?? "";
	assert.match(text, /Flight to Austin/);
	assert.match(text, /2 days late/);
	assert.match(text, /09:40 · 84 €/);
	assert.equal(document.querySelector("[data-genui-upnext]")?.querySelectorAll("svg").length, 2);
	const weather = document.querySelector("[data-genui-weather]");
	assert.match(weather?.textContent ?? "", /17\.4°/);
	assert.match(weather?.textContent ?? "", /Pune/);
	assert.match(weather?.textContent ?? "", /Sunny/);
	assert.match(weather?.textContent ?? "", /↑ 24°/);
	assert.match(weather?.textContent ?? "", /↓ 14°/);
	// The ask button on the second card sends its question.
	await page.user.click(
		[...(document.querySelector("[data-genui-upnext]")?.querySelectorAll("button") ?? [])].at(-1) as HTMLElement,
	);
	await waitFor(() => assert.deepEqual(sent, ["Suggest a place"]));
});
