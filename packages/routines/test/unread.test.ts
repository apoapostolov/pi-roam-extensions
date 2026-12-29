// The rail's Routines row in the coding app's sidebar: a numbered red badge counts the runs that said something since
// the Routines page was last opened (quiet runs never count), and opening the page marks them read so the badge goes.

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
	testHarness,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { OwnRoutines } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
let page: OpenedPage;
let h: Awaited<ReturnType<typeof testHarness>>;
let pi: WorkspaceId = "" as WorkspaceId;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

before(async () => {
	page = await openPage(
		{ plugins: [ROOT, TEST_MODEL_PROVIDER], as: (server, ctx) => owner(server, ctx), viewport: DESKTOP },
		context,
	);
	h = await testHarness(page.server, { plugins: [ROOT], settings: "agent thing" }, context);
	pi = (await thingsStore(page.server.host, context)).pi;
});
after(async () => {
	try {
		await h?.close(context);
	} finally {
		await page?.close(context);
	}
});

/** Saves a routine through the session's own worker with one last run of the ending given. */
async function save(name: string, ending: "post" | "wake" | "failed" | "quiet"): Promise<void> {
	const worker = { kind: "worker", session: sessionOf(h.workspace) } as const;
	await page.server.host.root(
		async (ctx) => {
			const own = await ctx.get(OwnRoutines, {});
			await own.save(
				{
					name,
					schedule: "every 30m",
					zone: "UTC",
					script: "return {}",
					memory: "{}",
					tool: "codemode",
					conversation: 0,
					prompt: "",
					inChat: false,
					why: "",
					said: { at: Date.now(), ending, text: ending === "quiet" ? "" : "It said something" },
				} as never,
				ctx,
			);
			return null;
		},
		context,
		{ principal: worker },
	);
}

const base = () => `http://127.0.0.1:${page.server.port}/w/${pi}/${h.workspace}`;
const badge = "document.querySelector('[data-routines-badge]')";

it("shows a numbered badge for unread runs on the rail and clears it when the Routines page opens", async () => {
	await page.browser.open(base());
	await page.browser.wait("document.querySelector('[data-routines-rail]') !== null");
	assert.equal(await page.browser.evaluate(badge), null, "nothing unread at the start");
	await pause(30);
	// A run that found nothing never badges.
	await save("Quiet", "quiet");
	await pause(300);
	assert.equal(await page.browser.evaluate(badge), null, "a quiet run is not something to read");
	// Two routines that posted and one that failed: three unread runs.
	await save("Posted one", "post");
	await save("Posted two", "post");
	await save("Failed one", "failed");
	await page.browser.wait(badge + " !== null");
	assert.equal(await page.browser.evaluate(badge + "?.textContent"), "3");
	assert.equal(
		await page.browser.evaluate("document.querySelector('[data-routines-rail]')?.getAttribute('aria-label')"),
		"Routines, 3 unread runs",
	);
	// The badge is a circle: as wide as it is high for one digit (the three is one digit).
	const box = await page.browser.evaluate<{ w: number; h: number } | null>(
		"(() => { const r = document.querySelector('[data-routines-badge]')?.getBoundingClientRect(); return r ? { w: Math.round(r.width), h: Math.round(r.height) } : null; })()",
	);
	assert.ok(box !== null && box.w === box.h, `the badge is a circle: ${JSON.stringify(box)}`);
	// It sits on the column of the rail's trailing glyphs (the chevron of Archive at the row's end), not flush right.
	const column = await page.browser.evaluate<{ badge: number; trailing: number }>(
		"(() => { const c = (el) => { const r = el.getBoundingClientRect(); return Math.round(r.x + r.width / 2); }; const archive = [...document.querySelectorAll('a, button')].find((e) => e.textContent.trim().startsWith('Archive')); const chevron = archive ? [...archive.querySelectorAll('svg')].at(-1) : undefined; return { badge: c(document.querySelector('[data-routines-badge]')), trailing: chevron ? c(chevron) : -1 }; })()",
	);
	assert.equal(
		column.badge,
		column.trailing,
		`the badge is centered on the trailing glyph column: ${JSON.stringify(column)}`,
	);
	// A press on the rail row opens the Routines page, which marks the runs read: the badge goes.
	await page.browser.click("[data-routines-rail]");
	await page.browser.wait("document.querySelector('[data-routines-page]') !== null");
	await page.browser.wait(badge + " === null");
	// A run while the page is open is seen at once: no badge.
	await save("Live one", "post");
	await pause(500);
	assert.equal(await page.browser.evaluate(badge), null, "a run while the page is open is already read");
	// Closed again, a new run badges once, and only once (its count is of runs, not routines).
	await page.browser.open(base());
	await page.browser.wait("document.querySelector('[data-routines-rail]') !== null");
	await save("Later one", "post");
	await page.browser.wait(badge + " !== null");
	assert.equal(await page.browser.evaluate(badge + "?.textContent"), "1");
});
