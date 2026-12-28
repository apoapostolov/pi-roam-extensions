// The tool definitions themselves, without a worker: every tool of the switches list exists once, is main-conversation
// only (a subagent never orchestrates), behind code mode with a structured output schema, and the shared helpers
// (usage totals, compaction instructions, plan generation) behave on their own.

import assert from "node:assert/strict";
import { it } from "node:test";
import { agentTool } from "@earendil-works/pi-roam/v1";
import { composeInstructions } from "../compact.ts";
import { DEFAULT_CONFIG, DEFAULT_POLICY, mergeConfig } from "../config.ts";
import { CONDUCTOR_SWITCHES } from "../contract.ts";
import { CONDUCTOR_TOOL_NAMES, CONDUCTOR_TOOL_PREFIX } from "../names.ts";
import {
	conductorTools,
	effectiveSubagentTools,
	routeModel,
	templateForRole,
	usageTotals,
	withPolicy,
} from "../tools.ts";
import type { PolicyShape } from "../types.ts";

it("defines one main-conversation code-mode tool per switch, each with a structured output schema", () => {
	const tools = conductorTools({ harness: { value: undefined } });
	assert.equal(tools.length, CONDUCTOR_SWITCHES.length);
	assert.equal(tools.length, CONDUCTOR_TOOL_NAMES.length);
	const names = tools.map((tool) => tool.name).sort();
	assert.deepEqual(names, [...CONDUCTOR_SWITCHES].map((verb) => `apo__conductor__tools__${verb}`).sort());
	for (const tool of tools) {
		assert.ok(tool.name.startsWith(CONDUCTOR_TOOL_PREFIX), `${tool.name} is in the namespace`);
		assert.equal(tool.scope, "main", `${tool.name} is main-conversation only`);
		assert.equal((tool as { direct?: unknown }).direct, undefined, `${tool.name} is behind code mode`);
		assert.ok(tool.structuredOutputSchema !== undefined, `${tool.name} declares its structured output`);
		assert.equal(typeof tool.execute, "function");
		assert.ok(
			tool.description.length > 40 && tool.description.length < 1600,
			`${tool.name} has a useful description`,
		);
	}
	// The switches are the verbs after the namespace prefix.
	for (const verb of CONDUCTOR_SWITCHES) {
		assert.equal(agentTool("apo.conductor.tools", verb), `apo__conductor__tools__${verb}`);
	}
});

it("sums a durable usage ledger across models and tools into input and output tokens", () => {
	const usage = {
		models: {
			"provider/model": {
				input: 100,
				output: 40,
				cacheRead: 10,
				cacheWrite: 5,
				totalTokens: 155,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
			},
		},
		tools: {
			codemode: {
				input: 0,
				output: 0,
				cacheRead: 0,
				cacheWrite: 0,
				totalTokens: 0,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
			},
			other: {
				input: 1,
				output: 2,
				cacheRead: 0,
				cacheWrite: 0,
				totalTokens: 3,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
			},
		},
	};
	assert.deepEqual(usageTotals(usage as never), { input: 116, output: 42, total: 158, cost: 0 });
	assert.deepEqual(usageTotals({ models: {}, tools: {} }), { input: 0, output: 0, total: 0, cost: 0 });
});

it("composes the compaction instructions from the agent's words, preserved topics and the conductor's guarantees", () => {
	const instructions = composeInstructions({
		instructions: "Keep the failing test names.",
		preserve_topics: ["objective", " agents "],
	});
	assert.match(instructions, /^Keep the failing test names\./);
	assert.match(instructions, /Preserve above all: objective; agents\./);
	assert.match(instructions, /acceptance criteria/);
	assert.match(instructions, /active agent names and task ids/);
	assert.match(instructions, /reinjected separately/);
	const bare = composeInstructions({});
	assert.match(bare, /Keep: the original objective/);
	assert.doesNotMatch(bare, /Preserve above all/);
	// The project's compaction settings fill in when the call gives none, and the call's own win.
	const defaults = { instructions: "Project focus.", preserveTopics: ["objective", "blurred names"] };
	const fromProject = composeInstructions({}, defaults);
	assert.match(fromProject, /^Project focus\./);
	assert.match(fromProject, /Preserve above all: objective; blurred names\./);
	const explicit = composeInstructions({ instructions: "Call focus.", preserve_topics: ["tasks"] }, defaults);
	assert.match(explicit, /^Call focus\./);
	assert.match(explicit, /Preserve above all: tasks\./);
	assert.doesNotMatch(explicit, /Project focus\./);
});

it("resolves a snapshot against the place policy, clamping values and reporting each clamp", () => {
	const snapshot = {
		state: {
			version: 1 as const,
			phase: "executing" as const,
			objective: "o",
			acceptanceCriteria: [],
			constraints: [],
			createdAt: 0,
			updatedAt: 0,
			pausedReason: null,
		},
		config: mergeConfig(DEFAULT_CONFIG, { scheduling: { maxConcurrentAgents: 5 } }),
		tasks: [],
		agents: [],
		knowledge: [],
		metrics: {
			version: 1 as const,
			lastSeq: 0,
			counters: {
				tasks_created: 0,
				tasks_completed: 0,
				tasks_failed: 0,
				tasks_retried: 0,
				agents_spawned: 0,
				agents_reused: 0,
				compactions_completed: 0,
				compactions_failed: 0,
				validations_passed: 0,
				validations_failed: 0,
				recovery_count: 0,
				invalidations: 0,
			},
			pendingCompaction: null,
			lastCompaction: null,
			tokens: { sessionInput: 0, sessionOutput: 0, sessionTotal: 0, lastObservedAt: 0 },
		},
		checkpoint: null,
		warnings: [],
	};
	// No policy source: the built-in policy applies and clamps nothing.
	const plain = withPolicy(snapshot, { harness: { value: undefined } });
	assert.equal(plain.config.scheduling.maxConcurrentAgents, 5);
	assert.deepEqual(plain.clamped, []);
	const policy: PolicyShape = {
		...DEFAULT_POLICY,
		caps: { ...DEFAULT_POLICY.caps, maxConcurrentAgents: 2, targetCeilingTokens: 100_000 },
	};
	const resolved = withPolicy(snapshot, { harness: { value: undefined }, policy: { value: policy } });
	assert.equal(resolved.config.scheduling.maxConcurrentAgents, 2);
	assert.equal(resolved.config.context.targetCeilingTokens, 100_000);
	assert.deepEqual(resolved.clamped.map((entry) => entry.path).sort(), [
		"context.targetCeilingTokens",
		"scheduling.maxConcurrentAgents",
	]);
	assert.equal(snapshot.config.scheduling.maxConcurrentAgents, 5, "the raw snapshot is not mutated");
});

it("filters delegated tools by the policy's forbidden list and ceiling, enumerating all tools only when needed", () => {
	const api = {
		registry: {
			tools: () => [
				{ tool: { name: "read", direct: true } },
				{ tool: { name: "bash", direct: true } },
				{ tool: { name: "edit", direct: true } },
				{ tool: { name: "pi__context__tools__search" } },
				{ tool: { name: "pi__context__tools__read" } },
			],
		},
	} as never;
	const open: PolicyShape = DEFAULT_POLICY;
	// No restriction and no list: all tools (null).
	assert.equal(effectiveSubagentTools(api, DEFAULT_CONFIG, open, undefined), null);
	// The explicit list is kept as asked without restrictions.
	assert.deepEqual(effectiveSubagentTools(api, DEFAULT_CONFIG, open, ["read", "edit"]), ["read", "edit"]);
	// A forbidden tool is subtracted from an explicit list.
	const forbidBash: PolicyShape = {
		...DEFAULT_POLICY,
		caps: { ...DEFAULT_POLICY.caps, forbiddenSubagentTools: ["bash"] },
	};
	assert.deepEqual(effectiveSubagentTools(api, DEFAULT_CONFIG, forbidBash, ["read", "bash"]), ["read"]);
	// With no list, all direct tools and namespaces are enumerated minus the forbidden ones.
	assert.deepEqual(effectiveSubagentTools(api, DEFAULT_CONFIG, forbidBash, undefined), [
		"codemode",
		"read",
		"edit",
		"pi__context__tools",
	]);
	// The ceiling intersects both the explicit list and the enumerated all-tools case.
	const ceiling: PolicyShape = {
		...DEFAULT_POLICY,
		caps: { ...DEFAULT_POLICY.caps, subagentToolCeiling: ["read", "edit"] },
	};
	assert.deepEqual(effectiveSubagentTools(api, DEFAULT_CONFIG, ceiling, ["read", "bash"]), ["read"]);
	assert.deepEqual(effectiveSubagentTools(api, DEFAULT_CONFIG, ceiling, undefined), ["read", "edit"]);
	// The project's default list is used when the call gives none, and is still filtered.
	const configured = mergeConfig(DEFAULT_CONFIG, { delegation: { defaultTools: ["read", "bash"] } });
	assert.deepEqual(effectiveSubagentTools(api, configured, forbidBash, undefined), ["read"]);
});

it("routes delegation by explicit choice, priority and role, and finds role templates", () => {
	const config = mergeConfig(DEFAULT_CONFIG, {
		modelRouting: {
			light: "p/light",
			general: "p/general",
			reasoning: "p/reasoning",
			verification: "p/verification",
			byPriority: { low: null, normal: null, high: "p/high", critical: null },
		},
		delegation: {
			roles: [
				{
					role: "reviewer",
					match: "code review",
					instructions: "Be strict.",
					model: "p/review",
					tools: ["read"],
					persistenceMode: "persistent",
				},
			],
		},
	});
	const task = { id: "TASK-001", title: "T", objective: "o", priority: "normal" as const } as never;
	assert.deepEqual(routeModel(config, task, "reviewer", "explicit/model"), {
		ref: "explicit/model",
		route: "explicit",
	});
	assert.deepEqual(routeModel(config, task, "reviewer", undefined), { ref: "p/verification", route: "routing" });
	assert.deepEqual(routeModel(config, { ...(task as object), priority: "high" } as never, "reviewer", undefined), {
		ref: "p/high",
		route: "byPriority",
	});
	assert.deepEqual(routeModel(config, task, "worker", undefined), { ref: "p/general", route: "routing" });
	const plain = mergeConfig(DEFAULT_CONFIG, {});
	assert.deepEqual(routeModel(plain, task, "worker", undefined), { ref: null, route: "inherit" });
	const template = templateForRole(config, "REVIEWER");
	assert.equal(template?.instructions, "Be strict.");
	assert.equal(templateForRole(config, "code review")?.model, "p/review");
	assert.equal(templateForRole(config, "backend"), undefined);
});
