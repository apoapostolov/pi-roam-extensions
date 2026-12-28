import assert from "node:assert/strict";
import { it } from "node:test";
import { inputWord, PRESET_WORDS, presetWords } from "../preset-words.ts";
import { PRESETS } from "../protocols/presets.ts";

it("has a title and note for every built-in preset and falls back to the custom words", () => {
	for (const preset of PRESETS) {
		assert.ok(PRESET_WORDS[preset.id] !== undefined, `preset ${preset.id} has words`);
	}
	assert.deepEqual(presetWords("nope"), ["presetCustom", "presetCustomNote"]);
	assert.deepEqual(presetWords("typesafe"), ["presetTypesafe", "presetTypesafeNote"]);
});

it("names each model input kind", () => {
	assert.equal(inputWord("image"), "inputImage");
	assert.equal(inputWord("audio"), "inputAudio");
	assert.equal(inputWord("video"), "inputVideo");
	assert.equal(inputWord("pdf"), "inputPdf");
	assert.equal(inputWord("text"), "inputText");
	assert.equal(inputWord("other"), "inputText");
});
