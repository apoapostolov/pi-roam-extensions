// The calendar blocks in a page: the day card with its big date, events (with a details mark) and week dots, and a
// calendar_add row that links to its .ics download.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { readBoard } from "../blocks.ts";
import { Board, type BoardProps } from "../board.tsx";
import type { GenuiInput } from "../contract.ts";

const RAW = [
	{
		type: "calendar",
		date: "2026-11-14",
		title: "Saturday",
		events: [
			{
				title: "Run",
				start: "07:30",
				end: "08:15",
				place: "River path",
				info: [{ type: "text", text: "Warm up first" }],
			},
		],
		week: [
			{ date: "2026-11-12", count: 2 },
			{ date: "2026-11-14", count: 3 },
		],
	},
	{ type: "calendar_add", title: "Keynote", start: "2027-03-12T10:00", place: "Hall A" },
];

it("draws the day card, its events and week dots, and the add-to-calendar ics link", async () => {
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
	await waitFor(() => assert.ok(document.querySelector("[data-genui-calendar]") !== null));
	const calendar = document.querySelector("[data-genui-calendar]");
	assert.match(calendar?.textContent ?? "", /14/);
	assert.match(calendar?.textContent ?? "", /Saturday/);
	assert.match(calendar?.textContent ?? "", /07:30–08:15/);
	assert.match(calendar?.textContent ?? "", /River path/);
	assert.equal(calendar?.querySelectorAll("[data-genui-calendar-day]").length, 2);
	assert.ok(calendar?.querySelector('[data-genui-calendar-day="2026-11-14"]')?.hasAttribute("data-on"));
	assert.equal(calendar?.querySelectorAll("[data-busy]").length, 2);
	await page.user.click(document.querySelector("[data-genui-calendar] [data-genui-info-mark]") as HTMLElement);
	await waitFor(() =>
		assert.match(
			document.querySelector("[data-genui-calendar] [data-genui-info]")?.textContent ?? "",
			/Warm up first/,
		),
	);
	const link = document.querySelector("[data-genui-calendar-add]") as HTMLAnchorElement;
	assert.match(link.getAttribute("href") ?? "", /^data:text\/calendar;charset=utf-8,/);
	assert.equal(link.getAttribute("download"), "Keynote.ics");
	assert.match(link.textContent ?? "", /Keynote/);
	assert.match(link.textContent ?? "", /Add to calendar/);
	assert.match(decodeURIComponent(link.getAttribute("href") ?? ""), /BEGIN:VEVENT/);
});
