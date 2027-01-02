import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { runProjectPasses } from "../src/server/project-passes.ts";

it("runs the next project pass after a transient scan failure and stops on shutdown", async () => {
	const shutdown = new AbortController();
	const ctx = withAbortSignal(shutdown.signal, BACKGROUND_CONTEXT);
	const stopped = new Error("plugin stopped");
	let passes = 0;
	await assert.rejects(
		runProjectPasses(
			"test scan",
			1,
			async () => {
				passes += 1;
				if (passes === 1) throw new Error("project list unavailable");
				shutdown.abort(stopped);
			},
			ctx,
		),
		(error) => error === stopped,
	);
	assert.equal(passes, 2);
});
