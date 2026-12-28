import assert from "node:assert/strict";
import { it } from "node:test";
import { GENUI_STANDIN_PHOTOS } from "../names.ts";
import {
	STANDIN_BROKEN_URL,
	STANDIN_CASES,
	STANDIN_EXAMPLE_URL,
	STANDIN_LOCAL_PATH,
	standinAnswer,
} from "../standin.ts";
import { standinTool } from "../tools.ts";

it("standinAnswer covers the four cases", () => {
	assert.deepEqual(STANDIN_CASES, ["https", "local", "broken", "failed"]);
	const https = standinAnswer("https");
	assert.equal(https.success, true);
	assert.equal(https.image, STANDIN_EXAMPLE_URL);
	assert.equal(https.modality, "image");
	assert.match(https.text, /^Stand-in photo: https:\/\//);
	assert.equal(standinAnswer(undefined).image, STANDIN_EXAMPLE_URL);
	assert.equal(standinAnswer("LOCAL").image, STANDIN_LOCAL_PATH);
	assert.equal(standinAnswer("local").modality, "image");
	assert.equal(standinAnswer("broken").image, STANDIN_BROKEN_URL);
	assert.match(standinAnswer("broken").text, /will not load/);
	const failed = standinAnswer("failed");
	assert.equal(failed.success, false);
	assert.equal(failed.image, undefined);
	assert.equal(failed.error, "Stand-in generation failed");
});

it("refuses an unknown case naming the four", () => {
	const bad = standinAnswer("screenshot");
	assert.equal(bad.success, false);
	assert.equal(bad.image, undefined);
	assert.equal(bad.error, "case must be one of https, local, broken, failed");
	assert.match(bad.text, /refused/);
});

it("the tool is named standin_photos", () => {
	assert.equal(GENUI_STANDIN_PHOTOS, "apo__genui__tools__standin_photos");
	assert.equal(standinTool().name, GENUI_STANDIN_PHOTOS);
});
