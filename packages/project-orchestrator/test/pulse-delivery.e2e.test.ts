import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	PI_WORKSPACE,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { DESKTOP, openPage, owner, TEST_MODEL_PROVIDER, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { ProjectKind } from "../contract.ts";
import { PulseCards, type PulseHistory } from "../src/pulse/cards-contract.ts";
import type { PulseGoal } from "../src/pulse/evaluate.ts";
import { knownConflicts } from "./card-conflicts.ts";
import { pluginCopy } from "./plugin-copy.ts";

const pull = "https://github.com/acme/film/pull/42";
const merged = { kind: "pull-state", state: "merged", url: pull } as const;

it("runs the orchestrator once for Active completion; Silent and Active previews never wake it", async (test) => {
	const copy = await pluginCopy();
	const fake = await mkdtemp(join(tmpdir(), "pulse-delivery-evidence-"));
	const path = process.env.PATH;
	process.env.PATH = [fake, path].filter(Boolean).join(delimiter);
	test.after(async () => {
		if (path === undefined) delete process.env.PATH;
		else process.env.PATH = path;
		await Promise.all([copy.remove(), rm(fake, { recursive: true, force: true })]);
	});
	await writeFile(
		join(fake, "gh"),
		`#!/bin/sh
printf '%s\\n' '{"state":"MERGED","isDraft":false,"title":"Untrusted pull title","statusCheckRollup":[]}'
`,
		{ mode: 0o700 },
	);
	const page = await openPage(
		{ plugins: [copy.dir, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP, ownServer: "Pulse delivery" },
		context,
	);
	test.after(() => page.close(context));
	const { browser, server } = page;
	await knownConflicts(browser);
	const pi = await server.host.root(async (ctx) => {
		const ref = await ctx.get(Workspace, { workspace: PI_WORKSPACE });
		try {
			return ref.info.value.workspace;
		} finally {
			ref.release();
		}
	}, context);
	await testModelProvider(
		server,
		{
			workspace: pi,
			by: page.as,
			script: ["Ready for Pulse.", "The orchestrator handled the Pulse handoff.", "Duplicate wake."],
		},
		context,
	);
	await page.open(`/w/${pi}?app=pi.coding.app`);
	await browser.click("[data-projects-new]");
	await browser.type('input[aria-label="Project name"]', "Pulse delivery test");
	await browser.click('[data-sheet-frame] button[type="submit"]');
	await browser.settled("[data-projects-panel]");
	await browser.type('[data-coding-session] [contenteditable="true"]', "Be ready for a Pulse check.");
	await browser.enter();
	await browser.wait(
		`document.querySelector('[data-transcript-answer="final"]')?.textContent.includes('Ready for Pulse.')`,
	);
	const workspace = await browser.evaluate<WorkspaceId>("location.pathname.split('/')[3]");
	const project = await server.host.root(async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace, kind: ProjectKind.name, from: "" });
		try {
			const listed = await until(things.list, (value) => value !== undefined, ctx);
			const row = listed.rows.find(({ from }) => from === null);
			assert.ok(row);
			const project = idOf(ProjectKind, row);
			assert.ok(project);
			const ref = await ctx.get(ProjectKind.contract, { workspace, thing: project });
			try {
				const write = withTicks(ref, "write");
				assert.ok(write);
				await write.addPulls({ conversation: "1" as ConversationKey, pulls: [pull] }, ctx);
				await write.refreshPulls({}, ctx);
			} finally {
				ref.release();
			}
			return project;
		} finally {
			things.release();
		}
	}, context);
	const waitRun = async (card: string, match: (receipt: PulseHistory[number]) => boolean) => {
		const deadline = Date.now() + 6_000;
		for (;;) {
			const runs = await server.host.root(
				async (ctx) => {
					const remote = await ctx.get(PulseCards, { workspace, project });
					try {
						return await remote.history({ card }, ctx);
					} finally {
						remote.release();
					}
				},
				context,
				{ principal: page.as },
			);
			if (runs.some(match)) return runs;
			assert.ok(Date.now() < deadline, JSON.stringify(runs));
			await delay(25);
		}
	};
	const cards = await server.host.root(
		async (ctx) => {
			const remote = await ctx.get(PulseCards, { workspace, project });
			try {
				const schedule = { kind: "repeat", zone: "UTC", amount: 5, unit: "minute", mode: "standard" } as const;
				const goal: PulseGoal = {
					instruction: "Check the release",
					condition: merged,
					review: [],
					completion: [{ instruction: "The PR merged", condition: merged }],
				};
				const silent = await remote.save(
					{
						kind: "create",
						name: "Silent",
						handoff: true,
						schedule,
						goal: { ...goal, condition: { ...merged, state: "open" }, completion: [] },
					},
					ctx,
				);
				const active = await remote.save({ kind: "create", name: "Active", handoff: true, schedule, goal }, ctx);
				assert.ok(silent && active);
				assert.equal(await remote.setEnabled({ enabled: true }, ctx), true);
				const revision = await remote.arm(silent, ctx);
				assert.ok(revision);
				assert.ok(await remote.checkNow({ card: silent.card, revision }, ctx));
				assert.ok(await remote.checkNow(active, ctx));
				return { active, silent };
			} finally {
				remote.release();
			}
		},
		context,
		{ principal: page.as },
	);
	const [silent] = await waitRun(cards.silent.card, (row) => row.outcome === "silent");
	const [preview] = await waitRun(cards.active.card, (row) => row.outcome === "active" && row.preview === true);
	assert.equal(silent?.delivery, undefined);
	assert.equal(preview?.delivery, undefined);
	assert.equal(await browser.evaluate(`document.querySelectorAll('[data-transcript-answer="final"]').length`), 1);
	await server.host.root(
		async (ctx) => {
			const remote = await ctx.get(PulseCards, { workspace, project });
			try {
				const revision = await remote.arm(cards.active, ctx);
				assert.ok(revision);
				assert.ok(await remote.checkNow({ card: cards.active.card, revision }, ctx));
			} finally {
				remote.release();
			}
		},
		context,
		{ principal: page.as },
	);
	await waitRun(cards.active.card, (row) => row.outcome === "active" && row.delivery === "admitted");
	await browser.wait(
		`document.querySelectorAll('[data-transcript-answer="final"]').length === 2 && document.body.textContent.includes('The orchestrator handled the Pulse handoff.')`,
	);
	assert.equal(await browser.evaluate(`document.body.textContent.split('Pulse result is Active for').length - 1`), 1);
	assert.doesNotMatch(await browser.text("[data-coding-session]"), /Untrusted pull title|Duplicate wake/);
	await server.host.root(
		async (ctx) => {
			const remote = await ctx.get(PulseCards, { workspace, project });
			try {
				const row = (await remote.list({}, ctx)).cards.find(({ card }) => card === cards.active.card);
				assert.equal(row?.paused, "completed");
				assert.equal(row.slotAt, 0);
			} finally {
				remote.release();
			}
		},
		context,
		{ principal: page.as },
	);
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(server.errors, []);
});
