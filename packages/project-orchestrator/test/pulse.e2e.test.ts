import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, Workspace } from "@earendil-works/pi-roam/v1";
import { DESKTOP, openPage, owner, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { knownConflicts } from "./card-conflicts.ts";
import { pluginCopy } from "./plugin-copy.ts";

it("creates a durable Pulse with a completion gate and shows a manual preview in History", async (t) => {
	const copy = await pluginCopy();
	t.after(() => copy.remove());
	const page = await openPage(
		{ plugins: [copy.dir], as: owner, viewport: DESKTOP, ownServer: "Pulse cards" },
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
	await browser.settled("[data-pulse-pane]");
	assert.match(await browser.text("[data-pulse-pane]"), /No pulses yet/);
	await browser.click("[data-pulse-new]");
	await browser.settled("[data-pulse-editor]");
	await browser.type('[data-pulse-editor] input[id$="-name"]', "Release check");
	await browser.type('[data-pulse-editor] textarea[id$="-goal"]', "Watch the release checks.");
	await browser.type("[data-pulse-goal-condition] input", "https://github.com/acme/film/pull/42");
	await browser.settled("[data-pulse-period]");
	await browser.evaluate(
		`(() => { const field = document.querySelector('[data-pulse-period] input'); field.focus(); field.select(); })()`,
	);
	await browser.call("Input.insertText", { text: "2" });
	await browser.click("[data-pulse-unit]");
	await browser.click('[data-pulse-unit-option="hour"]');
	await browser.click('[data-pulse-schedule="cron"]');
	await browser.settled("[data-pulse-cron]");
	assert.equal(
		await browser.evaluate(
			`Boolean(document.querySelector('[data-pulse-start]')?.compareDocumentPosition(document.querySelector('[data-pulse-cron]')) & Node.DOCUMENT_POSITION_FOLLOWING)`,
		),
		true,
	);
	assert.equal(
		await browser.evaluate(
			`Boolean(document.querySelector('[data-pulse-end]')?.compareDocumentPosition(document.querySelector('[data-pulse-zone]')) & Node.DOCUMENT_POSITION_FOLLOWING)`,
		),
		true,
	);
	await browser.click('[data-pulse-schedule="repeat"]');
	await browser.click('[data-pulse-mode="smart"]');
	await browser.click('[data-pulse-add-gate="completion"]');
	await browser.type('[data-pulse-gate="completion"] textarea', "The release is published.");
	await browser.type('[data-pulse-gate="completion"] input', "https://github.com/acme/film/pull/42");
	await browser.click('[data-pulse-editor] button[type="submit"]');
	await browser.settled('[data-pulse-card="draft"]');
	assert.match(await browser.text("[data-pulse-card]"), /Release check.*Every 2 hours.*Smart/s);
	await browser.click('[data-pulse-view="history"]');
	await browser.wait(`document.querySelector('[data-pulse-history]')?.textContent.includes('No runs yet')`);
	await browser.click('[data-pulse-view="pulses"]');
	await browser.click("[data-pulse-card-menu]");
	await browser.click("[data-pulse-edit]");
	await browser.settled('[data-pulse-gate="completion"]');
	assert.equal(
		await browser.evaluate(`document.querySelector('[data-pulse-gate="completion"] textarea')?.value`),
		"The release is published.",
	);
	await browser.click("[data-pulse-cancel]");
	await browser.click('[data-projects-tab="files"]');
	await browser.click('[data-projects-tab="pulse"]');
	await browser.settled('[data-pulse-card="draft"]');
	await browser.click("[data-pulse-enabled]");
	await browser.wait('document.querySelector("[data-pulse-enabled]")?.getAttribute("aria-checked") === "true"');
	await browser.click("[data-pulse-card-menu]");
	await browser.click("[data-pulse-check]");
	await browser.click('[data-pulse-view="history"]');
	await browser.settled('[data-pulse-outcome="needs-input"]');
	assert.match(await browser.text('[data-pulse-outcome="needs-input"]'), /Preview/);
	await browser.reload();
	await browser.settled('[data-pulse-card="draft"]');
	assert.match(await browser.text('[data-pulse-card="draft"]'), /Release check/);
	await browser.click("[data-pulse-card-menu]");
	await browser.click("[data-pulse-arm]");
	await browser.settled('[data-pulse-card="scheduled"]');
	assert.match(await browser.text('[data-pulse-card="scheduled"]'), /Next:/);
	await browser.click("[data-pulse-card-menu]");
	await browser.click("[data-pulse-pause]");
	await browser.settled('[data-pulse-card="manual"]');
	await browser.size({ ...PHONE, width: 320 });
	await browser.wait(
		`[...document.querySelectorAll('[role="tab"]')].some((tab) => tab.textContent.trim() === 'Project')`,
	);
	await browser.evaluate(
		`[...document.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent.trim() === 'Project').click()`,
	);
	await browser.settled('[data-projects-tab="pulse"]');
	if (!(await browser.evaluate(`Boolean(document.querySelector('[data-pulse-pane]'))`)))
		await browser.click('[data-projects-tab="pulse"]');
	await browser.settled('[data-pulse-card="manual"]');
	assert.equal(
		await browser.evaluate(`(() => {
		const pane = document.querySelector('[data-pulse-pane]');
		const row = document.querySelector('[data-pulse-card]');
		return pane.scrollWidth <= pane.clientWidth && row.getBoundingClientRect().right <= innerWidth;
	})()`),
		true,
	);
	await browser.click("[data-pulse-card-menu]");
	await browser.settled("[data-pulse-arm]");
	assert.match(await browser.text("[data-pulse-arm]"), /Resume/);
	await browser.click("[data-pulse-arm]");
	await browser.settled('[data-pulse-card="scheduled"]');
	await browser.click("[data-pulse-card-menu]");
	await browser.click("[data-pulse-remove]");
	await browser.wait(
		`document.querySelector('[data-pulse-confirm-delete]')?.textContent.includes('Delete Release check and its run history?')`,
	);
	await browser.evaluate(
		`Array.from(document.querySelectorAll('[data-pulse-confirm-delete] button')).find((button) => button.textContent.trim() === 'Delete pulse')?.click()`,
	);
	await browser.wait(`document.querySelector('[data-pulse-pane]')?.textContent.includes('No pulses yet')`);
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(page.server.errors, []);
});
