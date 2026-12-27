// The measured model-name fallback table: longest matching substring wins and an unknown model gets a day.

import assert from "node:assert/strict";
import { it } from "node:test";
import { DEFAULT_TTL_SECONDS, ttlSecondsForModelName } from "../model-ttl.ts";

it("matches the longest model substring, case-insensitively", () => {
	assert.equal(ttlSecondsForModelName("deepseek-v4.1-flash"), 5100);
	assert.equal(ttlSecondsForModelName("HY4-Flash"), 3600);
	assert.equal(ttlSecondsForModelName("muse-spark-preview"), 600);
	assert.equal(ttlSecondsForModelName("claude-haiku-5-5"), 300);
	assert.equal(ttlSecondsForModelName("some-unknown-model"), DEFAULT_TTL_SECONDS);
});
