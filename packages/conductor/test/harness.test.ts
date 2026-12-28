// The conductor end to end on a real session worker with a scripted faux model: init, the task graph through
// tools, validation with evidence and required artifacts, bounded corrective retry, compaction cycles with automatic
// reinjection and continuation, and a restart with recovery.

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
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
import { ConductorToolsKind } from "../contract.ts";
import { PATHS } from "../layout.ts";
import {
	BUDGET_TOOL,
	CHECKPOINT_TOOL,
	COMPACT_TOOL,
	CONFIGURE_TOOL,
	DELEGATE_TOOL,
	INIT_TOOL,
	KNOWLEDGE_TOOL,
	NEXT_TASKS_TOOL,
	RECOVER_TOOL,
	STATUS_TOOL,
	TASK_ADD_TOOL,
	TASK_INVALIDATE_TOOL,
	TASK_UPDATE_TOOL,
	VALIDATE_TOOL,
} from "../names.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
let dir: string;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "conductor-"));
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	const store = await thingsStore(t.host, context);
	const place = (await store.placesIn(store.pi, context)).find((row) => row.kind === "pi.environments.this-device");
	assert.ok(place?.thing !== undefined, "this device is a place with its thing");
	h = await testHarness(
		t,
		{
			plugins: [ROOT, builtInPlugin("environments")],
			location: { machine: place.thing as never, folder: dir as never },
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

/** Answers one tool round with a code-mode script, then a final text. */
function script(code: string): void {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code: `return await (async () => { ${code} })();` })], {
			stopReason: "toolUse",
		}),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
}

/** The parsed value the model got back from the last tool result. */
function lastValue(): unknown {
	const results = h.results();
	const last = results.at(-1);
	assert.ok(last !== undefined, "a tool result exists");
	assert.equal(last.isError, false, `the tool failed: ${last.text}`);
	const at = last.text.indexOf("{");
	return JSON.parse(last.text.slice(at));
}

/** Changes the seeded Conductor place policy at Pi as the owner (deep-merged and validated). */
async function setPiPolicy(patch: Record<string, unknown>): Promise<void> {
	const own = await owner(t, context);
	await t.host.root(
		async (ctx) => {
			const pi = await (await ctx.get(Things, {})).pi({}, ctx);
			const one = await ctx.get(OneThing, { kind: ConductorToolsKind.name });
			const ref = await ctx.get(ConductorToolsKind.contract, { workspace: pi, thing: one.thing.value });
			const edit = withTicks(ref, "edit");
			assert.ok(edit !== undefined, "the owner may edit the Conductor thing in Pi");
			await edit.setPolicy({ patch } as never, ctx);
		},
		context,
		{ principal: own },
	);
}

it("initialises the state, adds a dependent task graph and reports the scheduled ready tasks", async () => {
	script(`
		const a = await tools.${INIT_TOOL}({ objective: "Ship the durable orchestration layer", acceptance_criteria: ["state survives restart"], constraints: ["never touch main"] });
		return a;
	`);
	assert.equal((await h.ask("Start the objective.", context)).status, "done");
	const init = lastValue() as { initialized: boolean; root: string; checkpoint: string | null };
	assert.equal(init.initialized, true);
	assert.equal(init.root, PATHS.root);
	assert.match(init.checkpoint ?? "", /^checkpoint-0001$/);

	script(`
		const added = await tools.${TASK_ADD_TOOL}({ tasks: [
			{ title: "Research", objective: "Find the constraints", priority: "normal", acceptance_criteria: ["findings written"] },
			{ title: "Implement", objective: "Build it", dependencies: ["TASK-001"], priority: "high", acceptance_criteria: ["built"] },
			{ title: "Document", objective: "Write docs", priority: "critical", acceptance_criteria: ["README updated"] },
		] });
		return added;
	`);
	assert.equal((await h.ask("Plan the work.", context)).status, "done");
	const added = lastValue() as { tasks: { id: string; status: string }[] };
	assert.deepEqual(
		added.tasks.map((task) => [task.id, task.status]),
		[
			["TASK-001", "READY"],
			["TASK-002", "PENDING"],
			["TASK-003", "READY"],
		],
	);

	script(`return await tools.${NEXT_TASKS_TOOL}({});`);
	assert.equal((await h.ask("What runs now?", context)).status, "done");
	const next = lastValue() as { eligible: { id: string }[]; running: number; slots: number };
	// Critical first (TASK-003), then normal (TASK-001); the dependent task is not eligible yet.
	assert.deepEqual(
		next.eligible.map((task) => task.id),
		["TASK-003", "TASK-001"],
	);
	assert.equal(next.running, 0);
	assert.equal(next.slots, 3);

	// The prompt section carries the objective and the active tasks on the next request.
	const section = h.sections().get("conductor");
	assert.ok(section !== undefined, "the conductor section is in the prompt");
	assert.match(section, /Ship the durable orchestration layer/);
	assert.match(section, /never touch main/);
	assert.match(section, /TASK-003/);
});

it("enforces validation with evidence and artifacts, reopens on failure, and completes the objective", async () => {
	script(`
		await tools.${INIT_TOOL}({ objective: "Deliver a verified file" });
		return await tools.${TASK_ADD_TOOL}({ tasks: [
			{ title: "Write the file", objective: "Create out.txt", acceptance_criteria: ["out.txt says done"], required_artifacts: ["out.txt"] },
		], });
	`);
	assert.equal((await h.ask("Set the task.", context)).status, "done");
	assert.match((lastValue() as { tasks: { id: string }[] }).tasks[0]!.id, /TASK-001/);

	// Claim and hand to validation.
	script(`
		const started = await tools.${TASK_UPDATE_TOOL}({ id: "TASK-001", status: "RUNNING" });
		return await tools.${TASK_UPDATE_TOOL}({ id: "TASK-001", status: "AWAITING_VALIDATION" });
	`);
	assert.equal((await h.ask("Run the task.", context)).status, "done");
	assert.equal((lastValue() as { task: { status: string } }).task.status, "AWAITING_VALIDATION");

	// An empty claim cannot complete on a missing artifact.
	script(
		`return await tools.${VALIDATE_TOOL}({ task_id: "TASK-001", outcome: "PASS", evidence: ["said so"], notes: "trust me" });`,
	);
	assert.equal((await h.ask("Validate it.", context)).status, "done");
	const failed = lastValue() as { outcome: string; accepted: boolean; retryable: boolean; task: { status: string } };
	assert.equal(failed.outcome, "FAIL");
	assert.equal(failed.accepted, false);
	assert.equal(failed.retryable, true);
	assert.equal(failed.task.status, "READY");

	// Complete it again with the artifact present but without evidence: insufficient evidence, another bounded retry.
	await writeFile(join(dir, "out.txt"), "done\n", "utf8");
	script(`
		await tools.${TASK_UPDATE_TOOL}({ id: "TASK-001", status: "RUNNING" });
		await tools.${TASK_UPDATE_TOOL}({ id: "TASK-001", status: "AWAITING_VALIDATION" });
		return await tools.${VALIDATE_TOOL}({ task_id: "TASK-001", outcome: "PASS" });
	`);
	assert.equal((await h.ask("Try again.", context)).status, "done");
	const insufficient = lastValue() as { outcome: string; accepted: boolean; retryable: boolean };
	assert.equal(insufficient.outcome, "INSUFFICIENT_EVIDENCE");
	assert.equal(insufficient.accepted, false);
	assert.equal(insufficient.retryable, true);

	// Third attempt with evidence passes and completes the objective.
	script(`
		await tools.${TASK_UPDATE_TOOL}({ id: "TASK-001", status: "RUNNING" });
		await tools.${TASK_UPDATE_TOOL}({ id: "TASK-001", status: "AWAITING_VALIDATION" });
		return await tools.${VALIDATE_TOOL}({ task_id: "TASK-001", outcome: "PASS", evidence: ["read out.txt: done", "artifact out.txt exists"] });
	`);
	assert.equal((await h.ask("Finish it.", context)).status, "done");
	const passed = lastValue() as { outcome: string; accepted: boolean; task: { status: string } };
	assert.equal(passed.outcome, "PASS");
	assert.equal(passed.accepted, true);
	assert.equal(passed.task.status, "COMPLETED");

	script(`return await tools.${STATUS_TOOL}({});`);
	assert.equal((await h.ask("Status?", context)).status, "done");
	const status = lastValue() as { phase: string; tasks: { counts: Record<string, number> } };
	assert.equal(status.phase, "complete");
	assert.equal(status.tasks.counts.COMPLETED, 1);
});

it("compacts three times during unfinished work, reinjecting the state and continuing without a new message", async () => {
	script(`
		await tools.${INIT_TOOL}({ objective: "Survive three compactions", acceptance_criteria: ["state preserved"], constraints: ["keep the log"] });
		return await tools.${TASK_ADD_TOOL}({ tasks: [
			{ title: "Alpha", objective: "do alpha", priority: "high", acceptance_criteria: ["alpha done"] },
			{ title: "Beta", objective: "do beta", acceptance_criteria: ["beta done"] },
		] });
	`);
	assert.equal((await h.ask("Begin.", context)).status, "done");

	// Durable's default compaction policy keeps the newest 20,000 tokens verbatim, so the conversation needs enough
	// history for a summarizable prefix. A large padding message before each compaction gives it one.
	const padding = "Context padding for the compaction cut. ".repeat(2500); // ~100,000 characters, ~25,000 tokens
	h.respond([fauxAssistantMessage([fauxText("Noted.")])]);
	assert.equal((await h.ask(padding, context)).status, "done");

	for (let round = 1; round <= 3; round++) {
		// The model asks for compaction; the next step answers the summarization request; the request after that
		// sees the compacted context and continues the run (a tool call and a final answer, no new user message).
		h.respond([
			fauxAssistantMessage(
				[
					fauxToolCall("codemode", {
						code: `return await tools.${COMPACT_TOOL}({ instructions: "keep objective ${round}", preserve_topics: ["tasks"] });`,
					}),
				],
				{ stopReason: "toolUse" },
			),
			fauxAssistantMessage([fauxText(`## Goal\ncompact round ${round}\n## Next Steps\n1. continue`)]),
			fauxAssistantMessage([fauxToolCall("codemode", { code: `return await tools.${STATUS_TOOL}({});` })], {
				stopReason: "toolUse",
			}),
			fauxAssistantMessage([fauxText(`Round ${round} continued.`)]),
		]);
		const settled = await h.ask(`${padding}\n\nCompact round ${round}.`, context);
		assert.equal(settled.status, "done");
		const section = h.sections().get("conductor");
		assert.ok(section !== undefined, "the conductor section is in the prompt after compaction");
		assert.match(section, /Survive three compactions/);
		assert.match(section, /keep the log/);
		assert.match(section, /TASK-001/);
		assert.match(section, /TASK-002/);
		const status = lastValue() as { metrics: { compactions_completed: number }; tasks: { total: number } };
		assert.equal(status.tasks.total, 2, "the task graph survived");
		assert.equal(status.metrics.compactions_completed, round, "each compaction was recorded as completed");
	}

	const journal = await readFile(join(dir, PATHS.events), "utf8");
	const events = journal
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line) as { type: string; data?: Record<string, unknown> });
	const started = events.filter((event) => event.type === "compaction.started");
	const completed = events.filter((event) => event.type === "compaction.completed");
	assert.equal(completed.length, 3);
	assert.equal(started.length, completed.length, "every compaction that completed was started as a transaction");
	const sizes = completed.map((event) => event.data as { tokensBefore: number; tokensAfter: number });
	for (const size of sizes) {
		assert.ok(typeof size.tokensBefore === "number" && size.tokensBefore > 0, "tokens before recorded");
		assert.ok(typeof size.tokensAfter === "number" && size.tokensAfter > 0, "tokens after recorded");
	}
});

/** The text of the last tool result, asserting it was an error. */
function lastError(): string {
	const last = h.results().at(-1);
	assert.ok(last !== undefined, "a tool result exists");
	assert.equal(last.isError, true, `expected a tool error, got: ${last.text}`);
	return last.text;
}

it("suspends safely when a budget is exhausted, reports it, and resumes after the limit is raised", async () => {
	// Budget changes are human-only by default; this policy lets the agent raise the limit itself.
	await setPiPolicy({ caps: { humanOnlyPaths: [] } });
	script(`
		await tools.${INIT_TOOL}({ objective: "Stay inside one millisecond", config: { budgets: { maxExecutionMs: 0 } } });
		return await tools.${TASK_ADD_TOOL}({ tasks: [{ title: "Work", objective: "do it", acceptance_criteria: ["done"] }] });
	`);
	assert.equal((await h.ask("Set up with no time budget.", context)).status, "done");

	script(`return await tools.${DELEGATE_TOOL}({ task_id: "TASK-001", role: "worker" });`);
	assert.equal((await h.ask("Delegate it.", context)).status, "done");
	assert.match(lastError(), /budget exhausted — execution time/);

	script(`return await tools.${STATUS_TOOL}({});`);
	assert.equal((await h.ask("Status?", context)).status, "done");
	const suspended = lastValue() as { phase: string; budget: { exhausted: boolean; reasons: string[] } };
	assert.equal(suspended.phase, "budget_exhausted");
	assert.equal(suspended.budget.exhausted, true);
	assert.match(suspended.budget.reasons.join(" "), /execution time/);

	// Raising the limit resumes execution from the persisted state.
	script(`return await tools.${BUDGET_TOOL}({ change: { budgets: { maxExecutionMs: null } } });`);
	assert.equal((await h.ask("Raise the limit.", context)).status, "done");
	const raised = lastValue() as { phase: string; exhausted: boolean };
	assert.equal(raised.phase, "executing");
	assert.equal(raised.exhausted, false);

	// The task graph is intact and delegation now gets past the budget (and stops at the missing subagents plugin).
	script(`return await tools.${DELEGATE_TOOL}({ task_id: "TASK-001", role: "worker" });`);
	assert.equal((await h.ask("Delegate again.", context)).status, "done");
	assert.match(lastError(), /subagents tools/);

	script(`return await tools.${STATUS_TOOL}({});`);
	assert.equal((await h.ask("Status again?", context)).status, "done");
	const resumed = lastValue() as { tasks: { counts: Record<string, number> } };
	assert.equal(resumed.tasks.counts.READY, 1);
	const journal = await readFile(join(dir, PATHS.events), "utf8");
	assert.match(journal, /"type":"budget.exhausted"/);
});

it("replans dynamically: a task added later as a dependency reorders the graph, and upstream change invalidates downstream", async () => {
	script(`
		await tools.${INIT_TOOL}({ objective: "Handle a discovered dependency" });
		await tools.${TASK_ADD_TOOL}({ tasks: [
			{ title: "First", objective: "one", acceptance_criteria: ["done"] },
			{ title: "Second", objective: "two", dependencies: ["TASK-001"], acceptance_criteria: ["done"] },
		] });
		await tools.${TASK_UPDATE_TOOL}({ id: "TASK-001", status: "RUNNING" });
		await tools.${TASK_UPDATE_TOOL}({ id: "TASK-001", status: "AWAITING_VALIDATION" });
		await tools.${VALIDATE_TOOL}({ task_id: "TASK-001", outcome: "PASS", evidence: ["verified"] });
		await tools.${TASK_UPDATE_TOOL}({ id: "TASK-002", status: "RUNNING" });
		await tools.${TASK_UPDATE_TOOL}({ id: "TASK-002", status: "AWAITING_VALIDATION" });
		return await tools.${VALIDATE_TOOL}({ task_id: "TASK-002", outcome: "PASS", evidence: ["verified"] });
	`);
	assert.equal((await h.ask("Finish both.", context)).status, "done");

	// A newly discovered dependency makes a new task READY and the completed upstream's change invalidates its dependent.
	script(`
		await tools.${TASK_ADD_TOOL}({ tasks: [{ title: "Newly discovered", objective: "do the missing bit", priority: "critical", acceptance_criteria: ["gap closed"] }] });
		return await tools.${TASK_INVALIDATE_TOOL}({ id: "TASK-001", reason: "first task's result changed" });
	`);
	assert.equal((await h.ask("Replan.", context)).status, "done");
	const invalidated = lastValue() as { reopened: string[] };
	assert.deepEqual(invalidated.reopened, ["TASK-002"]);

	script(`return await tools.${NEXT_TASKS_TOOL}({});`);
	assert.equal((await h.ask("What runs now?", context)).status, "done");
	const next = lastValue() as { eligible: { id: string; invalidated_by: string | null }[] };
	// The new critical task goes first; the invalidated dependent is READY again (its dependency stayed complete).
	assert.deepEqual(
		next.eligible.map((task) => task.id),
		["TASK-003", "TASK-002"],
	);
	assert.match(next.eligible[1]!.invalidated_by ?? "", /TASK-001: first task's result changed/);
});

it("opens a version 1 config file: status still works and a settings write upgrades the file to version 2", async () => {
	script(`return await tools.${INIT_TOOL}({ objective: "Old config file" });`);
	assert.equal((await h.ask("Start.", context)).status, "done");
	// Replace the config with a real version 1 file, as an older plugin version would have left it.
	const legacy = {
		version: 1,
		budgets: {
			maxTotalTokens: 75_000,
			maxTaskTokens: null,
			maxAgentTokens: null,
			maxConcurrentAgents: 2,
			maxAttempts: 3,
			maxExecutionMs: null,
			maxDelegationDepth: 1,
		},
		context: {
			targetCeilingTokens: 200_000,
			reservedOutputTokens: 16_000,
			reinjectionTokens: 4_000,
			safetyMarginTokens: 8_000,
			softRatio: 0.75,
			hardRatio: 0.9,
		},
		modelRouting: { light: null, general: null, reasoning: null, verification: null },
		leaseMs: 600_000,
		autoContinue: true,
		maxAgentsListed: 6,
		maxTasksInPrompt: 10,
	};
	const configFile = join(dir, PATHS.config);
	await writeFile(configFile, `${JSON.stringify(legacy, null, "\t")}\n`, "utf8");

	script(`return await tools.${STATUS_TOOL}({});`);
	assert.equal((await h.ask("Status with an old config.", context)).status, "done");
	const status = lastValue() as { objective: string; budget: { limits: { maxTotalTokens: number | null } } };
	assert.equal(status.objective, "Old config file");
	assert.equal(status.budget.limits.maxTotalTokens, 75_000);
	assert.equal(JSON.parse(await readFile(configFile, "utf8")).version, 1, "a read does not rewrite the old file");

	// The agent's next settings change materialises version 2.
	script(`return await tools.${BUDGET_TOOL}({ change: { scheduling: { maxConcurrentAgents: 3 } } });`);
	assert.equal((await h.ask("Raise concurrency.", context)).status, "done");
	const written = JSON.parse(await readFile(configFile, "utf8")) as {
		version: number;
		scheduling: { maxConcurrentAgents: number; leaseMinutes: number };
		context: { prompt: { maxOpenTasks: number } };
	};
	assert.equal(written.version, 2);
	assert.equal(written.scheduling.maxConcurrentAgents, 3);
	assert.equal(written.scheduling.leaseMinutes, 10, "the old leaseMs 600000 became 10 minutes");
	assert.equal(written.context.prompt.maxOpenTasks, 10);
});

it("applies place policy caps and guardrails: clamped effective config reported by status, delegation refused when the policy forbids it", async () => {
	await setPiPolicy({
		caps: { targetCeilingTokens: 100_000, maxConcurrentAgents: 2, allowDelegation: false },
	});
	script(`
		await tools.${INIT_TOOL}({ objective: "Follow the place policy" });
		await tools.${TASK_ADD_TOOL}({ tasks: [{ title: "Work", objective: "do it", acceptance_criteria: ["done"] }] });
		return await tools.${STATUS_TOOL}({});
	`);
	assert.equal((await h.ask("Start under policy.", context)).status, "done");
	const status = lastValue() as {
		context: { effective_budget: number; ceiling: number };
		clamped: { path: string; requested: unknown; effective: unknown }[];
	};
	// Effective budget: min(250000, policy 100000) − 16000 − 4000 − 8000 = 72000.
	assert.equal(status.context.effective_budget, 72_000);
	assert.equal(status.context.ceiling, 100_000);
	const byPath = new Map(status.clamped.map((entry) => [entry.path, entry]));
	assert.deepEqual(byPath.get("scheduling.maxConcurrentAgents")?.requested, 3);
	assert.deepEqual(byPath.get("scheduling.maxConcurrentAgents")?.effective, 2);
	assert.deepEqual(byPath.get("context.targetCeilingTokens")?.requested, 250_000);
	assert.deepEqual(byPath.get("context.targetCeilingTokens")?.effective, 100_000);

	// The scheduler sees the capped concurrency: 2 free slots.
	script(`return await tools.${NEXT_TASKS_TOOL}({});`);
	assert.equal((await h.ask("What runs?", context)).status, "done");
	const next = lastValue() as { slots: number };
	assert.equal(next.slots, 2);

	// Guardrail: delegation is refused before anything about subagents is checked.
	script(`return await tools.${DELEGATE_TOOL}({ task_id: "TASK-001", role: "worker", wait: true });`);
	assert.equal((await h.ask("Delegate.", context)).status, "done");
	assert.match(lastError(), /delegation to subagents is not allowed by place policy/);
});

it("configure lets the agent tune project settings within policy: clamped values, human-only paths refused, profiles applied when allowed", async () => {
	await setPiPolicy({
		caps: { maxConcurrentAgents: 2, targetCeilingTokens: 100_000 },
	});
	script(`return await tools.${INIT_TOOL}({ objective: "Tune the settings", profile: "balanced" });`);
	assert.equal((await h.ask("Start.", context)).status, "done");
	const init = lastValue() as { profile: string };
	assert.equal(init.profile, "balanced");

	// Ordinary settings are the agent's to change; policy caps clamp them and the answer says so.
	script(
		`return await tools.${CONFIGURE_TOOL}({ change: { scheduling: { maxConcurrentAgents: 5 }, planning: { maxTasksPerAdd: 9 } } });`,
	);
	assert.equal((await h.ask("Tune.", context)).status, "done");
	const tuned = lastValue() as {
		profile: string;
		requested: { scheduling: { maxConcurrentAgents: number }; planning: { maxTasksPerAdd: number } };
		effective: { scheduling: { maxConcurrentAgents: number }; planning: { maxTasksPerAdd: number } };
		clamped: { path: string; requested: unknown; effective: unknown }[];
		checkpoint: string | null;
	};
	assert.equal(tuned.requested.scheduling.maxConcurrentAgents, 5, "the requested value is saved");
	assert.equal(tuned.effective.scheduling.maxConcurrentAgents, 2, "policy caps it at 2");
	assert.equal(tuned.requested.planning.maxTasksPerAdd, 9);
	assert.equal(tuned.effective.planning.maxTasksPerAdd, 9);
	assert.ok(tuned.clamped.some((entry) => entry.path === "scheduling.maxConcurrentAgents"));
	assert.match(tuned.checkpoint ?? "", /^checkpoint-\d{4}$/);
	assert.equal(tuned.profile, "custom", "the project diverged from Balanced");

	// Read-only configure returns the saved and effective config with no checkpoint.
	script(`return await tools.${CONFIGURE_TOOL}({});`);
	assert.equal((await h.ask("Read settings.", context)).status, "done");
	const read = lastValue() as { requested: { planning: { maxTasksPerAdd: number } }; checkpoint: string | null };
	assert.equal(read.requested.planning.maxTasksPerAdd, 9);
	assert.equal(read.checkpoint, null);

	// Budgets and validation are human-only under the default policy.
	script(`return await tools.${CONFIGURE_TOOL}({ change: { budgets: { maxTotalTokens: 1000 } } });`);
	assert.equal((await h.ask("Budget change.", context)).status, "done");
	assert.match(lastError(), /budgets\.maxTotalTokens is human-only by place policy/);
	script(`return await tools.${CONFIGURE_TOOL}({ change: { validation: { minEvidenceItems: 2 } } });`);
	assert.equal((await h.ask("Validation change.", context)).status, "done");
	assert.match(lastError(), /validation\.minEvidenceItems is human-only/);
	// A profile touches budget and validation fields, so it is refused under the same policy.
	script(`return await tools.${CONFIGURE_TOOL}({ profile: "thorough" });`);
	assert.equal((await h.ask("Profile change.", context)).status, "done");
	assert.match(lastError(), /human-only by place policy/);

	// When the policy allows human-only paths to be changed, a profile applies and is clamped by the caps.
	await setPiPolicy({ caps: { humanOnlyPaths: [] } });
	script(`return await tools.${CONFIGURE_TOOL}({ profile: "thorough" });`);
	assert.equal((await h.ask("Apply Thorough.", context)).status, "done");
	const thorough = lastValue() as {
		profile: string;
		requested: { scheduling: { maxConcurrentAgents: number }; validation: { independentVerifier: string } };
		effective: { scheduling: { maxConcurrentAgents: number }; context: { targetCeilingTokens: number } };
		clamped: { path: string }[];
	};
	assert.equal(thorough.requested.scheduling.maxConcurrentAgents, 5);
	assert.equal(thorough.requested.validation.independentVerifier, "critical");
	assert.equal(thorough.effective.scheduling.maxConcurrentAgents, 2);
	assert.equal(thorough.effective.context.targetCeilingTokens, 100_000);
	assert.ok(thorough.clamped.some((entry) => entry.path === "context.targetCeilingTokens"));
	assert.equal(
		thorough.profile,
		"custom",
		"the earlier non-bundle planning setting (maxTasksPerAdd 9) keeps the project off the bundle",
	);

	// With agent configuration disabled, even ordinary changes are refused.
	await setPiPolicy({ caps: { allowAgentConfig: false } });
	script(`return await tools.${CONFIGURE_TOOL}({ change: { planning: { maxTasksPerAdd: 4 } } });`);
	assert.equal((await h.ask("Blocked change.", context)).status, "done");
	assert.match(lastError(), /not allowed for agents at this place/);
});

it("applies planning, knowledge and checkpoint settings", async () => {
	script(`
		return await tools.${INIT_TOOL}({ objective: "Planning rules", config: {
			planning: { defaultTaskPriority: "high", defaultTokenBudget: 5000, maxTasksPerAdd: 2, maxTasksPerGraph: 3, requireAcceptanceCriteria: true },
			budgets: { maxAttempts: 4 },
			knowledge: { maxContentChars: 200, kindsEnabled: ["lesson"] },
			recovery: { checkpointOn: { taskCreated: true } },
		} });
	`);
	assert.equal((await h.ask("Start with planning settings.", context)).status, "done");

	script(`
		const added = await tools.${TASK_ADD_TOOL}({ tasks: [
			{ title: "First", objective: "one", acceptance_criteria: ["one done"] },
			{ title: "Second", objective: "two", acceptance_criteria: ["two done"] },
		] });
		const status = await tools.${STATUS_TOOL}({});
		return { added, status };
	`);
	assert.equal((await h.ask("Add two defaults.", context)).status, "done");
	const added = lastValue() as {
		added: { tasks: { priority: string; max_attempts: number; token_budget: number | null }[] };
		status: { checkpoint: string | null };
	};
	assert.equal(added.added.tasks[0]!.priority, "high", "default task priority");
	assert.equal(added.added.tasks[0]!.max_attempts, 4, "default attempts from budgets.maxAttempts");
	assert.equal(added.added.tasks[0]!.token_budget, 5000, "default token budget");
	assert.equal(added.status.checkpoint, "checkpoint-0002", "taskCreated wrote an automatic checkpoint");

	script(`return await tools.${TASK_ADD_TOOL}({ tasks: [{ title: "No criteria", objective: "x" }] });`);
	assert.equal((await h.ask("Missing criteria.", context)).status, "done");
	assert.match(lastError(), /needs at least one acceptance criterion/);

	script(`return await tools.${TASK_ADD_TOOL}({ tasks: [
		{ title: "A", objective: "a", acceptance_criteria: ["ok"] },
		{ title: "B", objective: "b", acceptance_criteria: ["ok"] },
		{ title: "C", objective: "c", acceptance_criteria: ["ok"] },
	] });`);
	assert.equal((await h.ask("Too many in one call.", context)).status, "done");
	assert.match(lastError(), /at most 2 tasks/);

	script(`return await tools.${TASK_ADD_TOOL}({ tasks: [
		{ title: "D", objective: "d", acceptance_criteria: ["ok"] },
		{ title: "E", objective: "e", acceptance_criteria: ["ok"] },
	] });`);
	assert.equal((await h.ask("Over the graph limit.", context)).status, "done");
	assert.match(lastError(), /limited to 3 tasks/);

	script(
		`return await tools.${KNOWLEDGE_TOOL}({ kind: "lesson", status: "verified", title: "A lesson", content: "short lesson", provenance: "test" });`,
	);
	assert.equal((await h.ask("Record a lesson.", context)).status, "done");
	assert.equal((lastValue() as { id: string }).id, "KN-001");
	script(
		`return await tools.${KNOWLEDGE_TOOL}({ kind: "decision", status: "verified", title: "No", content: "not allowed", provenance: "test" });`,
	);
	assert.equal((await h.ask("Record a disabled kind.", context)).status, "done");
	assert.match(lastError(), /kind "decision" is disabled/);
	script(
		`return await tools.${KNOWLEDGE_TOOL}({ kind: "lesson", status: "assumption", title: "Too long", content: "${"x".repeat(210)}" });`,
	);
	assert.equal((await h.ask("Record too long content.", context)).status, "done");
	assert.match(lastError(), /maxContentChars allows 200/);
});

it("applies scheduling order and prompt-block settings to the scheduler and reinjected prompt", async () => {
	script(`
		return await tools.${INIT_TOOL}({ objective: "Prompt objective ${"x".repeat(160)}UNIQUE-TAIL-MARKER", config: {
			scheduling: { priorityOrder: ["low", "normal", "high", "critical"], useCriticalPath: false },
			context: { prompt: { maxChars: 2000, maxObjectiveChars: 120, blocks: { agents: false, knowledge: false, nextActions: false } } },
		} });
	`);
	assert.equal((await h.ask("Start with prompt settings.", context)).status, "done");
	script(`
		await tools.${TASK_ADD_TOOL}({ tasks: [
			{ title: "Normal", objective: "n", acceptance_criteria: ["ok"] },
			{ title: "High", objective: "h", priority: "high", acceptance_criteria: ["ok"] },
			{ title: "Low", objective: "l", priority: "low", acceptance_criteria: ["ok"] },
		] });
		await tools.${KNOWLEDGE_TOOL}({ kind: "lesson", status: "verified", title: "Verified fact", content: "Known.", provenance: "test" });
		return await tools.${NEXT_TASKS_TOOL}({});
	`);
	assert.equal((await h.ask("What runs now?", context)).status, "done");
	const next = lastValue() as { eligible: { id: string }[] };
	// Custom priority order puts Low first, then Normal, then High; critical-path tie-break is off.
	assert.deepEqual(
		next.eligible.map((task) => task.id),
		["TASK-003", "TASK-001", "TASK-002"],
	);
	const section = h.sections().get("conductor");
	assert.ok(section !== undefined, "the prompt section is present");
	assert.ok(section.length <= 2000, `section bounded by config maxChars: ${section.length}`);
	assert.match(section, /Objective: Prompt objective/);
	assert.doesNotMatch(section, /UNIQUE-TAIL-MARKER/, "objective truncated to maxObjectiveChars");
	assert.doesNotMatch(section, /Verified knowledge:/, "knowledge block off");
	assert.doesNotMatch(section, /Next actions:/, "next actions block off");
});

it("applies validation settings: evidence minimums, deterministic commands and independent verifier", async () => {
	await setPiPolicy({ caps: { allowValidationCommands: true, humanOnlyPaths: [] } });
	script(`
		await tools.${INIT_TOOL}({ objective: "Validate thoroughly", config: {
			validation: {
				minEvidenceItems: 2, minEvidenceChars: 5, independentVerifier: "critical", allowSelfValidation: true,
				correctiveTask: { enabled: false },
				commands: [{ name: "true check", command: "true", required: true, timeoutMs: 5000 }],
			},
		} });
		return await tools.${TASK_ADD_TOOL}({ tasks: [{ title: "Critical work", objective: "do it", priority: "critical", acceptance_criteria: ["works"] }] });
	`);
	assert.equal((await h.ask("Set up validation.", context)).status, "done");

	// Claim 1: one short evidence line plus the command's evidence is not two qualifying items.
	script(`
		await tools.${TASK_UPDATE_TOOL}({ id: "TASK-001", status: "RUNNING" });
		await tools.${TASK_UPDATE_TOOL}({ id: "TASK-001", status: "AWAITING_VALIDATION" });
		return await tools.${VALIDATE_TOOL}({ task_id: "TASK-001", outcome: "PASS", evidence: ["ok"], validator: "verifier-agent" });
	`);
	assert.equal((await h.ask("Validate with too little evidence.", context)).status, "done");
	const tooLittle = lastValue() as { outcome: string; accepted: boolean; retryable: boolean; reasons: string[] };
	assert.equal(tooLittle.outcome, "INSUFFICIENT_EVIDENCE");
	assert.equal(tooLittle.accepted, false);
	assert.equal(tooLittle.retryable, true);
	assert.match(tooLittle.reasons.join(" "), /only 1 of 2 required evidence items were at least 5 characters/);

	// Claim 2: a self-validation of a critical task is refused by the independent verifier rule.
	script(`
		await tools.${TASK_UPDATE_TOOL}({ id: "TASK-001", status: "RUNNING" });
		await tools.${TASK_UPDATE_TOOL}({ id: "TASK-001", status: "AWAITING_VALIDATION" });
		return await tools.${VALIDATE_TOOL}({ task_id: "TASK-001", outcome: "PASS", evidence: ["passed tests", "checked files"], validator: "conductor" });
	`);
	assert.equal((await h.ask("Validate with self verdict.", context)).status, "done");
	const self = lastValue() as { outcome: string; accepted: boolean; reasons: string[] };
	assert.equal(self.outcome, "INSUFFICIENT_EVIDENCE");
	assert.match(self.reasons.join(" "), /separate verifier's PASS is required for critical tasks/);

	// Claim 3: two qualifying evidence items, a separate verifier, and the required command passing → PASS.
	script(`
		await tools.${TASK_UPDATE_TOOL}({ id: "TASK-001", status: "RUNNING" });
		await tools.${TASK_UPDATE_TOOL}({ id: "TASK-001", status: "AWAITING_VALIDATION" });
		return await tools.${VALIDATE_TOOL}({ task_id: "TASK-001", outcome: "PASS", evidence: ["passed tests", "checked files"], validator: "verifier-agent" });
	`);
	assert.equal((await h.ask("Validate with an independent verifier.", context)).status, "done");
	const passed = lastValue() as { outcome: string; accepted: boolean; task: { status: string } };
	assert.equal(passed.outcome, "PASS");
	assert.equal(passed.accepted, true);
	assert.equal(passed.task.status, "COMPLETED");

	// A required command that fails forces FAIL and reopens the task (corrective task creation is off).
	script(
		`return await tools.${CONFIGURE_TOOL}({ change: { validation: { commands: [{ name: "false check", command: "false", required: true, timeoutMs: 5000 }] } } });`,
	);
	assert.equal((await h.ask("Switch to a failing command.", context)).status, "done");
	script(`
		await tools.${TASK_ADD_TOOL}({ tasks: [{ title: "Second", objective: "second", acceptance_criteria: ["works"] }] });
		await tools.${TASK_UPDATE_TOOL}({ id: "TASK-002", status: "RUNNING" });
		await tools.${TASK_UPDATE_TOOL}({ id: "TASK-002", status: "AWAITING_VALIDATION" });
		return await tools.${VALIDATE_TOOL}({ task_id: "TASK-002", outcome: "PASS", evidence: ["passed tests", "checked files"], validator: "verifier-agent" });
	`);
	assert.equal((await h.ask("Validate with failing command.", context)).status, "done");
	const failed = lastValue() as { outcome: string; accepted: boolean; retryable: boolean; reasons: string[] };
	assert.equal(failed.outcome, "FAIL");
	assert.equal(failed.accepted, false);
	assert.equal(failed.retryable, true);
	assert.match(failed.reasons.join(" "), /false check failed/);
});

it("auto-recovers an expired task on the next tool call when recovery.autoRecoverOnOpen is on", async () => {
	script(`
		await tools.${INIT_TOOL}({ objective: "Auto recovery", config: { recovery: { autoRecoverOnOpen: true, leaseExpiryPolicy: "fail" } } });
		return await tools.${TASK_ADD_TOOL}({ tasks: [{ title: "Interrupted", objective: "work", acceptance_criteria: ["done"] }] });
	`);
	assert.equal((await h.ask("Set up.", context)).status, "done");
	script(`return await tools.${TASK_UPDATE_TOOL}({ id: "TASK-001", status: "RUNNING" });`);
	assert.equal((await h.ask("Run it.", context)).status, "done");
	// Simulate a crash: the task is RUNNING while its lease is already past.
	const taskFile = join(dir, PATHS.tasks, "TASK-001.md");
	const taskText = await readFile(taskFile, "utf8");
	await writeFile(taskFile, taskText.replace(/"expiresAt":\d+/, '"expiresAt": 1'), "utf8");

	script(`return await tools.${STATUS_TOOL}({});`);
	assert.equal((await h.ask("Check status.", context)).status, "done");
	const status = lastValue() as { tasks: { counts: Record<string, number> }; metrics: { recovery_count: number } };
	assert.equal(status.tasks.counts.FAILED, 1, "leaseExpiryPolicy fail marked the expired task FAILED");
	assert.equal(status.tasks.counts.RUNNING, 0);
	assert.equal(status.metrics.recovery_count, 1, "autoRecoverOnOpen ran recovery without a recover call");
});

it("recovers from a restart: checkpoint intact, interrupted task reconciled, same task graph", async () => {
	script(`
		await tools.${INIT_TOOL}({ objective: "Recover after crash", acceptance_criteria: ["no lost task"] });
		await tools.${TASK_ADD_TOOL}({ tasks: [
			{ title: "Done first", objective: "one", acceptance_criteria: ["one is done"] },
			{ title: "Interrupted", objective: "two", dependencies: ["TASK-001"], acceptance_criteria: ["two done"] },
		] });
		return await tools.${CHECKPOINT_TOOL}({ note: "before crash" });
	`);
	assert.equal((await h.ask("Set up.", context)).status, "done");
	// Finish task 1 so task 2 becomes READY, claim task 2 so it is RUNNING, then simulate a crash: its lease and agent vanish.
	script(`
		await tools.${TASK_UPDATE_TOOL}({ id: "TASK-001", status: "RUNNING" });
		await tools.${TASK_UPDATE_TOOL}({ id: "TASK-001", status: "AWAITING_VALIDATION" });
		await tools.${VALIDATE_TOOL}({ task_id: "TASK-001", outcome: "PASS", evidence: ["checked"] });
		return await tools.${TASK_UPDATE_TOOL}({ id: "TASK-002", status: "RUNNING" });
	`);
	assert.equal((await h.ask("Advance.", context)).status, "done");
	assert.equal((lastValue() as { task: { status: string } }).task.status, "RUNNING");

	// Crash and restart the worker after time passed: the task file still claims RUNNING, but its lease expired.
	// (The fixture rewrites the lease deadline to a past instant instead of sleeping out the default 30 minutes.)
	const taskFile = join(dir, PATHS.tasks, "TASK-002.md");
	const taskText = await readFile(taskFile, "utf8");
	await writeFile(taskFile, taskText.replace(/"expiresAt":\d+/, '"expiresAt": 1'), "utf8");
	await h.restart(context);
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code: `return await tools.${RECOVER_TOOL}({});` })], {
			stopReason: "toolUse",
		}),
		fauxAssistantMessage([fauxText("Recovered.")]),
	]);
	assert.equal((await h.ask("Recover.", context)).status, "done");
	const report = lastValue() as { findings: { kind: string; task_id?: string }[]; replayed_events: number };
	assert.ok(
		report.findings.some((finding) => finding.kind === "lease-expired" && finding.task_id === "TASK-002"),
		JSON.stringify(report),
	);

	script(`return await tools.${STATUS_TOOL}({});`);
	assert.equal((await h.ask("Status after recovery.", context)).status, "done");
	const status = lastValue() as {
		tasks: { counts: Record<string, number>; total: number };
		metrics: { recovery_count: number };
	};
	assert.equal(status.tasks.total, 2);
	assert.equal(status.tasks.counts.COMPLETED, 1);
	assert.equal(status.tasks.counts.READY, 1);
	assert.equal(status.tasks.counts.RUNNING, 0);
	assert.equal(status.metrics.recovery_count, 1);
});
