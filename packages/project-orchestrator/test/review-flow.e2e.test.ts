// The Ready-for-review lifecycle in the real panel: awaiting AI review stays distinguishable from a deliberate hold
// for the person, a failed review leaves Ready into idle rework marked Changes requested, and the receipt names both.
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type KindName, PI_WORKSPACE, Workspace } from "@earendil-works/pi-roam/v1";
import {
	callAnswer,
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
} from "@earendil-works/pi-roam/v1/testing";
import { knownConflicts } from "./card-conflicts.ts";
import { pluginCopy } from "./plugin-copy.ts";

const MODELS = "benv.test-models";

let base: string;
let copy: Awaited<ReturnType<typeof pluginCopy>>;
let page: OpenedPage;

beforeEach(async () => {
	base = await realpath(await mkdtemp(join(tmpdir(), "pi-projects-review-")));
	copy = await pluginCopy();
	page = await openPage(
		{
			plugins: [copy.dir, await modelsByTask(join(base, "models"))],
			as: owner,
			viewport: DESKTOP,
			colorScheme: "dark",
			ownServer: "each case builds its own copy",
		},
		context,
	);
	await knownConflicts(page.browser);
});
afterEach(async () => {
	try {
		await page?.close(context);
	} finally {
		await copy?.remove();
		await rm(base, { recursive: true, force: true });
	}
});

/** Pi Roam's scripted models with a script for each conversation, by the first word of its first message. */
async function modelsByTask(dir: string): Promise<string> {
	await cp(TEST_MODEL_PROVIDER, dir, { recursive: true });
	const change = async (name: string, from: string, to: string) => {
		const code = await readFile(join(dir, name), "utf8");
		assert.ok(code.includes(from), `${name} of the scripted models is another now`);
		await writeFile(
			join(dir, name),
			code.replace(from, () => to),
		);
	};
	await change("plugin.json", '"pi.test-model-provider"', `"${MODELS}", "version": "0.0.1"`);
	await change("contract.ts", 'plugin("pi.test-model-provider")', `plugin("${MODELS}")`);
	await change(
		"worker.ts",
		"faux.setResponses([",
		`const asked = JSON.stringify(context.messages.find(({ role }) => role === "user")?.content ?? "").toLowerCase();
			const scripts = JSON.parse(script[0]!) as Record<string, string[]>;
			script.splice(0, script.length, ...(scripts[Object.keys(scripts).find((key) => asked.includes(key.toLowerCase() + ":")) ?? "main"] ?? []));
			faux.setResponses([`,
	);
	return dir;
}

const script = (): Record<string, readonly string[]> => ({
	main: [
		callAnswer("codemode", {
			code: 'await tools.pi__subagents__tools__spawn({ name: "Pick a banner", task: "Banner: Choose the launch banner." }); await tools.pi__subagents__tools__spawn({ name: "Export data", task: "Export: Export the comment data." }); await tools.pi__subagents__tools__spawn({ name: "Write docs", task: "Docs: Write the release notes." });',
		}),
		callAnswer("codemode", {
			code: `await tools.bash({ command: "while [ ! -e ${base}/banner-ready ] || [ ! -e ${base}/export-ready ] || [ ! -e ${base}/docs-ready ]; do sleep 0.05; done; sleep 1" }); await tools.apo__project_orchestrator__project__hold_for_person({ name: "Pick a banner", reason: "Choose the banner copy" }); await tools.apo__project_orchestrator__project__verify({ name: "Export data", verdict: "failed", evidence: "Missing CSV checks." });`,
		}),
		"I held the banner for your review, sent the export back, and left the docs awaiting review.",
	],
	Banner: [
		callAnswer("codemode", {
			code: `await tools.apo__project_orchestrator__project__note({ line: "Banner is ready to pick", status: "ready" }); await tools.bash({ command: "touch ${base}/banner-ready" });`,
		}),
		"The banner is ready.",
	],
	Export: [
		callAnswer("codemode", {
			code: `await tools.apo__project_orchestrator__project__note({ line: "Export is ready", status: "ready" }); await tools.bash({ command: "touch ${base}/export-ready" });`,
		}),
		"The export is ready.",
	],
	Docs: [
		callAnswer("codemode", {
			code: `await tools.apo__project_orchestrator__project__note({ line: "Docs are ready", status: "ready" }); await tools.bash({ command: "touch ${base}/docs-ready" });`,
		}),
		"The docs are ready.",
	],
});

it("shows awaiting review, a deliberate hold for the person, and failed-review rework distinctly", async () => {
	const { browser } = page;
	const pi = await page.server.host.root(
		async (ctx) => {
			const place = await ctx.get(Workspace, { workspace: PI_WORKSPACE });
			await place.makeThing!(
				{
					kind: `${MODELS}.faux` as KindName,
					name: "Faux",
					input: { script: [JSON.stringify(script())] },
				},
				ctx,
			);
			return place.info.value.workspace;
		},
		context,
		{ principal: page.as },
	);
	await page.open(`/w/${pi}?app=pi.coding.app`);
	await browser.settled("[data-projects-new]");
	await browser.click("[data-projects-new]");
	await browser.settled('input[aria-label="Project name"]');
	await browser.type('input[aria-label="Project name"]', "Review flow");
	await browser.click('[data-sheet-frame] button[type="submit"]');
	await browser.settled("[data-projects-panel]");
	await browser.type(
		'[data-coding-session] [contenteditable="true"]',
		"Pick a banner, export the comments and write the docs.",
	);
	await browser.enter();

	await browser.settled('[data-projects-group="ready"] [data-projects-review-state="needs-you"]');
	await browser.settled('[data-projects-group="idle"] [data-projects-review-state="changes-requested"]');
	const ready = await browser.text('[data-projects-group="ready"]');
	assert.match(ready, /Pick a banner/);
	assert.match(ready, /Needs your review/);
	assert.match(ready, /Choose the banner copy/);
	assert.match(ready, /Write docs/);
	assert.match(ready, /Awaiting review/);
	assert.equal(ready.includes("Export data"), false, "the failed review left the Ready pile");
	assert.equal(
		await browser.evaluate(
			'document.querySelector(\'[data-projects-group="ready"] [data-projects-review-state="needs-you"] svg[data-stand="needs"]\') !== null',
		),
		true,
		"the held row carries the warning stand",
	);
	assert.equal(
		await browser.evaluate(
			"document.querySelector('[data-projects-group=\"ready\"] [data-projects-review]') !== null",
		),
		true,
		"the Review nudge stays available",
	);
	const idle = await browser.text('[data-projects-group="idle"]');
	assert.match(idle, /Export data/);
	assert.match(idle, /Changes requested/);

	// The held thread's own view names its state and reason, and the receipt action carries the hold reason.
	await browser.click('[data-projects-group="ready"] [data-projects-review-state="needs-you"] [data-projects-thread]');
	await browser.settled("[data-projects-thread-view]");
	await browser.settled('[data-projects-thread-view] [data-projects-review-state="needs-you"]');
	assert.match(
		await browser.text('[data-projects-thread-view] [data-projects-review-state="needs-you"]'),
		/Needs your review.*Choose the banner copy/s,
	);
	await browser.click("[data-projects-receipt-toggle]");
	await browser.settled("[data-projects-receipt-panel]");
	assert.match(await browser.text('[data-projects-receipt-section="action"]'), /Needs your review/);
	assert.match(await browser.text('[data-projects-receipt-section="action"]'), /Choose the banner copy/);
	await browser.click('[data-projects-thread-view] [aria-label="Back to threads"]');
	await browser.settled("[data-projects-thread]");

	// The failed review's thread shows Changes requested in Idle with its own receipt action.
	await browser.click('[data-projects-group="idle"] [data-projects-thread]');
	await browser.settled('[data-projects-thread-view] [data-projects-review-state="changes-requested"]');
	assert.match(
		await browser.text('[data-projects-thread-view] [data-projects-review-state="changes-requested"]'),
		/Changes requested/,
	);
	await browser.click("[data-projects-receipt-toggle]");
	await browser.settled("[data-projects-receipt-panel]");
	assert.match(await browser.text('[data-projects-receipt-section="action"]'), /Changes requested/);
	assert.match(await browser.text('[data-projects-receipt-section="action"]'), /back in rework/);
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(page.server.errors, []);
});
