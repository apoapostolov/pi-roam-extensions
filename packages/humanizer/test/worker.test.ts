// The Humanizer tools with an agent on a faux model (`testHarness`) on a real session worker and server: check answers
// findings on text under the register the file name or the settings give, plan lists the catalog, the standing line
// is in the prompt only while the check tool is given, and a switch turned off drops the tool and the line.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { HumanizerSettingsKind, HumanizerToolsKind } from "../contract.ts";
import { STANDING } from "../tool-copy.ts";
import { CHECK_TOOL, PLAN_TOOL } from "../tools.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;

beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** The value a codemode call printed: the text after its Output line, parsed as JSON where it is one. */
function printed(text: string): unknown {
	const at = text.indexOf("Output:\n");
	const out = (at >= 0 ? text.slice(at + "Output:\n".length) : text).trim();
	try {
		return JSON.parse(out);
	} catch {
		return out;
	}
}

/** Answers the next request with a codemode script that returns `value`, then a closing line. */
function answer(value: string): void {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code: `return await (async () => { ${value} })();` })], {
			stopReason: "toolUse",
		}),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
}

/** Runs the script on the session's worker and returns the value its call answered. */
async function script(value: string): Promise<unknown> {
	answer(value);
	assert.equal((await h.ask("Go on.", context)).status, "done");
	const result = h.results().at(-1);
	assert.ok(result !== undefined && !result.isError, result?.text);
	return printed(result.text);
}

type Source = {
	source: string;
	words: number;
	register: string;
	relaxed: string[];
	suppressed: string[];
	total: number;
	findings: { rule: string; severity: string; band: string; count: number; message: string }[];
};
type Checked = { ok: boolean; sources: Source[]; note: string; error?: string };

it("checks text under the strict register and under docs when the name says so", async () => {
	const strict = (await script(
		`return await tools.${CHECK_TOOL}({ text: "We delve into the loader. It just works." });`,
	)) as Checked;
	assert.equal(strict.ok, true);
	assert.equal(strict.sources.length, 1);
	const first = strict.sources[0];
	assert.ok(first !== undefined);
	assert.equal(first.source, "text");
	assert.equal(first.register, "strict", "bare text keeps the strict rules");
	assert.ok(first.words > 0);
	assert.ok(
		first.findings.some((finding) => finding.rule === "tier1a"),
		"delve is a tier 1A marker",
	);
	assert.match(strict.note, /editorial signal/);

	const docs = (await script(
		`return await tools.${CHECK_TOOL}({ text: "- **Speed** the loader is fast\\n- **Safety** types are checked\\n- **Size** the bundle is small", name: "README.md" });`,
	)) as Checked;
	const readme = docs.sources[0];
	assert.ok(readme !== undefined);
	assert.equal(readme.source, "README.md");
	assert.equal(readme.register, "docs");
	assert.ok(readme.relaxed.includes("bold_lead_bullets"), "the docs register says what it relaxes");
	assert.ok(
		!readme.findings.some((finding) => finding.rule === "bold_lead_bullets"),
		"the bold leads are a docs convention",
	);

	const unnamed = (await script(
		`return await tools.${CHECK_TOOL}({ text: "- **Speed** the loader is fast\\n- **Safety** types are checked\\n- **Size** the bundle is small" });`,
	)) as Checked;
	assert.ok(
		unnamed.sources[0]?.findings.some((finding) => finding.rule === "bold_lead_bullets"),
		"without a file name the same list is reported",
	);
});

it("reads the register and the owner's own words from the seeded settings thing", async () => {
	const things = await thingsStore(t.host, context);
	const seeded = (await things.placesIn(things.pi, context)).find((row) => row.kind === HumanizerSettingsKind.name);
	assert.ok(seeded !== undefined, "the Humanizer settings thing is seeded in Pi");
	const principal = await owner(t, context);
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(HumanizerSettingsKind.contract, { workspace: things.pi, thing: seeded.thing });
			await ref.setContext!({ context: "docs" }, ctx);
			await ref.setBannedWords!({ words: [" loader ", "", "cache"] }, ctx);
			await ref.setOff!({ rules: ["hedges"] }, ctx);
			await ref.setExceptions!({ rows: [{ rule: "tier1a", globs: ["notes.md"] }] }, ctx);
			return null;
		},
		context,
		{ principal },
	);
	const text =
		"We delve into the loader. It just works. It just works here. Perhaps it is somewhat slow. Perhaps it could be argued the cache is ostensibly fine.";
	const checked = (await script(
		`const doc = await tools.${CHECK_TOOL}({ text: ${JSON.stringify(text)} });\nreturn doc;`,
	)) as Checked;
	const source = checked.sources[0];
	assert.ok(source !== undefined);
	assert.equal(source.register, "docs", "the settings' register applies to bare text too");
	assert.ok(
		source.findings.some((finding) => finding.rule === "banned_words" && finding.count === 2),
		"the owner's words are reported",
	);
	assert.ok(source.suppressed.includes("hedges"), "a family switched off in the settings is not reported");
	assert.ok(!source.findings.some((finding) => finding.rule === "hedges"));
	assert.ok(
		source.findings.some((finding) => finding.rule === "tier1a"),
		"bare text has no file name: a named exception waives nothing",
	);

	const named = (await script(
		`const doc = await tools.${CHECK_TOOL}({ text: ${JSON.stringify(text)}, name: "notes.md" });\nreturn doc;`,
	)) as Checked;
	const notes = named.sources[0];
	assert.ok(notes !== undefined);
	assert.ok(notes.suppressed.includes("tier1a"), "the exception covers the file it names");
	assert.ok(!notes.findings.some((finding) => finding.rule === "tier1a"));
	assert.ok(notes.suppressed.includes("hedges"), "a family switched off stays off for every file");
});

it("lists the catalog in plan and gives a pattern's guidance when asked for its number", async () => {
	const listed = (await script(`return await tools.${PLAN_TOOL}({});`)) as {
		ok: boolean;
		checks: { key: string; text: string }[];
		patterns: { id: number; title: string; guidance?: string }[];
		note: string;
	};
	assert.equal(listed.ok, true);
	assert.equal(listed.patterns.length, 110);
	assert.equal(listed.checks.length, 10, "the ten reader checks come with every answer");
	assert.ok(listed.checks.some((check) => check.key === "meaning"));
	assert.ok(
		listed.patterns.every((pattern) => pattern.guidance === undefined),
		"the list is titles only",
	);
	assert.equal(listed.patterns[0]?.title, "Significance inflation");

	const one = (await script(`return await tools.${PLAN_TOOL}({ ids: [1] });`)) as {
		patterns: { id: number; title: string; guidance?: string }[];
	};
	assert.equal(one.patterns.length, 1);
	assert.match(one.patterns[0]?.guidance ?? "", /Repair/);
});

it("keeps the standing line in the prompt only while the check tool is given", async () => {
	answer(`return await tools.${CHECK_TOOL}({ text: "The loader is fast." });`);
	assert.equal((await h.ask("Check this", context)).status, "done");
	assert.ok(
		(h.sections().get("humanizer") ?? "").includes(STANDING),
		"the prompt tells an agent writing a document to check it",
	);

	const things = await thingsStore(t.host, context);
	const seeded = (await things.placesIn(things.pi, context)).find((row) => row.kind === HumanizerToolsKind.name);
	assert.ok(seeded !== undefined, "the Humanizer tools thing is seeded in Pi");
	const principal = await owner(t, context);
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(HumanizerToolsKind.contract, { workspace: things.pi, thing: seeded.thing });
			assert.ok(ref.switchTool !== undefined, "the owner may switch Humanizer");
			await ref.switchTool({ tool: "check", on: false }, ctx);
			return null;
		},
		context,
		{ principal },
	);
	h.respond([fauxAssistantMessage([fauxText("Fine.")])]);
	assert.equal((await h.ask("Hello", context)).status, "done");
	assert.ok(!(h.sections().get("humanizer") ?? "").includes(STANDING), "with the switch off the line is gone");
});

it("answers no machine with a clear refusal when paths are asked for, and nothing at all with no input", async () => {
	const none = (await script(`return await tools.${CHECK_TOOL}({});`)) as Checked;
	assert.equal(none.ok, false);
	assert.match(none.error ?? "", /nothing to check/);

	const machine = (await script(
		`try { return { value: await tools.${CHECK_TOOL}({ paths: ["README.md"] }) }; } catch (error) { return { refused: String(error instanceof Error ? error.message : error) }; }`,
	)) as { refused?: string; value?: Checked };
	const outcome = machine.value ?? machine;
	assert.match(
		JSON.stringify(outcome),
		/no machine|nothing|README\\.md/i,
		"a session without a machine says so, or the file is not found",
	);
});
