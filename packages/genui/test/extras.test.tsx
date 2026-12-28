// Placement, icons and details in a page: a block's align/text_align or the board's defaults place it, an item's
// icon draws, and the ⓘ opens details under the block or item, Escape closing them.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { readBoard } from "../blocks.ts";
import { Board, type BoardProps } from "../board.tsx";
import type { GenuiInput } from "../contract.ts";

function boardOf(rawBlocks: unknown[], extra: Partial<GenuiInput> = {}): BoardProps {
	const read = readBoard(rawBlocks);
	assert.deepEqual(read.problems, []);
	const input: GenuiInput = { title: "", blocks: rawBlocks as never, follow_ups: [], ...extra };
	return {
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
}

const find = (selector: string): HTMLElement => {
	const found = document.querySelector<HTMLElement>(selector);
	assert.ok(found !== null, `${selector} is drawn`);
	return found;
};

it("places a block by its own align/text_align or the board's defaults", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(
		<Board
			{...boardOf(
				[
					{ type: "text", text: "Centred", align: "center", text_align: "center" },
					{ type: "text", text: "Board default" },
				],
				{ align: "right", text_align: "right" },
			)}
		/>,
	);
	await waitFor(() => assert.ok(document.querySelector("[data-align]") !== null));
	const slotted = [...document.querySelectorAll<HTMLElement>("[data-align]")];
	assert.equal(slotted.length, 2);
	assert.equal(slotted[0]?.getAttribute("data-align"), "center");
	assert.equal(slotted[0]?.getAttribute("data-text-align"), "center");
	assert.equal(slotted[1]?.getAttribute("data-align"), "right");
	assert.equal(slotted[1]?.getAttribute("data-text-align"), "right");
	assert.match(slotted[0]?.textContent ?? "", /Centred/);
});

it("draws an item's icon and opens its details on the ⓘ, closing them on Escape", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(
		<Board
			{...boardOf([
				{
					type: "list",
					items: [
						{
							title: "Flight",
							icon: "plane",
							info: [{ type: "text", text: "Departs at 09:40 from gate 12" }],
							info_title: "Flight facts",
						},
					],
				},
				{
					type: "callout",
					tone: "tip",
					text: "Book ahead",
					info: [{ type: "callout", tone: "info", text: "Tuesdays are quieter" }],
				},
			])}
		/>,
	);
	await waitFor(() => assert.equal(document.querySelectorAll("svg.genui-glyph").length, 1));
	assert.equal(document.querySelectorAll("[data-genui-info]").length, 0);
	// The list row's ⓘ opens its details; Escape closes them.
	await page.user.click(document.querySelectorAll<HTMLElement>("[data-genui-info-mark]")[0] as HTMLElement);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-info]") !== null));
	assert.match(find("[data-genui-info]").textContent ?? "", /Flight facts/);
	assert.match(find("[data-genui-info]").textContent ?? "", /Departs at 09:40/);
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.equal(document.querySelector("[data-genui-info]"), null));
	// The block's own ⓘ (the last mark on the board) opens its details too.
	const marks = document.querySelectorAll<HTMLElement>("[data-genui-info-mark]");
	assert.equal(marks.length, 2);
	await page.user.click(marks[1] as HTMLElement);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-info]") !== null));
	assert.match(find("[data-genui-info]").textContent ?? "", /Tuesdays are quieter/);
});
