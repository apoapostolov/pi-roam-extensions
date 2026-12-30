// The Pulse tab in the real app: it sits between Files and Machines, is off by default, and its on/off switch sits
// against the head's two short lines. An editor adds pulse cards (a name, a daily or interval frequency or the cron
// switch, a time zone and an optional instruction), edits and removes them, pauses and resumes, and runs one card's
// check now; the history lists each check with its pulse's name, the run and the result — with no message, wake or
// badge anywhere — and everything persists across a reload. A viewer reads the tab with no controls at all.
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

/** Clicks the control matching `selector` inside the `index`-th pulse card. */
const clickInCard = (index: number, selector: string) =>
	page!.browser.evaluate(`(() => {
		const card = document.querySelectorAll('[data-projects-pulse-card]')[${index}];
		card.querySelector(${JSON.stringify(selector)}).click();
	})()`);

const cardText = async (index: number): Promise<string> =>
	String(
		await page!.browser.evaluate(
			`document.querySelectorAll('[data-projects-pulse-card]')[${index}]?.textContent ?? ""`,
		),
	);

it("Pulse tab: off by default, switch in the head, cards added, edited, removed, cron switch, check now, pause, persisted", async () => {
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
	// Off by default: the head holds the title, two short lines and a switch (a switch, not a checkbox).
	assert.equal(
		await browser.evaluate("document.querySelector('[data-projects-pulse]').dataset.projectsPulseState"),
		"off",
	);
	assert.match(await browser.text("[data-projects-pulse-status]"), /Off/);
	const head = (await browser.evaluate(`(() => {
		const box = document.querySelector('[data-projects-pulse-enabled]');
		const head = document.querySelector('[data-projects-pulse-head]');
		return {
			role: box.getAttribute('role'),
			checked: box.getAttribute('aria-checked'),
			lines: head.querySelectorAll('[data-projects-pulse-head] p, [data-projects-pulse-head] [class*="hint"]').length,
			inHead: head.contains(box),
		};
	})()`)) as { readonly role: string; readonly checked: string; readonly inHead: boolean };
	assert.equal(head.role, "switch", "the on/off control is a switch");
	assert.equal(head.checked, "false");
	assert.equal(head.inHead, true, "the switch sits against the head's lines");
	assert.match(await browser.text("[data-projects-pulse]"), /Checks this project's state on a schedule/);
	await browser.wait("document.querySelector('[data-projects-pulse-empty]') !== null");
	assert.match(await browser.text("[data-projects-pulse-empty]"), /No pulses yet/);
	assert.match(await browser.text("[data-projects-pulse-history-empty]"), /No checks yet/);
	assert.equal(await browser.evaluate('document.querySelector("[data-projects-pulse-now]") === null'), true);
	assert.equal(await browser.evaluate('document.querySelector("[data-projects-pulse-pause]") === null'), true);

	// The switch turns Pulse on at once (no Save button for it).
	await browser.click("[data-projects-pulse-enabled]");
	await browser.wait("document.querySelector('[data-projects-pulse]').dataset.projectsPulseState === 'on'");
	assert.match(await browser.text("[data-projects-pulse-status]"), /On · 0 pulses/);
	await browser.settled("[data-projects-pulse-add]");

	// Add a daily pulse card: name, time, zone and an optional instruction.
	await browser.click("[data-projects-pulse-add]");
	await browser.settled("[data-projects-pulse-form]");
	await setField("[data-projects-pulse-name]", "Morning review");
	await setField("[data-projects-pulse-time]", "09:30");
	await setField("[data-projects-pulse-zone]", "Europe/Sofia");
	await setField("[data-projects-pulse-payload]", "Watch reviews and open questions");
	await browser.click("[data-projects-pulse-save]");
	await browser.wait("document.querySelector('[data-projects-pulse-form]') === null");
	await browser.wait("document.querySelectorAll('[data-projects-pulse-card]').length === 1");
	assert.match(await cardText(0), /Morning review/);
	assert.match(await cardText(0), /Daily at 09:30 · Europe\/Sofia/);
	assert.match(await cardText(0), /Next check/);
	assert.match(await cardText(0), /Watch reviews and open questions/);
	await browser.wait("document.querySelector('[data-projects-pulse-now]') !== null");

	// Add a second card in cron mode: the cron switch swaps the frequency fields for a five-field expression.
	await browser.click("[data-projects-pulse-add]");
	await browser.settled("[data-projects-pulse-form]");
	await setField("[data-projects-pulse-name]", "Workdays");
	assert.equal(await browser.evaluate('document.querySelector("[data-projects-pulse-mode]") !== null'), true);
	assert.equal(await browser.evaluate('document.querySelector("[data-projects-pulse-cron]") === null'), true);
	const cronSwitch = await browser.evaluate(
		"document.querySelector('[data-projects-pulse-cron-toggle]').getAttribute('role')",
	);
	assert.equal(cronSwitch, "switch", "the cron toggle is a switch");
	await browser.click("[data-projects-pulse-cron-toggle]");
	await browser.wait("document.querySelector('[data-projects-pulse-cron]') !== null");
	assert.equal(await browser.evaluate('document.querySelector("[data-projects-pulse-mode]") === null'), true);
	await setField("[data-projects-pulse-cron]", "*/15 9-17 * * 1-5");
	await setField("[data-projects-pulse-zone]", "UTC");
	await browser.click("[data-projects-pulse-save]");
	await browser.wait("document.querySelectorAll('[data-projects-pulse-card]').length === 2");
	assert.match(await cardText(1), /Workdays/);
	assert.match(await cardText(1), /Cron \*\/15 9-17 \* \* 1-5 · UTC/);
	assert.match(await cardText(1), /Next check/);

	// The frequency dropdown switches a card to the interval fields and saves them.
	await clickInCard(0, "[data-projects-pulse-edit]");
	await browser.settled("[data-projects-pulse-form]");
	await setSelect("[data-projects-pulse-mode]", "interval");
	await browser.wait("document.querySelector('[data-projects-pulse-every]') !== null");
	await setField("[data-projects-pulse-every]", "45");
	await setField("[data-projects-pulse-from]", "09:00");
	await setField("[data-projects-pulse-to]", "17:00");
	await browser.click("[data-projects-pulse-save]");
	await browser.wait("document.querySelector('[data-projects-pulse-form]') === null");
	assert.match(await cardText(0), /Every 45 min · 09:00–17:00 · Europe\/Sofia/);
	// Back to a daily time for the rest of the case.
	await clickInCard(0, "[data-projects-pulse-edit]");
	await browser.settled("[data-projects-pulse-form]");
	await setSelect("[data-projects-pulse-mode]", "daily");
	await setField("[data-projects-pulse-time]", "09:30");
	await browser.click("[data-projects-pulse-save]");
	await browser.wait("document.querySelector('[data-projects-pulse-form]') === null");

	// Reload the page at the Pulse address: the stored cards come back.
	await browser.reload();
	await browser.settled("[data-projects-pulse]");
	assert.equal(
		await browser.evaluate("document.querySelector('[data-projects-pulse]').dataset.projectsPulseState"),
		"on",
	);
	assert.equal(await browser.evaluate("document.querySelectorAll('[data-projects-pulse-card]').length"), 2);
	assert.match(await cardText(0), /Daily at 09:30 · Europe\/Sofia/);
	assert.match(await cardText(0), /Watch reviews and open questions/);
	assert.match(await cardText(1), /Cron \*\/15 9-17 \* \* 1-5 · UTC/);

	// Check now on the first card: the card shows it queued; the pass records the quiet baseline in the history,
	// where the row names the pulse, the run and the result.
	await clickInCard(0, "[data-projects-pulse-now]");
	await browser.wait("document.querySelector('[data-projects-pulse-card-queued]') !== null");
	assert.match(await cardText(0), /A check is queued/);
	await server.host.root(async (ctx) => await pulsePass(ctx), context, { principal: { kind: "server" } });
	await browser.wait("document.querySelector('[data-projects-pulse-run=\"quiet\"]') !== null");
	const run = await browser.text('[data-projects-pulse-run="quiet"]');
	assert.match(run, /Morning review/, "the history row names the pulse");
	assert.match(run, /Check now/, "the run says how it ran");
	assert.match(run, /Silent/, "a quiet check reads Silent");
	assert.match(run, /threads/);
	assert.equal(
		await browser.evaluate(
			"document.querySelector('[data-projects-pulse-run=\"quiet\"] [data-projects-pulse-run-name]').textContent",
		),
		"Morning review",
	);
	assert.equal(
		await browser.evaluate(
			"document.querySelector('[data-projects-pulse-run=\"quiet\"] [data-projects-pulse-outcome]').textContent",
		),
		"Silent",
	);
	assert.equal(await browser.evaluate('document.querySelector("[data-projects-pulse-history-empty]") === null'), true);
	// The manual check did not shift the regular schedule and nothing was sent: no notice appears.
	assert.match(await cardText(0), /Next check/);
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-notice]') === null"), true);

	// Removing the second card leaves the first (and its history) alone.
	await clickInCard(1, "[data-projects-pulse-remove]");
	await browser.wait("document.querySelectorAll('[data-projects-pulse-card]').length === 1");
	assert.match(await cardText(0), /Morning review/);
	await browser.wait("document.querySelector('[data-projects-pulse-run=\"quiet\"]') !== null");

	// Pause: no Check now, paused status on the cards; resume: back on with a next check.
	await browser.click("[data-projects-pulse-pause]");
	await browser.wait("document.querySelector('[data-projects-pulse]').dataset.projectsPulseState === 'paused'");
	assert.match(await cardText(0), /Paused: no automatic checks/);
	assert.equal(await browser.evaluate('document.querySelector("[data-projects-pulse-now]") === null'), true);
	await browser.click("[data-projects-pulse-pause]");
	await browser.wait("document.querySelector('[data-projects-pulse]').dataset.projectsPulseState === 'on'");
	await browser.wait("document.querySelector('[data-projects-pulse-now]') !== null");
	assert.match(await cardText(0), /Next check/);
	// The switch turns Pulse off again, and the card stays with its history.
	await browser.click("[data-projects-pulse-enabled]");
	await browser.wait("document.querySelector('[data-projects-pulse]').dataset.projectsPulseState === 'off'");
	assert.match(await cardText(0), /Pulse is off/);
	assert.equal(await browser.evaluate("document.querySelectorAll('[data-projects-pulse-card]').length"), 1);
	await browser.wait("document.querySelector('[data-projects-pulse-run=\"quiet\"]') !== null");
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

it("Pulse tab: a viewer reads the cards, status and history with no controls at all", async () => {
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
				// The owner turns Pulse on for this project with one pulse card and one recorded check.
				await srv.host.root(
					async (c) => {
						const ref = await c.get(ProjectKind.contract, { workspace: viewerSession, thing: project as never });
						try {
							const edit = withTicks(ref, "edit")!;
							await edit.setPulse!({ enabled: true }, c);
							const added = await edit.addPulseCard!(
								{
									name: "Morning",
									schedule: {
										mode: "daily",
										time: "08:15",
										everyMinutes: 30,
										activeFrom: "",
										activeTo: "",
										cron: "",
										zone: "UTC",
									},
									instruction: "Owner's note",
								},
								c,
							);
							const asked = await edit.runPulseNow!({ card: added.id, op: "seed" }, c);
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
	assert.match(await browser.text("[data-projects-pulse-status]"), /On · 1 pulse/);
	assert.equal(await browser.evaluate("document.querySelectorAll('[data-projects-pulse-card]').length"), 1);
	assert.match(await cardText(0), /Morning/);
	assert.match(await cardText(0), /Daily at 08:15 · UTC/);
	assert.match(await cardText(0), /Next check/);
	assert.match(await cardText(0), /Owner's note/);
	// Every control is disabled or absent and the read-only note is shown: the switch is disabled, there are no forms,
	// no inputs, no buttons.
	const controls = (await browser.evaluate(`(() => {
		const root = document.querySelector('[data-projects-pulse]');
		const box = root.querySelector('[data-projects-pulse-enabled]');
		const cards = root.querySelector('[data-projects-pulse-cards]');
		return {
			disabledSwitch: box !== null && (box.disabled === true || box.getAttribute('aria-disabled') === 'true'),
			cardInputs: cards.querySelectorAll('input, select, textarea').length,
			cardButtons: cards.querySelectorAll('button').length,
			enabledSwitches: [...root.querySelectorAll('[role="switch"]')].filter(
				(el) => el.disabled !== true && el.getAttribute('aria-disabled') !== 'true',
			).length,
			forms: root.querySelectorAll('[data-projects-pulse-form]').length,
			add: root.querySelectorAll('[data-projects-pulse-add]').length,
		};
	})()`)) as {
		readonly disabledSwitch: boolean;
		readonly cardInputs: number;
		readonly cardButtons: number;
		readonly enabledSwitches: number;
		readonly forms: number;
		readonly add: number;
	};
	assert.equal(controls.disabledSwitch, true, "the switch is disabled for a viewer");
	assert.equal(controls.cardInputs, 0, "no form inputs are drawn for a viewer");
	assert.equal(controls.cardButtons, 0, "no card actions are drawn for a viewer");
	assert.equal(controls.forms, 0);
	assert.equal(controls.enabledSwitches, 0, "no enabled switch is drawn for a viewer");
	assert.equal(controls.add, 0, "no Add pulse button is drawn for a viewer");
	assert.match(await browser.text("[data-projects-pulse]"), /Only project editors can change Pulse/);
	// The seeded check shows in the viewer's history too (read-only), named after its pulse.
	await browser.wait("document.querySelector('[data-projects-pulse-run=\"quiet\"]') !== null");
	const run = await browser.text('[data-projects-pulse-run="quiet"]');
	assert.match(run, /Morning/);
	assert.match(run, /Check now/);
	assert.match(run, /Silent/);
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(server.errors, []);
});
