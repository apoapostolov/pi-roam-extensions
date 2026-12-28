import assert from "node:assert/strict";
import { it } from "node:test";
import { readBoard } from "../blocks.ts";
import { emptyBoardStore, resolveIncludes, saveBoard } from "../boards.ts";

const A = readBoard([{ type: "text", text: "Inner text" }]).blocks;
const withInclude = (id: string) =>
	readBoard([
		{ type: "heading", text: "Top" },
		{ type: "include", id },
	]).blocks;

it("reads include by saved board id and refuses a bad id", () => {
	const read = readBoard([{ type: "include", id: "b12" }]);
	assert.deepEqual(read.problems, []);
	assert.deepEqual(read.blocks[0], { type: "include", id: "b12" });
	assert.deepEqual(readBoard(read.blocks).blocks, read.blocks);
	assert.match(readBoard([{ type: "include", id: "board1" }]).problems[0] ?? "", /include needs a saved board id/);
	assert.match(readBoard([{ type: "include" }]).problems[0] ?? "", /include needs a saved board id/);
});

it("resolveIncludes turns an include into a titled section of the saved board's blocks", () => {
	const store = emptyBoardStore();
	saveBoard(store, { title: "Inner", blocks: A });
	const result = resolveIncludes(store, withInclude("b1"));
	assert.ok(!("problem" in result));
	if ("problem" in result) return;
	assert.equal(result.blocks.length, 2);
	assert.deepEqual(result.blocks[1], { type: "section", title: "Inner", collapsed: false, children: A });
	const untitled = emptyBoardStore();
	saveBoard(untitled, { blocks: A });
	const named = resolveIncludes(untitled, withInclude("b1"));
	assert.ok(!("problem" in named) && named.blocks[1]?.type === "section" && named.blocks[1].title === "b1");
});

it("resolves nested includes two deep and refuses missing boards, cycles and deeper nesting", () => {
	const store = emptyBoardStore();
	saveBoard(store, { title: "One", blocks: A });
	saveBoard(store, { title: "Two", blocks: readBoard([{ type: "include", id: "b1" }]).blocks });
	const nested = resolveIncludes(store, withInclude("b2"));
	assert.ok(!("problem" in nested));
	if (!("problem" in nested)) {
		const section = nested.blocks[1];
		assert.ok(section !== undefined && section.type === "section");
		if (section?.type === "section") {
			assert.equal(section.title, "Two");
			assert.equal(section.children[0]?.type, "section");
		}
	}
	assert.deepEqual(resolveIncludes(store, withInclude("b9")), { problem: "include: no saved board b9" });
	saveBoard(store, { title: "Self", blocks: readBoard([{ type: "include", id: "b3" }]).blocks });
	assert.deepEqual(resolveIncludes(store, withInclude("b3")), { problem: "include: board b3 includes itself" });
	saveBoard(store, { title: "Three", blocks: readBoard([{ type: "include", id: "b2" }]).blocks });
	const deep = resolveIncludes(store, readBoard([{ type: "include", id: "b4" }]).blocks);
	assert.deepEqual(deep, { problem: "include: boards nest at most two deep" });
});
