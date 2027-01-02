// The settings in a real browser, on a phone and on a desktop; with SHOTS=<folder> each is also pictured.
// Runs with PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN (test/run.sh sets both).

import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { type Context, BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { openPage, owner, type TestServer, targetPath, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { ReminderKind } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SHOTS = process.env.SHOTS;

/** The machine's owner, under a name of the test's own: the pictures show it. */
async function named(server: TestServer, ctx: Context) {
	const me = await owner(server, ctx);
	const name = "Apo";
	await (await thingsStore(server.host, ctx)).renamePerson({ person: me.person, name }, ctx);
	return { ...me, name };
}

const PHONE = { width: 402, height: 860, phone: true };
const DESKTOP = { width: 1280, height: 960, phone: false };

for (const [look, viewport, colorScheme] of [
	["phone-light", PHONE, "light"],
	["phone-dark", PHONE, "dark"],
	["desktop-light", DESKTOP, "light"],
	["desktop-dark", DESKTOP, "dark"],
] as const) {
	it(`shows and changes the settings on a ${look}`, { skip: process.env.PI_ROAM_BROWSER_TESTS !== "1" }, async () => {
		const page = await openPage({ plugins: [ROOT], as: named, viewport, colorScheme }, context);
		try {
			const { browser, server } = page;
			const [pi, thing] = await server.host.root(async (ctx) => {
				const one = await ctx.get(OneThing, { kind: ReminderKind.name });
				const made = await until(one.thing, (id) => id !== "", within("the reminder", ctx));
				return [await (await ctx.get(Things, {})).pi({}, ctx), made] as const;
			}, context);
			const open = async () => {
				await page.open(`/w/${pi}/t/${thing}`);
				await browser.wait('document.querySelector("[data-reminder-settings]") !== null');
			};
			const pictured = async (name: string) => {
				await browser.evaluate("document.fonts.ready.then(() => true)");
				await new Promise((done) => setTimeout(done, 400));
				if (SHOTS !== undefined) await browser.screenshot(`${SHOTS}/${look}${name}.png`);
			};
			const says = (bar: string, words: string) =>
				browser.wait(
					`document.querySelector("[data-reminder-bar=${bar}] [data-reminder-say]")?.textContent.startsWith("${words}")`,
				);
			await open();
			await pictured("");
			const seen = await browser.evaluate<{ sideways: number; presets: number[] }>(`(() => {
				const screen = document.querySelector("[data-reminder-settings]");
				return {
					sideways: Math.max(document.documentElement.scrollWidth - innerWidth, screen.scrollWidth - screen.clientWidth),
					presets: [...screen.querySelectorAll("[data-reminder-preset]")].map((each) => each.getBoundingClientRect().height),
				};
			})()`);
			assert.equal(seen.sideways, 0);
			assert.ok(
				seen.presets.length === 3 && seen.presets.every((height) => height >= (viewport.phone ? 44 : 24)),
				`${seen.presets}`,
			);
			// By a mouse or a finger: the handle of the first reminder a tenth of the window to the right, the step stays.
			const grip = "[data-reminder-bar=large] [data-reminder-grip=first]";
			await browser.evaluate(`document.querySelector('${grip}').scrollIntoView({ block: "center" })`);
			const from = await browser.box(grip);
			const width = await browser.evaluate<number>(
				`document.querySelector('${grip}').parentElement.getBoundingClientRect().width`,
			);
			const [x, y] = [from.x + from.width / 2, from.y + from.height / 2];
			// A little off the handle, within the 44px of a finger.
			if (viewport.phone) await browser.swipe(x - 18, y, x - 18 + width / 10, y);
			else await browser.drag(grip, x + width / 10, y);
			await says("large", "First at 350K, then every 50K. 13 reminders");
			// By the keyboard: the second handle, one step of the grid.
			await browser.evaluate(
				`document.querySelector("[data-reminder-bar=large] [data-reminder-handle=step]").focus()`,
			);
			for (const type of ["keyDown", "keyUp"])
				await browser.call("Input.dispatchKeyEvent", {
					type,
					key: "ArrowRight",
					code: "ArrowRight",
					windowsVirtualKeyCode: 39,
				});
			await says("large", "First at 350K, then every 60K.");
			await pictured("-moved");
			await new Promise((done) => setTimeout(done, 1000));
			await open();
			await says("large", "First at 350K, then every 60K.");
			// The two handles nearly on one spot: each is still taken by itself.
			const key = async (name: string, code: number) => {
				for (const type of ["keyDown", "keyUp"])
					await browser.call("Input.dispatchKeyEvent", {
						type,
						key: name,
						code: name,
						windowsVirtualKeyCode: code,
					});
			};
			await browser.evaluate(
				`document.querySelector("[data-reminder-bar=large] [data-reminder-handle=step]").focus()`,
			);
			await key("Home", 36);
			await says("large", "First at 350K, then every 10K.");
			const pull = async (name: "first" | "step", by: number) => {
				const at = `[data-reminder-bar=large] [data-reminder-grip=${name}]`;
				await browser.evaluate(`document.querySelector('${at}').scrollIntoView({ block: "center" })`);
				const box = await browser.box(at);
				const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
				if (viewport.phone) await browser.swipe(x, y, x + by * width, y);
				else await browser.drag(at, x + by * width, y);
			};
			await pictured("-near");
			await pull("first", -0.1);
			await says("large", "First at 250K, then every 10K.");
			await pull("step", 0.04);
			await says("large", "First at 250K, then every 50K.");
			await pull("first", 0.1);
			await says("large", "First at 350K, then every 50K.");
			await pull("step", 0.1);
			await says("large", "First at 350K, then every 150K.");
			await browser.click("[data-reminder-preset=balanced]");
			await says("large", "First at 250K, then every 50K.");
			await browser.wait('document.querySelector("[data-reminder-settings]").getAttribute("aria-busy") === "false"');
			await browser.evaluate('document.querySelector("[data-reminder-message]").scrollIntoView({ block: "end" })');
			await pictured("-below");
			await browser.click("[data-reminder-handoff]");
			const self = '[role=option][data-reminder-choice="self"]';
			await browser.wait(`document.querySelector('${self}') !== null`);
			await new Promise((done) => setTimeout(done, 400));
			if (SHOTS !== undefined) await browser.screenshot(`${SHOTS}/${look}-choice.png`);
			await browser.click(self);
			const chosen = 'document.querySelector("[data-reminder-handoff]")?.textContent === "Hands off by itself"';
			await browser.wait(chosen);
			await open();
			await browser.wait(chosen);
			await browser.click("[data-reminder-on]");
			await browser.wait('document.querySelector("[data-reminder-handle=first]").disabled');
			await page.open(`/w/${pi}/t/${thing}`);
			await browser.wait('document.querySelector("[data-reminder-handle=first]")?.disabled === true');
			await pictured("-off");
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
		}
	});
}

it(
	"sets one of its own for a project and for a session, from the one above",
	{
		skip: process.env.PI_ROAM_BROWSER_TESTS !== "1",
	},
	async () => {
		const viewport = { width: 1040, height: 1040, phone: false };
		const page = await openPage({ plugins: [ROOT], as: named, viewport, colorScheme: "light" }, context);
		try {
			const { browser, server } = page;
			const [pi, project, session, thing] = await server.host.root(async (ctx) => {
				const things = await ctx.get(Things, {});
				const pi = await things.pi({}, ctx);
				const by = { kind: "person", person: page.as.person } as const;
				const site = { workspace: pi, name: "Site", input: { folder: ROOT as never }, by };
				const { workspace: project } = await makeWorkspace(things, Project, site, ctx);
				const talk = { workspace: project, name: "Talk", input: {}, by };
				const { workspace: session } = await makeWorkspace(things, SessionWorkspace, talk as never, ctx);
				const one = await ctx.get(OneThing, { kind: ReminderKind.name });
				const thing = await until(one.thing, (id) => id !== "", within("the reminder", ctx));
				return [pi, project, session, thing] as const;
			}, context);
			const pictured = async (name: string) => {
				await browser.evaluate("document.fonts.ready.then(() => true)");
				await new Promise((done) => setTimeout(done, 500));
				if (SHOTS !== undefined) await browser.screenshot(`${SHOTS}/${name}.png`);
			};
			await page.open(`/w/${pi}/t/${thing}`);
			await browser.wait('document.querySelector("[data-reminder-settings]") !== null');
			await pictured("settings");
			const row = (words: string) =>
				browser.wait(
					`[...document.querySelectorAll("main li, main [role=listitem], main div")].some((each) => each.innerText.replace(/\\s+/g, " ").trim() === "${words}")`,
				);
			const press = async (words: string) => {
				const found = `[...document.querySelectorAll("[role=dialog] button")].filter((each) => each.innerText.trim() === "${words}").at(-1)`;
				await browser.wait(`${found} !== undefined`);
				await browser.evaluate(`${found}.setAttribute("data-press", "${words}")`);
				await browser.settled(`[data-press="${words}"]`);
				await browser.click(`[data-press="${words}"]`);
			};
			for (const [name, path, workspace, from] of [
				["project", [pi, project], project, "Global"],
				["session", [pi, project, session], session, "Site"],
			] as const) {
				await page.open(targetPath(path, { kind: "workspace", workspace }, { kind: "settings" }));
				await row(`Context Reminder (from ${from})`);
				await browser.click('button[aria-label="Actions for Context Reminder"]');
				await press("Override here");
				await browser.wait('document.querySelector("[data-reminder-preset=early]") !== null');
				await browser.click("[data-reminder-preset=early]");
				await pictured(name);
				await press("Make");
				await row("Context Reminder");
			}
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
		}
	},
);
