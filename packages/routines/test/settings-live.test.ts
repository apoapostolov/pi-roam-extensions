// Full page: the routines page reads the seeded Routines settings thing live — a run 60 hours old is hidden in the
// opened routine at the default of 48 hours, shows once the window is set to 72 hours, and hides again at 12.

import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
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
import { OwnRoutines, RoutinesSettingsKind } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
let page: OpenedPage;
let h: TestHarness;
let pi: WorkspaceId = "" as WorkspaceId;

before(async () => {
	page = await openPage(
		{ plugins: [ROOT, TEST_MODEL_PROVIDER], as: (server, ctx) => owner(server, ctx), viewport: DESKTOP },
		context,
	);
	h = await testHarness(page.server, { plugins: [ROOT], settings: "agent thing" }, context);
	const store = await thingsStore(page.server.host, context);
	pi = store.pi;
	const worker = { kind: "worker", session: sessionOf(h.workspace) } as const;
	await page.server.host.root(
		async (ctx) => {
			const own = await ctx.get(OwnRoutines, {});
			await own.save(
				{
					name: "Old runner",
					schedule: "every 6h",
					zone: "UTC",
					script: "return {}",
					memory: "{}",
					tool: "codemode",
					conversation: 0,
					prompt: "",
					inChat: false,
					why: "",
					said: { at: Date.now() - 60 * 3_600_000, ending: "post", text: "Sixty hours old" },
				} as never,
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

it("reads the runs window from the seeded settings thing live", async () => {
	const me = await owner(page.server, context);
	const store = await thingsStore(page.server.host, context);
	const places = await store.placesIn(pi, context);
	const seeded = places.find((place) => place.kind === RoutinesSettingsKind.name);
	assert.ok(seeded !== undefined);
	const client = await page.server.client(me, context);
	const set = (hours: number) =>
		client.root(async (ctx) => {
			const settings = await ctx.get(RoutinesSettingsKind.contract, { workspace: pi, thing: seeded.thing });
			const write = (
				settings as unknown as { setRunsHours?: (args: { hours: number }, ctx: unknown) => Promise<unknown> }
			).setRunsHours;
			assert.ok(write !== undefined);
			await write({ hours }, ctx);
			return null;
		}, context);
	await page.browser.open(`http://127.0.0.1:${page.server.port}/w/${pi}/${h.workspace}?modal=apo.routines.page`);
	await page.browser.wait("document.querySelector('[data-routines-row=\"Old runner\"]') !== null");
	await page.browser.click('button[aria-label="Details of Old runner"]');
	await page.browser.wait(
		"document.querySelector('[data-routines-panel]') !== null && document.querySelectorAll('[data-routines-panel] [data-routines-card]').length === 0",
	);
	await page.browser.wait(
		"(document.querySelector('[data-routines-panel]')?.textContent ?? '').includes('No runs in the last 48 h')",
	);
	await set(72);
	await page.browser.wait("document.querySelectorAll('[data-routines-panel] [data-routines-card]').length === 1");
	await set(12);
	await page.browser.wait(
		"document.querySelectorAll('[data-routines-panel] [data-routines-card]').length === 0 && (document.querySelector('[data-routines-panel]')?.textContent ?? '').includes('No runs in the last 12 h')",
	);
});
