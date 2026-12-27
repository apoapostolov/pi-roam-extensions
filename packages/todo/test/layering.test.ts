// Full-page test: the todo pill and panel stay under the composer footer's popovers (the context and cache hovers).
// The todo layer takes no z-index, so the popovers' portal, appended after it on the body, paints above it.

import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	testHarness,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { TodoBoard } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
let page: OpenedPage;
let h: TestHarness;

before(async () => {
	page = await openPage(
		{ plugins: [ROOT, TEST_MODEL_PROVIDER], as: (server, ctx) => owner(server, ctx), viewport: DESKTOP },
		context,
	);
	h = await testHarness(page.server, { plugins: [ROOT] }, context);
	const store = await thingsStore(page.server.host, context);
	const pi = store.pi;
	const me = await owner(page.server, context);
	const client = await page.server.client(me, context);
	await client.root(async (ctx) => {
		const board = await ctx.get(TodoBoard, { session: h.session });
		await board.create!({ subject: "A task for the popover check" }, ctx);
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

it("leaves the context figure's popover above the todo layer", async () => {
	await page.browser.wait(
		`document.querySelector("[data-todo-pill]") !== null && document.querySelector("[data-figure='context']") !== null`,
	);
	await page.browser.click("[data-figure='context']");
	await page.browser.wait(`document.querySelector("[data-figure-detail]") !== null`);
	const info = await page.browser.evaluate<{
		layerZ: string;
		portalAfterLayer: boolean;
		positionerZ: string;
	}>(`
		(() => {
			const layer = document.querySelector("[data-todo-layer]");
			const detail = document.querySelector("[data-figure-detail]");
			let portal = detail.parentElement;
			while (portal.parentElement !== document.body) portal = portal.parentElement;
			const children = [...document.body.children];
			return {
				layerZ: getComputedStyle(layer).zIndex,
				portalAfterLayer: children.indexOf(portal) > children.indexOf(layer),
				positionerZ: getComputedStyle(detail.parentElement).zIndex,
			};
		})()
	`);
	assert.equal(info.layerZ, "auto", "the todo layer takes no z-index above the popovers");
	assert.equal(info.portalAfterLayer, true, "the popover's portal comes after the todo layer on the body");
	assert.equal(info.positionerZ, "auto");
});
