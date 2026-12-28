// Full page: a routine run that posts records the message it wrote, and the run in the opened routine
// is a link that opens that message in the chat (`~c/<conversation>/~entry/<n>`), closing the routines page.

import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, sessionOf, until } from "@earendil-works/pi-roam/v1";
import {
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	testHarness,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { OwnRoutines, type Routine, RoutinesPage } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let page: OpenedPage;
let h: TestHarness;
let pi = "";

before(async () => {
	page = await openPage(
		{ plugins: [ROOT, TEST_MODEL_PROVIDER], as: (server, ctx) => owner(server, ctx), viewport: DESKTOP },
		context,
	);
	h = await testHarness(page.server, { plugins: [ROOT], settings: "agent thing" }, context);
	pi = (await thingsStore(page.server.host, context)).pi;
	const worker = { kind: "worker", session: sessionOf(h.workspace) } as const;
	await page.server.host.root(
		async (ctx) => {
			const own = await ctx.get(OwnRoutines, {});
			await own.save(
				{
					name: "Poster",
					schedule: "every 30m",
					zone: "UTC",
					script: 'return { post: "Hello from the routine" }',
					memory: "{}",
					tool: "codemode",
					conversation: 0,
					prompt: "",
					inChat: false,
					why: "",
				},
				ctx,
			);
			return null;
		},
		context,
		{ principal: worker },
	);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await page?.close(context);
	}
});

it("links a posted run to its message in the chat and opens it", async () => {
	const me = await owner(page.server, context);
	const worker = { kind: "worker", session: sessionOf(h.workspace) } as const;
	await page.server.host.root(
		async (ctx) => {
			const own = await ctx.get(OwnRoutines, {});
			await own.run({ name: "Poster" }, ctx);
			return null;
		},
		context,
		{ principal: worker },
	);
	// The run is recorded with the message it wrote in the chat.
	const recorded = await page.server.host.root(
		async (ctx) => {
			const routines = await ctx.get(RoutinesPage, {});
			return until(
				routines.routines,
				(list: readonly Routine[]) => list[0]?.recent[0]?.entry !== undefined,
				within("the posted run", ctx),
			);
		},
		context,
		{ principal: me },
	);
	const run = recorded[0]?.recent[0];
	assert.equal(run?.ending, "post");
	assert.equal(run?.text, "Hello from the routine");
	assert.ok(run?.conversation !== undefined && run?.entry !== undefined, "the run names its message");
	await page.browser.open(`http://127.0.0.1:${page.server.port}/w/${pi}/${h.workspace}?modal=apo.routines.page`);
	await page.browser.wait("document.querySelector('button[aria-label=\"Details of Poster\"]') !== null");
	await page.browser.click('button[aria-label="Details of Poster"]');
	await page.browser.wait("document.querySelector('a[data-routines-run]') !== null");
	const href = String(
		await page.browser.evaluate("document.querySelector('a[data-routines-run]').getAttribute('href')"),
	);
	assert.ok(href.includes("~c") && href.includes(run.conversation), `the link names the conversation: ${href}`);
	assert.ok(href.includes("~entry") && href.includes(String(run.entry)), `the link names the entry: ${href}`);
	assert.ok(
		await page.browser.evaluate(
			"(document.querySelector('[data-routines-runs]')?.textContent ?? '').includes('Hello from the routine') === true",
		),
		"the opened routine shows the post's text",
	);
	await page.browser.click("a[data-routines-run]");
	await page.browser.wait(`location.href.includes("~entry") && location.href.includes("${String(run.entry)}")`);
	await page.browser.wait("document.querySelector('[data-routines-page]') === null");
	await page.browser.wait("(document.body.textContent ?? '').includes('Hello from the routine')");
});
