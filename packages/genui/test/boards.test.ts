import assert from "node:assert/strict";
import { it } from "node:test";
import { readBoard } from "../blocks.ts";
import {
	boardLine,
	cleanBoardState,
	emptyBoardStore,
	getBoard,
	listBoards,
	parseBoards,
	removeBoard,
	saveBoard,
	serializeBoards,
	summarize,
} from "../boards.ts";

const BLOCKS = readBoard([
	{ type: "text", text: "Hello" },
	{ type: "kpis", items: [{ label: "A", value: "1" }] },
]).blocks;

it("saves new boards b1, b2 and updates by id with a climbing version", () => {
	const store = emptyBoardStore();
	const first = saveBoard(store, { title: "Plan", blocks: BLOCKS }, "2024-05-01T10:00:00Z");
	assert.equal(first.id, "b1");
	assert.equal(first.version, 1);
	assert.equal(first.live, false);
	assert.equal(first.title, "Plan");
	const second = saveBoard(store, { title: "Other", blocks: [] }, "2024-05-02T10:00:00Z");
	assert.equal(second.id, "b2");
	const updated = saveBoard(
		store,
		{ id: "b1", title: "", blocks: [BLOCKS[0] as never], live: true, state: { draft: "typed" } },
		"2024-05-03T10:00:00Z",
	);
	assert.equal(updated.id, "b1");
	assert.equal(updated.version, 2);
	assert.equal(updated.title, "Plan");
	assert.equal(updated.live, true);
	assert.equal(updated.blocks.length, 1);
	assert.equal(updated.created, "2024-05-01T10:00:00Z");
	assert.deepEqual(updated.state, { draft: "typed" });
	assert.equal(getBoard(store, "b2")?.title, "Other");
	assert.equal(getBoard(store, "b9"), null);
});

it("cleans state, removes boards, lists newest first and round-trips", () => {
	assert.deepEqual(cleanBoardState({ a: "x".repeat(500), b: 2, c: true, d: { no: 1 }, e: Number.NaN }), {
		a: "x".repeat(400),
		b: 2,
		c: true,
	});
	assert.deepEqual(cleanBoardState("text"), {});
	const many: Record<string, number> = {};
	for (let i = 0; i < 260; i++) many[`k${i}`] = i;
	assert.equal(Object.keys(cleanBoardState(many)).length, 200);
	const store = emptyBoardStore();
	saveBoard(store, { title: "A", blocks: BLOCKS }, "2024-05-01T00:00:00Z");
	saveBoard(store, { title: "B", blocks: [], live: true }, "2024-05-02T00:00:00Z");
	assert.deepEqual(
		listBoards(store).map((b) => b.id),
		["b2", "b1"],
	);
	assert.equal(boardLine(listBoards(store)[0] as never), "b2 · B · v1 · live · 0 block(s) · 2024-05-02T00:00:00Z");
	assert.equal(removeBoard(store, "b1"), true);
	assert.equal(removeBoard(store, "b1"), false);
	const again = parseBoards(serializeBoards(store));
	assert.equal(again.boards.length, 1);
	assert.equal(again.next, 3);
	assert.equal(saveBoard(again, { title: "C", blocks: [] }).id, "b3");
	assert.equal(parseBoards("{bad").boards.length, 0);
	assert.equal(
		parseBoards(
			JSON.stringify({
				boards: [
					{ id: "nope", blocks: [] },
					{ id: "b7", blocks: [{}] },
				],
			}),
		).boards[0]?.id,
		"b7",
	);
	assert.deepEqual(summarize(getBoard(again, "b3") as never), {
		id: "b3",
		title: "C",
		version: 1,
		live: false,
		updated: getBoard(again, "b3")?.updated,
		blocks: 0,
	});
});

import { boardsAnswer } from "../boards.ts";
import { GENUI_BOARDS } from "../names.ts";
import { boardsTool } from "../tools.ts";

it("boardsAnswer lists, gets, saves in place, marks live and removes", () => {
	const store = emptyBoardStore();
	assert.equal(boardsAnswer(store, { action: "list" }).text, "No saved boards.");
	const saved = boardsAnswer(store, { action: "save", title: "Plan", blocks: BLOCKS }, "2024-05-01T00:00:00Z");
	assert.equal(saved.ok, true);
	assert.match(saved.text, /^Saved b1 · Plan · v1 · 2 block\(s\)/);
	const again = boardsAnswer(
		store,
		{ action: "save", id: "b1", blocks: [BLOCKS[0] as never] },
		"2024-05-02T00:00:00Z",
	);
	assert.match(again.text, /^Saved b1 · Plan · v2 · 1 block\(s\)/);
	assert.equal(boardsAnswer(store, { action: "save", id: "b9", blocks: BLOCKS }).text, "No saved board with that id.");
	assert.equal(boardsAnswer(store, { action: "save", title: "x" }).text, "save needs blocks");
	const got = boardsAnswer(store, { action: "get", id: "b1" });
	assert.equal(got.ok, true);
	assert.match(got.text, /"blocks"/);
	assert.equal(boardsAnswer(store, { action: "get", id: "b9" }).text, "No saved board with that id.");
	assert.match(boardsAnswer(store, { action: "live", id: "b1", live: true }, "2024-05-03T00:00:00Z").text, /· live ·/);
	assert.equal(boardsAnswer(store, { action: "remove", id: "b1" }).text, "Removed b1");
	assert.equal(boardsAnswer(store, { action: "remove", id: "b1" }).ok, false);
	assert.equal(boardsAnswer(store, { action: "zoom" }).text, "action must be list, get, save, live or remove.");
	assert.equal(GENUI_BOARDS, "apo__genui__tools__boards");
	assert.equal(boardsTool().name, GENUI_BOARDS);
});
