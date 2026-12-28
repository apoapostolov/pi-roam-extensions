import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { BLOCK_KINDS, readBoard, TOOL_SWITCHES } from "../blocks.ts";
import { specOf } from "../catalog.ts";
import { GENUI_SWITCHES } from "../contract.ts";
import { toShowInput } from "../parse.ts";
import {
	maskFor,
	normalizeDisabled,
	PRESET_ENABLED,
	PRESET_NAMES,
	presetCounts,
	presetIncludes,
	presetKeptOff,
	presetOf,
	SWITCH_ORDER,
} from "../presets.ts";

it("every preset mask uses only known switches, in Settings order, and covers them all", () => {
	assert.deepEqual(SWITCH_ORDER, [...GENUI_SWITCHES]);
	for (const preset of PRESET_NAMES) {
		const mask = maskFor(preset);
		assert.deepEqual(mask, normalizeDisabled(mask));
		assert.equal(new Set(mask).size, mask.length);
		for (const name of mask) assert.ok((SWITCH_ORDER as readonly string[]).includes(name), name);
		assert.equal(mask.length + PRESET_ENABLED[preset].size, SWITCH_ORDER.length, preset);
	}
});

it("matches the exact counts of the agreed masks", () => {
	assert.deepEqual(presetCounts("off"), { blocks: 0, tools: 0, advancedCharts: false });
	assert.deepEqual(presetCounts("minimal"), { blocks: 11, tools: 4, advancedCharts: false });
	assert.deepEqual(presetCounts("standard"), { blocks: 41, tools: 6, advancedCharts: false });
	assert.deepEqual(presetCounts("infographic"), { blocks: 35, tools: 6, advancedCharts: false });
	assert.deepEqual(presetCounts("full"), { blocks: 53, tools: 13, advancedCharts: true });
	assert.equal(maskFor("off").length, SWITCH_ORDER.length);
	assert.ok(SWITCH_ORDER.every((name) => maskFor("off").includes(name)));
	assert.equal(BLOCK_KINDS.length, 53);
});

it("the nesting holds: off within minimal within standard within full; infographic is a sibling; standin_photos never in a preset", () => {
	assert.equal(presetIncludes("minimal", "off"), true);
	assert.equal(presetIncludes("standard", "minimal"), true);
	assert.equal(presetIncludes("full", "standard"), true);
	assert.equal(presetIncludes("standard", "full"), false);
	assert.equal(presetIncludes("standard", "infographic"), false);
	assert.equal(presetIncludes("infographic", "standard"), false);
	for (const name of ["show", "ideas", "chart", "story", "drawing", "flow", "layers"]) {
		assert.ok(PRESET_ENABLED.infographic.has(name), name);
	}
	for (const name of ["checklist", "form", "button", "tasks", "calendar", "calculator"]) {
		assert.ok(!PRESET_ENABLED.infographic.has(name), name);
	}
	for (const preset of PRESET_NAMES) {
		assert.ok(!PRESET_ENABLED[preset].has("standin_photos"), preset);
		assert.equal(PRESET_ENABLED[preset].has("ideas"), preset !== "off", preset);
		assert.equal(PRESET_ENABLED[preset].has("advancedCharts"), preset === "full", preset);
	}
	for (const tool of TOOL_SWITCHES) {
		assert.equal(PRESET_ENABLED.full.has(tool), tool !== "standin_photos", tool);
	}
});

it("presetOf matches the masks exactly, ignores order and unknown names, and anything else is custom", () => {
	for (const preset of PRESET_NAMES) assert.equal(presetOf(maskFor(preset)), preset);
	assert.equal(presetOf(maskFor("standard").reverse()), "standard");
	assert.equal(presetOf([...maskFor("standard"), "bogus"]), "standard");
	assert.equal(presetOf([]), "custom");
	assert.equal(presetOf(maskFor("standard").slice(1)), "custom");
	assert.equal(presetOf([...maskFor("standard"), "show"]), "custom");
	assert.equal(presetOf(["nonsense"]), "custom");
	assert.notEqual(presetOf([]), "full");
});

it("with advancedCharts off the chart reader refuses the 14 advanced kinds with a clear message", () => {
	const scatter = { type: "chart", kind: "scatter", series: [{ name: "S", points: [{ x: 1, y: 2 }] }] };
	assert.deepEqual(readBoard([scatter]).problems, []);
	const refused = readBoard([scatter], { allowAdvancedCharts: false });
	assert.match(
		refused.problems[0] ?? "",
		/chart kind scatter is an advanced chart kind, switched off here: use one of line, bar, hbar, area, pie, donut, stacked/,
	);
	const bar = { type: "chart", kind: "bar", x: ["A"], series: [{ name: "S", data: [1] }] };
	assert.deepEqual(readBoard([bar], { allowAdvancedCharts: false }).problems, []);
	const parsed = toShowInput({ blocks: [scatter] } as never, { enabled: ["chart"], allowAdvancedCharts: false });
	assert.equal(parsed.kind, "refused");
	if (parsed.kind === "refused") assert.match(parsed.problem, /advanced chart kind/);
	assert.equal(toShowInput({ blocks: [bar] } as never, { enabled: ["chart"], allowAdvancedCharts: false }).kind, "ok");
});

it("specOf adds the advanced-charts note only when they are off", () => {
	assert.match(
		specOf("chart", { advancedCharts: false }) ?? "",
		/Advanced chart kinds are switched off here: use line, bar, hbar, area, pie, donut or stacked\./,
	);
	assert.doesNotMatch(specOf("chart", { advancedCharts: true }) ?? "", /switched off here/);
	assert.doesNotMatch(specOf("text", { advancedCharts: false }) ?? "", /Advanced chart kinds/);
});

it("a preset never turns ideas back on when it was turned off by hand", () => {
	const manual = normalizeDisabled(["ideas", "chart"]);
	const standard = presetKeptOff(manual, "standard");
	assert.ok(standard.includes("ideas"));
	assert.ok(!standard.includes("chart"));
	assert.deepEqual(
		standard.filter((name) => name !== "ideas"),
		maskFor("standard").filter((name) => name !== "ideas"),
	);
	assert.ok(presetKeptOff(manual, "full").includes("ideas"));
	assert.ok(presetKeptOff(manual, "minimal").includes("ideas"));
	// The off preset's own ideas off is not a manual pick: a preset after it turns ideas on again.
	assert.ok(!presetKeptOff(maskFor("off"), "standard").includes("ideas"));
	assert.ok(!presetKeptOff([], "full").includes("ideas"));
	assert.ok(presetKeptOff([], "off").includes("ideas"));
});

it("settings and the command page use presetKeptOff (imported by both)", () => {
	// The pure helper is what setPreset, the make form and the page's makeIn call; the source keeps them wired.
	assert.match(readFileSync(new URL("../server.ts", import.meta.url), "utf8"), /presetKeptOff\(off, preset\)/);
	assert.match(
		readFileSync(new URL("../preset-command.tsx", import.meta.url), "utf8"),
		/presetKeptOff\(off \?\? \[\], preset\)/,
	);
	assert.match(
		readFileSync(new URL("../settings.tsx", import.meta.url), "utf8"),
		/presetKeptOff\(fields\.disabled, preset\)/,
	);
});
