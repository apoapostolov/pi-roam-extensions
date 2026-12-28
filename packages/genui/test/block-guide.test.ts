import assert from "node:assert/strict";
import { it } from "node:test";
import { BLOCK_KINDS } from "../blocks.ts";
import { blockGuideText, CATALOG_KINDS } from "../catalog.ts";
import { GENUI_BLOCK_GUIDE } from "../names.ts";
import { blockGuideTool } from "../tools.ts";

it("blockGuideText lists every kind once, grouped, without fields or examples", () => {
	const text = blockGuideText();
	assert.match(text, /Basics and layout/);
	assert.match(text, /Data and figures/);
	assert.match(text, /Explainers/);
	assert.match(text, /Interactive/);
	for (const kind of CATALOG_KINDS) {
		const hits = text.split("\n").filter((line) => line.startsWith(`- ${kind}: `));
		assert.equal(hits.length, 1, kind);
	}
	assert.ok(!text.includes("e.g."));
	assert.ok(text.length < 12000);
	assert.equal(BLOCK_KINDS.length, CATALOG_KINDS.length);
});

it("blockGuideText keeps only the kinds asked for", () => {
	const text = blockGuideText(["chart", "drawing"]);
	assert.match(text, /- chart: /);
	assert.match(text, /- drawing: /);
	assert.ok(!text.includes("- text: "));
	assert.ok(!text.includes("Interactive"));
	assert.equal(GENUI_BLOCK_GUIDE, "apo__genui__tools__block_guide");
	assert.equal(blockGuideTool().name, GENUI_BLOCK_GUIDE);
});
