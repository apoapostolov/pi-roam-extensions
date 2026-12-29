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
import { ProjectKind } from "../contract.ts";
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
