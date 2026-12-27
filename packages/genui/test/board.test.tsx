// The board in a page: blocks drawn, a checklist's ticks and a form's fields collected into the sent response,
// action buttons and follow-ups sending at once, tabs/steps/flip cards working locally, and the settled board showing
// the person's answer.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { readBoard } from "../blocks.ts";
import { Board, type BoardProps } from "../board.tsx";
import type { GenuiAnswer, GenuiInput } from "../contract.ts";

function props(rawBlocks: unknown[], extra: Partial<BoardProps> = {}): BoardProps {
	const read = readBoard(rawBlocks);
	assert.deepEqual(read.problems, []);
	const input: GenuiInput = { title: "", blocks: rawBlocks as never, follow_ups: [] };
	return {
		input,
		blocks: read.blocks,
		draft: undefined,
		onDraft: () => undefined,
		active: true,
		pending: false,
		failed: false,
		closed: false,
		mine: null,
		onSend: () => undefined,
		onDismiss: () => undefined,
		...extra,
	};
}

const find = (selector: string): HTMLElement => {
	const found = document.querySelector<HTMLElement>(selector);
	assert.ok(found !== null, `${selector} is drawn`);
	return found;
};

const maybe = (selector: string): HTMLElement | null => document.querySelector<HTMLElement>(selector);

it("ticks a checklist and sends the ticked items", async () => {
	const page = await componentPage({ as: "editor" });
	const drafts: GenuiAnswer[] = [];
	const sent: GenuiAnswer[] = [];
	page.render(
		<Board
			{...props([{ type: "checklist", title: "Pack", items: ["Passport", "Jacket", "Adapter"] }], {
				onDraft: (value) => void drafts.push(value),
				onSend: (value) => void sent.push(value),
			})}
		/>,
	);
	await waitFor(() => assert.equal(maybe("[data-genui-send]")?.hasAttribute("disabled"), true));
	await page.user.click(find('[data-genui-tick="0"]'));
	await page.user.click(find('[data-genui-tick="2"]'));
	await waitFor(() => assert.equal(find('[data-genui-tick="0"]').getAttribute("aria-checked"), "true"));
	assert.equal(find('[data-genui-tick="1"]').getAttribute("aria-checked"), "false");
	assert.equal(drafts.at(-1)?.text, "Pack:\n- Passport\n- Adapter");
	await page.user.click(find("[data-genui-send]"));
	await waitFor(() => assert.equal(sent.length, 1));
	assert.equal(sent[0]?.text, "Pack:\n- Passport\n- Adapter");
	assert.ok(sent[0]?.state !== undefined);
});

it("fills a form's fields and sends the filled values as one message", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: GenuiAnswer[] = [];
	page.render(
		<Board
			{...props(
				[
					{
						type: "form",
						title: "Trip",
						fields: [
							{ id: "where", kind: "radio", label: "Where", options: ["Hills", "Beach"] },
							{ id: "notes", kind: "text", label: "Notes", required: true },
						],
					},
				],
				{ onSend: (value) => void sent.push(value) },
			)}
		/>,
	);
	await waitFor(() => assert.ok(maybe("[data-genui-missing]") !== null));
	await page.user.click(find('[data-genui-option="Beach"]'));
	await page.user.type(find('[data-genui-text="notes"]'), "Early check-in");
	await waitFor(() => assert.equal(maybe("[data-genui-missing]"), null));
	await page.user.click(find("[data-genui-send]"));
	await waitFor(() => assert.equal(sent.length, 1));
	assert.equal(sent[0]?.text, "Trip:\n- Where: Beach\n- Notes: Early check-in");
});

it("sends an action button's, a suggestion's and a follow-up's message at once", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: GenuiAnswer[] = [];
	const input: GenuiInput = {
		title: "",
		blocks: [],
		follow_ups: [{ label: "More", run: "Tell me more" }],
	};
	const read = readBoard([{ type: "actions", items: [{ label: "Go ahead", run: "Go ahead with it" }] }]);
	page.render(
		<Board
			{...props([{ type: "actions", items: [{ label: "Go ahead", run: "Go ahead with it" }] }], {
				input,
				blocks: read.blocks,
				onSend: (value) => void sent.push(value),
			})}
		/>,
	);
	await waitFor(() => assert.ok(maybe('[data-genui-action="0"]') !== null));
	await page.user.click(find('[data-genui-action="0"]'));
	await waitFor(() => assert.equal(sent.length, 1));
	await page.user.click(find('[data-genui-follow-up="0"]'));
	await waitFor(() => assert.equal(sent.length, 2));
	assert.deepEqual(
		sent.map((one) => one.text),
		["Go ahead with it", "Tell me more"],
	);
});

it("switches tabs, walks steps and turns a flash card over locally", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: GenuiAnswer[] = [];
	page.render(
		<Board
			{...props(
				[
					{
						type: "tabs",
						tabs: [
							{ label: "Plan", children: [{ type: "text", text: "Day one." }] },
							{ label: "Costs", badge: 2, children: [{ type: "text", text: "About $80." }] },
						],
					},
					{
						type: "steps",
						items: [
							{ title: "Pick a plan", text: "Start free." },
							{ title: "Invite the team", text: "Ten people." },
						],
					},
					{ type: "flip", cards: [{ front: "Hola", back: "Hello" }] },
				],
				{ onSend: (value) => void sent.push(value) },
			)}
		/>,
	);
	await waitFor(() => assert.match(document.body.textContent ?? "", /Day one\./));
	await page.user.click(find('[data-genui-tab="1"]'));
	await waitFor(() => assert.match(document.body.textContent ?? "", /About \$80\./));
	assert.equal(maybe('[data-genui-tab="1"]')?.getAttribute("aria-selected"), "true");
	assert.match(find("[data-genui-step-count]").textContent ?? "", /Step 1 of 2/);
	await page.user.click(find("[data-genui-step-next]"));
	await waitFor(() => assert.match(find("[data-genui-step-count]").textContent ?? "", /Step 2 of 2/));
	assert.match(document.body.textContent ?? "", /Invite the team/);
	assert.match(document.body.textContent ?? "", /Hola/);
	await page.user.click(find('[data-genui-flip-card="0"]'));
	await waitFor(() => assert.match(document.body.textContent ?? "", /Hello/));
	assert.equal(sent.length, 0);
});

it("works out a calculator's outputs live and sends nothing from it", async () => {
	const page = await componentPage({ as: "editor" });
	const sent: GenuiAnswer[] = [];
	page.render(
		<Board
			{...props(
				[
					{
						type: "calculator",
						inputs: [{ id: "p", label: "Loan", max: 1000, value: 400 }],
						outputs: [{ label: "Half", formula: "p / 2", unit: "$" }],
					},
				],
				{ onSend: (value) => void sent.push(value) },
			)}
		/>,
	);
	await waitFor(() => assert.match(find('[data-genui-calc-output="0"]').textContent ?? "", /200 \$/));
	const range = find('[data-genui-calc-input="p"]') as HTMLInputElement;
	assert.equal(range.value, "400");
	assert.equal(maybe("[data-genui-send]"), null);
	assert.equal(sent.length, 0);
});

it("shows the person's answer once settled and takes no more input", async () => {
	const page = await componentPage({ as: "editor" });
	const mine: GenuiAnswer = { text: "Pack:\n- Passport", state: { ticks: { "0#t0": true } } };
	const read = readBoard([{ type: "checklist", title: "Pack", items: ["Passport", "Jacket"] }]);
	page.render(
		<Board
			{...props([{ type: "checklist", title: "Pack", items: ["Passport", "Jacket"] }], {
				blocks: read.blocks,
				closed: true,
				active: false,
				mine,
			})}
		/>,
	);
	await waitFor(() => assert.match(find("[data-genui-settled]").textContent ?? "", /Pack:\n?- Passport/));
	assert.equal(maybe("[data-genui-send]"), null);
	assert.equal(find('[data-genui-tick="0"]').hasAttribute("disabled"), true);
});

/** A tiny picture as a data url (photos the page draws without the network: the reader only lets https through, so
 *  this test hands the blocks in whole). */
const swatch = (color: string) =>
	`data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='400' height='300'><rect width='400' height='300' fill='${color}'/></svg>`;

it("draws a photo strip, opens a photo full size and closes it on Escape, and a dead photo hides itself", async () => {
	const page = await componentPage({ as: "editor" });
	const photos = [
		{ url: swatch("teal"), caption: "Fushimi Inari", source: "Wikimedia Commons" },
		{ url: swatch("crimson"), caption: "Kinkaku-ji", source: "Wikimedia Commons" },
		{ url: swatch("goldenrod"), caption: "", source: "" },
		{ url: swatch("slategray"), caption: "Arashiyama", source: "Wikimedia Commons" },
		{ url: swatch("steelblue"), caption: "Kiyomizu-dera", source: "Wikimedia Commons" },
	];
	const base = props([{ type: "text", text: "Hi" }]);
	page.render(<Board {...base} blocks={[{ type: "images", title: "Kyoto", images: photos }]} />);
	await waitFor(() => assert.equal(document.querySelectorAll("img").length, 5));
	// Five photos read as a grid; a press opens the first full size.
	await page.user.click(find('button[aria-label="Fushimi Inari"]'));
	const dialog = await waitFor(() => {
		const found = maybe("[role='dialog']");
		assert.ok(found !== null, "the open photo is a dialog");
		return found;
	});
	assert.match(dialog.textContent ?? "", /Fushimi Inari · Wikimedia Commons/);
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.equal(maybe("[role='dialog']"), null));
	// A photo that fails to load leaves the grid; the rest stay.
	document.querySelectorAll("img")[2]?.dispatchEvent(new Event("error"));
	await waitFor(() => assert.equal(document.querySelectorAll("img").length, 4));
	assert.equal(maybe('button[aria-label="Open photo"]'), null);
});
