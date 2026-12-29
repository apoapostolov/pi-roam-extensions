// The project's thread roles (`apo.project-orchestrator.thread-roles`), written by the worker when it spawns or updates
// a thread with a model role and read by the composer's profile field: explicit role names, the default role, classifier
// routing, role changes, explicit model overrides, and who may read or write the snapshot.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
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
import { type ModelRole, ProjectKind, ThreadRoles } from "../contract.ts";
import { installed, pluginCopy } from "./plugin-copy.ts";

const SUBAGENTS = join(installed("@earendil-works/pi-roam"), "plugins", "subagents");
const script = (code: string) => fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" });
const said = (text: string) => fauxAssistantMessage([fauxText(text)]);

const FIXTURE = fileURLToPath(new URL("./thread-roles-fixture/", import.meta.url));

let base: string;
let t: TestServer;
let h: TestHarness;
let copy: Awaited<ReturnType<typeof pluginCopy>>;
let by: Awaited<ReturnType<typeof owner>>;
let project: string;
let coding: ModelChoice;
let review: ModelChoice;

/** The Decision plugin's `Classifiers` stand-in, in its own plugin folder with a copy of the shared declaration. */
async function classifiersFixture(dir: string): Promise<void> {
	await mkdir(dir, { recursive: true });
	await writeFile(
		join(dir, "plugin.json"),
		JSON.stringify({
			name: "apo.decision",
			version: "1.0.0",
			title: "Classifiers fixture",
			description: "A stand-in for the Decision plugin's Classifiers remote",
		}),
	);
	const server = (await readFile(join(FIXTURE, "server.ts"), "utf8")).replace(
		"../../src/shared/decision-contract.ts",
		"./decision-contract.ts",
	);
	await writeFile(join(dir, "server.ts"), server);
	await cp(
		fileURLToPath(new URL("../src/shared/decision-contract.ts", import.meta.url)),
		join(dir, "decision-contract.ts"),
	);
}

beforeEach(async () => {
	base = await realpath(await mkdtemp(join(tmpdir(), "pi-projects-roles-")));
	const fixture = join(base, "decision");
	await classifiersFixture(fixture);
	copy = await pluginCopy();
	t = await testServer({ plugins: [copy.dir, fixture, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [copy.dir, SUBAGENTS], settings: "agent thing" }, context);
	by = await owner(t, context);
	const asOwner = <V>(work: Parameters<typeof t.host.root<V>>[0]) => t.host.root(work, context, { principal: by });
	project = await asOwner(async (ctx) => {
		const here = await ctx.get(Workspace, { workspace: h.workspace });
		return (await here.makeThing!({ kind: ProjectKind.name, name: "Films", input: {} }, ctx)).thing;
	});
	const held = await t.host.get(SessionModels, { workspace: h.workspace, agents: "own" }, context);
	await until(held.complete, (now) => now === true, within("the offered models", context));
	const rows: readonly ProviderRows[] = held.list === undefined ? [] : await held.list({}, context);
	const row = rows.find((one) => one.models.some((info) => info.model === "faux-thinking"));
	assert.ok(row !== undefined, "the faux provider is offered");
	const strong = row.models.find((info) => info.model === "faux-thinking")!;
	const plain = row.models.find((info) => info.model === "faux-1")!;
	coding = { provider: row.provider, model: strong.model, thinking: "high" };
	review = { provider: row.provider, model: plain.model, thinking: "low" };
	await asOwner(async (ctx) => {
		const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: project as never });
		try {
			await withTicks(ref, "edit")!.setRoles(
				{
					roles: [
						{ name: "coding", description: "Write code", model: coding, default: true },
						{ name: "review", description: "Check work", model: review },
					],
				},
				ctx,
			);
		} finally {
			ref.release();
		}
	});
	await h.held(
		project as never,
		({ ref }) => ((ref as { roles?: { value: readonly ModelRole[] } }).roles?.value?.length ?? 0) === 2,
		context,
	);
});

afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		await copy?.remove();
		await rm(base, { recursive: true, force: true });
	}
});

/** The session's thread-role snapshot as its owner reads it, waiting when `done` is given for it to match. */
async function roles(done?: (all: Record<string, string>) => boolean): Promise<Record<string, string>> {
	return await t.host.root(
		async (ctx) => {
			const held = await ctx.get(ThreadRoles, { session: h.session });
			try {
				assert.ok(held.roles, "the read tick gives the roles");
				return done === undefined
					? held.roles.value
					: await until(held.roles, done, within("the recorded roles", ctx));
			} finally {
				held.release();
			}
		},
		context,
		{ principal: by },
	);
}

/** Runs one codemode script as the orchestrator and returns its JSON output. */
async function run(code: string): Promise<Record<string, unknown>> {
	h.respond([script(code), said("Subagent done."), said("Done.")]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const result = h.results().at(-1);
	assert.equal(result?.tool, "codemode", result?.text);
	assert.equal(result?.isError, false, result?.text);
	return JSON.parse(result!.text.split("Output:\n").at(-1)!) as Record<string, unknown>;
}

it("records the role a spawn got by name or by default, and leaves explicit models unroleged", async () => {
	const explicit = await run(
		'return await tools.pi__subagents__tools__spawn({ name: "Coder", task: "Write it.", model: "coding" });',
	);
	const coder = explicit.conversation as ConversationKey;
	const fallback = await run('return await tools.pi__subagents__tools__spawn({ name: "Default", task: "Go." });');
	const defaulted = fallback.conversation as ConversationKey;
	const chosen = await run(
		`return await tools.pi__subagents__tools__spawn({ name: "Chosen", task: "Go.", model: ${JSON.stringify(review)} });`,
	);
	const plain = chosen.conversation as ConversationKey;
	const inherited = await run(
		'return await tools.pi__subagents__tools__spawn({ name: "Inherited", task: "Go.", model: null });',
	);
	const none = inherited.conversation as ConversationKey;

	const all = await roles((now) => now[coder] === "coding" && now[defaulted] === "coding");
	assert.deepEqual(all, { [coder]: "coding", [defaulted]: "coding" });
	assert.equal(all[plain], undefined, "an explicit model has no project role");
	assert.equal(all[none], undefined, "an inherited model has no project role");
});

it("changes a thread's role on update, and clears it when an explicit model replaces the role's model", async () => {
	const spawned = await run('return await tools.pi__subagents__tools__spawn({ name: "Worker", task: "Go." });');
	const conversation = spawned.conversation as ConversationKey;
	await roles((all) => all[conversation] === "coding");

	await run('return await tools.pi__subagents__tools__update({ name: "Worker", model: "review" });');
	await roles((all) => all[conversation] === "review");

	await run(`return await tools.pi__subagents__tools__update({ name: "Worker", model: ${JSON.stringify(coding)} });`);
	await roles((all) => all[conversation] === undefined);

	await run('return await tools.pi__subagents__tools__update({ name: "Worker" });');
	assert.equal((await roles())[conversation], undefined, "an update without a model changes no role");
});

it("records the role a classifier picked for a spawn without a model", async () => {
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: project as never });
			try {
				await withTicks(ref, "edit")!.setClassifierRouting!({ classifierRouting: true }, ctx);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: by },
	);
	await h.held(
		project as never,
		({ ref }) => (ref as { classifierRouting?: { value: boolean } }).classifierRouting?.value === true,
		context,
	);
	const spawned = await run(
		'return await tools.pi__subagents__tools__spawn({ name: "Research", task: "Read the docs." });',
	);
	const conversation = spawned.conversation as ConversationKey;
	await roles((all) => all[conversation] === "review");
});

it("prunes recorded roles that are renamed or removed from the project's roles", async () => {
	const spawned = await run(
		'return await tools.pi__subagents__tools__spawn({ name: "Reviewer", task: "Check it.", model: "review" });',
	);
	const conversation = spawned.conversation as ConversationKey;
	await roles((all) => all[conversation] === "review");

	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: project as never });
			try {
				await withTicks(ref, "edit")!.setRoles(
					{
						roles: [{ name: "coding", description: "Write code", model: coding, default: true }],
					},
					ctx,
				);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: by },
	);
	await roles((all) => all[conversation] === undefined);
});

it("lets session readers hold the roles, without giving them the agents' write tick", async () => {
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(ThreadRoles, { session: h.session });
			try {
				assert.equal(ref.setRole, undefined);
				assert.ok(ref.roles, "the read tick gives the roles");
				assert.deepEqual(ref.roles.value, {});
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: by },
	);
});
