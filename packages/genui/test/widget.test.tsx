// widget: the expression engine (shape checks, evaluation), the widget reader (state, computed, the element tree and
// its refusals) and the drawing: computed numbers follow the controls, when picks a branch, fill sends.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { type Block, readBoard } from "../blocks.ts";
import { Board, type BoardProps } from "../board.tsx";
import type { GenuiInput } from "../contract.ts";
import { checkWidgetExpr, evalWidgetExpr } from "../widget-expr.ts";

const scope = { data: { base: 2 }, state: { n: 5, name: "Ada" }, computed: {}, item: null };
const ev = (expr: unknown) => evalWidgetExpr(expr, scope);

it("evaluates widget expressions and checks their shape", () => {
	assert.equal(ev({ op: "add", args: [{ get: "state.n" }, { get: "data.base" }] }).value, 7);
	assert.equal(ev({ op: "if", args: [{ op: "lt", args: [{ get: "state.n" }, 10] }, "small", "big"] }).value, "small");
	assert.equal(ev({ op: "and", args: [true, { op: "not", args: [false] }] }).value, true);
	assert.equal(ev({ op: "eq", args: [{ get: "state.name" }, "Ada"] }).value, true);
	assert.equal(ev({ op: "div", args: [1, 0] }).error, "divided by zero");
	assert.equal(ev({ get: "state.missing" }).error, "unknown reference");
	assert.equal(checkWidgetExpr({ op: "pow", args: [1, 2] }), "unknown operator");
	assert.equal(checkWidgetExpr({ op: "add", args: [1] }), "wrong number of arguments");
	assert.equal(checkWidgetExpr({ get: "state.n" }), null);
});

const WIDGET = {
	type: "widget",
	version: 1,
	id: "w1",
	title: "Doubling",
	data: { k: 2 },
	state: [
		{ name: "n", type: "number", label: "N", initial: 5, min: 0, max: 20, step: 1 },
		{ name: "loud", type: "boolean", label: "Loud", initial: false },
	],
	computed: [{ name: "double", expr: { op: "mul", args: [{ get: "state.n" }, { get: "data.k" }] } }],
	view: [
		{
			kind: "stack",
			id: "root",
			children: [
				{ kind: "text", id: "head", text: "Hello" },
				{ kind: "number", id: "out", expr: { get: "computed.double" }, label: "Double", unit: "$" },
				{ kind: "input", id: "in", control: "slider", state: "n", label: "Pick n" },
				{ kind: "button", id: "set", label: "Ten", action: { op: "set", state: "n", value: 10 } },
				{
					kind: "when",
					id: "big",
					test: { op: "lte", args: [10, { get: "state.n" }] },
					// biome-ignore lint/suspicious/noThenProperty: the when element names its true branch then
					then: [{ kind: "text", id: "yes", text: "Big" }],
					else: [{ kind: "text", id: "no", text: "Small" }],
				},
				{ kind: "button", id: "fill", label: "Say it", action: { op: "fill", message: "n is {n}", fields: ["n"] } },
				{
					kind: "block",
					id: "emb",
					spec: { type: "stat", label: "Embedded", value: null },
					bindings: [{ path: "/value", expr: { get: "state.n" } }],
				},
				{
					kind: "repeat",
					id: "rep",
					items: { get: "data.k" },
					key: "row",
					template: [],
					empty: [{ kind: "text", id: "e", text: "nothing" }],
				},
			],
		},
	],
};

it("reads a widget and refuses what cannot draw", () => {
	const read = readBoard([WIDGET]);
	assert.deepEqual(read.problems, []);
	const widget = read.blocks[0] as Extract<Block, { type: "widget" }>;
	assert.equal(widget.id, "w1");
	assert.equal(widget.state[0]?.initial, 5);
	assert.equal(widget.computed[0]?.name, "double");
	assert.equal(widget.view[0]?.children?.length, 8);
	assert.deepEqual(readBoard(read.blocks).blocks, read.blocks);
	const bad = (patch: Record<string, unknown>) => readBoard([{ ...WIDGET, ...patch }]).problems[0] ?? "";
	assert.match(bad({ version: 2 }), /widget needs version: 1/);
	assert.match(bad({ id: "1 bad" }), /widget needs an id/);
	assert.match(
		bad({ view: [{ kind: "input", id: "x", control: "checkbox", state: "n" }] }),
		/control checkbox does not fit a number state/,
	);
	assert.match(bad({ view: [{ kind: "mystery", id: "x" }] }), /unknown element kind/);
	assert.match(bad({ computed: [{ name: "c", expr: { op: "nope", args: [] } }] }), /unknown operator/);
	assert.match(
		bad({ view: [{ kind: "button", id: "b", label: "Go", action: { op: "fill", message: "/reset", fields: [] } }] }),
		/can't start with/,
	);
});

it("draws a widget: computed numbers follow the controls, when picks a branch, fill sends", async () => {
	const read = readBoard([WIDGET]);
	assert.deepEqual(read.problems, []);
	const sent: string[] = [];
	const input: GenuiInput = { title: "", blocks: [WIDGET] as never, follow_ups: [] };
	const props: BoardProps = {
		input,
		blocks: read.blocks,
		draft: undefined,
		onDraft: () => undefined,
		active: true,
		pending: false,
		failed: false,
		closed: false,
		mine: null,
		onSend: (answer) => void sent.push(answer.text),
		onDismiss: () => undefined,
	};
	const page = await componentPage({ as: "editor" });
	page.render(<Board {...props} />);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-widget='w1']") !== null));
	const widget = document.querySelector("[data-genui-widget='w1']") as HTMLElement;
	assert.match(widget.textContent ?? "", /10 \$/);
	assert.match(widget.textContent ?? "", /Small/);
	assert.match(widget.textContent ?? "", /nothing/);
	// Pressing Ten sets n to 10: the doubled number and the when branch follow, the embedded stat reads 10.
	await page.user.click(widget.querySelector("[data-widget-button='Ten']") as HTMLElement);
	await waitFor(() => assert.match(widget.textContent ?? "", /20 \$/));
	assert.match(widget.textContent ?? "", /Big/);
	assert.equal(widget.textContent?.includes("10 Embedded") || /Embedded\s*10/.test(widget.textContent ?? ""), true);
	await page.user.click(widget.querySelector("[data-widget-button='Say it']") as HTMLElement);
	await waitFor(() => assert.deepEqual(sent, ["n is 10"]));
	// The slider moves n on its own.
	const slider = widget.querySelector("[data-widget-input='n']") as HTMLInputElement;
	const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
	setValue?.call(slider, "3");
	slider.dispatchEvent(new Event("input", { bubbles: true }));
	await waitFor(() => assert.match(widget.textContent ?? "", /6 \$/));
});
