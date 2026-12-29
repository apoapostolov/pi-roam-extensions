// The project kind on the server: a person sets the goal; one thread's note leaves the others as they are.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type SessionId,
	type ThingId,
	until,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { type ModelRole, ProjectKind, VIEWS_KEPT } from "../contract.ts";
import { projectsPlugin } from "../plugin.ts";
import server, { migrateRoles } from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof ProjectKind>;
beforeEach(async () => {
	k = await kindServer({ name: projectsPlugin.name, root: ROOT, server }, ProjectKind, context);
});
afterEach(() => k.close());

it("lets an Editor set the goal, and a Viewer only read it", async () => {
	const ann = await k.person("Ann");
	const vic = await k.person("Vic");
	const project = await k.thingIn(k.pi);
	await k.role(k.pi, project, { kind: "person", person: ann.person }, "editor");
	await k.role(k.pi, project, { kind: "person", person: vic.person }, "viewer");
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		await ref.setGoal!({ goal: "Ship inline comments" }, ctx);
		assert.equal(ref.setNote, undefined, "notes are the agents'");
	});
	await k.holding(vic, k.pi, project, async (ref, ctx) => {
		await until(ref.goal!, (goal) => goal === "Ship inline comments", within("the goal", ctx));
		assert.equal(ref.setGoal, undefined);
	});
});

it("keeps lines added while a person edits the memory, and refuses to overwrite any other change", async () => {
	const ann = await k.person("Ann");
	const project = await k.thingIn(k.pi);
	await k.role(k.pi, project, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		await ref.setMemory!({ memory: "- Use bun", was: "" }, ctx);
		// Edited from the empty memory while the line above came in.
		await ref.setMemory!({ memory: "Films. ", was: "" }, ctx);
		await until(ref.memory!, (memory) => memory === "Films. - Use bun", within("both", ctx));
		await assert.rejects(ref.setMemory!({ memory: "- Use npm", was: "- Use node" }, ctx));
	});
});

it("keeps a view's name and artifact apart", async () => {
	const ann = await k.person("Ann");
	const project = await k.thingIn(k.pi);
	await k.role(k.pi, project, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		assert.equal(ref.showArtifact, undefined, "the agents' way");
		const { view } = await ref.addView!({}, ctx);
		const artifact = { thing: project as ThingId, name: "Digest" };
		await ref.setView!({ view, artifact }, ctx);
		await ref.setView!({ view, name: "Weekly" }, ctx);
		await until(
			ref.views!,
			([one]) => one?.name === "Weekly" && one.artifact?.name === "Digest",
			within("both", ctx),
		);
		await ref.setView!({ view, name: "" }, ctx);
		await until(ref.views!, ([one]) => one !== undefined && one.name === undefined, within("its own name", ctx));
		await ref.removeView!({ view }, ctx);
		await until(ref.views!, (views) => views.length === 0, within("none", ctx));
		await assert.rejects(ref.setView!({ view, name: "Late" }, ctx));
		for (let n = 0; n < VIEWS_KEPT; n++) await ref.addView!({}, ctx);
		await assert.rejects(ref.addView!({}, ctx));
	});
});

it("stores the model roles a person sets, and refuses duplicates, empty descriptions and two defaults", async () => {
	const ann = await k.person("Ann");
	const project = await k.thingIn(k.pi);
	await k.role(k.pi, project, { kind: "person", person: ann.person }, "editor");
	const model = (id: string): ModelChoice =>
		({ provider: "prov", model: id, thinking: "high" }) as unknown as ModelChoice;
	const coding = {
		name: "coding",
		description: "Write, change and fix code",
		model: model("deepseek-v4.1-flash"),
		default: true,
	};
	const research = { name: "research", description: "Read code and docs", model: model("gpt-5.6-luna") };
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		await ref.setRoles!({ roles: [coding, research] }, ctx);
		let seen: readonly { name: string; default?: boolean }[] = [];
		await until(
			ref.roles!,
			(roles) => {
				seen = roles;
				return roles.length === 2 && roles[0]?.name === "coding" && roles[1]?.name === "research";
			},
			within("the roles", ctx),
		);
		assert.equal(seen[0]?.default, true, "the default is kept");
		assert.equal(seen[1]?.default, undefined, "no default flag on the other");
		await assert.rejects(ref.setRoles!({ roles: [coding, { ...research, name: "coding" }] }, ctx));
		await assert.rejects(ref.setRoles!({ roles: [{ ...coding, description: "  " }] }, ctx));
		await assert.rejects(ref.setRoles!({ roles: [coding, { ...research, default: true }] }, ctx));
		await assert.rejects(ref.setRoles!({ roles: [{ ...coding, name: "Bad Name" }] }, ctx));
	});
});

it("keeps each role's playbook, tools and backup models, and refuses profiles out of bounds", async () => {
	const ann = await k.person("Ann");
	const project = await k.thingIn(k.pi);
	await k.role(k.pi, project, { kind: "person", person: ann.person }, "editor");
	const model = (id: string): ModelChoice =>
		({ provider: "prov", model: id, thinking: "high" }) as unknown as ModelChoice;
	const coding = {
		name: "coding",
		description: "Write, change and fix code",
		model: model("deepseek-v4.1-flash"),
		default: true,
		prompt: "  Run the tests before you answer.  ",
		tools: [" read ", "bash"],
		fallbacks: [model("gpt-5.6-luna"), model("hy4-flash")],
	};
	const writing = { name: "writing", description: "Docs", model: model("hy4-flash"), prompt: "  " };
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		await ref.setRoles!({ roles: [coding, writing] }, ctx);
		await until(
			ref.roles!,
			(roles) => roles.length === 2 && roles[0]?.prompt === "Run the tests before you answer.",
			within("the profile's roles", ctx),
		);
		const seen: readonly ModelRole[] = ref.roles!.value;
		assert.equal(seen[0]?.prompt, "Run the tests before you answer.");
		assert.deepEqual(seen[0]?.tools, ["read", "bash"]);
		assert.deepEqual(seen[0]?.fallbacks, [model("gpt-5.6-luna"), model("hy4-flash")]);
		assert.equal(seen[1]?.prompt, undefined, "a blank playbook is left out");
		assert.equal(seen[1]?.tools, undefined, "no tools: inherit all");
		assert.equal(seen[1]?.fallbacks, undefined, "no backups");

		// Out of bounds: refused, the stored roles staying as they were.
		await assert.rejects(ref.setRoles!({ roles: [{ ...coding, prompt: "x".repeat(2_001) }] }, ctx));
		await assert.rejects(ref.setRoles!({ roles: [{ ...coding, tools: ["read", "  "] }] }, ctx), /tool with no name/i);
		await assert.rejects(
			ref.setRoles!({ roles: [{ ...coding, tools: Array.from({ length: 41 }, (_, at) => `t${at}`) }] }, ctx),
		);
		await assert.rejects(
			ref.setRoles!(
				{ roles: [{ ...coding, fallbacks: Array.from({ length: 6 }, (_, at) => model(`m${at}`)) }] },
				ctx,
			),
		);
		assert.equal(ref.roles!.value.length, 2);
	});
});

it("migrates stored roles of version 1 to the profile shape, keeping their fields and dropping what is no role", () => {
	const model = { provider: "prov", model: "deepseek-v4.1-flash", thinking: "high" };
	assert.deepEqual(
		migrateRoles(
			[
				{ name: "coding", description: "Write code", model, default: true },
				{ name: "writing", description: "Docs", model },
				{
					name: "design",
					description: "Design",
					model,
					prompt: "  ",
					tools: [" read ", "", 7],
					fallbacks: [model, "nope"],
				},
				{ name: "", description: "not a role" },
				"junk",
			],
			1,
		),
		[
			{ name: "coding", description: "Write code", model, default: true },
			{ name: "writing", description: "Docs", model },
			{ name: "design", description: "Design", model, tools: [" read "], fallbacks: [model] },
		],
	);
	assert.deepEqual(migrateRoles([], 2), []);
	assert.deepEqual(migrateRoles("junk", 1), []);
	assert.deepEqual(
		migrateRoles([{ name: "coding", description: "Write code", model }], 3),
		[],
		"a value newer than this code's version migrates to none",
	);
});

it("keeps classifier routing off until a person turns it on, and leaves it to people", async () => {
	const ann = await k.person("Ann");
	const session = "01999999-0000-7000-8000-000000000106";
	const { principal, where } = await agentOf(session);
	const project = await k.thingIn(where);
	await k.role(where, project, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, where, project, async (ref, ctx) => {
		await until(ref.classifierRouting!, (on) => on === false, within("off by default", ctx));
		await ref.setClassifierRouting!({ classifierRouting: true }, ctx);
		await until(ref.classifierRouting!, (on) => on === true, within("classification on", ctx));
		await ref.setClassifierRouting!({ classifierRouting: false }, ctx);
		await until(ref.classifierRouting!, (on) => on === false, within("classification off", ctx));
		await assert.rejects(ref.setClassifierRouting!({ classifierRouting: "yes" as never }, ctx));
	});
	await k.holding(principal, where, project, async (ref) => {
		assert.equal(ref.setClassifierRouting, undefined, "the agents only read it");
		assert.equal(ref.classifierRouting?.value, false, "agents read it with the rest of the project");
	});
});

/** A session's agents, Editor where `where` is the session's workspace. */
async function agentOf(session: string): Promise<{
	readonly principal: { kind: "worker"; session: SessionId };
	readonly where: Awaited<ReturnType<typeof k.workspace>>;
}> {
	const id = session as SessionId;
	return { principal: { kind: "worker", session: id }, where: await k.workspace(id) };
}

it("claims a notice's id once, keeping the newest 200", async () => {
	const ann = await k.person("Ann");
	const { principal, where } = await agentOf("01999999-0000-7000-8000-000000000101");
	const project = await k.thingIn(where);
	await k.holding(principal, where, project, async (ref, ctx) => {
		assert.deepEqual(await ref.claimNotice!({ id: "report:1:2" }, ctx), { fresh: true });
		assert.deepEqual(await ref.claimNotice!({ id: "report:1:2" }, ctx), { fresh: false });
		await until(ref.noticed!, (all) => all.length === 1, within("one claim", ctx));
		for (let n = 0; n < 205; n++) await ref.claimNotice!({ id: `notice:${n}` }, ctx);
		await until(ref.noticed!, (all) => all.length === 200 && all.at(-1) === "notice:204", within("the cap", ctx));
		assert.equal(ref.noticed!.value[0], "notice:5", "the oldest went");
	});
	// The claims are the agents': a person editing the project does not get them.
	await k.role(where, project, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, where, project, async (ref) => {
		assert.equal(ref.claimNotice, undefined, "claims are the agents'");
		assert.notEqual(ref.setThreadLimit, undefined, "the thread limit is a person's to edit");
	});
});

it("keeps a person's thread limit and remembers the agents' refusals", async () => {
	const ann = await k.person("Ann");
	const session = "01999999-0000-7000-8000-000000000102";
	const { principal, where } = await agentOf(session);
	const project = await k.thingIn(where);
	await k.role(where, project, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, where, project, async (ref, ctx) => {
		await ref.setThreadLimit!({ limit: 2 }, ctx);
		await until(ref.maxThreads!, (limit) => limit === 2, within("the limit", ctx));
		assert.equal(ref.refuseThread, undefined, "refusals are the agents'");
	});
	await k.holding(principal, where, project, async (ref, ctx) => {
		await ref.refuseThread!({ name: "Cut it", by: "1" as never }, ctx);
		await ref.refuseThread!({ name: "Trim it", by: "1" as never }, ctx);
		await ref.refuseThread!({ name: "Cut it", by: "1" as never }, ctx);
		await until(ref.refusals!, (all) => all.length === 2, within("the refusals", ctx));
		assert.deepEqual(
			ref.refusals!.value.map(({ name }) => name),
			["Trim it", "Cut it"],
		);
		assert.equal(ref.maxThreads!.value, 2);
		await ref.clearRefusal!({ name: "Trim it" }, ctx);
		await until(ref.refusals!, (all) => all.length === 1 && all[0]?.name === "Cut it", within("the one left", ctx));
		await ref.clearRefusal!({ name: "Cut it" }, ctx);
		await until(ref.refusals!, (all) => all.length === 0, within("none left", ctx));
	});
});

it("remembers nudges and asked questions, and forgets a settled question", async () => {
	const session = "01999999-0000-7000-8000-000000000103";
	const { principal, where } = await agentOf(session);
	const project = await k.thingIn(where);
	const conversation = "19" as never;
	await k.holding(principal, where, project, async (ref, ctx) => {
		await ref.nudgeTold!({ conversation, at: 100 as EpochMs }, ctx);
		await until(ref.nudged!, (all) => all[conversation as string] === 100, within("the nudge", ctx));
		await ref.recordAsked!({ conversation, question: "Which cut?", request: "req-1" }, ctx);
		await until(
			ref.asked!,
			(all) => all[conversation as string]?.question === "Which cut?",
			within("the question", ctx),
		);
		assert.equal(ref.asked!.value[conversation as string]?.request, "req-1");
		await ref.questionSettled!({ conversation }, ctx);
		await until(ref.asked!, (all) => Object.keys(all).length === 0, within("the question settled", ctx));
	});
});

it("records verification verdicts by author and typed knowledge by id", async () => {
	const session = "01999999-0000-7000-8000-000000000104";
	const { principal, where } = await agentOf(session);
	const project = await k.thingIn(where);
	const conversation = "19" as never;
	await k.holding(principal, where, project, async (ref, ctx) => {
		await ref.setVerified!({ conversation, verdict: "failed", evidence: "Missing tests.", by: "Orchestrator" }, ctx);
		await until(ref.verified!, (all) => all[conversation as string]?.verdict === "failed", within("failed", ctx));
		await ref.setVerified!({ conversation, verdict: "passed", evidence: "Green.", by: "Orchestrator" }, ctx);
		await until(
			ref.verified!,
			(all) =>
				all[conversation as string]?.verdict === "passed" && all[conversation as string]?.evidence === "Green.",
			within("passed", ctx),
		);

		const { id } = await ref.learn!(
			{ kind: "decision", text: "Use bun", evidence: "README", by: "Research", from: conversation },
			ctx,
		);
		assert.match(id, /^[0-9a-f]{8}$/);
		await until(ref.knowledge!, (all) => all.length === 1 && all[0]?.id === id, within("the entry", ctx));
		assert.deepEqual(ref.knowledge!.value[0], {
			id,
			kind: "decision",
			text: "Use bun",
			evidence: "README",
			by: "Research",
			from: conversation,
			at: ref.knowledge!.value[0]!.at,
		});
		// The newest 100 stay: a 101st drops the first.
		for (let n = 0; n < 100; n++)
			await ref.learn!({ kind: "fact", text: `Fact ${n}`, by: "Orchestrator", from: conversation }, ctx);
		await until(
			ref.knowledge!,
			(all) => all.length === 100 && all[0]?.text === "Fact 0" && all.at(-1)?.text === "Fact 99",
			within("the cap", ctx),
		);
		await ref.unlearn!({ id: ref.knowledge!.value[0]!.id }, ctx);
		await until(ref.knowledge!, (all) => all.length === 99 && all[0]?.text === "Fact 1", within("the removal", ctx));
	});
});

it("keeps the project's notices once by id, newest last up to 50", async () => {
	const session = "01999999-0000-7000-8000-000000000105";
	const { principal, where } = await agentOf(session);
	const project = await k.thingIn(where);
	await k.holding(principal, where, project, async (ref, ctx) => {
		await ref.notice!({ id: "report:1:2", kind: "report", conversation: "1" as never, text: "Half done" }, ctx);
		await ref.notice!({ id: "report:1:2", kind: "report", conversation: "1" as never, text: "Half done" }, ctx);
		await until(ref.notices!, (all) => all.length === 1, within("the notice", ctx));
		assert.equal(ref.notices!.value[0]?.text, "Half done");
		assert.equal(ref.notices!.value[0]?.kind, "report");
		for (let n = 0; n < 55; n++) await ref.notice!({ id: `nudge:1:${n}`, kind: "nudge", text: `Run ${n}` }, ctx);
		await until(ref.notices!, (all) => all.length === 50 && all.at(-1)?.id === "nudge:1:54", within("the cap", ctx));
		assert.equal(ref.notices!.value[0]?.id, "nudge:1:5");
	});
});
