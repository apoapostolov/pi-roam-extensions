// The check tool's own plumbing away from a session: a file the session's machine answers reports under its path,
// a missing or oversized file fails that source without losing the others, and an environment that is not there
// says so.

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { Finding } from "../rules.ts";
import { checkTool, MAX_FINDINGS, planTool, worstFirst } from "../tools.ts";

type Answer = {
	ok: boolean;
	sources: {
		source: string;
		register: string;
		suppressed: string[];
		total: number;
		findings: { rule: string; severity: string }[];
	}[];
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

it("answers the worst findings first and counts them all in total", async () => {
	const made: Finding[] = [];
	for (let at = 0; at < 30; at++) {
		made.push({
			rule: `rule_${at}`,
			severity: at % 3 === 0 ? "P2" : at % 3 === 1 ? "P0" : "P1",
			band: "style",
			count: 1,
			message: "x",
			samples: [],
			positions: [],
			requiresReview: true,
		});
	}
	const capped = worstFirst(made);
	assert.equal(capped.length, MAX_FINDINGS);
	assert.equal(capped[0]?.severity, "P0", "a P0 comes before the rest");
	assert.ok(
		capped.slice(0, 10).every((finding) => finding.severity === "P0"),
		"all ten P0s come first",
	);
	assert.equal(capped[10]?.severity, "P1");
	const everyP0 = made.filter((finding) => finding.severity === "P0").map((finding) => finding.rule);
	assert.deepEqual(
		worstFirst(made, 100)
			.filter((finding) => finding.severity === "P0")
			.map((finding) => finding.rule),
		everyP0,
		"within one severity the engine's order stays",
	);

	const answer = await check({ text: "We delve into the loader. It just works.", name: "README.md" }, undefined);
	const source = answer.sources[0];
	assert.ok(source !== undefined);
	assert.ok(source.total >= source.findings.length, "total counts the findings the cap left out");
	assert.ok(source.findings.length <= MAX_FINDINGS);
	assert.deepEqual(source.suppressed, [], "with nothing switched off and no exceptions, nothing is suppressed");
});
