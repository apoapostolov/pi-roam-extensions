// Full-page test: the important button in the session's todo panel marks the task important and sends the session's
// agent a priority message, which answers.

import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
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
import { TodoBoard, type TodoItem } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
let page: OpenedPage;
let h: TestHarness;
let pi = "";

before(async () => {
	page = await openPage(
		{ plugins: [ROOT, TEST_MODEL_PROVIDER], as: (server, ctx) => owner(server, ctx), viewport: DESKTOP },
		context,
	);
	// The agent thing carries the faux model choice, so the session's page can send to the agent too.
	h = await testHarness(page.server, { plugins: [ROOT], settings: "agent thing" }, context);
	const store = await thingsStore(page.server.host, context);
	pi = store.pi;
	const me = await owner(page.server, context);
	const client = await page.server.client(me, context);
	await client.root(async (ctx) => {
		const board = await ctx.get(TodoBoard, { session: h.session });
		await board.create!({ subject: "Ship the priority mark" }, ctx);
	}, context);
	await page.browser.open(`http://127.0.0.1:${page.server.port}/w/${pi}/${h.workspace}`);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await page?.close(context);
	}
});

/** The task as the server's board holds it. */
async function task(): Promise<TodoItem> {
	const me = await owner(page.server, context);
	const client = await page.server.client(me, context);
	return client.root(async (ctx) => {
		const board = await ctx.get(TodoBoard, { session: h.session });
		const items = await until(
			board.items,
			(list: readonly TodoItem[]) => list.length > 0,
			within("board items", ctx),
		);
		return items[0]!;
	}, context);
}

it("marks a task important and sends the agent a priority message", async () => {
	await page.browser.wait(
		`document.querySelector("[data-todo-pill]") !== null && document.querySelector("[data-todo-layer]")?.hasAttribute("data-todo-placed") === true`,
	);
	await page.browser.click("[data-todo-pill]");
	await page.browser.wait(`document.querySelector("[data-todo-panel]")?.hasAttribute("data-open") === true`);
	await page.browser.wait(
		`(() => {
			const panel = document.querySelector("[data-todo-panel]");
			return panel !== null && getComputedStyle(panel).transform === "matrix(1, 0, 0, 1, 0, 0)";
		})()`,
	);
	const button = '[data-todo-item="1"] [data-todo-important]';
	await page.browser.wait(`document.querySelector('${button}') !== null`);
	assert.equal(
		await page.browser.evaluate(`document.querySelector('${button}')?.getAttribute("aria-pressed")`),
		"false",
	);
	await page.browser.click(button);
	await page.browser.wait(`document.querySelector('${button}')?.getAttribute("aria-pressed") === "true"`);
	assert.equal((await task()).important, true, "the mark is saved on the task");
	// The payload is in the conversation as the person's message to the agent.
	await page.browser.wait(
		`document.body.textContent?.includes("Priority: todo #1 “Ship the priority mark”") === true`,
	);
	// A second press clears the mark and sends nothing more (once the first call settled).
	const before = (await task()).important;
	await page.browser.wait(`document.querySelector("[data-todo-busy]") === null`);
	await page.browser.click(button);
	await page.browser.wait(`document.querySelector('${button}')?.getAttribute("aria-pressed") === "false"`);
	assert.equal(before, true);
	assert.equal((await task()).important, false);
});
