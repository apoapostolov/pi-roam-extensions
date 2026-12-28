// tiles and cards: what they read (cover and option tiles with values, facts, picks and details; project cards with
// status, ring, metrics, needs, tags and actions, flat or in shelves) and how they draw and act.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { type Block, readBoard } from "../blocks.ts";
import { Board, type BoardProps } from "../board.tsx";
import type { GenuiInput } from "../contract.ts";

it("reads tiles: covers and option cards, one pick kept, bad senders refused", () => {
	const read = readBoard([
		{
			type: "tiles",
			items: [
				{
					title: "Kyoto",
					subtitle: "Temples",
					icon: "spark",
					ask: "Plan Kyoto",
					info: [{ type: "text", text: "Best in Nov" }],
				},
				{ label: "Lisbon", run: "Plan Lisbon" },
				{
					title: "Option A",
					value: "1,200",
					value_label: "per month",
					badge: "Free",
					pick: true,
					facts: [{ label: "Seats", value: "10" }],
				},
				{ title: "Option B", pick: true },
				{ subtitle: "no title" },
				{ title: "Bad", run: "/reset" },
				{ title: "Too long value", value: "one two three four five" },
			],
		},
	]);
	assert.deepEqual(
		read.problems.map((p) => p.split(": ").slice(1).join(": ")),
		[
			"tile has no title",
			"a button's message can't start with / @ or ! or carry @-references",
			"value is a short figure (14 characters or fewer)",
		],
	);
});

it("reads tiles cleanly and cards with status, ring, metrics, needs, tags and actions", () => {
	const read = readBoard([
		{
			type: "tiles",
			items: [
				{
					title: "Kyoto",
					subtitle: "Temples",
					icon: "spark",
					ask: "Plan Kyoto",
					info: [{ type: "text", text: "Best in Nov" }],
				},
				{
					title: "Option A",
					value: 1200,
					value_label: "per month",
					badge: "Free",
					pick: true,
					facts: [{ label: "Seats", value: "10" }],
				},
				{ title: "Option B", pick: true },
			],
		},
		{
			type: "cards",
			columns: 3,
			items: [
				{
					title: "Relaunch",
					status: "active",
					span: 2,
					ring: { stages: ["Plan", "Build", "Ship"], at: 1, tone: "warn" },
					metrics: [{ label: "Done", value: "62%", tone: "good", trend: [30, 44, 62] }],
					needs: { text: "Brand review", tone: "warn" },
					tags: ["web", "q3"],
					action: { label: "Ping", run: "Ping the team" },
					secondary: { label: "Docs", url: "https://example.org/docs" },
					owner: "Mia",
				},
			],
			shelves: [{ label: "Needs you", items: [{ title: "Pricing page", status: "parked" }] }],
		},
	]);
	assert.deepEqual(read.problems, []);
	const tiles = read.blocks[0] as Extract<Block, { type: "tiles" }>;
	assert.equal(tiles.items[0]?.ask, "Plan Kyoto");
	assert.equal(tiles.items[0]?.info?.[0]?.type, "text");
	assert.equal(tiles.items[1]?.value, "1,200");
	assert.equal(tiles.items[1]?.pick, true);
	assert.equal(tiles.items[2]?.pick, false);
	const cards = read.blocks[1] as Extract<Block, { type: "cards" }>;
	assert.equal(cards.columns, 3);
	assert.equal(cards.shelves.length, 2);
	assert.equal(cards.shelves[0]?.label, "");
	const card = cards.shelves[0]?.items[0];
	assert.equal(card?.status, "active");
	assert.equal(card?.span, 2);
	assert.deepEqual(card?.ring, { stages: ["Plan", "Build", "Ship"], at: 1, label: "", tone: "warn", size: "md" });
	assert.deepEqual(card?.metrics[0], { label: "Done", value: "62%", tone: "good", trend: [30, 44, 62] });
	assert.deepEqual(card?.needs, { text: "Brand review", tone: "warn" });
	assert.equal(card?.action?.run, "Ping the team");
	assert.equal(card?.secondary?.url, "https://example.org/docs");
	assert.equal(cards.shelves[1]?.label, "Needs you");
	assert.deepEqual(readBoard(read.blocks).blocks, read.blocks);
	assert.match(
		readBoard([{ type: "cards", items: [{ title: "X", status: "lost" }] }]).problems[0] ?? "",
		/status is active, parked, done or archived/,
	);
});

it("draws tiles and cards, sending a tile's run and a card's action", async () => {
	const RAW = [
		{
			type: "tiles",
			items: [
				{ title: "Kyoto", icon: "spark", ask: "Plan Kyoto", info: [{ type: "text", text: "Best in Nov" }] },
				{ title: "Lisbon", subtitle: "Trams", run: "Plan Lisbon" },
			],
		},
		{
			type: "tiles",
			items: [
				{
					title: "Option A",
					value: "1,200",
					value_label: "per month",
					badge: "Free",
					pick: true,
					facts: [{ label: "Seats", value: "10" }],
				},
			],
		},
		{
			type: "cards",
			columns: 2,
			items: [
				{
					title: "Relaunch",
					status: "active",
					ring: { stages: ["Plan", "Build"], at: 1 },
					metrics: [{ label: "Done", value: "62%", trend: [1, 2, 3] }],
					needs: "Brand review",
					tags: ["web"],
					action: { label: "Ping", run: "Ping the team" },
				},
			],
		},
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
	await waitFor(() => assert.ok(document.querySelector("[data-genui-tile='0']") !== null));
	assert.match(document.querySelector("[data-genui-tile='0']")?.textContent ?? "", /Kyoto/);
	assert.match(document.querySelector("[data-genui-tile='1']")?.textContent ?? "", /Trams/);
	await page.user.click(document.querySelector("[data-genui-tile-send='1']") as HTMLElement);
	await waitFor(() => assert.deepEqual(sent, ["Plan Lisbon"]));
	const option = document.querySelector("[data-genui-tile]");
	assert.ok(option !== null);
	assert.match(document.body.textContent ?? "", /1,200/);
	assert.match(document.body.textContent ?? "", /Pick/);
	assert.match(document.body.textContent ?? "", /Seats/);
	const card = document.querySelector("[data-genui-card]");
	assert.match(card?.textContent ?? "", /Relaunch/);
	assert.match(card?.textContent ?? "", /62%/);
	assert.match(card?.textContent ?? "", /Brand review/);
	assert.ok(card?.querySelector("svg") !== null);
	await page.user.click([...(card?.querySelectorAll("button") ?? [])].at(-1) as HTMLElement);
	await waitFor(() => assert.deepEqual(sent, ["Plan Lisbon", "Ping the team"]));
});
