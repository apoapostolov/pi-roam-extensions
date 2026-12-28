// The Conductor pill and panel in a real Chromium page: geometry over the composer, opening, the four tabs,
// preview prompt and self-check modals, and the project Settings tab (view levels, search, clamped notes, saving,
// undo, raw JSON export, reset and preset confirmations) on desktop and phone widths.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useState } from "react";
import { ConductorPillShell } from "../conductor-pill.tsx";
import type { SettingsControl } from "../conductor-settings.tsx";
import { DEFAULT_POLICY, mergeConfig, resolveConfig } from "../config.ts";
import type { ControlView } from "../contract.ts";
import { applyPreset, configForNewProject, detectPreset } from "../presets.ts";
import type { ConductorConfigShape, ConfigPatch } from "../types.ts";

async function eventually(check: () => void | Promise<void>): Promise<void> {
	let last: unknown;
	for (let attempt = 0; attempt < 80; attempt++) {
		try {
			await check();
			return;
		} catch (error) {
			last = error;
		}
		await new Promise((resolve) => setTimeout(resolve, 25));
	}
	throw last;
}

function setValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
	const proto = Object.getPrototypeOf(el) as { value?: unknown };
	const desc = Object.getOwnPropertyDescriptor(proto, "value");
	desc?.set?.call(el, value);
	el.dispatchEvent(new Event("input", { bubbles: true }));
	el.dispatchEvent(new Event("change", { bubbles: true }));
}

function clickSel(sel: string): void {
	const el = document.querySelector<HTMLElement>(sel);
	if (el === null) throw new Error(`missing ${sel}`);
	el.click();
}

function baseView(): ControlView {
	const base = configForNewProject(DEFAULT_POLICY, {}, "balanced");
	const config = { ...base, scheduling: { ...base.scheduling, maxConcurrentAgents: 8 } };
	return {
		initialized: true,
		folder: "/tmp/project",
		configVersion: 2,
		state: {
			objective: "Ship the conductor panel",
			phase: "executing",
			acceptanceCriteria: ["panel opens"],
			constraints: [],
		},
		config,
		effective: resolveConfig(config, DEFAULT_POLICY).config,
		preset: "custom",
		clamped: [
			{
				path: "scheduling.maxConcurrentAgents",
				requested: 8,
				effective: 3,
				cap: 3,
				why: "place policy caps max concurrent agents (3)",
			},
		],
		policy: DEFAULT_POLICY,
		tasks: [
			{
				id: "TASK-001",
				title: "Build pill",
				status: "COMPLETED",
				priority: "normal",
				attempts: 1,
				maxAttempts: 3,
				objective: "Build it",
			},
			{
				id: "TASK-002",
				title: "Build panel",
				status: "READY",
				priority: "high",
				attempts: 0,
				maxAttempts: 3,
				objective: "Panel",
				dependencies: ["TASK-001"],
			},
			{
				id: "TASK-003",
				title: "Ship",
				status: "READY",
				priority: "normal",
				attempts: 0,
				maxAttempts: 3,
				objective: "Ship",
			},
		],
		agents: [{ name: "worker-1", role: "implement", status: "running", taskId: "TASK-002" }],
		knowledge: [],
		metrics: { tokens: { sessionTotal: 1200, sessionCost: 0.01 }, pendingCompaction: null, counters: {} },
		checkpoint: { checkpointId: "checkpoint-0003", seq: 5, tasks: 3, at: 100 },
		warnings: [],
		notices: [
			{
				id: "notice-9",
				event: "taskFailed",
				severity: "error",
				message: "TASK-002 failed (worker-1).",
				at: 250,
				taskId: "TASK-002",
			},
		],
		journal: [
			{ seq: 1, at: 100, type: "initialized" },
			{ seq: 2, at: 200, type: "task.completed", taskId: "TASK-001" },
			{ seq: 3, at: 300, type: "config.updated" },
		],
		prompt: "# Conductor\nObjective: Ship the conductor panel",
		budget: {
			effectiveBudget: 222_000,
			contextTokens: 44_400,
			softRatio: 0.75,
			hardRatio: 0.9,
			activeAgents: 1,
			maxConcurrentAgents: 3,
			maxTotalTokens: 2_000_000,
			maxCostUsd: 5,
			counts: { COMPLETED: 1, READY: 2, RUNNING: 1 },
		},
	};
}

function makeControl(initial: ControlView) {
	let current = initial;
	const calls: { ok: string; change?: Record<string, unknown>; path?: string; profile?: string }[] = [];
	const refresh = (config: ConductorConfigShape): void => {
		const resolved = resolveConfig(config, DEFAULT_POLICY);
		current = {
			...current,
			config,
			effective: resolved.config,
			preset: detectPreset(config),
			clamped: [...resolved.clamped],
		};
	};
	const patch = (change: Record<string, unknown>) => {
		const before = current.config as ConductorConfigShape;
		const next = mergeConfig(before, change as ConfigPatch);
		const changes = resolvedChanges(before, next);
		refresh(next);
		return { requested: next, effective: current.effective, clamped: current.clamped, changes, checkpoint: null };
	};
	const resolvedChanges = (
		before: ConductorConfigShape,
		after: ConductorConfigShape,
	): { path: string; before: unknown; after: unknown }[] => {
		const out: { path: string; before: unknown; after: unknown }[] = [];
		const walk = (a: unknown, b: unknown, prefix: string): void => {
			if (
				a !== null &&
				b !== null &&
				typeof a === "object" &&
				typeof b === "object" &&
				!Array.isArray(a) &&
				!Array.isArray(b)
			) {
				const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
				for (const key of keys) {
					if (prefix === "" && key === "version") continue;
					walk(
						(a as Record<string, unknown>)[key],
						(b as Record<string, unknown>)[key],
						prefix === "" ? key : `${prefix}.${key}`,
					);
				}
				return;
			}
			if (JSON.stringify(a) !== JSON.stringify(b)) {
				out.push({ path: prefix, before: a, after: b });
			}
		};
		walk(before, after, "");
		return out.sort((x, y) => x.path.localeCompare(y.path));
	};
	const control: SettingsControl = {
		view: async () => current,
		previewPrompt: async () => ({ text: current.prompt }),
		selfCheck: async () => ({
			ok: false,
			checks: [
				{ id: "config", ok: true, label: "Configuration", detail: "version 2, preset custom" },
				{ id: "delegation", ok: false, label: "Delegation", detail: "Forbidden", hint: "Allow delegation" },
			],
		}),
		journal: async () => ({ events: current.journal }),
		validate: async ({ change }) => {
			try {
				const next = mergeConfig(current.config as ConductorConfigShape, change as ConfigPatch);
				refresh(next);
				return {
					ok: true,
					errors: [],
					clamped: current.clamped,
					changes: resolvedChanges(current.config as ConductorConfigShape, next),
				};
			} catch (error) {
				return { ok: false, errors: [{ message: (error as Error).message }], clamped: [], changes: [] };
			}
		},
		patch: async ({ change, actorNote }) => {
			calls.push({ ok: "patch", change, path: actorNote });
			return patch(change);
		},
		applyPreset: async ({ profile }) => {
			calls.push({ ok: "preset", profile });
			const before = current.config as ConductorConfigShape;
			const next = applyPreset(before, profile);
			const changes = resolvedChanges(before, next);
			refresh(next);
			return { requested: next, effective: current.effective, clamped: current.clamped, changes, checkpoint: null };
		},
		reset: async ({ scope, path }) => {
			calls.push({ ok: "reset", path: `${scope}:${path ?? ""}` });
			const base = configForNewProject(DEFAULT_POLICY, {}, "balanced");
			if (scope === "all") {
				refresh(base);
				return {
					requested: base,
					effective: current.effective,
					clamped: current.clamped,
					changes: resolvedChanges(base, base),
					checkpoint: null,
				};
			}
			return patch({});
		},
	};
	return { control, calls, snapshot: () => current };
}

it("draws the pill over the composer, opens the panel, switches tabs and shows preview and self-check modals", async () => {
	const initial = baseView();
	const mock = makeControl(initial);
	function Wrapper() {
		const [view, setView] = useState(initial);
		const c = { ...mock.control, view: async () => mock.snapshot() };
		return (
			<>
				<div
					data-composer=""
					style={{ position: "fixed", left: 200, top: 650, width: 400, height: 80, background: "#eee" }}
				>
					<div style={{ height: 20 }}>Composer</div>
				</div>
				<ConductorPillShell
					control={c}
					onReload={async () => setView({ ...mock.snapshot() })}
					session="session-1"
					view={view}
				/>
			</>
		);
	}
	const page = await componentPage({ as: "owner", viewport: { width: 1024, height: 800, phone: false } });
	page.render(<Wrapper />);
	await eventually(() => assert.ok(document.querySelector("[data-orch-pill]") !== null, "the pill is drawn"));
	const pill = document.querySelector<HTMLElement>("[data-orch-pill]");
	const text = pill?.textContent ?? "";
	for (const words of ["Conductor", "executing", "1/3 tasks", "Context 20%"]) {
		assert.ok(text.includes(words), `pill says ${words}: ${text}`);
	}
	// Geometry: centered over the composer (200 + 400/2 = 400), just above its top (800 - 650 + 6 = 156).
	assert.equal(pill?.style.left, "400px");
	assert.equal(pill?.style.bottom, "156px");
	clickSel("[data-orch-pill]");
	await eventually(() => assert.ok(document.querySelector("[data-orch-panel]") !== null, "panel opens"));
	const panel = document.querySelector("[data-orch-panel]");
	assert.ok(panel !== null, "the panel opened");
	assert.ok(document.querySelector('[data-orch-notice="taskFailed"]') !== null, "the notice is drawn in the overview");
	for (const words of ["Ship the conductor panel", "executing", "worker-1", "checkpoint-0003"]) {
		assert.ok((panel?.textContent ?? "").includes(words), `overview says ${words}`);
	}
	// Plan tab lists tasks by status.
	clickSel('[data-orch-tab="plan"]');
	await page.screen.findByText(/TASK-002/);
	assert.ok(document.querySelector('[data-orch-task="TASK-001"]') !== null);
	assert.ok(document.querySelector('[data-orch-task="TASK-003"]') !== null);
	// Journal tab lists events.
	clickSel('[data-orch-tab="journal"]');
	await page.screen.findByText("initialized");
	assert.ok(document.querySelector("[data-orch-journal]")?.textContent?.includes("task.completed"));
	// Settings tab draws the editor.
	clickSel('[data-orch-tab="settings"]');
	await page.screen.findByText("Effective context budget");
	assert.ok(document.querySelector("[data-orch-settings]") !== null);
	// Preview prompt modal.
	clickSel("[data-orch-preview]");
	await page.screen.findByText("Prompt preview");
	await eventually(() =>
		assert.ok(
			(document.querySelector("[data-orch-prompt-text]")?.textContent ?? "").includes(
				"Objective: Ship the conductor panel",
			),
			"prompt preview loaded",
		),
	);
	clickSel("[data-orch-modal-close]");
	// Self-check modal.
	clickSel("[data-orch-selfcheck]");
	await page.screen.findByText("Self-check");
	await eventually(() =>
		assert.equal(
			document.querySelector('[data-orch-check="delegation"]')?.getAttribute("data-orch-check-ok"),
			"false",
		),
	);
	clickSel("[data-orch-modal-close]");
	// Escape closes the panel.
	await page.user.keyboard("{Escape}");
	await page.screen.findByText("Composer");
	assert.equal(document.querySelector("[data-orch-panel]"), null, "Escape closed the panel");
});

it("edits project settings: clamped note, save and undo, levels, search, preset confirm, reset confirm, raw export", async () => {
	const initial = baseView();
	const mock = makeControl(initial);
	function Wrapper() {
		const [view, setView] = useState(initial);
		const c = { ...mock.control, view: async () => mock.snapshot() };
		return (
			<>
				<div data-composer="" style={{ position: "fixed", left: 200, top: 600, width: 500, height: 80 }} />
				<ConductorPillShell
					control={c}
					onReload={async () => setView({ ...mock.snapshot() })}
					session="session-1"
					view={view}
				/>
			</>
		);
	}
	const page = await componentPage({ as: "owner", viewport: { width: 1024, height: 800, phone: false } });
	page.render(<Wrapper />);
	await eventually(() => assert.ok(document.querySelector("[data-orch-pill]") !== null));
	clickSel("[data-orch-pill]");
	await eventually(() => assert.ok(document.querySelector("[data-orch-panel]") !== null));
	clickSel('[data-orch-tab="settings"]');
	await eventually(() => assert.ok(document.querySelector("[data-orch-settings]") !== null));
	const settingsText = () => document.querySelector("[data-orch-settings]")?.textContent ?? "";
	assert.ok(settingsText().includes("222,000 tokens"));
	// Search filters to matching rows across groups.
	const search = document.querySelector<HTMLInputElement>("[data-orch-search]");
	assert.ok(search !== null);
	setValue(search, "concurrent");
	await eventually(() =>
		assert.ok(document.querySelector('[data-orch-field="scheduling.maxConcurrentAgents"]') !== null),
	);
	assert.ok((document.querySelector("[data-orch-settings]")?.textContent ?? "").includes("Max concurrent agents"));
	assert.equal(
		document.querySelector('[data-orch-field="planning.requireAcceptanceCriteria"]'),
		null,
		"non-matching rows hidden",
	);
	setValue(search, "");
	await eventually(() =>
		assert.ok(document.querySelector('[data-orch-field="planning.requireAcceptanceCriteria"]') !== null),
	);
	// Advanced shows the capped field with its note.
	clickSel('[data-orch-level="advanced"]');
	clickSel('[data-orch-group-nav="scheduling"]');
	await eventually(() =>
		assert.ok(
			(document.querySelector("[data-orch-settings]")?.textContent ?? "").includes("Capped at 3 by place policy"),
		),
	);
	const clampedRow = document.querySelector('[data-orch-field="scheduling.maxConcurrentAgents"]');
	assert.equal(clampedRow?.getAttribute("data-orch-clamped"), "true");
	// Save a boolean switch; notice with Undo appears and the value sticks after reload.
	clickSel('[data-orch-group-nav="planning"]');
	await eventually(() =>
		assert.ok(document.querySelector('[data-orch-field="planning.requireAcceptanceCriteria"]') !== null),
	);
	const toggle = document.querySelector('[data-orch-field="planning.requireAcceptanceCriteria"]');
	(toggle as HTMLElement).click();
	await eventually(() => assert.ok((document.body.textContent ?? "").includes("Saved Require acceptance criteria")));
	assert.ok(document.querySelector("[data-orch-undo]") !== null, "Undo is offered");
	// Undo writes the previous value back.
	clickSel("[data-orch-undo]");
	await eventually(() => assert.ok((document.body.textContent ?? "").includes("Undone")));
	const lastPatch = mock.calls.filter((call) => call.ok === "patch").at(-1);
	assert.ok(lastPatch?.change !== undefined);
	assert.equal((lastPatch.change.planning as { requireAcceptanceCriteria?: boolean }).requireAcceptanceCriteria, true);
	// Basic view hides advanced fields; Expert shows raw JSON and Export.
	clickSel('[data-orch-level="basic"]');
	clickSel('[data-orch-group-nav="planning"]');
	await eventually(() =>
		assert.equal(
			document.querySelector('[data-orch-field="planning.maxTasksPerAdd"]'),
			null,
			"advanced field hidden in basic",
		),
	);
	clickSel('[data-orch-level="expert"]');
	clickSel('[data-orch-group-nav="advanced"]');
	await eventually(() => assert.ok(document.querySelector("[data-orch-raw-textarea]") !== null));
	// Raw JSON import applies as one patch.
	const rawArea = document.querySelector<HTMLTextAreaElement>("[data-orch-raw-textarea]");
	const edited = {
		...(mock.snapshot().config as Record<string, unknown>),
		planning: { ...(mock.snapshot().config as { planning: Record<string, unknown> }).planning, maxTasksPerAdd: 5 },
	};
	setValue(rawArea as HTMLTextAreaElement, JSON.stringify(edited));
	clickSel("[data-orch-raw-apply]");
	await eventually(() =>
		assert.ok((document.querySelector("[data-orch-saved]")?.textContent ?? "").includes("Applied raw JSON")),
	);
	assert.equal((mock.snapshot().config as { planning: { maxTasksPerAdd: number } }).planning.maxTasksPerAdd, 5);
	clickSel("[data-orch-export]");
	await eventually(() => assert.ok(document.querySelector("[data-orch-export-box]") !== null));
	await eventually(() =>
		assert.ok(
			(document.querySelector("[data-orch-export-text]") as HTMLTextAreaElement | null)?.value.includes(
				"scheduling",
			),
		),
	);
	clickSel("[data-orch-export-close]");
	await eventually(() => assert.equal(document.querySelector("[data-orch-export-box]"), null));
	// Reset a group behind its confirmation.
	clickSel('[data-orch-group-nav="scheduling"]');
	await eventually(() => assert.ok(document.querySelector('[data-orch-reset-group="scheduling"]') !== null));
	clickSel('[data-orch-reset-group="scheduling"]');
	await eventually(() => assert.ok(document.querySelector('[data-orch-confirm="reset"]') !== null));
	clickSel("[data-orch-confirm-reset]");
	await eventually(() =>
		assert.ok((document.querySelector("[data-orch-saved]")?.textContent ?? "").includes("Reset")),
	);
	assert.ok(mock.calls.some((call) => call.ok === "reset" && call.path === "group:scheduling"));
	// Preset selector asks for confirmation and lists the change count, then applies.
	const preset = document.querySelector<HTMLSelectElement>("[data-orch-preset]");
	assert.ok(preset !== null);
	preset.value = "thorough";
	preset.dispatchEvent(new Event("change", { bubbles: true }));
	await eventually(() => assert.ok((document.body.textContent ?? "").includes("Apply thorough?")));
	assert.ok((document.body.textContent ?? "").includes("Apply preset ·"));
	clickSel("[data-orch-confirm-apply]");
	await eventually(() =>
		assert.ok((document.querySelector("[data-orch-saved]")?.textContent ?? "").includes("Applied thorough")),
	);
	assert.ok(mock.calls.some((call) => call.ok === "preset" && call.profile === "thorough"));
	// Reset project asks for confirmation, then resets.
	clickSel("[data-orch-reset-button]");
	await eventually(() => assert.ok((document.body.textContent ?? "").includes("Reset this project?")));
	clickSel("[data-orch-confirm-reset]");
	await eventually(() =>
		assert.ok((document.querySelector("[data-orch-saved]")?.textContent ?? "").includes("Reset")),
	);
	assert.ok(mock.calls.some((call) => call.ok === "reset" && call.path === "all:"));
});

it("lays the panel out as a full sheet on a phone viewport", async () => {
	const initial = baseView();
	const mock = makeControl(initial);
	const page = await componentPage({ as: "owner", viewport: { width: 390, height: 844, phone: true } });
	page.render(
		<>
			<div data-composer="" style={{ position: "fixed", left: 16, top: 720, width: 358, height: 60 }} />
			<ConductorPillShell
				control={mock.control}
				onReload={async () => undefined}
				session="session-1"
				view={initial}
			/>
		</>,
	);
	await eventually(() => assert.ok(document.querySelector("[data-orch-pill]") !== null));
	clickSel("[data-orch-pill]");
	await eventually(() => assert.ok(document.querySelector("[data-orch-panel]") !== null));
	const panel = document.querySelector<HTMLElement>("[data-orch-panel]");
	assert.ok(panel !== null);
	assert.equal(panel.style.left, "8px");
	assert.equal(panel.style.right, "8px");
	assert.equal(panel.style.top, "8px");
	assert.equal(panel.style.bottom, "8px");
});
