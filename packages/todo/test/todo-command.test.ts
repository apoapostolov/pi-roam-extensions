// Full-page test: typed /todo sends the agent a request to build the remaining plan from the session's context;
// typed /todo clear removes completed tasks only; typed /todo remove clears every task, completed and incomplete.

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
	h = await testHarness(page.server, { plugins: [ROOT], settings: "agent thing" }, context);
	const store = await thingsStore(page.server.host, context);
	pi = store.pi;
	await page.browser.open("http://127.0.0.1:" + page.server.port + "/w/" + pi + "/" + h.workspace);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await page?.close(context);
	}
});

/** Puts a completed, a pending and a cancelled task on the session's board. */
async function seed(): Promise<void> {
	const me = await owner(page.server, context);
	const client = await page.server.client(me, context);
	await client.root(async (ctx) => {
		const board = await ctx.get(TodoBoard, { session: h.session });
		const made = await board.create!(
			{ tasks: [{ subject: "Done already" }, { subject: "Still planned" }, { subject: "Dropped" }] },
			ctx,
		);
		await board.update!({ id: made.tasks[0].id, status: "completed" }, ctx);
		await board.update!({ id: made.tasks[2].id, status: "cancelled" }, ctx);
	}, context);
}

async function items(predicate: (list: readonly TodoItem[]) => boolean): Promise<readonly TodoItem[]> {
	const me = await owner(page.server, context);
	const client = await page.server.client(me, context);
	return client.root(async (ctx) => {
		const board = await ctx.get(TodoBoard, { session: h.session });
		return until(board.items, predicate, within("board items", ctx));
	}, context);
}

async function fieldText(): Promise<string> {
	return page.browser.evaluate(
		"document.querySelector('[data-test-todo-field]')?.value ?? document.querySelector('[data-test-todo-field]')?.innerText ?? ''",
	);
}

it("removes all tasks with /todo remove, clears completed with /todo clear and builds with /todo", async () => {
	await page.browser.wait("document.querySelector('[data-composer]') !== null");
	await page.browser.wait(
		"(() => { const composer = document.querySelector('[data-composer]'); if (composer === null) return false; const field = composer.querySelector('textarea, input, [contenteditable=\"true\"], [contenteditable=\"\"]'); if (field === null) return false; field.setAttribute('data-test-todo-field', ''); return true; })()",
	);

	// /todo remove clears completed, pending and cancelled tasks alike.
	await seed();
	await page.browser.type("[data-test-todo-field]", "/todo remove");
	await page.browser.enter();
	assert.deepEqual(await items((list) => list.length === 0), []);
	assert.equal(await fieldText(), "", "the /todo remove command clears the composer");

	// /todo clear removes completed tasks only and empties the composer.
	await seed();
	await page.browser.type("[data-test-todo-field]", "/todo clear");
	await page.browser.enter();
	const remaining = await items((list) => list.every((task) => task.id !== 1));
	assert.deepEqual(
		remaining.map((task) => [task.subject, task.status]),
		[
			["Still planned", "pending"],
			["Dropped", "cancelled"],
		],
	);
	assert.equal(await fieldText(), "", "the /todo clear command clears the composer");

	// Empty /todo sends the session agent the plan request, not the literal /todo text.
	await page.browser.type("[data-test-todo-field]", "/todo");
	await page.browser.enter();
	await page.browser.wait(
		'document.body.textContent?.includes("Review this session\'s context and the existing todo list") === true',
	);
	const hasPrompt = await page.browser.evaluate(
		"document.body.textContent?.includes('planned parts that are not completed yet') === true",
	);
	assert.equal(hasPrompt, true);
	const hasLiteral = await page.browser.evaluate("document.body.textContent?.includes('/todo') === true");
	assert.equal(hasLiteral, false, "the literal /todo command is not sent as the message");
	assert.equal(await fieldText(), "", "the /todo command clears the composer");
});
