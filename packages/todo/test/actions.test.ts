// Full-page test: the panel's inline actions move a task through its status, cancel, reopen, clear completed tasks and
// reorder with the keyboard, each saving through the session's TodoBoard and showing live.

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
	h = await testHarness(page.server, { plugins: [ROOT] }, context);
	const store = await thingsStore(page.server.host, context);
	pi = store.pi;
	const me = await owner(page.server, context);
	const client = await page.server.client(me, context);
	await client.root(async (ctx) => {
		const board = await ctx.get(TodoBoard, { session: h.session });
		await board.create!(
			{ tasks: [{ subject: "Start task" }, { subject: "Drop task" }, { subject: "Move task" }] },
			ctx,
		);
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

const idle = () => page.browser.wait(`document.querySelector("[data-todo-busy]") === null`);

async function items(predicate: (list: readonly TodoItem[]) => boolean): Promise<readonly TodoItem[]> {
	const me = await owner(page.server, context);
	const client = await page.server.client(me, context);
	return client.root(async (ctx) => {
		const board = await ctx.get(TodoBoard, { session: h.session });
		return until(board.items, predicate, within("board items", ctx));
	}, context);
}

it("moves through status, cancels and reopens, cleans completed tasks and reorders from the panel", async () => {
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
	const action = (id: number, name: string) => `[data-todo-item="${id}"] [data-todo-status-action="${name}"]`;
	const status = (id: number, value: string) =>
		`document.querySelector('[data-todo-item="${id}"]')?.getAttribute("data-status") === "${value}"`;

	await page.browser.wait(`document.querySelector('${action(1, "start")}') !== null`);
	await page.browser.click(action(1, "start"));
	await page.browser.wait(status(1, "in_progress"));
	await idle();
	assert.equal((await items((list) => list[0]?.status === "in_progress"))[0]?.status, "in_progress");

	await idle();
	await page.browser.click(action(1, "complete"));
	await page.browser.wait(status(1, "completed"));
	await idle();
	await page.browser.wait(`document.querySelector("[data-todo-cleanup]") !== null`);
	assert.equal(await page.browser.text("[data-todo-cleanup]"), "Clear 1 completed");
	await idle();
	await page.browser.click("[data-todo-cleanup]");
	await page.browser.wait(`document.querySelector('[data-todo-item="1"]') === null`);
	await idle();
	assert.deepEqual(
		(await items((list) => list.every((task) => task.id !== 1))).map((task) => task.id),
		[2, 3],
	);

	await idle();
	await page.browser.click(action(2, "cancel"));
	await page.browser.wait(status(2, "cancelled"));
	await idle();
	const cancelled = await items((list) => list.find((task) => task.id === 2)?.status === "cancelled");
	assert.equal(cancelled.find((task) => task.id === 2)?.status, "cancelled");
	await page.browser.wait(`document.querySelector('${action(2, "reopen")}') !== null`);
	await idle();
	await page.browser.click(action(2, "reopen"));
	await page.browser.wait(status(2, "pending"));
	await idle();

	await page.browser.wait(`document.querySelector('[data-todo-reorder="3"]') !== null`);
	await page.browser.evaluate(`
		(() => {
			const handle = document.querySelector('[data-todo-reorder="3"]');
			handle?.focus();
			handle?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }));
		})()
	`);
	await page.browser.wait(
		`[...document.querySelectorAll("[data-todo-item]")].map((row) => row.getAttribute("data-todo-item")).join(",") === "3,2"`,
	);
	await idle();
	const final = await items((list) => list.length === 2 && list.every((task) => task.status === "pending"));
	assert.deepEqual(
		final.map((task) => [task.id, task.subject, task.status, task.order, task.important]),
		[
			[3, "Move task", "pending", 0, false],
			[2, "Drop task", "pending", 1, false],
		],
	);
});
