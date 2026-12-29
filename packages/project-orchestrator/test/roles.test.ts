// The project's model roles: what makes a list of roles valid, the thinking level a role's model can take, the
// roles suggested from the models offered, and the classifier's answer mapped back to a role.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { ModelChoice, ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import type { ModelInfo, ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import type { ModelRole } from "../contract.ts";
import {
	CLASSIFY_OTHER,
	CLASSIFY_QUESTION,
	CLASSIFY_TIMEOUT_MS,
	type Classification,
	classifiedRole,
	classifierRequest,
	nearestThinking,
	offeredRole,
	roleLine,
	roleProblem,
	suggestedRoles,
} from "../src/shared/roles.ts";

const choice = (provider: string, model: string, thinking: ThinkingLevel = "high"): ModelChoice =>
	({ provider, model, thinking }) as ModelChoice;

const role = (name: string, extra?: Partial<ModelRole>): ModelRole => ({
	name,
	description: `What ${name} is for`,
	model: choice("p", "m"),
	...extra,
});

const model = (id: string, thinkingLevels: readonly ThinkingLevel[]): ModelInfo => ({
	model: id as ModelInfo["model"],
	name: id,
	reasoning: thinkingLevels.some((level) => level !== "off"),
	thinkingLevels: [...thinkingLevels],
	contextWindow: 100_000,
	cost: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 },
});

const rows: readonly ProviderRows[] = [
	{
		provider: "prov" as ModelChoice["provider"],
		name: "Go",
		providerName: "Go",
		models: [
			model("deepseek-v4.1-flash", ["low", "high", "max"]),
			model("gpt-5.6-luna", ["low", "medium", "high"]),
			model("deepseek-v4-pro", ["off", "high", "max"]),
			model("hy4-flash", ["off", "high"]),
			model("qwen3.8-flash", ["off", "minimal", "low", "medium", "high"]),
		],
	},
];

it("accepts well-formed roles and refuses bad names, duplicates, empty descriptions and two defaults", () => {
	assert.equal(roleProblem([role("coding", { default: true }), role("research")]), undefined);
	assert.match(roleProblem([role("Bad Name")]) ?? "", /role name/i);
	assert.match(roleProblem([role("coding"), role("coding")]) ?? "", /two model roles/i);
	assert.match(roleProblem([role("coding", { description: "  " })]) ?? "", /description/i);
	assert.match(
		roleProblem([role("coding", { default: true }), role("research", { default: true })]) ?? "",
		/default/i,
	);
	assert.equal(roleProblem([role("coding", { default: false })]), undefined, "false is not a default");
});

it("clamps a role's thinking to the nearest offered level", () => {
	assert.equal(nearestThinking(["low", "high", "max"], "high"), "high");
	assert.equal(nearestThinking(["low", "high", "max"], "medium"), "high", "next up when not offered");
	assert.equal(nearestThinking(["low", "high", "max"], "off"), "low", "next up from off");
	assert.equal(nearestThinking(["low", "high", "max"], "xhigh"), "max", "the highest when above all");
	assert.equal(nearestThinking(["off", "high"], "max"), "high", "else the highest offered");
});

it("offers a role's model with its thinking clamped, or none when no provider lists that model", () => {
	const offered = offeredRole(rows, role("coding", { model: choice("prov", "deepseek-v4.1-flash", "medium") }));
	assert.deepEqual(offered?.model, choice("prov", "deepseek-v4.1-flash", "high"));
	assert.equal(offeredRole(rows, role("gone", { model: choice("prov", "not-a-model") })), undefined);
	assert.equal(offeredRole(rows, role("gone", { model: choice("other", "deepseek-v4.1-flash") })), undefined);
});

it("suggests the roles from the offered models: coding on DeepSeek V4.1 Flash 1214 as the default", () => {
	const suggested = suggestedRoles(rows);
	assert.deepEqual(
		suggested.map((one) => [one.name, one.model.model, one.model.thinking, one.default === true]),
		[
			["coding", "deepseek-v4.1-flash", "high", true],
			["research", "gpt-5.6-luna", "medium", false],
			["review", "deepseek-v4-pro", "high", false],
			["writing", "hy4-flash", "off", false],
			["testing", "qwen3.8-flash", "low", false],
		],
	);
	assert.ok(suggested.every((one) => one.model.provider === "prov"));
	assert.equal(roleProblem(suggested), undefined, "the suggested roles are valid as they stand");
});

it("leaves out a suggested role whose model no provider offers", () => {
	const only = suggestedRoles([{ ...rows[0]!, models: [model("deepseek-v4.1-flash", ["low", "high"])] }]);
	assert.deepEqual(
		only.map((one) => one.name),
		["coding"],
	);
});

it("writes a role as the prompt lists it, marking the default", () => {
	assert.equal(
		roleLine({
			name: "coding",
			description: "Write code",
			model: choice("p", "deepseek-v4.1-flash", "high"),
			default: true,
		}),
		"coding — Write code — model deepseek-v4.1-flash (thinking high) — default",
	);
	assert.equal(
		roleLine({ name: "writing", description: "Docs", model: choice("p", "hy4-flash", "off") }),
		"writing — Docs — model hy4-flash (thinking off)",
	);
});

/** A `ClassifierResult`-like object for the role mapping: only the fields routing reads. */
const classified = (
	choice: string,
	confidence: number,
	probabilities: Record<string, unknown> | undefined,
	stopReason = "stop",
): Classification => ({
	stopReason,
	answers: {
		[CLASSIFY_QUESTION]: { type: "choice", choice, confidence, ...(probabilities ? { probabilities } : {}) },
	},
});

const roles: readonly ModelRole[] = [role("coding", { default: true }), role("research"), role("writing")];

it("asks the classifier one choice question over the configured roles and other, with a short timeout", () => {
	const request = classifierRequest({ task: "Read the docs", name: "Docs", goal: "Ship it", roles });
	assert.equal(request.timeoutMs, CLASSIFY_TIMEOUT_MS);
	assert.ok(CLASSIFY_TIMEOUT_MS <= 3_000, "never the full 10 second default");
	assert.deepEqual(request.state, {
		task: "Read the docs",
		threadName: "Docs",
		projectGoal: "Ship it",
		roles: roles.map(({ name, description }) => ({ name, description })),
	});
	const question = request.questions[CLASSIFY_QUESTION];
	assert.equal(question?.type, "choice");
	assert.deepEqual(Object.keys(question?.type === "choice" ? question.criteria : {}), [
		"coding",
		"research",
		"writing",
		CLASSIFY_OTHER,
	]);
	const sparse = classifierRequest({ task: "Cut it", roles });
	assert.equal(sparse.timeoutMs, CLASSIFY_TIMEOUT_MS);
	assert.deepEqual(sparse.state, {
		task: "Cut it",
		threadName: "",
		projectGoal: "",
		roles: roles.map(({ name, description }) => ({ name, description })),
	});
});

it("maps a confident classification to the configured role it names, in any case", () => {
	const clear = classified("research", 0.85, { coding: 0.1, research: 0.85, other: 0.05 });
	assert.equal(classifiedRole(clear, roles), "research");
	assert.equal(classifiedRole(classified("Research", 0.85, { coding: 0.1, Research: 0.85 }), roles), "research");
	// Tolerances are the caller's to tighten.
	assert.equal(classifiedRole(clear, roles, { minConfidence: 0.9 }), undefined);
	assert.equal(classifiedRole(clear, roles, { minLead: 0.8 }), undefined);
});

it("ignores a low confidence or a small lead over the next option", () => {
	assert.equal(classifiedRole(classified("research", 0.5, { research: 0.9, coding: 0.1 }), roles), undefined);
	assert.equal(classifiedRole(classified("research", 0.55, { research: 0.9, coding: 0.1 }), roles), "research");
	assert.equal(
		classifiedRole(classified("research", 0.9, { research: 0.5, coding: 0.45, other: 0.05 }), roles),
		undefined,
		"a lead of 0.05 is too small",
	);
	assert.equal(
		classifiedRole(classified("research", 0.9, { research: 0.55, coding: 0.45 }), roles),
		"research",
		"a lead of 0.10 is enough",
	);
});

it("ignores other, an unknown label, a non-stop result and missing probabilities", () => {
	assert.equal(classifiedRole(classified("other", 0.95, { other: 0.95, coding: 0.05 }), roles), undefined);
	assert.equal(classifiedRole(classified("other", 0.95, { OTHER: 0.95 }), roles), undefined);
	assert.equal(classifiedRole(classified("design", 0.95, { design: 0.95 }), roles), undefined);
	assert.equal(classifiedRole(classified("  ", 0.95, { research: 0.95 }), roles), undefined);
	assert.equal(classifiedRole(classified("research", 0.9, { coding: 0.1 }, "error"), roles), undefined);
	assert.equal(classifiedRole(classified("research", 0.9, { coding: 0.1 }, "aborted"), roles), undefined);
	assert.equal(classifiedRole(undefined, roles), undefined);
	assert.equal(classifiedRole(classified("research", 0.9, undefined), roles), undefined);
	assert.equal(
		classifiedRole(classified("research", 0.9, { coding: 0.1 }), roles),
		undefined,
		"chosen label has no probability",
	);
	assert.equal(classifiedRole(classified("research", 0.9, { research: Number.NaN, coding: 0.1 }), roles), undefined);
	assert.equal(classifiedRole(classified("research", 0.9, {}), roles), undefined);
	assert.equal(classifiedRole(clearButNoAnswer(), roles), undefined);
	assert.equal(
		classifiedRole({ stopReason: "stop", answers: { role: { type: "bool", confidence: 0.9 } } }, roles),
		undefined,
	);
	assert.equal(classifiedRole(classified("research", 0.9, { research: 0.9 }), []), undefined, "no configured roles");
});

/** A stopped classification with no `role` answer at all. */
function clearButNoAnswer(): Classification {
	return { stopReason: "stop", answers: {} };
}
