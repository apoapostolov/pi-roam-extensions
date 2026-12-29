import assert from "node:assert/strict";
import { test } from "node:test";
import { ModelProvider, type ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { activity, modelChanged, orderProfiles, switchPlan } from "../policy.ts";
import {
	applyModel,
	clampThinking,
	defaultProfiles,
	fallbackModelRows,
	resolveModel,
	validateProfile,
	validateProfiles,
} from "../profile.ts";

const p = defaultProfiles[1]!;
test("profiles keep the list order, or show the most used first with ties in list order", () => {
	const list = defaultProfiles.slice(0, 3);
	assert.deepEqual(orderProfiles(list, [], false), list);
	assert.deepEqual(orderProfiles(list, [{ id: list[2]!.id, count: 3 }], false), list);
	assert.deepEqual(
		orderProfiles(
			list,
			[
				{ id: list[2]!.id, count: 3 },
				{ id: list[1]!.id, count: 1 },
			],
			true,
		).map((p) => p.id),
		[list[2]!.id, list[1]!.id, list[0]!.id],
	);
	assert.deepEqual(
		orderProfiles(
			list,
			[
				{ id: list[0]!.id, count: 2 },
				{ id: list[2]!.id, count: 2 },
			],
			true,
		).map((p) => p.id),
		[list[0]!.id, list[2]!.id, list[1]!.id],
	);
});
test("policy applies to incoming profile, history and running subagents independently", () => {
	const started = { started: true, running: 0 };
	for (const policy of ["allow-switch", "prefer-fresh", "fresh-only"] as const) {
		const profile = { ...p, policy };
		assert.equal(switchPlan(profile, { ...started, started: false }).kind, "direct");
		assert.equal(
			switchPlan(profile, started).kind,
			policy === "allow-switch" ? "direct" : policy === "prefer-fresh" ? "confirm" : "blocked",
		);
		assert.equal(switchPlan(profile, { ...started, blocked: "busy" }).kind, "blocked");
	}
	assert.equal(switchPlan(null, { ...started, running: 1 }).kind, "confirm");
	assert.equal(switchPlan(p, { ...started, running: 2 }).kind, "confirm");
});
test("pending, streaming, compacting and missing information do not allow a switch", () => {
	for (const docs of [
		undefined,
		{ "pi.live": { run: {} } },
		{ "pi.live": { compactions: [{}] } },
		{ "pi.inbox": { items: [{}] } },
	])
		assert.ok(activity({ entries: [], docs }, false, false).blocked);
	const empty = { entries: [], docs: {} };
	assert.ok(activity(empty, true, false).blocked);
	assert.equal(activity(empty, false, true).started, true);
	assert.equal(activity(empty, false, false).started, false);
	assert.equal(activity({ ...empty, entries: [{}] }, false, false).started, true);
});
test("profiles validate and distinguish inheritance from a restricted empty allowlist", () => {
	assert.equal(validateProfiles(defaultProfiles).length, 4);
	assert.throws(() => validateProfiles([p, p]));
	for (const bad of [
		{ id: "main" },
		{ name: " " },
		{ rolePrompt: "" },
		{ tools: ["read", "read"] },
		{ main: false, subagent: false },
		{ context: "fork", policy: "fresh-only" },
		{ fallbackModel: { provider: "p", model: "m" } },
		{ model: { provider: "p", model: "m" }, fallbackModel: { provider: "", model: "m" } },
	] as const)
		assert.throws(() => validateProfile({ ...p, ...bad } as typeof p));
	validateProfile({ ...p, tools: [] });
	validateProfile({ ...p, model: { provider: "p", model: "m" }, fallbackModel: { provider: "p", model: "m2" } });
	assert.throws(() => validateProfiles(Array.from({ length: 101 }, (_, i) => ({ ...p, id: `p${i}` }))));
});

test("fallback model resolves only when the primary is unavailable, clamping thinking to offered levels", () => {
	const provider = ids.thing("model-provider", ModelProvider);
	const info = (model: string, reasoning: boolean, thinkingLevels: ("off" | "low" | "medium" | "high")[]) => ({
		model: ids.model(model),
		name: model,
		reasoning,
		thinkingLevels,
		contextWindow: 16000,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	});
	const rows: ProviderRows[] = [
		{
			provider,
			name: "provider",
			providerName: "P",
			models: [
				info("primary", true, ["off", "low", "medium", "high"]),
				info("fallback", true, ["off", "low", "medium"]),
				info("plain", false, ["off"]),
			],
		},
	];
	const current = { provider, model: ids.model("fallback"), thinking: "low" } as const;
	const profile = {
		...p,
		model: { provider, model: "primary" },
		fallbackModel: { provider, model: "fallback" },
		thinking: "high" as const,
	};
	assert.deepEqual(resolveModel(profile, current, rows), {
		choice: { provider, model: "primary", thinking: "high" },
	});
	const missingPrimary = { ...profile, model: { provider, model: "gone" } };
	assert.deepEqual(resolveModel(missingPrimary, current, rows), {
		choice: { provider, model: "fallback", thinking: "medium" },
		fallback: {
			from: { provider, model: "gone" },
			requestedThinking: "high",
			thinkingClamped: true,
		},
	});
	const nonReasoning = { ...missingPrimary, fallbackModel: { provider, model: "plain" } };
	assert.equal(resolveModel(nonReasoning, current, rows).choice.thinking, "off");
	assert.throws(
		() => resolveModel({ ...missingPrimary, fallbackModel: { provider, model: "nope" } }, current, rows),
		/fallback nope is unavailable/,
	);
	assert.throws(
		() => resolveModel({ ...missingPrimary, fallbackModel: undefined }, current, rows),
		/model gone is not available/,
	);
	assert.equal(clampThinking(["off", "low", "high"], "medium"), "high");
	assert.equal(clampThinking(["off", "low"], "medium"), "low");
	assert.equal(clampThinking([], "high"), "high");
});
test("fallback picker rows keep the offered models without thinking and a saved missing model", () => {
	const provider = ids.thing("model-provider", ModelProvider);
	const rows: ProviderRows[] = [
		{
			provider,
			name: "provider",
			providerName: "P",
			models: [
				{
					model: ids.model("primary"),
					name: "Primary",
					reasoning: true,
					thinkingLevels: ["off", "high"],
					contextWindow: 16000,
					cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
				},
			],
		},
	];
	const listed = fallbackModelRows(rows, { provider, model: "primary" });
	assert.equal(listed[0]?.models.length, 1);
	assert.equal(listed[0]?.models[0]?.reasoning, false, "no thinking row for the fallback");
	assert.equal(rows[0]?.models[0]?.reasoning, true, "input rows are not mutated");
	const missing = fallbackModelRows(rows, { provider, model: "gone" });
	assert.deepEqual(
		missing[0]?.models.map((m) => [m.model, m.reasoning]),
		[
			["primary", false],
			["gone", false],
		],
	);
	const other = fallbackModelRows(rows, { provider: "other", model: "gone" });
	assert.equal(other.length, 2);
	assert.deepEqual(
		other[1]?.models.map((m) => m.model),
		["gone"],
	);
});

test("independent model and thinking overrides do not mutate the preset", () => {
	const current = {
		provider: ids.thing("model-provider", ModelProvider),
		model: ids.model("a"),
		thinking: "low",
	} as const;
	const rows = [
		{
			provider: current.provider,
			name: "provider",
			providerName: "P",
			models: [
				{
					model: current.model,
					reasoning: false,
					thinkingLevels: [],
					name: "a",
					contextWindow: 123,
					cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
				},
			],
		},
	];
	assert.equal(applyModel(p, current, undefined), current);
	assert.throws(() => applyModel({ ...p, thinking: "high" }, current, rows));
	assert.equal(modelChanged({ ...p, thinking: "high" }, current), true);
	assert.equal(modelChanged(p, current), false);
	assert.throws(() => applyModel({ ...p, model: { provider: current.provider, model: "missing" } }, current, rows));
	assert.equal(applyModel({ ...p, model: current }, current, rows)?.thinking, "off");
});

test("Orchestrator is an editable and removable main-only preset", () => {
	const main = defaultProfiles.find((p) => p.id === "orchestrator")!;
	assert.equal(main.main, true);
	assert.equal(main.subagent, false);
	const changed = { ...main, name: "Coordinator", rolePrompt: "my custom role" };
	assert.deepEqual(validateProfiles([changed]), [changed]);
	assert.deepEqual(validateProfiles([]), []);
});
