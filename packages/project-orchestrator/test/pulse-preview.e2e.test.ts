import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, Workspace } from "@earendil-works/pi-roam/v1";
import { DESKTOP, openPage, owner } from "@earendil-works/pi-roam/v1/testing";
import { knownConflicts } from "./card-conflicts.ts";
import { pluginCopy } from "./plugin-copy.ts";

it("opens Pulse from the project, previews a draft with gates, and never saves it to the project", async (t) => {
	const copy = await pluginCopy();
	t.after(() => copy.remove());
	const page = await openPage(
		{ plugins: [copy.dir], as: owner, viewport: DESKTOP, ownServer: "Pulse preview" },
		context,
	);
	t.after(() => page.close(context));
	const { browser } = page;
	await knownConflicts(browser);
	const workspace = await page.server.host.root(
		async (ctx) => (await ctx.get(Workspace, { workspace: PI_WORKSPACE })).info.value.workspace,
		context,
	);
	await page.open(`/w/${workspace}?app=pi.coding.app`);
	await browser.settled("[data-projects-new]");
	await browser.click("[data-projects-new]");
	await browser.settled('input[aria-label="Project name"]');
	await browser.type('input[aria-label="Project name"]', "Pulse feedback");
	await browser.click('[data-sheet-frame] button[type="submit"]');
	await browser.settled('[data-projects-tab="pulse"]');
	await browser.click('[data-projects-tab="pulse"]');
	await browser.settled("[data-pulse-preview]");
	assert.match(await browser.text("[data-pulse-preview]"), /Nothing runs or is saved/);
	await browser.click("[data-pulse-new]");
	await browser.settled("[data-pulse-editor]");
	await browser.type('[data-pulse-editor] input[aria-label="Name"]', "Release check");
	await browser.type('[data-pulse-editor] textarea[aria-label="Goal"]', "Watch the release checks.");
	await browser.click('[data-pulse-mode="smart"]');
	await browser.click('[data-pulse-add-gate="completion"]');
	await browser.type('[data-pulse-gate="completion"] textarea', "The release is published.");
	await browser.click('[data-pulse-editor] button[type="submit"]');
	await browser.settled("[data-pulse-draft]");
	assert.match(await browser.text("[data-pulse-draft]"), /Release check.*Smart/s);
	await browser.click("[data-pulse-edit]");
	await browser.settled('[data-pulse-gate="completion"]');
	assert.equal(
		await browser.evaluate(`document.querySelector('[data-pulse-gate="completion"] textarea')?.value`),
		"The release is published.",
	);
	await browser.click("[data-pulse-cancel]");
	await browser.click('[data-projects-tab="files"]');
	await browser.click('[data-projects-tab="pulse"]');
	await browser.settled("[data-pulse-preview]");
	assert.match(await browser.text("[data-pulse-preview]"), /No draft pulses/);
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(page.server.errors, []);
});
