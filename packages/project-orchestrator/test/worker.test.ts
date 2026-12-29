// A project's agents on a real worker with a faux model: the orchestrator gets its prompt with the goal, and a
// conversation's note reaches the project. With the subagents plugin beside it, the project's coordination rules run
// for real: the thread limit and its refusals, concurrent questions, the verification gate before resolving, and a
// report's notice kept once by its run.
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	ThingsList,
	until,
	type WithTicks,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId, type ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { type ProviderRows, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type ModelRole, ProjectKind } from "../contract.ts";
import { nearestThinking } from "../src/shared/roles.ts";
import { pass as sweepPass } from "../src/sweep.ts";
import { installed, pluginCopy } from "./plugin-copy.ts";

let t: TestServer;
let h: TestHarness;
let copy: Awaited<ReturnType<typeof pluginCopy>>;
/** The subagents plugin, beside the project's, so threads can be spawned and run under the project's rules. */
const SUBAGENTS = join(installed("@earendil-works/pi-roam"), "plugins", "subagents");
beforeEach(async () => {
	copy = await pluginCopy();
	t = await testServer({ plugins: [copy.dir, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [copy.dir, SUBAGENTS], settings: "agent thing" }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		await copy?.remove();
	}
});

const script = (code: string) => fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" });

it("tells the orchestrator its role and goal, and takes a note", async () => {
	const principal = await owner(t, context);
	const asOwner = <V>(work: Parameters<typeof t.host.root<V>>[0]) => t.host.root(work, context, { principal });
	const thing = await asOwner(async (ctx) => {
		const here = await ctx.get(Workspace, { workspace: h.workspace });
		return (await here.makeThing!({ kind: ProjectKind.name, name: "Films", input: {} }, ctx)).thing;
	});
	await asOwner(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: ProjectKind.name, from: "" });
		const row = (await until(list.list, ({ rows }) => rows.length > 0, within("the row", ctx))).rows[0]!;
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: idOf(ProjectKind, row)! });
		await project.setGoal!({ goal: "Make five films" }, ctx);
	});
	await h.held(thing, ({ ref }) => (ref as { goal?: { value: string } }).goal?.value === "Make five films", context);
	h.respond([fauxAssistantMessage([fauxText("Hello.")])]);
	await h.ask("Hi", context);
	const section = h.sections().get("project") ?? "";
	assert.match(section, /you are its orchestrator/);
	assert.match(section, /Make five films/);
	assert.match(section, /Threads get a model by role/);
	assert.match(section, /No model roles are set in this project yet/);
	assert.match(section, /pi__providers__model_provider__models/);
	assert.match(section, /cost\.input \+ cost\.output/);
	assert.match(h.sections().get("shared-work") ?? "", /give each a worktree of its own/);

	// The test worker has no subagents plugin, so the note is the main conversation's own.
	h.respond([
		script('return await tools.apo__project_orchestrator__project__note({ line: "First cut is ready" });'),
		fauxAssistantMessage([fauxText("Noted.")]),
	]);
	assert.equal((await h.ask("Note it.", context)).status, "done");
	await asOwner(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: ProjectKind.name, from: "" });
		const row = (await until(list.list, ({ rows }) => rows.length > 0, within("the row", ctx))).rows[0]!;
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: idOf(ProjectKind, row)! });
		const notes = await until(project.notes!, (all) => Object.keys(all).length > 0, within("the note", ctx));
		assert.deepEqual(
			Object.values(notes).map(({ line }) => line),
			["First cut is ready"],
		);
	});

	// Steps, then how many are done, each alone: the line stays.
	h.respond([
		script(
			'const note = tools.apo__project_orchestrator__project__note; const refused = await note({ status: "ready" }).then(() => "", String); await note({ steps: ["Cut it", "Share it"] }); await note({ done: 1 }); return refused;',
		),
		fauxAssistantMessage([fauxText("Noted.")]),
	]);
	assert.equal((await h.ask("Plan it.", context)).status, "done");
	await asOwner(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: ProjectKind.name, from: "" });
		const row = (await until(list.list, ({ rows }) => rows.length > 0, within("the row", ctx))).rows[0]!;
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: idOf(ProjectKind, row)! });
		const plans = await until(project.plans!, (all) => Object.values(all)[0]?.done === 1, within("the plan", ctx));
		assert.deepEqual(Object.values(plans), [{ steps: ["Cut it", "Share it"], done: 1 }]);
		assert.equal(Object.values(project.notes!.value)[0]?.line, "First cut is ready");
	});

	// A report is a thread's: the orchestrator is refused, and the project keeps none of it.
	h.respond([
		script(
			'return await tools.apo__project_orchestrator__project__report({ kind: "problem", summary: "No sandbox" }).then(() => "sent", (error) => String(error));',
		),
		fauxAssistantMessage([fauxText("Refused.")]),
	]);
	assert.equal((await h.ask("Report it.", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /only a thread reports/);
	await asOwner(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.workspace, kind: ProjectKind.name, from: "" });
		const row = (await until(list.list, ({ rows }) => rows.length > 0, within("the row", ctx))).rows[0]!;
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: idOf(ProjectKind, row)! });
		assert.deepEqual(project.reports!.value, {});
	});
	assert.deepEqual(h.errors, []);
});

/** The project's read tick, and the fields of it the tests wait for. */
type ProjectRead = WithTicks<(typeof ProjectKind)["contract"], ["read"]>;
type ReadKey = "noticed" | "notices" | "refusals" | "asked" | "verified" | "knowledge";
type ReadValue<K extends ReadKey> = ProjectRead[K] extends { readonly value: infer T } ? T : never;

/** Runs `work` on the test server as the machine's owner. */
async function asOwner<V>(work: (ctx: Parameters<Parameters<typeof t.host.root<V>>[0]>[0]) => Promise<V>): Promise<V> {
	const principal = await owner(t, context);
	return t.host.root(work, context, { principal });
}

/** Makes a project thing in the harness's session, as a person does. */
async function makeProject(): Promise<string> {
	return asOwner(async (ctx) => {
		const here = await ctx.get(Workspace, { workspace: h.workspace });
		return (await here.makeThing!({ kind: ProjectKind.name, name: "Films", input: {} }, ctx)).thing;
	});
}

/** A field of the project's read tick, read as the owner once `done` says it is there. */
async function projectValue<K extends ReadKey>(
	thing: string,
	field: K,
	done: (value: ReadValue<K>) => boolean = (value) => value !== undefined,
): Promise<ReadValue<K>> {
	return asOwner(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			const read = withTicks(project, "read");
			if (read === undefined) throw new Error("projects: no read tick on the project");
			const value = await until(
				read[field] as never,
				(now: unknown) => now !== undefined && done(now as ReadValue<K>),
				within(`the project's ${field}`, ctx),
			);
			return value as ReadValue<K>;
		} finally {
			project.release();
		}
	});
}

/** Sets the project's model roles as its owner, waiting until the worker holds them. */
async function setRoles(thing: string, roles: readonly ModelRole[]): Promise<void> {
	await asOwner(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			await withTicks(project, "edit")!.setRoles({ roles: [...roles] }, ctx);
		} finally {
			project.release();
		}
	});
	await h.held(
		thing as never,
		({ ref }) => {
			const held = (ref as { roles?: { value: readonly ModelRole[] } }).roles?.value ?? [];
			return (
				held.length === roles.length &&
				held.every((one, at) => one.name === roles[at]?.name && one.prompt === roles[at]?.prompt)
			);
		},
		context,
	);
}

/** The models the session's agents are offered, as the server lists them. */
async function offeredRows(): Promise<readonly ProviderRows[]> {
	const held = await t.host.get(SessionModels, { workspace: h.workspace, agents: "own" }, context);
	await until(held.complete, (now) => now === true, within("the offered models", context));
	return held.list === undefined ? [] : await held.list({}, context);
}

/** The last codemode tool result's text, parsed as JSON. */
function lastOutput<T>(): T {
	const result = h.results().at(-1);
	assert.equal(result?.tool, "codemode");
	assert.equal(result?.isError, false, result?.text);
	return JSON.parse(result!.text.split("Output:\n").at(-1)!) as T;
}

/** Waits up to five seconds for `read` to give a value `done` accepts. */
async function eventually<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
	const deadline = Date.now() + 5_000;
	for (;;) {
		const value = await read();
		if (done(value)) return value;
		if (Date.now() > deadline) throw new Error("timed out waiting for what was expected");
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
}

/** Sets the project's thread limit as a person edits it. */
async function setLimit(thing: string, limit: number): Promise<void> {
	await asOwner(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			await project.setThreadLimit!({ limit }, ctx);
		} finally {
			project.release();
		}
	});
}

it("keeps a report's notice once by its run and tells the orchestrator each new report", async () => {
	const thing = await makeProject();
	h.respond([
		// The orchestrator starts a thread; the thread reports; each finishes its turn.
		script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Start." });'),
		script(
			'return await tools.apo__project_orchestrator__project__report({ kind: "progress", summary: "Half done" });',
		),
		fauxAssistantMessage([fauxText("Cut it is at work.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const notices = await projectValue(thing, "notices", (all) => all.length === 1);
	assert.equal(notices.length, 1);
	const [first] = notices;
	assert.match(first!.id, /^report:\d+:\d+$/, "run-keyed: the thread's conversation and the call's task");
	assert.equal(first!.kind, "report");
	assert.match(first!.text, /^Thread report \(progress\): Half done$/);
	const noticed = await projectValue(thing, "noticed");
	assert.deepEqual(noticed, [first!.id]);
	assert.deepEqual(h.errors, []);

	// A second report is a new run, so a new id, and is delivered too.
	h.respond([
		script('return await tools.pi__subagents__tools__send({ name: "Cut it", task: "Report again." });'),
		script(
			'return await tools.apo__project_orchestrator__project__report({ kind: "progress", summary: "Almost done" });',
		),
		fauxAssistantMessage([fauxText("It is at work.")]),
		fauxAssistantMessage([fauxText("Sent.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Ask it again.", context)).status, "done");
	const after = await projectValue(thing, "notices", (all) => all.length === 2);
	assert.equal(after.length, 2);
	assert.notEqual(after[1]!.id, first!.id);
	assert.match(after[1]!.text, /Almost done/);
	assert.deepEqual(h.errors, []);
});

it("refuses a spawn past the project's thread limit and remembers the refusal by name", async () => {
	const thing = await makeProject();
	await setLimit(thing, 1);
	h.respond([
		script(
			'const spawn = tools.pi__subagents__tools__spawn; const out = {}; await spawn({ name: "First", task: "Start." }); try { await spawn({ name: "Second", task: "Start." }); out.second = "started"; } catch (error) { out.second = String(error); } return out;',
		),
		fauxAssistantMessage([fauxText("First is at work.")]),
		fauxAssistantMessage([fauxText("One refused.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const blocked = h.results().at(-1)?.text ?? "";
	assert.match(blocked, /all 1 thread rooms are in use \(the project's limit\)/);
	assert.match(blocked, /Second/);
	assert.match(blocked, /was not started/);
	const refusals = await projectValue(thing, "refusals", (all) => all.length === 1);
	assert.deepEqual(
		refusals.map(({ name }) => name),
		["Second"],
	);
	assert.deepEqual(h.errors, []);
});

it("records a thread's question to a person with its request id", async () => {
	const thing = await makeProject();
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Ask it", task: "Ask the person." });'),
		script('return await tools.pi__things__workspace__ask({ question: "Which cut?" });'),
		fauxAssistantMessage([fauxText("Asked.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const asked = await projectValue(thing, "asked", (all) => Object.keys(all).length === 1);
	const entries = Object.values(asked);
	assert.equal(entries.length, 1);
	assert.equal(entries[0]!.question, "Which cut?");
	assert.match(entries[0]!.request ?? "", /^[0-9a-f-]{20,}$/, "the ask's request id");
	assert.deepEqual(h.errors, []);
});

it("blocks resolving a thread until a passed verification is recorded, and a failed one keeps it blocked", async () => {
	const thing = await makeProject();
	const stop = (archive: boolean) =>
		`try { await tools.pi__subagents__tools__stop({ name: "Cut it", archive: ${archive} }); return "stopped"; } catch (error) { return String(error); }`;
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Start." });'),
		fauxAssistantMessage([fauxText("Cut it is done.")]),
		script(`return await (async () => { ${stop(true)} })();`),
		fauxAssistantMessage([fauxText("Not yet.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /needs a passed verification first/);
	assert.deepEqual(await projectValue(thing, "verified"), {});
	assert.deepEqual(h.errors, []);

	h.respond([
		script(
			`await tools.apo__project_orchestrator__project__verify({ name: "Cut it", verdict: "failed", evidence: "Tests missing." }); return await (async () => { ${stop(true)} })();`,
		),
		fauxAssistantMessage([fauxText("Back to it.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Check it.", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /needs a passed verification first/);
	const failed = await projectValue(thing, "verified");
	assert.equal(Object.values(failed)[0]?.verdict, "failed");
	assert.equal(Object.values(failed)[0]?.by, "Orchestrator");

	h.respond([
		script(
			`await tools.apo__project_orchestrator__project__verify({ name: "Cut it", verdict: "passed", evidence: "Tests green." }); return await (async () => { ${stop(true)} })();`,
		),
		fauxAssistantMessage([fauxText("Resolved.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Verify and resolve.", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /stopped/);
	const passed = await projectValue(thing, "verified");
	assert.equal(Object.values(passed)[0]?.verdict, "passed");
	assert.deepEqual(h.errors, []);
});

it("records typed knowledge with who said it, and removes it by its id", async () => {
	const thing = await makeProject();
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Research", task: "Find out." });'),
		script(
			'return await tools.apo__project_orchestrator__project__learn({ kind: "decision", text: "Use bun, not npm", evidence: "README" });',
		),
		fauxAssistantMessage([fauxText("Found out.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const first = await projectValue(thing, "knowledge", (all) => all.length === 1);
	const decision = first[0]!;
	assert.equal(decision.kind, "decision");
	assert.equal(decision.text, "Use bun, not npm");
	assert.equal(decision.evidence, "README");
	assert.equal(decision.by, "Research", "a thread's entry is by the thread's name");
	assert.equal(decision.from, "19");
	assert.match(decision.id, /^[0-9a-f]{8}$/);

	// The orchestrator records one of its own: it is by Orchestrator.
	h.respond([
		script(
			'return await tools.apo__project_orchestrator__project__learn({ kind: "requirement", text: "Films are 4K" });',
		),
		fauxAssistantMessage([fauxText("Noted.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Note the requirement.", context)).status, "done");
	const both = await projectValue(thing, "knowledge", (all) => all.length === 2);
	const requirement = both.find((entry) => entry.kind === "requirement");
	assert.equal(requirement?.by, "Orchestrator");
	assert.equal(requirement?.from, "1");
	assert.deepEqual(h.errors, []);

	h.respond([
		script(`return await tools.apo__project_orchestrator__project__unlearn({ id: "${decision.id}" });`),
		fauxAssistantMessage([fauxText("Forgot it.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Drop that one.", context)).status, "done");
	const left = await projectValue(thing, "knowledge", (all) => all.length === 1);
	assert.deepEqual(
		left.map((entry) => entry.text),
		["Films are 4K"],
	);
	assert.deepEqual(h.errors, []);
});

it("never blocks a spawn with classifier routing on when the Decision plugin is not installed", async () => {
	const thing = await makeProject();
	await asOwner(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			await withTicks(project, "edit")!.setClassifierRouting!({ classifierRouting: true }, ctx);
		} finally {
			project.release();
		}
	});
	await h.held(
		thing as never,
		({ ref }) => (ref as { classifierRouting?: { value: boolean } }).classifierRouting?.value === true,
		context,
	);
	h.respond([
		script(
			'try { await tools.pi__subagents__tools__spawn({ name: "Cut it", task: "Start." }); return "started"; } catch (error) { return String(error); }',
		),
		fauxAssistantMessage([fauxText("Cut it is at work.")]),
		fauxAssistantMessage([fauxText("Started.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	assert.doesNotMatch(h.results().at(-1)?.text ?? "", /Classifiers|Decision|failed/i);
	assert.deepEqual(h.errors, []);
});

it("the server's sweep tells the orchestrator once a refused thread's room is free, and forgets the refusal", async () => {
	const thing = await makeProject();
	await setLimit(thing, 1);
	h.respond([
		script(
			'const spawn = tools.pi__subagents__tools__spawn; await spawn({ name: "First", task: "Start." }); try { await spawn({ name: "Second", task: "Start." }); } catch {} return "asked twice";',
		),
		fauxAssistantMessage([fauxText("First is at work.")]),
		fauxAssistantMessage([fauxText("One refused.")]),
		fauxAssistantMessage([fauxText("More.")]),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	assert.equal((await projectValue(thing, "refusals", (all) => all.length === 1)).length, 1);

	// A person raises the limit to 2: one thread runs, so a room is free. The sweep (as the server's own caller) tells
	// the orchestrator and forgets the refusal; the orchestrator's answer is there for the message it receives.
	await setLimit(thing, 2);
	h.respond([fauxAssistantMessage([fauxText("Starting it again.")])]);
	await t.host.root(async (ctx) => await sweepPass(ctx), context, { principal: { kind: "server" } });
	const notices = await projectValue(thing, "notices", (all) => all.length === 1);
	assert.equal(notices[0]?.kind, "room");
	assert.match(
		notices[0]?.text ?? "",
		/Room is free: 1 of 2 threads run now\. Start again the thread\(s\) you tried before: "Second"\./,
	);
	assert.match(notices[0]?.id ?? "", /^room:Second:\d+$/);
	assert.deepEqual(await projectValue(thing, "refusals", (all) => all.length === 0), []);
	assert.deepEqual(h.errors, []);
});

/** The faux provider's offered row and its two models' info. */
function faux(rows: readonly ProviderRows[]) {
	const row = rows.find((one) => one.models.some((info) => info.model === "faux-thinking"));
	assert.ok(row !== undefined, "the faux provider is offered");
	const strong = row.models.find((info) => info.model === "faux-thinking")!;
	const plain = row.models.find((info) => info.model === "faux-1")!;
	/** A choice on a model this session does not offer. */
	const stale = (model = "no-such-model"): ModelChoice => ({
		provider: row.provider,
		model: model as ModelChoice["model"],
		thinking: "off",
	});
	return { provider: row.provider, strong, plain, stale };
}

it("resolve_role answers a role's delegation profile as the session offers it, and refuses an unknown role", async () => {
	const thing = await makeProject();
	const { provider, strong, plain, stale } = faux(await offeredRows());
	const primary: ModelChoice = { provider, model: strong.model, thinking: "high" };
	const backup: ModelChoice = { provider, model: plain.model, thinking: "max" };
	const coding: ModelRole = {
		name: "coding",
		description: "Write, change and fix code",
		model: primary,
		default: true,
		prompt: "Run the tests before you answer.",
		tools: ["read", "bash"],
		fallbacks: [stale(), backup],
	};
	const ghost: ModelRole = {
		name: "ghost",
		description: "A role this session cannot run",
		model: stale(),
		fallbacks: [stale("also-gone")],
	};
	await setRoles(thing, [coding, ghost]);

	h.respond([
		script(
			'const resolve = tools.apo__project_orchestrator__project__resolve_role; const coding = await resolve({ name: "Coding" }); const ghost = await resolve({ name: "ghost" }); let unknown = ""; try { await resolve({ name: "design" }); } catch (error) { unknown = String(error); } return { coding, ghost, unknown };',
		),
		fauxAssistantMessage([fauxText("Read.")]),
	]);
	assert.equal((await h.ask("What does coding run on?", context)).status, "done");
	type Profile = {
		readonly role: string;
		readonly description: string;
		readonly default: boolean;
		readonly model: ModelChoice | null;
		readonly offered: boolean;
		readonly fallbacks: readonly ModelChoice[];
		readonly tools: readonly string[] | null;
		readonly prompt: string | null;
	};
	const answer = lastOutput<{ readonly coding: Profile; readonly ghost: Profile; readonly unknown: string }>();

	// Its own model is offered: that is the one it runs on, thinking clamped, its backups listed (each clamped where offered).
	assert.equal(answer.coding.role, "coding");
	assert.equal(answer.coding.description, "Write, change and fix code");
	assert.equal(answer.coding.default, true);
	assert.equal(answer.coding.offered, true);
	assert.deepEqual(answer.coding.model, {
		provider,
		model: strong.model,
		thinking: nearestThinking(strong.thinkingLevels, "high"),
	});
	assert.deepEqual(answer.coding.fallbacks, [
		stale(),
		{ provider, model: plain.model, thinking: nearestThinking(plain.thinkingLevels, "max") },
	]);
	assert.deepEqual(answer.coding.tools, ["read", "bash"]);
	assert.equal(answer.coding.prompt, "Run the tests before you answer.");

	// None of its models is offered: no model, not offered; no tools and no playbook when it has none.
	assert.equal(answer.ghost.role, "ghost");
	assert.equal(answer.ghost.offered, false);
	assert.equal(answer.ghost.model, null);
	assert.deepEqual(answer.ghost.fallbacks, [stale("also-gone")]);
	assert.equal(answer.ghost.tools, null, "absent tools: inherit all");
	assert.equal(answer.ghost.prompt, null, "no playbook");
	assert.equal(answer.ghost.default, false);

	// An unknown role names the project's roles.
	assert.match(answer.unknown, /no model role "design"/);
	assert.match(answer.unknown, /coding, ghost/);
	assert.deepEqual(h.errors, []);
});

it("runs a spawn on a role's first offered backup, blocks when none is offered, and appends its playbook to the task", async () => {
	const thing = await makeProject();
	const { provider, plain, stale } = faux(await offeredRows());
	const fallback: ModelChoice = { provider, model: plain.model, thinking: "low" };
	const expected: ModelChoice = {
		provider,
		model: plain.model,
		thinking: nearestThinking(plain.thinkingLevels, "low"),
	};
	const coding: ModelRole = {
		name: "coding",
		description: "Write, change and fix code",
		model: stale(),
		default: true,
		prompt: "Run the tests before you answer.",
		tools: ["read", "bash"],
		fallbacks: [stale("also-gone"), fallback],
	};
	const writing: ModelRole = { name: "writing", description: "Docs and summaries", model: fallback };
	const gone: ModelRole = {
		name: "gone",
		description: "A role with nothing offered",
		model: stale(),
		fallbacks: [stale("also-gone")],
	};
	await setRoles(thing, [coding, writing, gone]);
	const open = await h.harness(context);

	// A role whose own model is stale: its first offered backup runs the thread, and its playbook follows the task.
	h.respond([
		script(
			'return await tools.pi__subagents__tools__spawn({ name: "Coder", task: "Fix the build.", model: "coding" });',
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started.")]),
	]);
	assert.equal((await h.ask("Start a coder.", context)).status, "done");
	const spawned = lastOutput<{ readonly conversation: string }>();
	const thread = await open.durable.conversation(conversationId(spawned.conversation as ConversationKey), context);
	assert.ok(thread !== undefined, "the thread's conversation exists");
	const transcript = await eventually(
		() => thread.context(context),
		(now) => JSON.stringify(now.messages).includes("Your role: coding"),
	);
	const task = JSON.stringify(transcript.messages);
	assert.match(task, /Fix the build\./);
	assert.match(task, /Your role: coding — Write, change and fix code/);
	assert.match(task, /Run the tests before you answer\./);
	assert.match(task, /Tools this role reaches for: read, bash/);

	// The thread runs on the backup, clamped to an offered thinking level.
	type Conversation = NonNullable<Awaited<ReturnType<typeof open.durable.conversation>>>;
	const modelOf = async (conversation: Conversation): Promise<ModelChoice | null> => {
		const deadline = Date.now() + 5_000;
		for (;;) {
			const agent = await conversation.agent(context);
			if (agent.model !== undefined)
				return {
					provider: agent.model.provider as ModelChoice["provider"],
					model: agent.model.modelId as ModelChoice["model"],
					thinking: agent.thinkingLevel as ModelChoice["thinking"],
				};
			if (Date.now() > deadline) return null;
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
	};
	assert.deepEqual(await modelOf(thread), expected);

	// A spawn without a model takes the default role's backup the same way, and its playbook too.
	h.respond([
		script('return await tools.pi__subagents__tools__spawn({ name: "Default", task: "Start." });'),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started.")]),
	]);
	assert.equal((await h.ask("Start without a model.", context)).status, "done");
	const fallbackSpawn = lastOutput<{ readonly conversation: string }>();
	const defaultThread = await open.durable.conversation(
		conversationId(fallbackSpawn.conversation as ConversationKey),
		context,
	);
	const defaultTranscript = await eventually(
		() => defaultThread!.context(context),
		(now) => JSON.stringify(now.messages).includes("Your role: coding"),
	);
	assert.match(JSON.stringify(defaultTranscript.messages), /Run the tests before you answer\./);
	assert.deepEqual(await modelOf(defaultThread!), expected);

	// A role with no playbook leaves the task as it was given.
	h.respond([
		script(
			'return await tools.pi__subagents__tools__spawn({ name: "Writer", task: "Document it.", model: "writing" });',
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started.")]),
	]);
	assert.equal((await h.ask("Start a writer.", context)).status, "done");
	const writerSpawn = lastOutput<{ readonly conversation: string }>();
	const writer = await open.durable.conversation(conversationId(writerSpawn.conversation as ConversationKey), context);
	const writerTranscript = await eventually(
		() => writer!.context(context),
		(now) => JSON.stringify(now.messages).includes("Document it."),
	);
	assert.doesNotMatch(JSON.stringify(writerTranscript.messages), /Your role:/);
	assert.deepEqual(await modelOf(writer!), expected);

	// A role all of whose models are stale is refused with its name and its backups named.
	h.respond([
		script(
			'try { await tools.pi__subagents__tools__spawn({ name: "Gone", task: "Start.", model: "gone" }); return "ran"; } catch (error) { return String(error); }',
		),
		fauxAssistantMessage([fauxText("Blocked.")]),
	]);
	assert.equal((await h.ask("Start a gone role.", context)).status, "done");
	const blocked = h.results().at(-1)?.text ?? "";
	assert.match(blocked, /model role "gone"/);
	assert.match(blocked, /not offered in this session/);
	assert.match(blocked, /1 backup/);

	// An explicit model object is left alone, and no role's playbook is added to its task.
	h.respond([
		script(
			`return await tools.pi__subagents__tools__spawn({ name: "Strong", task: "On your own model.", model: ${JSON.stringify({ provider, model: plain.model, thinking: "off" })} });`,
		),
		fauxAssistantMessage([fauxText("On it.")]),
		fauxAssistantMessage([fauxText("Started.")]),
	]);
	assert.equal((await h.ask("Start a strong one.", context)).status, "done");
	const strongSpawn = lastOutput<{ readonly conversation: string }>();
	const strong = await open.durable.conversation(conversationId(strongSpawn.conversation as ConversationKey), context);
	const strongTranscript = await eventually(
		() => strong!.context(context),
		(now) => JSON.stringify(now.messages).includes("On your own model."),
	);
	assert.doesNotMatch(JSON.stringify(strongTranscript.messages), /Your role:/);
	assert.deepEqual(await modelOf(strong!), { provider, model: plain.model, thinking: "off" });
	assert.deepEqual(h.errors, []);
});
