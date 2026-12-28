import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { readBoard } from "../blocks.ts";
import { Board, type BoardProps } from "../board.tsx";
import type { GenuiInput } from "../contract.ts";

const BRIEF = {
	type: "briefing",
	title: "Today",
	sections: [
		{ kind: "weather", title: "Weather", text: "Lisbon 21° Partly cloudy", source: "Lisbon" },
		{ kind: "stocks", title: "AAPL", text: "Apple Inc. 189.5 (+5.6%)" },
		{ kind: "text", title: "Machine", text: "up 5 min" },
	],
};

it("reads a briefing: 1-6 sections, kinds, canonical; refusals", () => {
	const read = readBoard([BRIEF]);
	assert.deepEqual(read.problems, []);
	const briefing = read.blocks[0] as Extract<(typeof read.blocks)[number], { type: "briefing" }>;
	assert.equal(briefing.sections.length, 3);
	assert.deepEqual(briefing.sections[0], {
		kind: "weather",
		title: "Weather",
		text: "Lisbon 21° Partly cloudy",
		source: "Lisbon",
	});
	assert.equal(briefing.sections[1]?.source, "");
	assert.deepEqual(readBoard(read.blocks).blocks, read.blocks);
	assert.match(readBoard([{ type: "briefing", sections: [] }]).problems[0] ?? "", /briefing needs 1-6 sections/);
	assert.match(readBoard([{ type: "briefing" }]).problems[0] ?? "", /briefing needs 1-6 sections/);
	const seven = readBoard([
		{ type: "briefing", sections: Array.from({ length: 7 }, () => ({ kind: "text", title: "x", text: "y" })) },
	]);
	assert.match(seven.problems[0] ?? "", /briefing needs 1-6 sections/);
	const odd = readBoard([{ type: "briefing", sections: [{ kind: "Mystery", text: "line" }] }]);
	assert.deepEqual(odd.problems, []);
	assert.deepEqual((odd.blocks[0] as { sections: unknown[] }).sections, [
		{ kind: "text", title: "text", text: "line", source: "" },
	]);
});

it("draws a briefing with its rows, kinds and sources", async () => {
	const read = readBoard([BRIEF]);
	assert.deepEqual(read.problems, []);
	const input: GenuiInput = { title: "", blocks: [BRIEF] as never, follow_ups: [] };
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
	await waitFor(() => assert.ok(document.querySelector("[data-genui-briefing]") !== null));
	const root = document.querySelector("[data-genui-briefing]") as HTMLElement;
	assert.match(root.textContent ?? "", /Today/);
	const rows = [...root.querySelectorAll("[data-briefing-kind]")];
	assert.deepEqual(
		rows.map((r) => r.getAttribute("data-briefing-kind")),
		["weather", "stocks", "text"],
	);
	assert.match(root.textContent ?? "", /Lisbon 21° Partly cloudy/);
	assert.match(root.textContent ?? "", /Apple Inc\. 189\.5/);
	assert.match(root.textContent ?? "", /up 5 min/);
});
