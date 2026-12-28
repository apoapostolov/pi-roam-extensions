// The circle before an idle or resolved thread: two clicks arm and confirm Resolve / Reopen without opening the thread.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, Workspace } from "@earendil-works/pi-roam/v1";
import {
	callAnswer,
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { knownConflicts } from "./card-conflicts.ts";
import { pluginCopy } from "./plugin-copy.ts";

let copy: Awaited<ReturnType<typeof pluginCopy>>;
let page: OpenedPage;

beforeEach(async () => {
	copy = await pluginCopy();
	page = await openPage(
		{
			plugins: [copy.dir, TEST_MODEL_PROVIDER],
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
	}
});

/** Starts two threads that come to rest idle, so their circles offer Resolve. */
const start = async () => {
	const { server, browser } = page;
	const pi = await server.host.root(
		async (ctx) => (await ctx.get(Workspace, { workspace: PI_WORKSPACE })).info.value.workspace,
		context,
	);
	await testModelProvider(
		server,
		{
			workspace: pi,
			by: page.as,
			script: [
				callAnswer("codemode", {
					code: 'await tools.pi__subagents__tools__spawn({ name: "Alpha", task: "Do alpha." }); await tools.pi__subagents__tools__spawn({ name: "Beta", task: "Do beta." });',
				}),
				"Alpha is done.",
				"Beta is done.",
				"Both threads are done.",
			],
		},
		context,
	);
	await page.open(`/w/${pi}?app=pi.coding.app`);
	await browser.settled("[data-projects-new]");
	await browser.click("[data-projects-new]");
	await browser.settled('input[aria-label="Project name"]');
	await browser.type('input[aria-label="Project name"]', "Circle");
	await browser.click('[data-sheet-frame] button[type="submit"]');
	await browser.settled("[data-projects-panel]");
	await browser.type('[data-coding-session] [contenteditable="true"]', "Start two threads.");
	await browser.enter();
	await browser.wait(
		"document.querySelectorAll('[data-projects-group=\"idle\"] [data-projects-circle]').length === 2",
	);
};

const shot = async (name: string) => {
	const folder = process.env.PROJECTS_SHOTS;
	if (folder !== undefined) await page.browser.screenshot(`${folder}/${name}.png`);
};

const keyOf = (name: string) =>
	page.browser.evaluate<string>(
		`[...document.querySelectorAll('[data-projects-group] [data-projects-thread]')].find((e) => e.textContent.includes(${JSON.stringify(name)}))?.getAttribute('data-projects-thread') ?? ''`,
	);
const circleOf = (key: string) => `[data-projects-circle="${key}"]`;
const threadOf = (key: string) => `[data-projects-thread="${key}"]`;
const look = (selector: string) =>
	page.browser.evaluate<{ background: string; color: string; label: string; armed: string | null }>(
		`(() => { const e = document.querySelector(${JSON.stringify(selector)}); return { background: getComputedStyle(e).backgroundColor, color: getComputedStyle(e.querySelector('svg')).color, label: e.getAttribute('aria-label'), armed: e.getAttribute('data-armed') }; })()`,
	);
const noOpenThread = async () =>
	assert.equal(
		await page.browser.evaluate("document.querySelector('[data-projects-thread-view]')"),
		null,
		"the circle never opens the thread",
	);

it("arms and confirms Resolve and Reopen on the circle alone, and drops stale arming", async () => {
	const { browser } = page;
	await start();
	const alpha = await keyOf("Alpha");
	const beta = await keyOf("Beta");
	assert.notEqual(alpha, "");
	assert.notEqual(beta, "");
	const alphaCircle = circleOf(alpha);
	const betaCircle = circleOf(beta);

	// Unarmed idle circle: its button says what it will do, without opening the thread.
	assert.match((await look(alphaCircle)).label, /^Resolve Alpha$/);
	assert.equal((await look(alphaCircle)).armed, null);

	// First click arms Resolve: light green, clear of the row's hover fill, no thread opened.
	await browser.click(alphaCircle);
	await browser.wait(
		`document.querySelector(${JSON.stringify(alphaCircle)})?.getAttribute('data-armed') === 'resolve'`,
	);
	const green = await look(alphaCircle);
	assert.match(green.label, /^Confirm resolving Alpha$/);
	assert.doesNotMatch(green.background, /transparent|rgba\(0, 0, 0, 0\)/);
	assert.notEqual(green.color, green.background);
	await noOpenThread();
	await shot("arm-resolve-dark");

	// Clicking elsewhere drops the arming.
	await browser.click("[data-projects-panel] input");
	await browser.wait(`document.querySelector(${JSON.stringify(alphaCircle)})?.getAttribute('data-armed') === null`);
	assert.match((await look(alphaCircle)).label, /^Resolve Alpha$/);
	await noOpenThread();

	// Arming Alpha and then Beta's circle leaves only Beta armed.
	await browser.click(alphaCircle);
	await browser.wait(
		`document.querySelector(${JSON.stringify(alphaCircle)})?.getAttribute('data-armed') === 'resolve'`,
	);
	await browser.click(betaCircle);
	await browser.wait(
		`document.querySelector(${JSON.stringify(betaCircle)})?.getAttribute('data-armed') === 'resolve'`,
	);
	assert.equal((await look(alphaCircle)).armed, null);
	await noOpenThread();

	// Leaving the row with the pointer drops Beta's arming too.
	const away = await browser.evaluate<{ x: number; y: number }>(
		`(() => { const r = document.querySelector(${JSON.stringify(betaCircle)}).getBoundingClientRect(); return { x: r.right + 200, y: r.top + r.height / 2 }; })()`,
	);
	await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...away });
	await browser.wait(`document.querySelector(${JSON.stringify(betaCircle)})?.getAttribute('data-armed') === null`);

	// Two clicks on Alpha's circle resolve it into the Resolved group, which starts folded.
	await browser.click(alphaCircle);
	await browser.wait(
		`document.querySelector(${JSON.stringify(alphaCircle)})?.getAttribute('data-armed') === 'resolve'`,
	);
	await noOpenThread();
	await browser.click(alphaCircle);
	await browser.wait(`document.querySelector(${JSON.stringify(alphaCircle)}) === null`);
	await browser.wait(
		"document.querySelector('[data-projects-group=\"resolved\"]')?.textContent.includes('Resolved · 1')",
	);
	assert.equal(
		await browser.evaluate(`document.querySelector(${JSON.stringify(threadOf(alpha))})`),
		null,
		"Alpha left the idle group",
	);
	assert.equal(
		await browser.evaluate(
			"document.querySelectorAll('[data-projects-group=\"idle\"] [data-projects-circle]').length",
		),
		1,
	);
	await noOpenThread();

	// Unfold Resolved: its circle offers Reopen in light amber, two clicks bring Alpha back to Idle.
	await browser.click('[data-projects-group="resolved"] [aria-expanded="false"]');
	await browser.settled(alphaCircle);
	assert.match((await look(alphaCircle)).label, /^Reopen Alpha$/);
	await browser.click(alphaCircle);
	await browser.wait(
		`document.querySelector(${JSON.stringify(alphaCircle)})?.getAttribute('data-armed') === 'reopen'`,
	);
	const amber = await look(alphaCircle);
	assert.match(amber.label, /^Confirm reopening Alpha$/);
	assert.doesNotMatch(amber.background, /transparent|rgba\(0, 0, 0, 0\)/);
	assert.notEqual(amber.background, green.background);
	assert.notEqual(amber.color, amber.background);
	await noOpenThread();
	await shot("arm-reopen-dark");
	await browser.click(alphaCircle);
	await browser.wait(`document.querySelector('[data-projects-group="idle"] ${alphaCircle}') !== null`);
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-group=\"resolved\"]')"), null);
	await noOpenThread();

	// Both light green and light amber stay distinct and readable in the light theme as well.
	await browser.colorScheme("light");
	const lightGreen = await look(alphaCircle);
	await browser.click(alphaCircle);
	await browser.wait(
		`document.querySelector(${JSON.stringify(alphaCircle)})?.getAttribute('data-armed') === 'resolve'`,
	);
	const lightArmedGreen = await look(alphaCircle);
	assert.notEqual(lightArmedGreen.background, lightGreen.background);
	assert.notEqual(lightArmedGreen.color, lightArmedGreen.background);
	await shot("arm-resolve-light");
	await browser.click(betaCircle);
	await browser.wait(
		`document.querySelector(${JSON.stringify(betaCircle)})?.getAttribute('data-armed') === 'resolve'`,
	);
	await browser.click(betaCircle);
	await browser.wait(`document.querySelector('[data-projects-group="resolved"] ${betaCircle}') !== null`);
	if (
		await browser.evaluate(
			'document.querySelector(\'[data-projects-group="resolved"] [aria-expanded="false"]\') !== null',
		)
	) {
		await browser.click('[data-projects-group="resolved"] [aria-expanded="false"]');
	}
	await browser.settled(betaCircle);
	await browser.click(betaCircle);
	await browser.wait(`document.querySelector(${JSON.stringify(betaCircle)})?.getAttribute('data-armed') === 'reopen'`);
	const lightArmedAmber = await look(betaCircle);
	assert.notEqual(lightArmedAmber.background, lightArmedGreen.background);
	assert.notEqual(lightArmedAmber.color, lightArmedAmber.background);
	await shot("arm-reopen-light");
	await browser.click(betaCircle);
	await browser.wait(`document.querySelector('[data-projects-group="idle"] ${betaCircle}') !== null`);

	// The existing Resolve / Reopen action in the thread view still works alongside the circle.
	await browser.colorScheme("dark");
	await browser.click(threadOf(beta));
	await browser.settled("[data-projects-thread-view] [data-projects-resolve]");
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-resolve]').textContent"), "Resolve");
	await browser.click("[data-projects-resolve]");
	await browser.wait("document.querySelector('[data-projects-resolve]')?.textContent === 'Reopen'");
	await browser.click('[data-projects-thread-view] [aria-label="Back to threads"]');
	if (
		await browser.evaluate(
			'document.querySelector(\'[data-projects-group="resolved"] [aria-expanded="false"]\') !== null',
		)
	) {
		await browser.click('[data-projects-group="resolved"] [aria-expanded="false"]');
	}
	await browser.wait(`document.querySelector('[data-projects-group="resolved"] ${betaCircle}') !== null`);
	assert.match((await look(betaCircle)).label, /^Reopen Beta$/);
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(page.server.errors, []);
});
