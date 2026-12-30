// The Pulse tab in the real app: it sits between Files and Machines, is off by default, lets an editor turn it on,
// pick a daily time or an interval with active hours, write notes, save, pause and resume, and run one check now whose
// quiet result shows in the history — with no message, wake or badge anywhere — and persists across a reload. A viewer
// reads the tab with every control disabled.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	PI_WORKSPACE,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	person,
	TEST_MODEL_PROVIDER,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { ProjectKind } from "../contract.ts";
import { pulsePass } from "../src/pulse.ts";
import { knownConflicts } from "./card-conflicts.ts";
import { pluginCopy } from "./plugin-copy.ts";

let copy: Awaited<ReturnType<typeof pluginCopy>>;
let page: OpenedPage | undefined;

beforeEach(async () => {
	copy = await pluginCopy();
	page = await openPage(
		{
			plugins: [copy.dir, TEST_MODEL_PROVIDER],
			as: owner,
			viewport: DESKTOP,
			colorScheme: "dark",
			ownServer: "each pulse case builds its own copy",
		},
		context,
	);
	await knownConflicts(page.browser);
});
afterEach(async () => {
	try {
		await page?.close(context);
	} finally {
		page = undefined;
		await copy?.remove();
	}
});

const setField = (selector: string, value: string) =>
	page!.browser.evaluate(`(() => {
		const el = document.querySelector(${JSON.stringify(selector)});
		const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
		Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(value)});
		el.dispatchEvent(new Event("input", { bubbles: true }));
	})()`);

const setSelect = (selector: string, value: string) =>
	page!.browser.evaluate(`(() => {
		const el = document.querySelector(${JSON.stringify(selector)});
		Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(el, ${JSON.stringify(value)});
		el.dispatchEvent(new Event("change", { bubbles: true }));
	})()`);

it("Pulse tab: off by default, sits between Files and Machines, enables, saves, pauses, runs one quiet check and persists", async () => {
	const opened = page!;
	const { browser, server } = opened;
	await opened.open(`/w/${await piWorkspace(opened)}?app=pi.coding.app`);
	await browser.settled("[data-projects-new]");
	await browser.click("[data-projects-new]");
	await browser.settled('input[aria-label="Project name"]');
	await browser.type('input[aria-label="Project name"]', "Pulse films");
	await browser.click('[data-sheet-frame] button[type="submit"]');
	await browser.settled("[data-projects-panel]");
	await browser.click('[data-projects-tab="pulse"]');
	await browser.settled("[data-projects-pulse]");

	// The tab sits between Files and Machines, and is chosen.
	assert.equal(
		await browser.evaluate(
			"[...document.querySelectorAll('[data-projects-tabs] [data-projects-tab]')].map((e) => e.textContent).join('|')",
		),
		"Threads|Context|Skills|Files|Pulse|Machines",
	);
	assert.equal(
		await browser.evaluate("document.querySelector('[data-projects-tab=\"pulse\"]').getAttribute('aria-pressed')"),
		"true",
	);
	// Off by default: no schedule, no history, no Check now, no Pause.
	assert.equal(
		await browser.evaluate("document.querySelector('[data-projects-pulse]').dataset.projectsPulseState"),
		"off",
	);
	assert.match(await browser.text("[data-projects-pulse-status]"), /Off/);
	assert.match(await browser.text("[data-projects-pulse-next]"), /Pulse is off/);
	await browser.wait("document.querySelector('[data-projects-pulse-empty]') !== null");
	assert.match(await browser.text("[data-projects-pulse-empty]"), /No checks yet/);
	assert.equal(await browser.evaluate('document.querySelector("[data-projects-pulse-now]") === null'), true);
	assert.equal(await browser.evaluate('document.querySelector("[data-projects-pulse-pause]") === null'), true);

	// Turn it on with a daily local time in a named zone and a note; save.
	await browser.click('[data-projects-pulse-enabled] [role="checkbox"]');
	await browser.wait(
		"document.querySelector('[data-projects-pulse-enabled] [role=\"checkbox\"]').getAttribute('aria-checked') === 'true'",
	);
	await setField("[data-projects-pulse-time]", "09:30");
	await setField("[data-projects-pulse-zone]", "Europe/Sofia");
	await setField("[data-projects-pulse-payload]", "Watch reviews and open questions");
	await browser.click("[data-projects-pulse-save]");
	await browser.wait("document.querySelector('[data-projects-pulse]').dataset.projectsPulseState === 'on'");
	await browser.wait("document.querySelector('[data-projects-pulse-next]').textContent.includes('Next check')");
	assert.match(await browser.text("[data-projects-pulse-next]"), /09:30/);
	assert.match(await browser.text("[data-projects-pulse-status]"), /On/);
	// Check now is offered while on; Pause too.
	await browser.settled("[data-projects-pulse-pause]");
	await browser.settled("[data-projects-pulse-now]");

	// Switching to the interval mode shows the interval and active-hours fields, and saves them.
	await setSelect("[data-projects-pulse-mode]", "interval");
	await browser.wait("document.querySelector('[data-projects-pulse-every]') !== null");
	await setField("[data-projects-pulse-every]", "45");
	await setField("[data-projects-pulse-from]", "09:00");
	await setField("[data-projects-pulse-to]", "17:00");
	await browser.click("[data-projects-pulse-save]");
	await browser.wait("document.querySelector('[data-projects-pulse-save]').disabled === true");
	await browser.wait("document.querySelector('[data-projects-pulse-next]').textContent.includes('Next check')");
	// Back to a daily time for the rest of the case.
	await setSelect("[data-projects-pulse-mode]", "daily");
	await setField("[data-projects-pulse-time]", "09:30");
	await browser.click("[data-projects-pulse-save]");
	await browser.wait("document.querySelector('[data-projects-pulse-save]').disabled === true");

	// Reload the page at the Pulse address: the stored settings come back.
	await browser.reload();
	await browser.settled("[data-projects-pulse]");
	assert.equal(
		await browser.evaluate("document.querySelector('[data-projects-pulse]').dataset.projectsPulseState"),
		"on",
	);
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-pulse-time]').value"), "09:30");
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-pulse-zone]').value"), "Europe/Sofia");
	assert.equal(
		await browser.evaluate("document.querySelector('[data-projects-pulse-payload]').value"),
		"Watch reviews and open questions",
	);

	// Check now asks for one check; the server's Pulse pass records the quiet baseline in the history.
	await browser.click("[data-projects-pulse-now]");
	await browser.wait("document.querySelector('[data-projects-pulse-next]').textContent.includes('A check is queued')");
	await server.host.root(async (ctx) => await pulsePass(ctx), context, { principal: { kind: "server" } });
	await browser.wait("document.querySelector('[data-projects-pulse-run=\"quiet\"]') !== null");
	const run = await browser.text('[data-projects-pulse-run="quiet"]');
	assert.match(run, /Quiet/);
	assert.match(run, /Check now/);
	assert.match(run, /threads/);
	assert.equal(await browser.evaluate('document.querySelector("[data-projects-pulse-empty]") === null'), true);
	// The manual check did not shift the regular schedule and nothing was sent: no notice appears.
	assert.match(await browser.text("[data-projects-pulse-next]"), /Next check/);
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-notice]') === null"), true);

	// Pause: no Check now, paused status; resume: back on with a next check.
	await browser.click("[data-projects-pulse-pause]");
	await browser.wait("document.querySelector('[data-projects-pulse]').dataset.projectsPulseState === 'paused'");
	assert.match(await browser.text("[data-projects-pulse-next]"), /Paused/);
	assert.equal(await browser.evaluate('document.querySelector("[data-projects-pulse-now]") === null'), true);
	await browser.click("[data-projects-pulse-pause]");
	await browser.wait("document.querySelector('[data-projects-pulse]').dataset.projectsPulseState === 'on'");
	await browser.wait("document.querySelector('[data-projects-pulse-next]').textContent.includes('Next check')");
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(server.errors, []);
});

/** The Pi workspace id of an opened page. */
async function piWorkspace(opened: OpenedPage): Promise<WorkspaceId> {
	return opened.server.host.root(
		async (ctx) => (await ctx.get(Workspace, { workspace: PI_WORKSPACE })).info.value.workspace,
		context,
	);
}

it("Pulse tab: a viewer reads the configuration, status and history with every control disabled", async () => {
	await page?.close(context);
	page = undefined;
	let viewerSession = "" as WorkspaceId;
	let viewerPi = "" as WorkspaceId;
	page = await openPage(
		{
			plugins: [copy.dir, TEST_MODEL_PROVIDER],
			as: async (srv, ctx) => {
				const own = await owner(srv, ctx);
				const things = await thingsStore(srv.host, ctx);
				viewerPi = things.pi;
				const made = await srv.host.root(
					async (c) =>
						makeWorkspace(
							await c.get(Things, {}),
							SessionWorkspace,
							{
								workspace: viewerPi,
								name: "Viewer session",
								input: {},
								by: { kind: "person", person: own.person },
							},
							c,
						),
					ctx,
				);
				viewerSession = made.workspace;
				const viewer = await person(srv, { name: "Vera Viewer", in: [viewerSession], role: "viewer" }, ctx);
				const project = await srv.host.root(
					async (c) => {
						const here = await c.get(Workspace, { workspace: viewerSession });
						return (await here.makeThing!({ kind: ProjectKind.name, name: "Viewer pulse", input: {} }, c)).thing;
					},
					ctx,
					{ principal: own },
				);
				// The owner turns Pulse on for this project with one recorded check, so the viewer sees a full tab.
				await srv.host.root(
					async (c) => {
						const ref = await c.get(ProjectKind.contract, { workspace: viewerSession, thing: project as never });
						try {
							const edit = withTicks(ref, "edit")!;
							await edit.setPulse!(
								{
									enabled: true,
									config: {
										mode: "daily",
										time: "08:15",
										everyMinutes: 30,
										activeFrom: "",
										activeTo: "",
										zone: "UTC",
										payload: "Owner's note",
									},
								},
								c,
							);
							const asked = await edit.runPulseNow!({ op: "seed" }, c);
							assert.equal(asked.created, true);
						} finally {
							ref.release();
						}
						await pulsePass(c, { now: Date.now() + 1_000 });
					},
					ctx,
					{ principal: own },
				);
				return viewer;
			},
			viewport: DESKTOP,
			colorScheme: "dark",
			ownServer: "the viewer pulse case builds its own copy",
		},
		context,
	);
	const opened = page!;
	const { browser, server } = opened;
	await knownConflicts(browser);
	await opened.open(
		`/w/${viewerPi}/${viewerSession}/-/~side/apo.project-orchestrator.threads/pulse?app=pi.coding.app`,
	);
	await browser.settled("[data-projects-pulse]");
	assert.equal(
		await browser.evaluate("document.querySelector('[data-projects-pulse]').dataset.projectsPulseState"),
		"on",
	);
	assert.match(await browser.text("[data-projects-pulse-next]"), /Next check/);
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-pulse-time]').value"), "08:15");
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-pulse-zone]').value"), "UTC");
	assert.equal(
		await browser.evaluate("document.querySelector('[data-projects-pulse-payload]').value"),
		"Owner's note",
	);
	// Every control is disabled and the read-only note is shown; no save, pause or check-now action is offered.
	const disabled = (await browser.evaluate(`(() => {
		const box = document.querySelector('[data-projects-pulse-enabled] [role="checkbox"]');
		const inputs = [...document.querySelectorAll('[data-projects-pulse] input, [data-projects-pulse] select, [data-projects-pulse] textarea')];
		const disabledInputs = inputs.filter((el) => el.disabled === true || el.getAttribute('aria-disabled') === 'true').length;
		const save = document.querySelector('[data-projects-pulse-save]');
		const pause = document.querySelector('[data-projects-pulse-pause]');
		const now = document.querySelector('[data-projects-pulse-now]');
		return {
			box: box === null || box.disabled === true || box.getAttribute('aria-disabled') === 'true',
			inputs: inputs.length,
			disabledInputs,
			save: save === null || save.disabled === true,
			pause: pause === null || pause.disabled === true,
			now: now === null || now.disabled === true,
		};
	})()`)) as {
		readonly box: boolean;
		readonly inputs: number;
		readonly disabledInputs: number;
		readonly save: boolean;
		readonly pause: boolean;
		readonly now: boolean;
	};
	assert.equal(disabled.box, true, "the switch is disabled for a viewer");
	assert.equal(disabled.inputs > 0, true);
	assert.equal(disabled.disabledInputs, disabled.inputs, "every input is disabled for a viewer");
	assert.equal(disabled.save, true);
	assert.equal(disabled.pause, true);
	assert.equal(disabled.now, true);
	assert.match(await browser.text("[data-projects-pulse]"), /Only project editors can change Pulse/);
	// The seeded check shows in the viewer's history too (read-only).
	await browser.wait("document.querySelector('[data-projects-pulse-run=\"quiet\"]') !== null");
	assert.match(await browser.text('[data-projects-pulse-run="quiet"]'), /Quiet/);
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(server.errors, []);
});
