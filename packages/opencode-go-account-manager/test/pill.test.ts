// Full-page test (openPage): the quota pill in the window's title bar, beside the account: the active key's remaining
// quota in its three windows, and a press opening the pool's Settings. A full page because the pill lives in the
// chrome's bar around every page, held by a real server.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { DESKTOP, type OpenedPage, openPage, owner, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { PoolKind } from "../contract.ts";
import { USAGE_URL } from "../quota.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** OpenCode Go's answer for the one test key: 5% used in 5h, 79% weekly, 51% monthly. */
const ANSWER = {
	usage: {
		rolling: { status: "ok", percent: 5, resetsAt: "2026-12-27T19:50:50.801Z" },
		weekly: { status: "ok", percent: 79, resetsAt: "2026-12-28T00:00:00.000Z" },
		monthly: { status: "ok", percent: 51, resetsAt: "2027-01-19T11:43:24.000Z" },
	},
};

const realFetch = globalThis.fetch;

/** Answers OpenCode Go's usage URL for the test key (anything else: 401) and passes other URLs through. */
async function standInFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
	const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
	if (url !== USAGE_URL) return realFetch(input, init);
	const key = new Headers(init?.headers).get("Authorization")?.replace(/^Bearer /, "") ?? "";
	if (key !== "oc_sk_one_1111") return new Response("{}", { status: 401 });
	return new Response(JSON.stringify(ANSWER), { headers: { "Content-Type": "application/json" } });
}

let page: OpenedPage;

before(async () => {
	globalThis.fetch = standInFetch as typeof fetch;
	page = await openPage({ plugins: [ROOT], as: (server, ctx) => owner(server, ctx), viewport: DESKTOP }, context);
	const store = await thingsStore(page.server.host, context);
	const pool = (await store.placesIn(store.pi, context)).find((row) => row.kind === PoolKind.name);
	assert.ok(pool, "the pool is seeded in Pi");
	const me = await owner(page.server, context);
	const client = await page.server.client(me, context);
	await client.root(async (ctx) => {
		const ref = await ctx.get(PoolKind.contract, { workspace: store.pi, thing: pool.thing });
		try {
			await ref.addKey!({ label: "Personal", key: "oc_sk_one_1111", account: "" }, ctx);
			await until(
				ref.keys!,
				(keys) => keys.length === 1 && keys[0]?.state === "ok",
				within("the key's first check", ctx),
			);
		} finally {
			ref.release();
		}
	}, context);
	await page.open("/");
});

after(async () => {
	await page.close(context);
	globalThis.fetch = realFetch;
});

it("shows the active key's quota beside the account in the title bar and opens the pool's Settings", async () => {
	// Wait for the pill in the bar: 95% left in 5h (at or above the default 50% so hidden), 21% this week (shown,
	// under 50%), 49% this month (always).
	await page.browser.wait(
		`document.querySelector("[data-quota-pill]")?.closest("[data-title-bar]") !== null && document.querySelectorAll("[data-quota-pill] [data-quota-window]").length === 2`,
	);
	const reading = await page.browser.evaluate<{
		rolling: boolean;
		weekly: string;
		monthly: string;
		state: string;
	}>(
		`(() => {
			const pill = document.querySelector("[data-quota-pill]");
			const text = (name) => pill.querySelector('[data-quota-window="' + name + '"]')?.textContent?.trim() ?? "";
			return {
				rolling: pill.querySelector('[data-quota-window="rolling"]') !== null,
				weekly: text("weekly"),
				monthly: text("monthly"),
				state: pill.getAttribute("data-quota-state") ?? "",
			};
		})()`,
	);
	assert.equal(reading.rolling, false, "the 5h window is hidden while comfortably above its threshold");
	assert.match(reading.weekly, /21%/);
	assert.match(reading.monthly, /49%/);
	assert.equal(reading.state, "ok");

	// A press opens the pool's Settings face.
	await page.browser.click("[data-quota-pill]");
	await page.browser.wait(`document.querySelector("[data-quota-settings]") !== null`);
	const title = await page.browser.text("[data-quota-settings]");
	assert.match(title, /API keys/);

	// A key's name is renamed in place: the pencil turns it into a field; Enter saves, the pencil comes back.
	await page.browser.click("[data-quota-rename]");
	await page.browser.wait(`document.querySelector("[data-quota-name-input]") !== null`);
	await page.browser.type("[data-quota-name-input]", "Work");
	await page.browser.type("[data-quota-account-input]", "work@example.com");
	await page.browser.enter();
	await page.browser.wait(`
		document.querySelector("[data-quota-name-input]") === null &&
		document.querySelector("[data-quota-settings] [data-quota-key]")?.textContent?.includes("Work") === true &&
		document.querySelector("[data-quota-settings] [data-quota-key]")?.textContent?.includes("work@example.com") === true
	`);

	// A renewal day picked from the row's menu draws the key's period bar and its days left.
	await page.browser.click("[data-quota-renew]");
	await page.browser.wait(`document.querySelector("[data-quota-day-menu]") !== null`);
	await page.browser.click('[data-quota-day="13"]');
	await page.browser.wait(`document.querySelector("[data-quota-cycle]") !== null`);
	const cycle = await page.browser.text("[data-quota-cycle]");
	assert.match(cycle, /\d+ of \d+ days left/);
	assert.equal(await page.browser.text("[data-quota-renew]").then((text) => /13/.test(text)), true);

	// A second press on the pill while the Settings show closes them again; a third opens them.
	await page.browser.click("[data-quota-pill]");
	await page.browser.wait(`document.querySelector("[data-quota-settings]") === null`);
	await page.browser.click("[data-quota-pill]");
	await page.browser.wait(`document.querySelector("[data-quota-settings]") !== null`);

	// A key that is not in use is picked with two presses: the first marks it (pending), the second forces it as the
	// manual choice.
	await page.browser.click('[data-quota-settings] [data-quota-select="pick"]');
	await page.browser.wait(`document.querySelector("[data-quota-settings] [data-quota-pending]") !== null`);
	await page.browser.click('[data-quota-settings] [data-quota-select="confirm"]');
	await page.browser.wait(`
		document.querySelector("[data-quota-settings] [data-quota-pending]") === null &&
		document.querySelector("[data-quota-manual-row]")?.textContent?.includes("Work") === true
	`);
	assert.match(await page.browser.text("[data-quota-manual-row]"), /until/);

	// "Show 5h below" set to Always puts the 5h window back in the pill.
	await page.browser.click("[data-quota-show-rolling]");
	await page.browser.wait(
		`[...document.querySelectorAll('[role="menuitemradio"], [role="menuitem"]')].some((item) => item.textContent?.trim() === "Always")`,
	);
	await page.browser.evaluate(
		`(() => {
			const item = [...document.querySelectorAll('[role="menuitemradio"], [role="menuitem"]')].find((el) => el.textContent?.trim() === "Always");
			item?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		})()`,
	);
	await page.browser.wait(`document.querySelector('[data-quota-pill] [data-quota-window="rolling"]') !== null`);
	assert.match(await page.browser.text('[data-quota-pill] [data-quota-window="rolling"]'), /95%/);
});
