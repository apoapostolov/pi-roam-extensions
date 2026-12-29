// The "Enter and Option+Enter" option in a real Pi Roam page on a real server: while the agent works, with Pi Roam's
// own roles a composer's Enter steers the run and Option+Enter queues the message after it; with the option swapped
// (live, with the page open) Enter queues and Option+Enter steers. The Send menu over the send button (a right click)
// carries Pi Roam's fixed key hints, Steer on Enter and Queue on Option+Enter: while swapped its two hints cross too,
// and Pi Roam's own come back with the default. Every key press is a real browser key event on the composer's field.

import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	sessionOf,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { CaretakerSettingsKind } from "../contract.ts";
import { PERSON_KEYS_KEY } from "../send-keys.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let page: OpenedPage;
let pi = "" as WorkspaceId;
let who: PagePerson;
let client: Awaited<ReturnType<TestServer["client"]>>;

/** What the model answers, in order, for the two runs (the sleeps keep each run working while the keys are pressed). */
const SCRIPT = [
	callAnswer("bash", { command: "sleep 6" }),
	"After steer.",
	"After follow.",
	callAnswer("bash", { command: "sleep 7" }),
	"After swapped steer.",
	"After swapped follow.",
];

before(async () => {
	page = await openPage(
		{ plugins: [ROOT, TEST_MODEL_PROVIDER], as: (server, ctx) => owner(server, ctx), viewport: DESKTOP },
		context,
	);
	who = await owner(page.server, context);
	client = await page.server.client(who, context);
	pi = await page.server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const provider = await testModelProvider(page.server, { workspace: pi, by: who, script: SCRIPT }, context);
	const model: ModelChoice = { provider, model: ids.model("faux-1"), thinking: "off" };
	const session = await page.server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const args = {
			workspace: pi,
			name: "Agent",
			input: { model, location: null },
			by: { kind: "person", person: who.person } as const,
		};
		return sessionOf((await makeWorkspace(things, SessionWorkspace, args, ctx)).workspace);
	}, context);
	await page.browser.open(`http://127.0.0.1:${page.server.port}/w/${pi}/${session}`);
	await page.browser.wait("document.querySelector('[data-composer-send]') !== null");
	await page.browser.wait("document.querySelector('[data-message]') !== null");
});

after(async () => {
	await page?.close(context);
});

/** Sets Caretaker's send keys option on the seeded settings thing, as its Settings part writes it. */
async function setSendKeys(sendKeys: "default" | "swapped"): Promise<void> {
	await page.server.host.root(
		async (ctx) => {
			const one = await ctx.get(OneThing, { kind: CaretakerSettingsKind.name });
			const id = await until(one.thing, (value) => value !== "", ctx);
			one.release();
			const edit = withTicks(await ctx.get(CaretakerSettingsKind.contract, { workspace: pi, thing: id }), "edit");
			assert.ok(edit !== undefined);
			await edit.setSendKeys({ sendKeys }, ctx);
		},
		context,
		{ principal: who },
	);
}

/** The signed-in person's key changes as their `pi.commands.keys` preference holds them now. */
async function keyChanges(test: (changes: Record<string, unknown>) => boolean): Promise<void> {
	await client.root(async (ctx) => {
		const pref = await ctx.get(MyPreferences, { key: PERSON_KEYS_KEY });
		try {
			await until(
				pref.current,
				(current) => test(current.value as Record<string, unknown>),
				within("the person's keys", ctx),
			);
		} finally {
			pref.release();
		}
	}, context);
}

/** Whether the preference's changes have Send on alt+enter and Queue on enter (`swapped`) or Pi Roam's own entries. */
function asksSwapped(changes: Record<string, unknown>, swapped: boolean): boolean {
	const send = changes["pi.transcript.send"] as { add?: string[]; remove?: string[] } | undefined;
	const queue = changes["pi.transcript.queue"] as { add?: string[]; remove?: string[] } | undefined;
	if (!swapped) return send === undefined && queue === undefined;
	return (
		send?.add?.includes("alt+enter") === true &&
		send?.remove?.includes("enter") === true &&
		queue?.add?.includes("enter") === true &&
		queue?.remove?.includes("alt+enter") === true
	);
}

/** Types `text` into the composer's field and presses Enter, with Option/Alt held when `alt` says so. */
async function send(text: string, alt: boolean): Promise<void> {
	await page.browser.type("[data-message]", text);
	const modifiers = alt ? 1 : 0;
	await page.browser.call("Input.dispatchKeyEvent", {
		type: "rawKeyDown",
		modifiers,
		key: "Enter",
		code: "Enter",
		windowsVirtualKeyCode: 13,
		nativeVirtualKeyCode: 13,
	});
	await page.browser.call("Input.dispatchKeyEvent", {
		type: "keyUp",
		modifiers,
		key: "Enter",
		code: "Enter",
		windowsVirtualKeyCode: 13,
		nativeVirtualKeyCode: 13,
	});
}

/** Waits until the transcript says `note` under the person's message `text` ("Queued (steer)" or "Queued (follow-up)"). */
async function waitQueuedAs(text: string, note: string): Promise<void> {
	await page.browser.wait(`(() => {
		for (const message of document.querySelectorAll('[data-transcript-user="own"]')) {
			if (!(message.textContent ?? '').includes(${JSON.stringify(text)})) continue;
			const note = message.querySelector('[data-transcript-note]');
			if (note !== null && note.textContent === ${JSON.stringify(note)}) return true;
		}
		return false;
	})()`);
}

/** The keys of the open Send menu's two items: Steer's and Queue's key caps, in order. */
function menuKeys(): Promise<{ steer: string[]; queue: string[] } | null> {
	return page.browser.evaluate<{ steer: string[]; queue: string[] } | null>(`(() => {
		const menu = document.querySelector('[data-composer-send-menu]');
		if (menu === null) return null;
		const caps = (which) => [...menu.querySelectorAll('[data-composer-send-as="' + which + '"] kbd kbd')].map((key) => key.textContent ?? '');
		return { steer: caps('steer'), queue: caps('followUp') };
	})()`);
}

/** Opens the Send menu with a right click on the send button (the composer needs something written for it to be on). */
async function openSendMenu(): Promise<void> {
	await page.browser.type("[data-message]", "hello");
	await page.browser.wait("document.querySelector('[data-composer-send]').disabled === false");
	const at = await page.browser.evaluate<{ x: number; y: number }>(
		"(() => { const r = document.querySelector('[data-composer-send]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()",
	);
	await page.browser.call("Input.dispatchMouseEvent", {
		type: "mousePressed",
		x: at.x,
		y: at.y,
		button: "right",
		buttons: 2,
		clickCount: 1,
	});
	await page.browser.call("Input.dispatchMouseEvent", {
		type: "mouseReleased",
		x: at.x,
		y: at.y,
		button: "right",
		buttons: 0,
		clickCount: 1,
	});
	await page.browser.wait("document.querySelector('[data-composer-send-menu]') !== null");
}

/** Waits until the open Send menu's clues say `steer` and `queue` (Caretaker swaps them a moment after it opens). */
async function waitMenuKeys(steer: readonly string[], queue: readonly string[]): Promise<void> {
	await page.browser.wait(`(() => {
		const menu = document.querySelector('[data-composer-send-menu]');
		if (menu === null) return false;
		const caps = (which) => [...menu.querySelectorAll('[data-composer-send-as="' + which + '"] kbd kbd')].map((key) => key.textContent ?? '').join('+');
		return caps('steer') === ${JSON.stringify(steer.join("+"))} && caps('followUp') === ${JSON.stringify(queue.join("+"))};
	})()`);
}

it("reverts Enter and Option+Enter while the agent works, and back", async () => {
	// Pi Roam's own roles: Enter steers the working run, Option+Enter queues the message after it.
	await send("start", false);
	await page.browser.wait("document.body.textContent.includes('sleep 6') === true");
	await send("by-enter", false);
	await waitQueuedAs("by-enter", "Queued (steer)");
	await send("by-option-enter", true);
	await waitQueuedAs("by-option-enter", "Queued (follow-up)");
	await page.browser.wait("document.body.textContent.includes('After follow.') === true");

	// Swapped, live in the open page: Enter queues, Option+Enter steers.
	await setSendKeys("swapped");
	await keyChanges((changes) => asksSwapped(changes, true));
	await send("start2", false);
	await page.browser.wait("document.body.textContent.includes('sleep 7') === true");
	await send("swap-by-enter", false);
	await waitQueuedAs("swap-by-enter", "Queued (follow-up)");
	await send("swap-by-option-enter", true);
	await waitQueuedAs("swap-by-option-enter", "Queued (steer)");
	await page.browser.wait("document.body.textContent.includes('After swapped follow.') === true");

	// Back to Pi Roam's own roles: the entries Caretaker added go.
	await setSendKeys("default");
	await keyChanges((changes) => asksSwapped(changes, false));
});

it("reverses the Send menu's key hints while the option is swapped", async () => {
	// Pi Roam's own hints first, as the menu draws them.
	await openSendMenu();
	const own = await menuKeys();
	assert.ok(own !== null && own.steer.length > 0 && own.queue.length > 0, "the Send menu draws both items' keys");
	await page.browser.escape();
	await page.browser.wait("document.querySelector('[data-composer-send-menu]') === null");

	// Swapped: the two items' keys cross.
	await setSendKeys("swapped");
	await keyChanges((changes) => asksSwapped(changes, true));
	await openSendMenu();
	await waitMenuKeys(own.queue, own.steer);
	assert.deepEqual(
		await menuKeys(),
		{ steer: own.queue, queue: own.steer },
		"Steer shows Option/Alt+Enter, Queue Enter",
	);
	await page.browser.escape();
	await page.browser.wait("document.querySelector('[data-composer-send-menu]') === null");

	// Back to Pi Roam's own: the hints are Pi Roam's own again.
	await setSendKeys("default");
	await keyChanges((changes) => asksSwapped(changes, false));
	await openSendMenu();
	await waitMenuKeys(own.steer, own.queue);
	assert.deepEqual(await menuKeys(), own, "Pi Roam's own hints are back");
	await page.browser.escape();
});
