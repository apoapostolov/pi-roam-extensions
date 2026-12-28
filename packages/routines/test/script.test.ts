// The cell a routine script runs in and how its output is read back: the script is wrapped with its memory, the
// marked result is parsed into quiet, post, wake, memory or done, and anything broken comes back as a failure that
// never looks quiet.

import assert from "node:assert/strict";
import { it } from "node:test";
import { cellSource, readRun } from "../run/script.ts";

const MARK = "routine-result:";
const run = (value: unknown, isError = false) => readRun(`${MARK}${JSON.stringify(value)}`, isError);

it("wraps the script with its memory for each cell tool", () => {
	const code = cellSource("codemode", "return 1;", "{}");
	assert.equal(
		code,
		'return "routine-result:" + JSON.stringify((await (async (memory) => {\nreturn 1;\n})({})) ?? {});',
	);
	const exec = cellSource("exec", "return 1;", '{"n":1}');
	assert.ok(exec.startsWith("// @exec: "), "exec is told its time limit and output size");
	assert.ok(exec.includes('})({"n":1})'), "the memory is passed as written");
	assert.ok(exec.endsWith('})({"n":1})) ?? {}));'), "the marked result is written to the cell's text");
});

it("reads a quiet run, a post, a wake, memory and done", () => {
	assert.deepEqual(run({}), { ending: { kind: "quiet" } });
	assert.deepEqual(readRun(`${MARK}{}`, false), { ending: { kind: "quiet" } });
	assert.deepEqual(run({ post: "Found one" }), { ending: { kind: "post", text: "Found one" } });
	assert.deepEqual(run({ wake: "Look at this" }), { ending: { kind: "wake", text: "Look at this" } });
	assert.deepEqual(run({ post: "Found one", memory: { seen: 2 } }), {
		ending: { kind: "post", text: "Found one" },
		memory: '{"seen":2}',
	});
	assert.deepEqual(run({ memory: { seen: 2 }, done: true }), {
		ending: { kind: "quiet" },
		memory: '{"seen":2}',
		done: true,
	});
	assert.deepEqual(run({ wake: "Now", done: true }), {
		ending: { kind: "wake", text: "Now" },
		done: true,
	});
});

it("fails loudly on a broken or oversized result instead of going quiet", () => {
	assert.equal(run("nope").ending.kind, "failed");
	assert.equal(run([1]).ending.kind, "failed");
	assert.equal(run({ post: 2 }).ending.kind, "failed");
	assert.equal(run({}, true).ending.kind, "failed");
	assert.equal(readRun("no mark here", false).ending.kind, "failed");
	assert.equal(run({ memory: "x".repeat(64 * 1024 + 1) }).ending.kind, "failed");
	const error = readRun("Script error:\nthrow new Error('boom');\n\nNo tool calls were made.", true);
	assert.deepEqual(error, { ending: { kind: "failed", error: "throw new Error('boom');" } });
});
