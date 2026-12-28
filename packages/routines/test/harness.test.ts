// The routines tools with an agent on a faux model (`testHarness`) on a real session worker: save tries the script
// once before saving it and keeps its memory, list reads the routine whole, pause, resume, run and remove act on it,
// words alone need no script but run at most every 15 minutes, a broken save leaves no routine behind, and a
// suggestion waits in the Inbox and cannot be run, paused or removed until answered.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type Routine, RoutinesPage } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PREFIX = "apo__routines__tools__";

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

/** Answers the next request to the agent with a codemode script that returns `value`. */
function answer(value: string): void {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code: `return await (async () => { ${value} })();` })], {
			stopReason: "toolUse",
		}),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
}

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

/** Runs the script and returns the value the tool call answered. */
async function script(value: string): Promise<unknown> {
	answer(value);
	assert.equal((await h.ask("Go on.", context)).status, "done");
	const result = h.results().at(-1);
	assert.ok(result !== undefined && !result.isError, result?.text);
	return printed(result.text);
}

/** Runs the script inside the tool, catching a refusal as its message. */
const refused = (call: string) =>
	script(
		`try { return await ${call}; } catch (error) { return { refused: String(error instanceof Error ? error.message : error) }; }`,
	);

it("tries the script before saving it, keeps its memory, and lists the routine whole", async () => {
	const value = (await script(`
		const saved = await tools.${PREFIX}save({
			name: "News",
			schedule: "every 30m",
			zone: "UTC",
			script: "return { post: 'Run ' + ((memory.n ?? 0) + 1), memory: { n: (memory.n ?? 0) + 1 } }",
		});
		const listed = await tools.${PREFIX}list({});
		const whole = await tools.${PREFIX}list({ name: "News" });
		return { saved, listed, whole };
	`)) as {
		saved: string;
		listed: { name: string; schedule: string; next: string; last: string }[];
		whole: { prompt: string; memory: string; script: string; runs: string[] };
	};
	assert.match(
		value.saved,
		/^Saved\. Next run: \d{4}-\d{2}-\d{2}T\d{2}:\d{2} UTC\. First run: post, not shown to the user:\nRun 1$/,
	);
	assert.equal(value.listed.length, 1);
	assert.equal(value.listed[0]?.name, "News");
	assert.equal(value.listed[0]?.schedule, "every 30m (UTC)");
	assert.match(value.listed[0]?.last ?? "", / post Run 1$/);
	assert.equal(value.whole.memory, '{"n":1}', "the trial run's memory is kept");
	assert.equal(
		value.whole.script,
		"return { post: 'Run ' + ((memory.n ?? 0) + 1), memory: { n: (memory.n ?? 0) + 1 } }",
	);
	assert.match(value.whole.runs[0] ?? "", / post Run 1$/);
});

it("pauses, resumes and removes a routine the session saved", async () => {
	const value = (await script(`
		await tools.${PREFIX}save({ name: "News", schedule: "every 30m", zone: "UTC", script: "return {}" });
		const paused = await tools.${PREFIX}pause({ name: "News" });
		const resumed = await tools.${PREFIX}resume({ name: "News" });
		const removed = await tools.${PREFIX}remove({ name: "News" });
		const left = await tools.${PREFIX}list({});
		return { paused, resumed, removed, left };
	`)) as { paused: { next: string }; resumed: { next: string }; removed: null; left: unknown[] };
	assert.equal(value.paused.next, "paused");
	assert.match(value.resumed.next, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2} UTC$/);
	assert.equal(value.removed, null);
	assert.deepEqual(value.left, []);
});

it("saves words alone with no script, but not more often than every 15 minutes", async () => {
	const tooOften = (await refused(
		`tools.${PREFIX}save({ name: "Digest", schedule: "every 5m", prompt: "Sum up my day" })`,
	)) as { refused: string };
	assert.match(tooOften.refused, /Prompt without script: every 15m at most/);
	const value = (await script(`
		const saved = await tools.${PREFIX}save({ name: "Digest", schedule: "every 20m", zone: "UTC", prompt: "Sum up my day" });
		const whole = await tools.${PREFIX}list({ name: "Digest" });
		return { saved, whole };
	`)) as { saved: string; whole: { script: string; prompt: string; runs: string[] } };
	assert.match(value.saved, /^Saved\. Next run: /);
	assert.equal(value.whole.prompt, "Sum up my day");
	assert.equal(value.whole.script, "");
	assert.deepEqual(value.whole.runs, [], "no script ran");
});

it("refuses to save a broken script, an empty routine, a passed time or a script that is already done", async () => {
	{
		const broken = (await refused(
			`tools.${PREFIX}save({ name: "Broken", schedule: "every 30m", zone: "UTC", script: "throw new Error('boom')" })`,
		)) as { refused: string };
		assert.match(broken.refused, /Not saved, script failed:[\s\S]*boom/);
		const empty = (await refused(`tools.${PREFIX}save({ name: "Empty", schedule: "every 30m" })`)) as {
			refused: string;
		};
		assert.match(empty.refused, /script, prompt or both required/);
		const passed = (await refused(
			`tools.${PREFIX}save({ name: "Passed", schedule: "at 2020-01-01T00:00Z", prompt: "x" })`,
		)) as { refused: string };
		assert.match(passed.refused, /That time has already passed/);
		const done = (await refused(
			`tools.${PREFIX}save({ name: "Done", schedule: "every 30m", zone: "UTC", script: "return { done: true }" })`,
		)) as { refused: string };
		assert.match(done.refused, /Not saved, the script is already done on its first run/);
		const left = (await script(`return await tools.${PREFIX}list({});`)) as unknown[];
		assert.deepEqual(left, [], "no refused save left a routine behind");
	}
});

it("keeps a suggestion in the Inbox, refusing to save, pause, run or remove it until answered", async () => {
	const value = (await script(`
		const saved = await tools.${PREFIX}save({
			name: "Watch",
			schedule: "every 30m",
			zone: "UTC",
			script: "return {}",
			suggest: "You keep asking about this",
		});
		const listed = await tools.${PREFIX}list({ name: "Watch" });
		return { saved, listed };
	`)) as { saved: string; listed: { next: string } };
	assert.equal(value.saved, "In the user's Inbox, starts on their yes. First run: quiet");
	assert.equal(value.listed.next, "suggested");
	const again = (await refused(
		`tools.${PREFIX}save({ name: "Watch", schedule: "every 30m", zone: "UTC", script: "return {}", suggest: "Again" })`,
	)) as { refused: string };
	assert.match(again.refused, /Wait for the user to answer this suggestion in the Inbox/);
	const paused = (await refused(`tools.${PREFIX}pause({ name: "Watch" })`)) as { refused: string };
	assert.match(paused.refused, /Only active routines can be paused or resumed/);
	const run = (await refused(`tools.${PREFIX}run({ name: "Watch" })`)) as { refused: string };
	assert.match(run.refused, /Only approved routines can run/);
	const removed = (await refused(`tools.${PREFIX}remove({ name: "Watch" })`)) as { refused: string };
	assert.match(removed.refused, /The user answers this one in the Inbox/);
});

it("runs a routine now, as if due, and records the run", async () => {
	await script(
		`return await tools.${PREFIX}save({ name: "News", schedule: "every 30m", zone: "UTC", script: "return { post: 'Now' }" });`,
	);
	await script(`return await tools.${PREFIX}run({ name: "News" });`);
	const me = await owner(t, context);
	const runs = await t.host.root(
		async (ctx) => {
			const page = await ctx.get(RoutinesPage, {});
			const list = await until(
				page.routines,
				(routines: readonly Routine[]) => (routines[0]?.runs ?? 0) >= 1,
				within("the routine's runs", ctx),
			);
			return list;
		},
		context,
		{ principal: me },
	);
	assert.equal(runs[0]?.runs, 1);
	assert.equal(runs[0]?.recent[0]?.ending, "post");
	assert.equal(runs[0]?.recent[0]?.text, "Now");
});
