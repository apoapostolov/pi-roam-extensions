// The check tool's own plumbing away from a session: a file the session's machine answers reports under its path,
// a missing or oversized file fails that source without losing the others, and an environment that is not there
// says so.

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { checkTool, planTool } from "../tools.ts";

type Answer = {
	ok: boolean;
	sources: { source: string; register: string; findings: { rule: string }[] }[];
	note: string;
	error?: string;
};

/** A stand-in for the session's machine: `files` by path, everything else missing. */
function machine(files: Record<string, string>) {
	return {
		fileInfo: async (path: string) =>
			path in files
				? { ok: true as const, value: { kind: "file" as const, path, size: files[path]?.length ?? 0 } }
				: { ok: false as const, error: { message: "not found" } },
		readTextFile: async (path: string) =>
			path in files
				? { ok: true as const, value: files[path] ?? "" }
				: { ok: false as const, error: { message: "not found" } },
	};
}

/** Runs the check tool with `env` standing in for the session's machine. */
async function check(args: Record<string, unknown>, env: ReturnType<typeof machine> | undefined): Promise<Answer> {
	const tool = checkTool();
	assert.ok(tool.execute !== undefined);
	const answer = await tool.execute(args as never, { env } as never, context);
	return (answer as { structuredOutput: Answer }).structuredOutput;
}

it("checks a file the session's machine answers, under its own path's register", async () => {
	const answer = await check(
		{ paths: ["docs/guide.md"] },
		machine({ "docs/guide.md": "We delve into the loader.\n" }),
	);
	assert.equal(answer.ok, true);
	assert.equal(answer.sources.length, 1);
	assert.equal(answer.sources[0]?.source, "docs/guide.md");
	assert.equal(answer.sources[0]?.register, "docs");
	assert.ok(answer.sources[0]?.findings.some((finding) => finding.rule === "tier1a"));
});

it("loses only the failed file: a missing one is named, the readable one still answers", async () => {
	const answer = await check(
		{ paths: ["docs/gone.md", "docs/guide.md"] },
		machine({ "docs/guide.md": "The loader is fast." }),
	);
	assert.equal(answer.ok, false);
	assert.equal(answer.sources.length, 1);
	assert.match(answer.error ?? "", /docs\/gone\.md/);
});

it("says so when the session has no machine, and still checks text given beside the paths", async () => {
	const alone = await check({ paths: ["README.md"] }, undefined);
	assert.equal(alone.ok, false);
	assert.match(alone.error ?? "", /no machine/);
	const withText = await check({ paths: ["README.md"], text: "The loader is fast.", name: "README.md" }, undefined);
	assert.equal(withText.ok, false, "the path still failed");
	assert.equal(withText.sources.length, 1, "the text was checked all the same");
	assert.equal(withText.sources[0]?.register, "docs");
});

it("gives guidance only for the pattern numbers plan is asked for", async () => {
	const tool = planTool();
	assert.ok(tool.execute !== undefined);
	const answer = await tool.execute({ ids: [1, 999] } as never, {} as never, context);
	const plan = (answer as { structuredOutput: { patterns: { id: number; guidance?: string }[] } }).structuredOutput;
	assert.equal(plan.patterns.length, 1, "a number outside 1 to 110 selects nothing");
	assert.equal(plan.patterns[0]?.id, 1);
	assert.match(plan.patterns[0]?.guidance ?? "", /Repair/);
});
