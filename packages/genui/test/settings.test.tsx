// The genui tools Settings part in a page: the show switch, the four groups with their counts, a switch per block with
// its one-line description, and each press saving through switchTool or switchGroup. And the make form (Override
// here) staging its switches and reporting them ready.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import type { ReactNode } from "react";
import { BLOCK_GROUPS, BLOCK_KINDS, TOOL_GROUPS, TOOL_SWITCHES } from "../blocks.ts";
import type { GenuiSwitch } from "../contract.ts";
import { maskFor, normalizeDisabled } from "../presets.ts";
import { GenuiToolsMake, GenuiToolsSettings } from "../settings.tsx";

/** A stand-in for a held value's member: reads `get()` once and never changes on its own. */
function watchable<T>(get: () => T) {
	return {
		get value() {
			return get();
		},
		watch: async () => ({ start: () => undefined, stop: () => undefined }),
	};
}

type Call = { readonly tool?: [GenuiSwitch, boolean]; readonly group?: [string, boolean]; readonly preset?: string };

/** A `held` of the settings part with `off` switched off, recording each write it is asked to make. */
function fakeHeld(off: readonly GenuiSwitch[]) {
	const calls: Call[] = [];
	const held = {
		data: {},
		can: {
			read: { disabled: watchable(() => off) },
			edit: {
				switchTool: async (args: { tool: GenuiSwitch; on: boolean }) => {
					calls.push({ tool: [args.tool, args.on] });
					return [...off];
				},
				switchGroup: async (args: { group: string; on: boolean }) => {
					calls.push({ group: [args.group, args.on] });
					return [...off];
				},
				setPreset: async (args: { preset: string }) => {
					calls.push({ preset: args.preset });
					return [...off];
				},
			},
		},
	};
	return { held, calls };
}

/** Renders the Settings part with a stand-in `held` (the part reads only `held.can`). */
function Settings({ held, readOnly }: { readonly held: unknown; readonly readOnly: boolean }): ReactNode {
	const Part = GenuiToolsSettings as unknown as (props: {
		readonly held: unknown;
		readonly readOnly: boolean;
	}) => ReactNode;
	return <Part held={held} readOnly={readOnly} />;
}

const find = (selector: string): HTMLElement => {
	const found = document.querySelector<HTMLElement>(selector);
	assert.ok(found !== null, `${selector} is drawn`);
	return found;
};

it("draws the show switch, four group switches with counts, and every block with its line", async () => {
	const page = await componentPage({ as: "editor" });
	const { held } = fakeHeld([]);
	page.render(<Settings held={held} readOnly={false} />);
	await waitFor(() => assert.ok(document.querySelector('[data-genui-switch="show"]') !== null));
	assert.equal(document.querySelectorAll("[data-genui-block]").length, BLOCK_KINDS.length);
	assert.equal(document.querySelectorAll("[data-genui-tool]").length, TOOL_SWITCHES.length);
	assert.equal(
		document.querySelectorAll("[data-genui-group-switch]").length,
		BLOCK_GROUPS.length + TOOL_GROUPS.length,
	);
	assert.match(document.body.textContent ?? "", /Agent tools/);
	const text = document.body.textContent ?? "";
	for (const line of [
		"A title line that starts a part of the board.",
		"Wrap words in **two stars** to make them bold.",
		"A line, bar, pie or donut chart for a trend or a share.",
		"Things to tick. The reader sends back the ticked ones.",
		"Searches Wikimedia, configured Openverse and Unsplash with a key for image and images blocks.",
		"Yahoo Finance prices through a scoped connection for each ticker.",
		"YouTube and Vimeo metadata through scoped provider and public-video connections.",
		"List, get, save (in place), mark live and remove boards by id.",
	]) {
		assert.ok(text.includes(line), `the line ${JSON.stringify(line)} is drawn`);
	}
	assert.match(find("[data-genui-group-switch='basics']").closest("label")?.textContent ?? "", /All 15 on/);
	assert.match(find("[data-genui-group-switch='data']").closest("label")?.textContent ?? "", /All 21 on/);
	assert.match(find("[data-genui-group-switch='explain']").closest("label")?.textContent ?? "", /All 11 on/);
	assert.match(find("[data-genui-group-switch='interactive']").closest("label")?.textContent ?? "", /All 6 on/);
	assert.match(find("[data-genui-group-switch='lookup']").closest("label")?.textContent ?? "", /All 7 on/);
	assert.match(find("[data-genui-group-switch='work']").closest("label")?.textContent ?? "", /All 6 on/);
	assert.match(find("[data-genui-tool='boards']").closest("label")?.textContent ?? "", /Saved boards/);
});

it("shows a group's count and switch state from the switches off", async () => {
	const page = await componentPage({ as: "editor" });
	const { held } = fakeHeld([
		"chart",
		"kpis",
		"stat",
		"table",
		"list",
		"bar",
		"progress",
		"calculator",
		"calendar",
		"streak",
		"heatmap",
		"tiles",
		"cards",
		"tasks",
		"upnext",
		"weather",
		"simulate",
		"widget",
		"show",
		"notes",
		"motion",
		"briefing",
	]);
	page.render(<Settings held={held} readOnly={false} />);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-group-switch]") !== null));
	assert.match(find("[data-genui-group-switch='data']").closest("label")?.textContent ?? "", /None on/);
	assert.equal(find("[data-genui-group-switch='data']").getAttribute("aria-checked"), "false");
	assert.equal(find("[data-genui-group-switch='basics']").getAttribute("aria-checked"), "true");
	assert.equal(find('[data-genui-switch="show"]').getAttribute("aria-checked"), "false");
});

it("saves a block switch and a group switch through the kind's methods", async () => {
	const page = await componentPage({ as: "editor" });
	const { held, calls } = fakeHeld(["chart"]);
	page.render(<Settings held={held} readOnly={false} />);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-block]") !== null));
	assert.match(find("[data-genui-group-switch='data']").closest("label")?.textContent ?? "", /20 of 21 on/);
	await page.user.click(find('[data-genui-switch="show"]'));
	await waitFor(() => assert.equal(calls.length, 1));
	assert.deepEqual(calls[0], { tool: ["show", false] });
	// The data group is not fully on, so its switch reads off and a press switches the whole group on.
	await page.user.click(find('[data-genui-group-switch="data"]'));
	await waitFor(() => assert.equal(calls.length, 2));
	assert.deepEqual(calls[1], { group: ["data", true] });
	// A block that is on switches off.
	await page.user.click(find('[data-genui-block="checklist"]'));
	await waitFor(() => assert.equal(calls.length, 3));
	assert.deepEqual(calls[2], { tool: ["checklist", false] });
});

it("draws read only without actions when the screen writes elsewhere", async () => {
	const page = await componentPage({ as: "editor" });
	const { held, calls } = fakeHeld([]);
	page.render(<Settings held={held} readOnly />);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-block]") !== null));
	const chart = find('[data-genui-block="chart"]');
	// A Switch.Root turned off: disabled (the attribute, or aria-disabled, by the control's own markup).
	assert.ok(
		chart.hasAttribute("disabled") || chart.getAttribute("aria-disabled") === "true",
		chart.outerHTML.slice(0, 200),
	);
	assert.equal(calls.length, 0);
});

it("stages the switches in the make form and reports the switches off ready", async () => {
	const page = await componentPage({ as: "editor" });
	const states: unknown[] = [];
	const Make = GenuiToolsMake as unknown as (props: {
		readonly workspace: string;
		readonly blocked: boolean;
		readonly onState: (state: unknown) => void;
	}) => ReactNode;
	page.render(<Make blocked={false} onState={(state) => void states.push(state)} workspace="w1" />);
	await waitFor(() => assert.ok(states.some((state) => (state as { kind: string }).kind === "ready")));
	assert.ok(document.querySelectorAll("[data-genui-block]").length === BLOCK_KINDS.length);
	assert.equal(find('[data-genui-block="chart"]').getAttribute("aria-checked"), "true");
	await page.user.click(find('[data-genui-block="chart"]'));
	await page.user.click(find('[data-genui-group-switch="interactive"]'));
	await waitFor(() => {
		const last = states.at(-1) as { kind: string; input?: { disabled: string[] } };
		assert.equal(last.kind, "ready");
		assert.deepEqual(
			last.input?.disabled,
			normalizeDisabled([
				...maskFor("standard"),
				"chart",
				"checklist",
				"form",
				"actions",
				"suggestions",
				"button",
				"calendar_add",
			]),
		);
	});
});

it("saves a tool switch and a tool group switch through the kind's methods", async () => {
	const page = await componentPage({ as: "editor" });
	const { held, calls } = fakeHeld([]);
	page.render(<Settings held={held} readOnly={false} />);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-tool]") !== null));
	await page.user.click(find("[data-genui-tool='boards']"));
	await waitFor(() => assert.equal(calls.length, 1));
	assert.deepEqual(calls[0], { tool: ["boards", false] });
	await page.user.click(find("[data-genui-group-switch='lookup']"));
	await waitFor(() => assert.equal(calls.length, 2));
	assert.deepEqual(calls[1], { group: ["lookup", false] });
});

it("shows the preset picker: active preset on, switches folded away, Custom named, and setPreset called", async () => {
	const page = await componentPage({ as: "editor" });
	const { held, calls } = fakeHeld(maskFor("standard") as GenuiSwitch[]);
	page.render(<Settings held={held} readOnly={false} />);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-preset='standard']") !== null));
	assert.equal(find("[data-genui-preset='standard']").getAttribute("aria-checked"), "true");
	assert.equal(find("[data-genui-preset='full']").getAttribute("aria-checked"), "false");
	assert.equal(document.querySelector("[data-genui-preset-custom]"), null);
	// Under a preset the 65 switches stay folded until asked for.
	assert.equal(document.querySelector("[data-genui-block]"), null);
	assert.equal(document.querySelector("[data-genui-switch='advancedCharts']"), null);
	await page.user.click(find("[data-genui-advanced-toggle]"));
	await waitFor(() => assert.ok(document.querySelector("[data-genui-block]") !== null));
	assert.ok(document.querySelector("[data-genui-switch='advancedCharts']") !== null);
	await page.user.click(find("[data-genui-preset='minimal']"));
	await waitFor(() => assert.equal(calls.length, 1));
	assert.deepEqual(calls[0], { preset: "minimal" });
});

it("names Custom for hand-tuned switches and shows the switches at once", async () => {
	const page = await componentPage({ as: "editor" });
	const { held } = fakeHeld(["chart"]);
	page.render(<Settings held={held} readOnly={false} />);
	await waitFor(() => assert.match(document.body.textContent ?? "", /Custom: Some switches were changed by hand/));
	assert.equal(document.querySelector("[data-genui-preset='full']")?.getAttribute("aria-checked") ?? "false", "false");
	assert.ok(document.querySelector("[data-genui-block='checklist']") !== null);
});
