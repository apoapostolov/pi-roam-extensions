import assert from "node:assert/strict";
import { it } from "node:test";
import { BLOCK_KINDS } from "../blocks.ts";
import { GENUI_CHECK_RENDER } from "../names.ts";
import { capabilityAnswer, capabilityTool } from "../tools.ts";

it("capabilityAnswer names the Pi surface, the kinds on, and the fallback", () => {
	const all = capabilityAnswer();
	assert.equal(all.surface, "pi-roam");
	assert.equal(all.draws, true);
	assert.equal(all.blocks.length, BLOCK_KINDS.length);
	assert.match(all.text, /draws boards/);
	assert.match(all.text, /boardMarkdown/);
	const few = capabilityAnswer(["chart", "text"]);
	assert.deepEqual(few.blocks, ["chart", "text"]);
	assert.match(few.text, /kinds on here \(2\): chart, text/);
});

it("capabilityTool is named and parameterless", () => {
	assert.equal(GENUI_CHECK_RENDER, "apo__genui__tools__check_render_capability");
	assert.equal(capabilityTool().name, GENUI_CHECK_RENDER);
});
