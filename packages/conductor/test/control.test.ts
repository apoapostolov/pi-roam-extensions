// ConductorControl on a session's worker, exercised through the real test server root: view/validate/patch/
// applyPreset/reset/previewPrompt/selfCheck/journal, clamping, journaling and recovery state reported to the panel.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, withTicks } from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	builtInPlugin,
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { ConductorControl, ConductorToolsKind } from "../contract.ts";
import { INIT_TOOL } from "../names.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
let t: TestServer;
let h: TestHarness;
let dir: string;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "conductor-control-"));
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	const store = await thingsStore(t.host, context);
	const place = (await store.placesIn(store.pi, context)).find((row) => row.kind === "pi.environments.this-device");
	h = await testHarness(
		t,
		{
			plugins: [ROOT, builtInPlugin("environments")],
			location: { machine: place!.thing as never, folder: dir as never },
		},
		context,
	);
});

afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		try {
			await t?.close(context);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	}
});

it("views the project, validates and patches settings with clamping, previews the prompt, self-checks and lists the journal", async () => {
	const empty = await t.host.root(async (root) => {
		const c = await root.get(ConductorControl, { session: h.session });
		return c.view!({}, root);
	}, context);
	assert.equal(empty.initialized, false, "an empty folder is not initialised");
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code: `return await (async () => { return await tools.${INIT_TOOL}({ objective: "Panel test objective", acceptance_criteria: ["works"] }); })();`,
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask("Start.", context)).status, "done");
	const control = await t.host.root(async (root) => {
		const c = await root.get(ConductorControl, { session: h.session });
		const before = await c.view!({}, root);
		const validateBad = await c.validate!({ change: { scheduling: { leaseMinutes: 0 } } }, root);
		const patch = await c.patch!(
			{ change: { scheduling: { maxConcurrentAgents: 8 }, planning: { defaultTaskPriority: "high" } } },
			root,
		);
		const validate = await c.validate!({ change: { validation: { minEvidenceItems: 2 } } }, root);
		const preset = await c.applyPreset!({ profile: "thorough" }, root);
		const resetField = await c.reset!({ scope: "field", path: "planning.defaultTaskPriority" }, root);
		const resetGroup = await c.reset!({ scope: "group", path: "scheduling" }, root);
		const resetAll = await c.reset!({ scope: "all" }, root);
		const preview = await c.previewPrompt!({}, root);
		const check = await c.selfCheck!({}, root);
		const journal = await c.journal!({ limit: 20 }, root);
		return {
			before,
			validateBad,
			patch,
			validate,
			preset,
			resetField,
			resetGroup,
			resetAll,
			preview,
			check,
			journal,
		};
	}, context);
	assert.equal(control.before.initialized, true);
	assert.equal(control.before.preset, "balanced");
	assert.equal(control.validateBad.ok, false);
	assert.match(control.validateBad.errors[0]!.message, /scheduling\.leaseMinutes/);
	const p = control.patch as {
		effective: { scheduling: { maxConcurrentAgents: number }; planning: { defaultTaskPriority: string } };
		changes: unknown[];
	};
	assert.equal(p.effective.scheduling.maxConcurrentAgents, 8);
	assert.equal(p.effective.planning.defaultTaskPriority, "high");
	assert.ok(p.changes.length >= 2);
	assert.equal(control.validate.ok, true);
	assert.equal(
		(control.preset as { effective: { preset: string } }).effective.preset,
		"custom",
		"a preset over already changed fields stays custom",
	);
	assert.equal(
		(control.resetField as { effective: { planning: { defaultTaskPriority: string } } }).effective.planning
			.defaultTaskPriority,
		"normal",
	);
	assert.equal(
		(control.resetGroup as { effective: { scheduling: { maxConcurrentAgents: number } } }).effective.scheduling
			.maxConcurrentAgents,
		3,
	);
	assert.equal((control.resetAll as { effective: { preset: string } }).effective.preset, "balanced");
	assert.match(control.preview.text, /Panel test objective/);
	assert.equal(control.check.ok, true, JSON.stringify(control.check.checks));
	assert.ok(control.check.checks.some((entry) => entry.id === "config" && entry.ok));
	assert.ok(control.journal.events.some((event) => (event as { type: string }).type === "config.updated"));
});

it("clamps a project write against the place policy in effect and reports every clamped field", async () => {
	const own = await owner(t, context);
	await t.host.root(
		async (ctx) => {
			const pi = await (await ctx.get(Things, {})).pi({}, ctx);
			const one = await ctx.get(OneThing, { kind: ConductorToolsKind.name });
			const ref = await ctx.get(ConductorToolsKind.contract, { workspace: pi, thing: one.thing.value });
			const edit = withTicks(ref, "edit");
			assert.ok(edit !== undefined);
			await edit.setPolicy({ patch: { caps: { maxConcurrentAgents: 2 } } } as never, ctx);
		},
		context,
		{ principal: own },
	);
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code: `return await (async () => { return await tools.${INIT_TOOL}({ objective: "Clamped", acceptance_criteria: ["ok"] }); })();`,
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask("Start.", context)).status, "done");
	const result = await t.host.root(async (root) => {
		const c = await root.get(ConductorControl, { session: h.session });
		return c.patch!({ change: { scheduling: { maxConcurrentAgents: 8 } } }, root);
	}, context);
	const requested = result.requested as { scheduling: { maxConcurrentAgents: number } };
	const effective = result.effective as { scheduling: { maxConcurrentAgents: number } };
	assert.equal(requested.scheduling.maxConcurrentAgents, 8, "the project keeps the requested value");
	assert.equal(effective.scheduling.maxConcurrentAgents, 2, "the effective value is clamped");
	assert.ok(result.clamped.some((entry) => entry.path === "scheduling.maxConcurrentAgents" && entry.effective === 2));
});
