// The project kind on the server: a person sets the goal; one thread's note leaves the others as they are.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	type ThingId,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import {
	EMPTY_INSTRUCTIONS,
	GOAL_MAX,
	KNOWLEDGE_ARCHIVED_KEPT,
	type KnowledgeEntry,
	type ModelRole,
	ProjectKind,
	ProjectKindV1,
	ProjectKindV2,
	ProjectKindV3,
	ProjectKindV4,
	ProjectKindV5,
	ProjectKindV6,
	ProjectKindV7,
	ProjectKindV8,
	ProjectSettingsKind,
	ProjectSettingsKindV1,
	ProjectSettingsKindV2,
	VIEWS_KEPT,
	WORKTREE_REMOVAL_TTL_MS,
	type Worktree,
} from "../contract.ts";
import { projectsPlugin } from "../plugin.ts";
import server, {
	migrateAsked,
	migrateKnowledge,
	migrateNotices,
	migrateReceipts,
	migrateRefusals,
	migrateRoles,
	migrateSettingsRoles,
	migrateStoredRoles,
	migrateThreadRolesDoc,
	migrateTrace,
	migrateVerified,
	migrateVerifiedV8,
	migrateWorktrees,
} from "../server.ts";
import { GIT_TIMEOUT_SECONDS, worktreeRemovalRenewMs } from "../src/agents/worktrees.ts";
import { counts as countsOf } from "../src/shared/admission.ts";
import { invariantsChars, knowledgeLineText } from "../src/shared/context-budget.ts";
import oldSettingsV1Server from "./old-settings-v1-server.ts";
import oldV2Server from "./old-v2-server.ts";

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

it("stores structured instructions trimmed, syncs the legacy goal, refuses too-long text and stays closed to viewers", async () => {
	const ann = await k.person("Ann");
	const vic = await k.person("Vic");
	const project = await k.thingIn(k.pi);
	await k.role(k.pi, project, { kind: "person", person: ann.person }, "editor");
	await k.role(k.pi, project, { kind: "person", person: vic.person }, "viewer");
	const clean = {
		mainGoal: "Ship the cut",
		constraints: "No external assets",
		reviewGates: "Review each cut",
		completionGates: "Export all cuts",
	};
	const text =
		"Main goal: Ship the cut\nConstraints: No external assets\nReview gates: Review each cut\nCompletion gates: Export all cuts";
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		await ref.setInstructions!(
			{
				instructions: {
					mainGoal: "  Ship the cut  ",
					constraints: " No external assets ",
					reviewGates: "Review each cut ",
					completionGates: "  Export all cuts  ",
				},
			},
			ctx,
		);
		await until(ref.instructions!, (all) => all.mainGoal === "Ship the cut", within("the instructions", ctx));
		assert.deepEqual(ref.instructions!.value, clean);
		await until(ref.goal!, (goal) => goal === text, within("the synced goal", ctx));
		// The legacy setter still works and stores the same text as a main goal.
		await ref.setGoal!({ goal: "Legacy goal" }, ctx);
		await until(ref.goal!, (goal) => goal === "Legacy goal", within("the legacy goal", ctx));
		await until(
			ref.instructions!,
			(all) => all.mainGoal === "Legacy goal" && all.constraints === "" && all.completionGates === "",
			within("the legacy instructions", ctx),
		);
		// Too long once rendered as text: refused with a clear message and nothing stored.
		await assert.rejects(
			ref.setInstructions!(
				{ instructions: { ...EMPTY_INSTRUCTIONS, mainGoal: "x".repeat(GOAL_MAX), constraints: "y" } },
				ctx,
			),
			/too long/i,
		);
		assert.equal(ref.instructions!.value.mainGoal, "Legacy goal");
	});
	await k.holding(vic, k.pi, project, async (ref) => {
		assert.equal(ref.setInstructions, undefined, "viewers cannot set instructions");
		assert.equal(ref.instructions!.value.mainGoal, "Legacy goal", "viewers read instructions");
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

it("keeps the dormant stored view's name and artifact apart for compatibility", async () => {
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
			{ name: "coding", description: "Write code", model, level: "standard", default: true },
			{ name: "writing", description: "Docs", model, level: "standard" },
			{
				name: "design",
				description: "Design",
				model,
				level: "standard",
				tools: [" read "],
				fallbacks: [model],
			},
		],
	);
	assert.deepEqual(migrateRoles([], 2), []);
	assert.deepEqual(migrateRoles("junk", 1), []);
	assert.deepEqual(
		migrateRoles([{ name: "coding", description: "Write code", model }], 4),
		[],
		"a value newer than this code's version migrates to none",
	);
	// An explicit valid level survives; an invalid one becomes standard (fail-open).
	assert.deepEqual(
		migrateRoles(
			[
				{ name: "coding", description: "Write code", model, level: "high" },
				{ name: "coding", description: "Small", model, level: "extreme" },
			],
			2,
		).map((one) => one.level),
		["high", "standard"],
	);
});

it("keeps the unavailable-default mode on continue until a person sets it, and leaves it to people", async () => {
	const ann = await k.person("Ann");
	const session = "01999999-0000-7000-8000-000000000107";
	const { principal, where } = await agentOf(session);
	const project = await k.thingIn(where);
	await k.role(where, project, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, where, project, async (ref, ctx) => {
		await until(ref.unavailableDefault!, (mode) => mode === "continue", within("continue by default", ctx));
		await ref.setUnavailableDefault!({ unavailableDefault: "refuse" }, ctx);
		await until(ref.unavailableDefault!, (mode) => mode === "refuse", within("refusing", ctx));
		await ref.setUnavailableDefault!({ unavailableDefault: "continue" }, ctx);
		await until(ref.unavailableDefault!, (mode) => mode === "continue", within("continuing", ctx));
		await assert.rejects(ref.setUnavailableDefault!({ unavailableDefault: "maybe" as never }, ctx));
		assert.equal(ref.unavailableDefault!.value, "continue", "a refused value leaves the mode as it was");
	});
	await k.holding(principal, where, project, async (ref) => {
		assert.equal(ref.setUnavailableDefault, undefined, "the agents only read it");
		assert.equal(ref.unavailableDefault?.value, "continue", "agents read it with the rest of the project");
	});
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
		const trim = ref.refusals!.value.find((one) => one.name === "Trim it")!;
		const cut = ref.refusals!.value.find((one) => one.name === "Cut it")!;
		assert.ok(trim.id !== cut.id, "each refusal has its own id");
		await ref.clearRefusal!({ id: trim.id }, ctx);
		await until(ref.refusals!, (all) => all.length === 1 && all[0]?.name === "Cut it", within("the one left", ctx));
		// A stale clear names the old refusal id and cannot remove the newer one for the same name.
		await ref.refuseThread!({ name: "Trim it", by: "1" as never }, ctx);
		await until(ref.refusals!, (all) => all.length === 2, within("the newer refusal", ctx));
		const newer = ref.refusals!.value.find((one) => one.name === "Trim it")!;
		assert.notEqual(newer.id, trim.id);
		await ref.clearRefusal!({ id: trim.id }, ctx);
		await ref.clearRefusal!({ id: cut.id }, ctx);
		await until(
			ref.refusals!,
			(all) => all.length === 1 && all[0]?.id === newer.id,
			within("the newer refusal stays", ctx),
		);
		await ref.clearRefusal!({ id: newer.id }, ctx);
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
		// A stale nudge stamp never lowers a newer one.
		await ref.nudgeTold!({ conversation, at: 50 as EpochMs }, ctx);
		await ref.nudgeTold!({ conversation, at: 200 as EpochMs }, ctx);
		await until(ref.nudged!, (all) => all[conversation as string] === 200, within("the newer nudge", ctx));
		await ref.nudgeTold!({ conversation, at: 100 as EpochMs }, ctx);
		await until(ref.nudged!, (all) => all[conversation as string] === 200, within("the nudge stayed", ctx));
		const first = await ref.recordAsked!({ conversation, question: "Which cut?", request: "req-1" }, ctx);
		const second = await ref.recordAsked!({ conversation, question: "And when?", request: "req-2" }, ctx);
		assert.notEqual(first.id, second.id);
		await until(
			ref.asked!,
			(all) => all[first.id]?.question === "Which cut?" && all[second.id]?.question === "And when?",
			within("both questions", ctx),
		);
		assert.equal(ref.asked!.value[first.id]?.request, "req-1");
		assert.equal(ref.asked!.value[first.id]?.conversation, conversation);
		// A stale snapshot's settlement (wrong generation) never deletes the question it read.
		assert.deepEqual(
			await ref.questionSettled!({ id: first.id, at: (ref.asked!.value[first.id]!.at + 1) as EpochMs }, ctx),
			{ removed: false },
		);
		// Settling the older question by its exact id and generation leaves the newer one in the same conversation.
		assert.deepEqual(await ref.questionSettled!({ id: first.id, at: ref.asked!.value[first.id]!.at }, ctx), {
			removed: true,
		});
		await until(
			ref.asked!,
			(all) => all[first.id] === undefined && all[second.id] !== undefined,
			within("the older settled, the newer kept", ctx),
		);
		assert.deepEqual(await ref.questionSettled!({ id: second.id, at: ref.asked!.value[second.id]!.at }, ctx), {
			removed: true,
		});
		await until(ref.asked!, (all) => Object.keys(all).length === 0, within("the question settled", ctx));
	});
});

it("records compact dispatch receipts on the worker's write tick and merges updates without losing provenance", async () => {
	const ann = await k.person("Ann");
	const session = "01999999-0000-7000-8000-000000000105";
	const { principal, where } = await agentOf(session);
	const project = await k.thingIn(where);
	await k.role(where, project, { kind: "person", person: ann.person }, "editor");
	const conversation = "42" as ConversationKey;
	const model = { provider: "prov", model: "m-one", thinking: "high" } as unknown as ModelChoice;
	const fallbackModel = { provider: "prov", model: "m-two", thinking: "low" } as unknown as ModelChoice;
	await k.host.root(
		async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: where, thing: project as never });
			try {
				await ref.recordReceipt!(
					{
						conversation,
						dispatch: {
							dispatch: "spawn",
							requester: { conversation: "1" as ConversationKey, kind: "orchestrator" },
							route: {
								via: "explicit-role",
								role: "coding",
								requested: model,
								chosen: fallbackModel,
								fallback: 1,
								inventory: "known",
							},
							tools: { names: ["read", "bash"], policy: "advisory" },
							skills: { names: ["requesting-code-review"], delivery: "guidance-only" },
							playbook: true,
							location: { machine: "m" as never, folder: "/w/cut" as never },
						},
					},
					ctx,
				);
				await until(
					ref.receipts!,
					(all) => all[conversation]?.route?.role === "coding",
					within("the dispatch receipt", ctx),
				);
				const first = ref.receipts!.value[conversation]!;
				assert.equal(first.dispatch, "spawn");
				assert.equal(first.requester?.kind, "orchestrator");
				assert.equal(first.route?.requested?.model, "m-one");
				assert.equal(first.route?.chosen?.model, "m-two");
				assert.equal(first.route?.fallback, 1);
				assert.deepEqual(first.tools, { names: ["read", "bash"], policy: "advisory" });
				assert.deepEqual(first.skills, { names: ["requesting-code-review"], delivery: "guidance-only" });
				assert.equal(first.playbook, true);
				assert.equal(first.location?.folder, "/w/cut");
				assert.equal(first.review, undefined);
				// A later resolution replaces the route and clears an old profile, but keeps the spawn's provenance.
				await ref.recordReceipt!(
					{
						conversation,
						dispatch: {
							dispatch: "update",
							requester: { conversation: "1" as ConversationKey, kind: "orchestrator" },
							route: { via: "follow-model", inventory: "unknown" },
						},
					},
					ctx,
				);
				await until(
					ref.receipts!,
					(all) => all[conversation]?.route?.via === "follow-model",
					within("the updated receipt", ctx),
				);
				const second = ref.receipts!.value[conversation]!;
				assert.equal(second.dispatch, "update", "the receipt says it came from an update");
				assert.equal(second.tools, undefined, "an update clears the old advisory tools");
				assert.equal(second.skills, undefined, "an update clears the old skill guidance");
				assert.equal(second.playbook, undefined);
				assert.equal(second.location?.folder, "/w/cut", "the spawn location stays on an update");
			} finally {
				ref.release();
			}
		},
		context,
		{ principal },
	);
	// Receipts are readable with the project's read tick by a viewer, and the write tick is the agents' only.
	await k.holding(ann, where, project, async (ref) => {
		assert.equal(ref.receipts!.value[conversation]?.route?.via, "follow-model");
		assert.equal(ref.recordReceipt, undefined, "a person does not get the worker's receipt writer");
	});
});

it("holds a thread's review for the person, guards clears, and refuses people the write", async () => {
	const session = "01999999-0000-7000-8000-00000000010b";
	const { principal, where } = await agentOf(session);
	const project = await k.thingIn(where);
	const conversation = "29" as never;
	const ann = await k.person("Ann");
	await k.role(where, project, { kind: "person", person: ann.person }, "editor");
	await k.holding(principal, where, project, async (ref, ctx) => {
		await ref.setNote!({ conversation, line: "Ready", status: "ready" }, ctx);
		await until(ref.outputs!, (all) => all[conversation as string]?.status === "ready", within("ready", ctx));
		await ref.setReviewState!(
			{
				conversation,
				expected: ref.reviews!.value[conversation as string] ?? null,
				state: { kind: "needs-person", reason: "  Check the design  ", by: "Orchestrator", fingerprint: "w1:hold" },
			},
			ctx,
		);
		const held = await until(
			ref.reviews!,
			(all) => all[conversation as string]?.reason === "Check the design",
			within("the hold", ctx),
		);
		assert.equal(held[conversation as string]?.by, "Orchestrator");
		assert.equal(held[conversation as string]?.fingerprint, "w1:hold");
		// A new note changes the result revision and ends the hold.
		await ref.setNote!({ conversation, line: "Edited", status: "ready" }, ctx);
		await until(ref.reviews!, (all) => all[conversation as string] === undefined, within("note cleared", ctx));
		// An explicit null clears a hold; a verdict also supersedes it.
		await ref.setReviewState!(
			{
				conversation,
				expected: ref.reviews!.value[conversation as string] ?? null,
				state: { kind: "needs-person", by: "Orchestrator", fingerprint: "w1:hold" },
			},
			ctx,
		);
		await until(ref.reviews!, (all) => all[conversation as string]?.reason === undefined, within("no reason", ctx));
		await ref.setReviewState!(
			{
				conversation,
				expected: ref.reviews!.value[conversation as string] ?? null,
				state: null,
			},
			ctx,
		);
		await until(ref.reviews!, (all) => all[conversation as string] === undefined, within("cleared", ctx));
		await ref.setReviewState!(
			{
				conversation,
				expected: ref.reviews!.value[conversation as string] ?? null,
				state: { kind: "needs-person", reason: "Before verdict", by: "Orchestrator", fingerprint: "w1:hold" },
			},
			ctx,
		);
		await ref.setVerified!(
			{
				conversation,
				verdict: "failed",
				evidence: "Missing tests.",
				by: "Orchestrator",
				verifier: "1" as never,
				fingerprint: "v1:after",
			},
			ctx,
		);
		assert.equal(ref.reviews!.value[conversation as string]?.reason, "Before verdict");
		assert.equal(ref.verified!.value[conversation as string]?.verdict, "failed");
		// A direct verdict no longer overwrites a hold; the guarded review commit does that. Clear the hold explicitly.
		await ref.setReviewState!(
			{
				conversation,
				expected: ref.reviews!.value[conversation as string] ?? null,
				state: null,
			},
			ctx,
		);
		await until(ref.reviews!, (all) => all[conversation as string] === undefined, within("hold cleared", ctx));
		// Settling a review clears a ready status and any hold, keeping files and pulls with no ready leftover.
		await ref.setReviewState!(
			{
				conversation,
				expected: ref.reviews!.value[conversation as string] ?? null,
				state: { kind: "needs-person", reason: "Hold to settle", by: "Orchestrator", fingerprint: "w1:after" },
			},
			ctx,
		);
		await until(ref.reviews!, (all) => all[conversation as string] !== undefined, within("held again", ctx));
		const found = ref.verified!.value[conversation as string];
		const committed = await ref.commitVerdict!(
			{
				conversation,
				expected: {
					verified:
						found === undefined
							? null
							: {
									at: found.at,
									verdict: found.verdict,
									...(found.fingerprint === undefined ? {} : { fingerprint: found.fingerprint }),
								},
					review: ref.reviews!.value[conversation as string] ?? null,
				},
				verdict: {
					verdict: "passed",
					evidence: "Green.",
					by: "Orchestrator",
					verifier: "1" as never,
					fingerprint: "v1:settled",
					workFingerprint: "w1:settled",
				},
			},
			ctx,
		);
		assert.equal(committed.committed, true);
		// Metadata-only: the Ready output status is never cleared, and the hold is only cleared by its guarded method.
		assert.equal(ref.outputs!.value[conversation as string]?.status, "ready");
		assert.equal(ref.reviews!.value[conversation as string]?.kind, "needs-person");
		const cleared = await ref.setReviewState!(
			{
				conversation,
				expected: ref.reviews!.value[conversation as string] ?? null,
				state: null,
			},
			ctx,
		);
		assert.equal(cleared.committed, true);
		await until(ref.reviews!, (all) => all[conversation as string] === undefined, within("cleared hold", ctx));
		assert.equal(ref.verified!.value[conversation as string]?.fingerprint, "v1:settled");
		assert.equal(ref.verified!.value[conversation as string]?.workFingerprint, "w1:settled");
	});
	await k.holding(ann, where, project, async (ref) => {
		assert.equal(ref.setReviewState, undefined, "holding is the agent's write");
		assert.equal(ref.commitVerdict, undefined, "committing is the agent's write");
		assert.ok(ref.reviews !== undefined, "a person reads the holds");
	});
});

it("guards verdict commits with write-identity preconditions and leaves Outputs untouched", async () => {
	const session = "01999999-0000-7000-8000-00000000010c";
	const { principal, where } = await agentOf(session);
	const project = await k.thingIn(where);
	const conversation = "31" as never;
	await k.holding(principal, where, project, async (ref, ctx) => {
		const expectation = () => {
			const found = ref.verified!.value[conversation as string];
			return {
				review: ref.reviews!.value[conversation as string] ?? null,
				verified:
					found === undefined
						? null
						: {
								at: found.at,
								verdict: found.verdict,
								...(found.fingerprint === undefined ? {} : { fingerprint: found.fingerprint }),
								...(found.workFingerprint === undefined ? {} : { workFingerprint: found.workFingerprint }),
							},
			};
		};
		const pass = (expected: ReturnType<typeof expectation>) =>
			ref.commitVerdict!(
				{
					conversation,
					expected,
					verdict: {
						verdict: "passed",
						evidence: "Checked.",
						by: "Orchestrator",
						verifier: "1" as never,
						fingerprint: "v1:settled",
						workFingerprint: "w1:settled",
					},
				},
				ctx,
			);
		await ref.setNote!({ conversation, line: "Ready", status: "ready" }, ctx);
		await until(ref.outputs!, (all) => all[conversation as string]?.status === "ready", within("ready", ctx));
		// A newer Ready note keeps the output Ready status exactly as written; verdict commit never touches Outputs.
		const beforeNewReady = expectation();
		const passReady = await pass(beforeNewReady);
		assert.equal(passReady.committed, true);
		assert.equal(ref.outputs!.value[conversation as string]?.status, "ready");
		assert.equal(ref.reviews!.value[conversation as string], undefined, "no review record is provisionally written");
		await ref.setVerified!(
			{
				conversation,
				verdict: "failed",
				evidence: "Older verdict.",
				by: "Orchestrator",
				verifier: "1" as never,
				fingerprint: "v1:old",
			},
			ctx,
		);
		// A same-fingerprint newer hold has its own write identity and is preserved over an older snapshot/hold.
		await ref.setReviewState!(
			{
				conversation,
				expected: null,
				state: { kind: "needs-person", reason: "First hold", by: "Orchestrator", fingerprint: "w1:hold" },
			},
			ctx,
		);
		const firstHold = ref.reviews!.value[conversation as string]!;
		const beforeNewHold = expectation();
		await ref.setReviewState!(
			{
				conversation,
				expected: firstHold,
				state: { kind: "needs-person", reason: "Second hold", by: "Orchestrator", fingerprint: "w1:hold" },
			},
			ctx,
		);
		const newerHold = ref.reviews!.value[conversation as string]!;
		assert.notEqual(newerHold.at, firstHold.at, "same-fingerprint holds have distinct write ids");
		const refusedHold = await pass(beforeNewHold);
		assert.equal(refusedHold.committed, false);
		assert.equal(refusedHold.reason, "review-changed");
		assert.deepEqual(ref.reviews!.value[conversation as string], newerHold, "the newer hold stays");
		assert.equal(ref.outputs!.value[conversation as string]?.status, "ready");

		// A same-fingerprint newer verdict is preserved over an older verdict identity.
		await ref.setReviewState!({ conversation, expected: newerHold, state: null }, ctx);
		const olderVerdict = expectation().verified;
		assert.notEqual(olderVerdict, null);
		await ref.setVerified!(
			{
				conversation,
				verdict: "failed",
				evidence: "Newer verdict.",
				by: "Orchestrator",
				verifier: "1" as never,
				fingerprint: "v1:settled",
			},
			ctx,
		);
		const newerVerdict = ref.verified!.value[conversation as string]!;
		assert.notEqual(
			newerVerdict.at,
			olderVerdict?.at,
			"same-fingerprint verdicts have distinct monotonic identities",
		);
		const refusedVerdict = await pass({ ...expectation(), verified: olderVerdict });
		assert.equal(refusedVerdict.committed, false);
		assert.equal(refusedVerdict.reason, "verdict-changed");
		assert.deepEqual(ref.verified!.value[conversation as string], newerVerdict);
		assert.equal(ref.reviews!.value[conversation as string], undefined);
	});
});

it("does not prune an unrelated oldest hold when a guarded commit fails on verdict identity at 200 reviews", async () => {
	const session = "01999999-0000-7000-8000-00000000010e";
	const { principal, where } = await agentOf(session);
	const project = await k.thingIn(where);
	const target = "41" as never;
	await k.holding(principal, where, project, async (ref, ctx) => {
		for (let n = 0; n < 200; n++) {
			const committed = await ref.setReviewState!(
				{
					conversation: `${1_000 + n}` as never,
					expected: null,
					state: { kind: "needs-person", reason: `Hold ${n}`, by: "Orchestrator", fingerprint: `w1:${n}` },
				},
				ctx,
			);
			assert.equal(committed.committed, true);
		}
		await until(
			ref.reviews!,
			(all) => Object.keys(all).length === 200 && all["1000"]?.reason === "Hold 0",
			within("200 holds", ctx),
		);
		await ref.setNote!({ conversation: target, line: "Ready", status: "ready" }, ctx);
		await until(ref.outputs!, (all) => all[target as string]?.status === "ready", within("ready", ctx));
		const expected = {
			review: ref.reviews!.value[target as string] ?? null,
			verified: null,
		};
		// A newer verdict makes the verdict identity precondition fail after the review write would have happened.
		await ref.setVerified!(
			{
				conversation: target,
				verdict: "passed",
				evidence: "Newer verdict.",
				by: "Orchestrator",
				verifier: "1" as never,
				fingerprint: "v1:newer",
			},
			ctx,
		);
		const refused = await ref.commitVerdict!(
			{
				conversation: target,
				expected,
				verdict: {
					verdict: "passed",
					evidence: "Stale.",
					by: "Orchestrator",
					verifier: "1" as never,
					fingerprint: "v1:stale",
					workFingerprint: "w1:target",
				},
			},
			ctx,
		);
		assert.equal(refused.committed, false);
		assert.equal(refused.reason, "verdict-changed");
		assert.equal(Object.keys(ref.reviews!.value).length, 200, "no unrelated hold was pruned");
		assert.equal(ref.reviews!.value["1000"]?.reason, "Hold 0", "the oldest hold survived the failed commit");
		assert.equal(ref.reviews!.value[target as string], undefined);
		assert.equal(ref.outputs!.value[target as string]?.status, "ready");
		// A successful verdict commit is a single verified-value write too: it neither writes nor prunes reviews.
		const other = "42" as never;
		const ok = await ref.commitVerdict!(
			{
				conversation: other,
				expected: { verified: null, review: null },
				verdict: {
					verdict: "passed",
					evidence: "Others fine.",
					by: "Orchestrator",
					verifier: "1" as never,
					fingerprint: "v1:other",
					workFingerprint: "w1:other",
				},
			},
			ctx,
		);
		assert.equal(ok.committed, true);
		assert.equal(Object.keys(ref.reviews!.value).length, 200, "the hold cap is untouched by verdict commits");
		assert.equal(ref.reviews!.value["1000"]?.reason, "Hold 0");
		assert.equal(ref.verified!.value[other as string]?.workFingerprint, "w1:other");
	});
});

it("records verification verdicts by author and typed knowledge by id", async () => {
	const session = "01999999-0000-7000-8000-000000000104";
	const { principal, where } = await agentOf(session);
	const project = await k.thingIn(where);
	const conversation = "19" as never;
	await k.holding(principal, where, project, async (ref, ctx) => {
		await ref.setVerified!(
			{
				conversation,
				verdict: "failed",
				evidence: "Missing tests.",
				by: "Orchestrator",
				verifier: "1" as never,
				fingerprint: "v1:first",
			},
			ctx,
		);
		await until(ref.verified!, (all) => all[conversation as string]?.verdict === "failed", within("failed", ctx));
		await ref.setVerified!(
			{
				conversation,
				verdict: "passed",
				evidence: "Green.",
				by: "Orchestrator",
				verifier: "1" as never,
				fingerprint: "v1:second",
			},
			ctx,
		);
		await until(
			ref.verified!,
			(all) =>
				all[conversation as string]?.verdict === "passed" && all[conversation as string]?.evidence === "Green.",
			within("passed", ctx),
		);
		assert.equal(ref.verified!.value[conversation as string]?.verifier, "1");
		assert.equal(ref.verified!.value[conversation as string]?.fingerprint, "v1:second");
		// A thread can never verify itself, even through the server method.
		await assert.rejects(
			ref.setVerified!(
				{
					conversation,
					verdict: "passed",
					evidence: "Self check.",
					by: "thread",
					verifier: conversation,
					fingerprint: "v1:second",
				},
				ctx,
			),
			/cannot verify its own work/,
		);

		const { id } = await ref.learn!(
			{ kind: "decision", text: "Use bun", evidence: "README", by: "Research", from: conversation },
			ctx,
		);
		assert.match(id, /^[0-9a-f]{8}$/);
		await until(ref.knowledge!, (all) => all.length === 1 && all[0]?.id === id, within("the entry", ctx));
		const first = ref.knowledge!.value[0]!;
		assert.deepEqual(
			{
				id: first.id,
				kind: first.kind,
				text: first.text,
				evidence: first.evidence,
				by: first.by,
				from: first.from,
				at: first.at,
				revision: first.revision,
				updatedAt: first.updatedAt,
				author: first.author,
				source: first.source,
			},
			{
				id,
				kind: "decision",
				text: "Use bun",
				evidence: "README",
				by: "Research",
				from: conversation,
				at: first.at,
				revision: 1,
				updatedAt: first.at,
				author: { kind: "agent", session: session as SessionId },
				source: { conversation },
			},
		);
		// The same kind and normalized statement again is one entry: the first evidence and source stay.
		const again = await ref.learn!(
			{ kind: "decision", text: "  Use   bun ", evidence: "Other", by: "Other", from: conversation },
			ctx,
		);
		assert.equal(again.id, id);
		await until(ref.knowledge!, (all) => all.length === 1, within("no duplicate", ctx));
		assert.equal(ref.knowledge!.value[0]!.evidence, "README");
		assert.equal(ref.knowledge!.value[0]!.by, "Research");
		// The active list keeps 100; a 101st is refused with the capacity message instead of silently evicting one.
		for (let n = 0; n < 99; n++)
			await ref.learn!({ kind: "fact", text: `Fact ${n}`, by: "Orchestrator", from: conversation }, ctx);
		await until(
			ref.knowledge!,
			(all) => all.length === 100 && all[0]?.id === id && all.at(-1)?.text === "Fact 98",
			within("the active cap", ctx),
		);
		await assert.rejects(
			ref.learn!({ kind: "fact", text: "One too many", by: "Orchestrator", from: conversation }, ctx),
			/archive one before adding another/i,
		);
		// unlearn archives the agent's own entry instead of deleting it; a repeat is a quiet no-op.
		await ref.unlearn!({ id }, ctx);
		await until(
			ref.knowledge!,
			(all) => all.find((entry) => entry.id === id)?.archivedAt !== undefined,
			within("the archived entry", ctx),
		);
		assert.equal(ref.knowledge!.value.length, 100);
		assert.equal(ref.knowledge!.value.find((entry) => entry.id === id)?.revision, 2);
		await ref.unlearn!({ id }, ctx);
		await ref.unlearn!({ id: ref.knowledge!.value[0]!.id }, ctx);
	});
});

it("migrates stored knowledge of version 1 to revisions and provenance, preserving every record", () => {
	assert.deepEqual(
		migrateKnowledge(
			[
				{
					id: "a1b2c3d4",
					kind: "decision",
					text: "Use bun, not npm",
					by: "Research",
					from: "19",
					at: 100,
					evidence: "README",
				},
				{ id: "beef1234", kind: "fact", text: "Films are 4K", by: "Orchestrator", from: "1", at: 200 },
				{ id: "", kind: "fact", text: "No id", by: "X", from: "1", at: 1 },
				{ id: "junk", kind: "rumour", text: "Bad kind", by: "X", from: "1", at: 1 },
				"junk",
			],
			1,
		),
		[
			{
				id: "a1b2c3d4",
				kind: "decision",
				text: "Use bun, not npm",
				by: "Research",
				from: "19",
				at: 100,
				evidence: "README",
				revision: 1,
				updatedAt: 100,
			},
			{
				id: "beef1234",
				kind: "fact",
				text: "Films are 4K",
				by: "Orchestrator",
				from: "1",
				at: 200,
				revision: 1,
				updatedAt: 200,
			},
		],
	);
	assert.deepEqual(migrateKnowledge([], 2), []);
	assert.deepEqual(migrateKnowledge("junk", 1), []);
	assert.deepEqual(
		migrateKnowledge([{ id: "a1b2c3d4", kind: "fact", text: "Films are 4K", by: "X", from: "1", at: 1 }], 3),
		[],
		"a value newer than this code's version migrates to none",
	);
});

it("lets an editor add, correct, prioritize, archive and restore knowledge with revision checks", async () => {
	const ann = await k.person("Ann");
	const project = await k.thingIn(k.pi);
	await k.role(k.pi, project, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		const added = await ref.addKnowledge!({ kind: "requirement", text: "  Films are 4K  ", evidence: " Spec " }, ctx);
		assert.match(added.id, /^[0-9a-f]{8}$/);
		assert.equal(added.revision, 1);
		await until(ref.knowledge!, (all) => all.length === 1 && all[0]?.id === added.id, within("the entry", ctx));
		const entry = ref.knowledge!.value[0]!;
		assert.equal(entry.text, "Films are 4K");
		assert.equal(entry.evidence, "Spec");
		assert.equal(entry.by, "Ann");
		assert.equal(entry.from, undefined, "a person's entry is not a fake conversation");
		assert.equal(entry.source, undefined);
		assert.deepEqual(entry.author, { kind: "person", person: ann.person, name: "Ann" });
		assert.equal(entry.revision, 1);
		assert.equal(entry.updatedAt, entry.at);
		// Identical retry (same kind, normalized text) answers the existing entry and changes nothing.
		const same = await ref.addKnowledge!({ kind: "requirement", text: "Films   are 4K", evidence: "Other" }, ctx);
		assert.deepEqual(same, { id: added.id, revision: 1 });
		await until(ref.knowledge!, (all) => all.length === 1, within("no duplicate", ctx));
		assert.equal(ref.knowledge!.value[0]!.evidence, "Spec");
		// Same text of another kind is its own entry.
		const other = await ref.addKnowledge!({ kind: "fact", text: "Films are 4K" }, ctx);
		assert.notEqual(other.id, added.id);
		await until(ref.knowledge!, (all) => all.length === 2, within("both entries", ctx));
		// A stale revision is refused with the conflict message; a current one corrects the entry, keeping attribution.
		await assert.rejects(
			ref.correctKnowledge!({ id: added.id, revision: 2, text: "Too late" }, ctx),
			/changed while you were editing|changed meanwhile|changed/i,
		);
		const corrected = await ref.correctKnowledge!(
			{ id: added.id, revision: 1, text: "Films are 4K HDR", evidence: "" },
			ctx,
		);
		assert.equal(corrected.revision, 2);
		await until(
			ref.knowledge!,
			(all) => all.find((one) => one.id === added.id)?.text === "Films are 4K HDR",
			within("the correction", ctx),
		);
		const edited = ref.knowledge!.value.find((one) => one.id === added.id)!;
		assert.equal(edited.evidence, undefined, "an empty evidence clears it");
		assert.equal(edited.by, "Ann", "creation attribution stays");
		assert.deepEqual(edited.author, { kind: "person", person: ann.person, name: "Ann" });
		assert.deepEqual(edited.editedBy, { kind: "person", person: ann.person, name: "Ann" });
		assert.equal(edited.revision, 2);
		assert.ok(edited.updatedAt >= edited.at);
		// Editing into a duplicate of another active entry is refused.
		await assert.rejects(
			ref.correctKnowledge!(
				{ id: other.id, revision: other.revision, kind: "requirement", text: "Films are 4K HDR" },
				ctx,
			),
			/same kind and text/i,
		);
		await assert.rejects(ref.correctKnowledge!({ id: added.id, revision: 2, text: "   " }, ctx));
		// Always included can be set and cleared, each with the current revision.
		const marked = await ref.setKnowledgeAlwaysInclude!({ id: added.id, revision: 2, alwaysInclude: true }, ctx);
		assert.equal(marked.revision, 3);
		await until(
			ref.knowledge!,
			(all) => all.find((one) => one.id === added.id)?.alwaysInclude === true,
			within("always included", ctx),
		);
		await assert.rejects(
			ref.setKnowledgeAlwaysInclude!({ id: added.id, revision: 2, alwaysInclude: false }, ctx),
			/changed/i,
		);
		const unmarked = await ref.setKnowledgeAlwaysInclude!({ id: added.id, revision: 3, alwaysInclude: false }, ctx);
		assert.equal(unmarked.revision, 4);
		await until(
			ref.knowledge!,
			(all) => all.find((one) => one.id === added.id)?.alwaysInclude === undefined,
			within("not always included", ctx),
		);
		// Archiving needs the current revision, leaves the entry in the stored list, and refuses editing until restored.
		await assert.rejects(ref.archiveKnowledge!({ id: added.id, revision: 3 }, ctx), /changed/i);
		const archived = await ref.archiveKnowledge!({ id: added.id, revision: 4 }, ctx);
		assert.equal(archived.revision, 5);
		await until(
			ref.knowledge!,
			(all) => all.find((one) => one.id === added.id)?.archivedAt !== undefined,
			within("archived", ctx),
		);
		assert.equal(ref.knowledge!.value.length, 2);
		await assert.rejects(
			ref.correctKnowledge!({ id: added.id, revision: 5, text: "Not while archived" }, ctx),
			/restore/i,
		);
		await assert.rejects(ref.restoreKnowledge!({ id: added.id, revision: 4 }, ctx), /changed/i);
		const restored = await ref.restoreKnowledge!({ id: added.id, revision: 5 }, ctx);
		assert.equal(restored.revision, 6);
		await until(
			ref.knowledge!,
			(all) => all.find((one) => one.id === added.id)?.archivedAt === undefined,
			within("restored", ctx),
		);
		await assert.rejects(ref.archiveKnowledge!({ id: "missing!", revision: 1 }, ctx), /not found/i);
	});
});

it("keeps agents' knowledge server-attributed, deduped, and archives only their own entries", async () => {
	const sessionA = "01999999-0000-7000-8000-000000000107";
	const sessionB = "01999999-0000-7000-8000-000000000108";
	const principalA = { kind: "worker" as const, session: sessionA as SessionId };
	const principalB = { kind: "worker" as const, session: sessionB as SessionId };
	const where = await k.workspace(sessionA as SessionId);
	const project = await k.thingIn(where);
	await k.role(where, project, { kind: "agent", session: sessionB as SessionId }, "editor");
	let decisionId = "";
	await k.holding(principalA, where, project, async (ref, ctx) => {
		const first = await ref.learn!(
			{ kind: "decision", text: "Use bun", evidence: "README", by: "Research", from: "19" as never },
			ctx,
		);
		decisionId = first.id;
		await until(ref.knowledge!, (all) => all.length === 1, within("the entry", ctx));
		const entry = ref.knowledge!.value[0]!;
		assert.deepEqual(entry.author, { kind: "agent", session: sessionA as SessionId });
		assert.deepEqual(entry.source, { conversation: "19" });
		assert.equal(entry.from, "19");
		assert.equal(entry.by, "Research");
		assert.equal(entry.revision, 1);
		// Same kind and normalized statement again: one entry, first evidence/source/author kept.
		const again = await ref.learn!(
			{ kind: "decision", text: "  Use   bun ", evidence: "Other", by: "Ann", from: "20" as never },
			ctx,
		);
		assert.equal(again.id, decisionId);
		assert.equal(ref.knowledge!.value.length, 1);
		assert.equal(ref.knowledge!.value[0]!.evidence, "README");
		assert.equal(ref.knowledge!.value[0]!.by, "Research");
		assert.deepEqual(ref.knowledge!.value[0]!.author, { kind: "agent", session: sessionA as SessionId });
		// Same text of another kind is its own entry.
		const fact = await ref.learn!({ kind: "fact", text: "Use bun", by: "Orchestrator", from: "1" as never }, ctx);
		assert.notEqual(fact.id, decisionId);
		// A spoofed display label never changes the server-derived author variant.
		const named = await ref.learn!({ kind: "preference", text: "Short replies", by: "Ann", from: "1" as never }, ctx);
		await until(ref.knowledge!, (all) => all.some((one) => one.id === named.id), within("the named entry", ctx));
		assert.deepEqual(ref.knowledge!.value.find((one) => one.id === named.id)?.author, {
			kind: "agent",
			session: sessionA as SessionId,
		});
		await ref.unlearn!({ id: named.id }, ctx);
		await until(
			ref.knowledge!,
			(all) => all.find((one) => one.id === named.id)?.archivedAt !== undefined,
			within("archived", ctx),
		);
	});
	// A second session's agent can read but may not archive the first session's entry.
	await k.holding(principalB, where, project, async (ref, ctx) => {
		assert.equal(ref.learn !== undefined, true, "agents have learn");
		await until(ref.knowledge!, (all) => all.length === 3, within("the entries", ctx));
		await assert.rejects(ref.unlearn!({ id: decisionId }, ctx), /only archive a knowledge entry it added itself/i);
	});
	await k.holding(principalA, where, project, async (ref, ctx) => {
		// The editor person's entry also belongs to no agent.
		await ref.unlearn!({ id: decisionId }, ctx);
		await until(
			ref.knowledge!,
			(all) => all.find((entry) => entry.id === decisionId)?.archivedAt !== undefined,
			within("archived by its author", ctx),
		);
	});
	const ann = await k.person("Ann");
	await k.role(where, project, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, where, project, async (ref, ctx) => {
		assert.equal(ref.learn, undefined, "learning is the agents'");
		assert.notEqual(ref.addKnowledge, undefined, "curation is a person's");
		const mine = await ref.addKnowledge!({ kind: "fact", text: "A person's fact" }, ctx);
		await until(ref.knowledge!, (all) => all.some((one) => one.id === mine.id), within("added", ctx));
		const mineEntry = ref.knowledge!.value.find((one) => one.id === mine.id)!;
		assert.deepEqual(mineEntry.author, { kind: "person", person: ann.person, name: "Ann" });
	});
	await k.holding(principalA, where, project, async (ref, ctx) => {
		await until(
			ref.knowledge!,
			(all) => all.some((one) => one.text === "A person's fact"),
			within("the person's entry", ctx),
		);
		const mine = ref.knowledge!.value.find((one) => one.text === "A person's fact")!;
		await assert.rejects(ref.unlearn!({ id: mine.id }, ctx), /only archive a knowledge entry it added itself/i);
	});
});

it("keeps the knowledge role matrix: viewers read, editors curate, agents learn and archive", async () => {
	const ann = await k.person("Ann");
	const vic = await k.person("Vic");
	const session = "01999999-0000-7000-8000-000000000109";
	const principal = { kind: "worker" as const, session: session as SessionId };
	const project = await k.thingIn(k.pi);
	await k.role(k.pi, project, { kind: "person", person: ann.person }, "editor");
	await k.role(k.pi, project, { kind: "person", person: vic.person }, "viewer");
	await k.holding(ann, k.pi, project, async (ref) => {
		for (const name of [
			"addKnowledge",
			"correctKnowledge",
			"archiveKnowledge",
			"restoreKnowledge",
			"setKnowledgeAlwaysInclude",
			"setInstructions",
		] as const)
			assert.notEqual(ref[name], undefined, `an editor has ${name}`);
		assert.equal(ref.learn, undefined);
		assert.equal(ref.unlearn, undefined);
	});
	await k.holding(vic, k.pi, project, async (ref) => {
		assert.deepEqual(ref.knowledge!.value, []);
		for (const name of [
			"addKnowledge",
			"correctKnowledge",
			"archiveKnowledge",
			"restoreKnowledge",
			"setKnowledgeAlwaysInclude",
			"setInstructions",
			"learn",
			"unlearn",
		] as const)
			assert.equal(ref[name], undefined, `a viewer has no ${name}`);
	});
	const granted = await k.granted(vic, k.pi, project);
	assert.equal(granted.includes("setGoal"), false, "a viewer has no edit tick");
	assert.equal(granted.includes("setInstructions"), false, "a viewer has no edit tick");
	assert.equal(granted.includes("learn"), false, "a viewer has no write tick");
	assert.equal(granted.includes("knowledge"), true, "a viewer reads knowledge");
	const where = await k.workspace(session as SessionId);
	const agentProject = await k.thingIn(where);
	await k.holding(principal, where, agentProject, async (ref) => {
		assert.notEqual(ref.learn, undefined);
		assert.notEqual(ref.unlearn, undefined);
		assert.equal(ref.addKnowledge, undefined);
		assert.equal(ref.correctKnowledge, undefined);
		assert.equal(ref.archiveKnowledge, undefined);
		assert.equal(ref.restoreKnowledge, undefined);
		assert.equal(ref.setKnowledgeAlwaysInclude, undefined);
	});
});

it("separately caps active and archived knowledge with capacity refusals and no silent eviction", async () => {
	const ann = await k.person("Ann");
	const project = await k.thingIn(k.pi);
	await k.role(k.pi, project, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		const added: { id: string; revision: number }[] = [];
		for (let n = 0; n < 100; n++) added.push(await ref.addKnowledge!({ kind: "fact", text: `Fact ${n}` }, ctx));
		await until(
			ref.knowledge!,
			(all) => all.filter((one) => one.archivedAt === undefined).length === 100,
			within("full active", ctx),
		);
		await assert.rejects(
			ref.addKnowledge!({ kind: "fact", text: "One too many" }, ctx),
			/archive one before adding another/i,
		);
		for (const entry of added) await ref.archiveKnowledge!({ id: entry.id, revision: 1 }, ctx);
		await until(
			ref.knowledge!,
			(all) => all.filter((one) => one.archivedAt !== undefined).length === 100,
			within("100 archived", ctx),
		);
		const restored = await ref.restoreKnowledge!({ id: added[0]!.id, revision: 2 }, ctx);
		assert.equal(restored.revision, 3);
		// Fill active again, then restoring another archived entry is refused while active is full.
		for (let n = 0; n < 99; n++) await ref.addKnowledge!({ kind: "fact", text: `New fact ${n}` }, ctx);
		await until(
			ref.knowledge!,
			(all) => all.filter((one) => one.archivedAt === undefined).length === 100,
			within("full active again", ctx),
		);
		await assert.rejects(
			ref.restoreKnowledge!({ id: added[1]!.id, revision: 2 }, ctx),
			/archive one before adding another/i,
		);
		// Archive the 100 active ones: 199 archived, then one more fills the archive, and archiving past it is refused.
		const fresh = ref.knowledge!.value.filter((one) => one.archivedAt === undefined);
		for (const entry of fresh) await ref.archiveKnowledge!({ id: entry.id, revision: entry.revision }, ctx);
		await until(
			ref.knowledge!,
			(all) => all.filter((one) => one.archivedAt !== undefined).length === KNOWLEDGE_ARCHIVED_KEPT - 1,
			within("199 archived", ctx),
		);
		const last = await ref.addKnowledge!({ kind: "fact", text: "Last one" }, ctx);
		await ref.archiveKnowledge!({ id: last.id, revision: 1 }, ctx);
		await until(
			ref.knowledge!,
			(all) => all.filter((one) => one.archivedAt !== undefined).length === KNOWLEDGE_ARCHIVED_KEPT,
			within("the archive cap", ctx),
		);
		const overflow = await ref.addKnowledge!({ kind: "fact", text: "Overflow" }, ctx);
		await assert.rejects(ref.archiveKnowledge!({ id: overflow.id, revision: 1 }, ctx), /archive holds 200 entries/i);
		assert.ok(
			ref.knowledge!.value.some((one: KnowledgeEntry) => one.id === overflow.id && one.archivedAt === undefined),
		);
	});
});

const invariantText = (tag: string, width = 600): string =>
	`${tag} ${"x".repeat(Math.max(0, width - tag.length - 1))}`.slice(0, width);

it("measures the always-included invariant budget as the prompt renders it, author label included", async () => {
	const ann = await k.person("Ann");
	const project = await k.thingIn(k.pi);
	await k.role(k.pi, project, { kind: "person", person: ann.person }, "editor");
	const session = "01999999-0000-7000-8000-000000000131";
	const principal = { kind: "worker" as const, session: session as SessionId };
	await k.role(k.pi, project, { kind: "agent", session: session as SessionId }, "editor");
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		const ids: string[] = [];
		for (let at = 0; at < 7; at++)
			ids.push((await ref.addKnowledge!({ kind: "requirement", text: invariantText(`Rule ${at}`) }, ctx)).id);
		await until(ref.knowledge!, (all) => all.length === 7, within("the entries", ctx));
		const lineOf = (id: string): number => {
			const one = ref.knowledge!.value.find((entry) => entry.id === id)!;
			return knowledgeLineText(one).length + 1;
		};
		// "always included:" (16) + newline = 17; one line: "- [requirement] " (16) + statement (600) + " — by " (6) + "Ann" (3) + " [" + id (8) + "]" + newline = 637.
		assert.equal(lineOf(ids[0]!), 637);
		assert.equal(lineOf(ids[6]!), 637);
		const heading = "always included:".length + 1;
		// Six pinned 600-character rules cost 6 × 637 + 18 = 3,840 of the 4,000-character budget: all fit.
		for (const id of ids.slice(0, 6))
			await ref.setKnowledgeAlwaysInclude!({ id, revision: 1, alwaysInclude: true }, ctx);
		await until(
			ref.knowledge!,
			(all) => all.filter((one) => one.alwaysInclude === true).length === 6,
			within("six pinned", ctx),
		);
		assert.equal(invariantsChars(ref.knowledge!.value), heading + 6 * 637);
		assert.equal(invariantsChars(ref.knowledge!.value), 3_839);
		// The seventh would need 4,477 characters: refused with the limit and the needed total named, nothing cut.
		await assert.rejects(
			ref.setKnowledgeAlwaysInclude!({ id: ids[6]!, revision: 1, alwaysInclude: true }, ctx),
			/always-included knowledge is limited to 4000 characters as the prompt renders it \(this change would need 4476\)/,
		);
		await until(
			ref.knowledge!,
			(all) => all.find((one) => one.id === ids[6])?.alwaysInclude === undefined,
			within("the seventh stays unpinned", ctx),
		);
		// Unpinning one frees its characters: the seventh pin now fits.
		await ref.setKnowledgeAlwaysInclude!({ id: ids[0]!, revision: 2, alwaysInclude: false }, ctx);
		await until(
			ref.knowledge!,
			(all) => all.find((one) => one.id === ids[0])?.alwaysInclude === undefined,
			within("unpinned", ctx),
		);
		assert.equal(invariantsChars(ref.knowledge!.value), 17 + 5 * 637);
		const pinned = await ref.setKnowledgeAlwaysInclude!({ id: ids[6]!, revision: 1, alwaysInclude: true }, ctx);
		assert.equal(pinned.revision, 2);

		// The author label is part of the rendered width: a 600-character rule learned with a 200-character label
		// renders 834 characters wide and no longer fits beside five pinned rules, while the short-author rule does.
		let wide = "";
		await k.holding(principal, k.pi, project, async (workerRef, workerCtx) => {
			wide = (
				await workerRef.learn!(
					{
						kind: "requirement",
						text: invariantText("Wide author rule"),
						by: "W".repeat(200),
						from: "19" as never,
					},
					workerCtx,
				)
			).id;
		});
		await until(ref.knowledge!, (all) => all.some((one) => one.id === wide), within("the wide-authored rule", ctx));
		const wideEntry = ref.knowledge!.value.find((one) => one.id === wide)!;
		assert.equal(wideEntry.by, "W".repeat(200));
		assert.equal(lineOf(wide), 16 + 600 + 6 + 200 + 2 + 8 + 1 + 1);
		assert.equal(lineOf(wide), 834);
		// Unpin a sixth short-author rule: five pinned rules (3,203 characters) leave 797 characters, not 834.
		await ref.setKnowledgeAlwaysInclude!({ id: ids[6]!, revision: 2, alwaysInclude: false }, ctx);
		await until(
			ref.knowledge!,
			(all) => all.find((one) => one.id === ids[6])?.alwaysInclude === undefined,
			within("five pinned", ctx),
		);
		assert.equal(invariantsChars(ref.knowledge!.value), 17 + 5 * 637);
		await assert.rejects(
			ref.setKnowledgeAlwaysInclude!({ id: wide, revision: 1, alwaysInclude: true }, ctx),
			/limited to 4000 characters as the prompt renders it \(this change would need 4036\)/,
		);
		await until(
			ref.knowledge!,
			(all) => all.find((one) => one.id === wide)?.alwaysInclude === undefined,
			within("the wide rule stays unpinned", ctx),
		);
		// The same statement width with a 3-character author label (637 characters) still fits beside the five.
		const narrow = await ref.setKnowledgeAlwaysInclude!({ id: ids[6]!, revision: 3, alwaysInclude: true }, ctx);
		assert.equal(narrow.revision, 4);
		await until(
			ref.knowledge!,
			(all) => all.find((one) => one.id === ids[6])?.alwaysInclude === true,
			within("the short-author rule pinned", ctx),
		);
		assert.equal(invariantsChars(ref.knowledge!.value), 3_839);
	});
});

it("refuses widening an active pin or reactivating an archived pin past the invariant budget", async () => {
	const ann = await k.person("Ann");
	const project = await k.thingIn(k.pi);
	await k.role(k.pi, project, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		const ids: string[] = [];
		for (let at = 0; at < 7; at++)
			ids.push((await ref.addKnowledge!({ kind: "requirement", text: invariantText(`Rule ${at}`) }, ctx)).id);
		const loose = (await ref.addKnowledge!({ kind: "fact", text: "A short loose note" }, ctx)).id;
		await until(ref.knowledge!, (all) => all.length === 8, within("the entries", ctx));
		for (const id of ids.slice(0, 6))
			await ref.setKnowledgeAlwaysInclude!({ id, revision: 1, alwaysInclude: true }, ctx);
		await until(
			ref.knowledge!,
			(all) => all.filter((one) => one.alwaysInclude === true).length === 6,
			within("six pinned", ctx),
		);
		assert.equal(invariantsChars(ref.knowledge!.value), 3_839);

		// 1. Expanding an active pin with 300 characters of evidence: 3,840 + 313 = 4,153, refused, entry unchanged.
		await assert.rejects(
			ref.correctKnowledge!({ id: ids[0]!, revision: 2, evidence: "e".repeat(300) }, ctx),
			/always-included knowledge is limited to 4000 characters as the prompt renders it \(this change would need 4152\)/,
		);
		assert.equal(ref.knowledge!.value.find((one) => one.id === ids[0])?.revision, 2);
		assert.equal(ref.knowledge!.value.find((one) => one.id === ids[0])?.evidence, undefined);
		// Shrinking a pin is allowed; growing it back to the budget fits; adding evidence past it does not.
		await ref.correctKnowledge!({ id: ids[0]!, revision: 2, text: invariantText("Short", 300) }, ctx);
		await until(
			ref.knowledge!,
			(all) => all.find((one) => one.id === ids[0])?.revision === 3,
			within("the pin shortened", ctx),
		);
		const shortened = ref.knowledge!.value.find((one) => one.id === ids[0])!;
		assert.equal(invariantsChars(ref.knowledge!.value), 17 + 5 * 637 + knowledgeLineText(shortened).length + 1);
		await ref.correctKnowledge!({ id: ids[0]!, revision: 3, text: invariantText("Rule 0") }, ctx);
		await until(
			ref.knowledge!,
			(all) => all.find((one) => one.id === ids[0])?.revision === 4,
			within("the pin grown back", ctx),
		);
		assert.equal(invariantsChars(ref.knowledge!.value), 3_839);
		await assert.rejects(
			ref.correctKnowledge!({ id: ids[0]!, revision: 4, evidence: "e".repeat(300) }, ctx),
			/limited to 4000 characters as the prompt renders it \(this change would need 4152\)/,
		);
		assert.equal(ref.knowledge!.value.find((one) => one.id === ids[0])?.revision, 4);
		// Correcting an entry that is not pinned never touches the invariant budget, however much it grows.
		await ref.correctKnowledge!(
			{ id: loose, revision: 1, text: invariantText("Loose", 600), evidence: "e".repeat(300) },
			ctx,
		);
		await until(
			ref.knowledge!,
			(all) => all.find((one) => one.id === loose)?.revision === 2,
			within("the loose note grown", ctx),
		);
		assert.equal(invariantsChars(ref.knowledge!.value), 3_839);

		// 2. Reactivating an archived pin: archiving frees its characters, so a seventh pin fits meanwhile...
		await ref.archiveKnowledge!({ id: ids[1]!, revision: 2 }, ctx);
		await until(
			ref.knowledge!,
			(all) => all.find((one) => one.id === ids[1])?.archivedAt !== undefined,
			within("the pinned entry archived", ctx),
		);
		assert.equal(
			ref.knowledge!.value.find((one) => one.id === ids[1])?.alwaysInclude,
			true,
			"the pin stays on the archived entry",
		);
		assert.equal(invariantsChars(ref.knowledge!.value), 3_202);
		await ref.setKnowledgeAlwaysInclude!({ id: ids[6]!, revision: 1, alwaysInclude: true }, ctx);
		await until(
			ref.knowledge!,
			(all) => all.find((one) => one.id === ids[6])?.alwaysInclude === true,
			within("the seventh pinned", ctx),
		);
		assert.equal(invariantsChars(ref.knowledge!.value), 3_839);
		// ...and restoring the archived pinned entry would add 637 more (4,477): refused, it stays archived.
		await assert.rejects(
			ref.restoreKnowledge!({ id: ids[1]!, revision: 3 }, ctx),
			/always-included knowledge is limited to 4000 characters as the prompt renders it \(this change would need 4476\)/,
		);
		await until(
			ref.knowledge!,
			(all) => all.find((one) => one.id === ids[1])?.archivedAt !== undefined,
			within("the pin stays archived", ctx),
		);
		// Unpinning the seventh frees room: the restore now fits and keeps its pin.
		await ref.setKnowledgeAlwaysInclude!({ id: ids[6]!, revision: 2, alwaysInclude: false }, ctx);
		await until(
			ref.knowledge!,
			(all) => all.find((one) => one.id === ids[6])?.alwaysInclude === undefined,
			within("the seventh unpinned", ctx),
		);
		const restored = await ref.restoreKnowledge!({ id: ids[1]!, revision: 3 }, ctx);
		assert.equal(restored.revision, 4);
		await until(
			ref.knowledge!,
			(all) => all.find((one) => one.id === ids[1])?.archivedAt === undefined,
			within("the pinned entry restored", ctx),
		);
		assert.equal(ref.knowledge!.value.find((one) => one.id === ids[1])?.alwaysInclude, true);
		assert.equal(invariantsChars(ref.knowledge!.value), 3_839);
		// Restoring an archived entry that is not pinned never touches the invariant budget.
		await ref.archiveKnowledge!({ id: loose, revision: 2 }, ctx);
		await until(
			ref.knowledge!,
			(all) => all.find((one) => one.id === loose)?.archivedAt !== undefined,
			within("the loose note archived", ctx),
		);
		await ref.restoreKnowledge!({ id: loose, revision: 3 }, ctx);
		await until(
			ref.knowledge!,
			(all) => all.find((one) => one.id === loose)?.archivedAt === undefined,
			within("the loose note restored", ctx),
		);
		assert.equal(invariantsChars(ref.knowledge!.value), 3_839);
	});
});

it("keeps learn and addKnowledge from widening a pinned invariant, while agent claims stay unpinned", async () => {
	const ann = await k.person("Ann");
	const project = await k.thingIn(k.pi);
	await k.role(k.pi, project, { kind: "person", person: ann.person }, "editor");
	const session = "01999999-0000-7000-8000-000000000132";
	const principal = { kind: "worker" as const, session: session as SessionId };
	await k.role(k.pi, project, { kind: "agent", session: session as SessionId }, "editor");
	let pinned = "";
	let pinnedText = "";
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		pinnedText = invariantText("Rule");
		pinned = (await ref.addKnowledge!({ kind: "requirement", text: pinnedText }, ctx)).id;
		await until(ref.knowledge!, (all) => all.length === 1, within("the rule", ctx));
		await ref.setKnowledgeAlwaysInclude!({ id: pinned, revision: 1, alwaysInclude: true }, ctx);
		await until(
			ref.knowledge!,
			(all) => all.find((one) => one.id === pinned)?.alwaysInclude === true,
			within("the pinned rule", ctx),
		);
		assert.equal(invariantsChars(ref.knowledge!.value), 17 + knowledgeLineText(ref.knowledge!.value[0]!).length + 1);
	});
	await k.holding(principal, k.pi, project, async (ref, ctx) => {
		// The same kind and statement again is deduped: long evidence and a long label change nothing.
		const again = await ref.learn!(
			{
				kind: "requirement",
				text: pinnedText,
				evidence: "e".repeat(300),
				by: "W".repeat(200),
				from: "19" as never,
			},
			ctx,
		);
		assert.equal(again.id, pinned);
		await until(ref.knowledge!, (all) => all.length === 1, within("still one entry", ctx));
		const kept = ref.knowledge!.value[0]!;
		assert.equal(kept.evidence, undefined, "the deduped claim adds no evidence");
		assert.equal(kept.by, "Ann", "and changes no author label");
		assert.equal(kept.alwaysInclude, true);
		assert.equal(invariantsChars(ref.knowledge!.value), 17 + knowledgeLineText(kept).length + 1);
		// A new agent claim is allowed, but nothing pins it: the invariant total does not move.
		const learned = await ref.learn!(
			{ kind: "requirement", text: invariantText("Agent rule"), by: "W".repeat(200), from: "19" as never },
			ctx,
		);
		await until(ref.knowledge!, (all) => all.some((one) => one.id === learned.id), within("the agent claim", ctx));
		assert.equal(ref.knowledge!.value.find((one) => one.id === learned.id)?.alwaysInclude, undefined);
		assert.equal(invariantsChars(ref.knowledge!.value), 17 + knowledgeLineText(kept).length + 1);
	});
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		await until(ref.knowledge!, (all) => all.length === 2, within("both entries", ctx));
		const pinnedTotal = invariantsChars(ref.knowledge!.value);
		const pinnedEntry = ref.knowledge!.value.find((one) => one.id === pinned)!;
		assert.equal(
			pinnedTotal,
			17 + knowledgeLineText(pinnedEntry).length + 1,
			"the agent's long-labelled claim is not in the invariant total",
		);
		// A person's addKnowledge deduping the pinned claim with long evidence changes nothing either.
		await ref.addKnowledge!({ kind: "requirement", text: pinnedEntry.text, evidence: "e".repeat(300) }, ctx);
		await until(ref.knowledge!, (all) => all.length === 2, within("no duplicate", ctx));
		assert.equal(ref.knowledge!.value.find((one) => one.id === pinned)?.evidence, undefined);
		assert.equal(invariantsChars(ref.knowledge!.value), pinnedTotal);
	});
});

it("records worktrees idempotently, refuses conflicts, and keeps binding ownership", async () => {
	const session = "01999999-0000-7000-8000-000000000106";
	const { principal, where } = await agentOf(session);
	const project = await k.thingIn(where);
	const base: Worktree = {
		id: "wt-1",
		repo: "/repos/films/.git",
		root: "/repos/films",
		branch: "team/foo-bar",
		folder: "/home/p/.pi-projects/films-abc/team~foo-bar",
		base: "origin/main",
		baseSha: "a".repeat(40),
		state: "reserved",
		by: "1" as never,
		at: 100 as EpochMs,
	};
	await k.holding(principal, where, project, async (ref, ctx) => {
		const first = await ref.reserveWorktree!({ worktree: base }, ctx);
		assert.equal(first.existing, false);
		assert.equal(first.worktree.state, "reserved");
		const again = await ref.reserveWorktree!({ worktree: { ...base, baseSha: "b".repeat(40) } }, ctx);
		assert.equal(again.existing, true, "the same intent adopts the existing record");
		assert.equal(again.worktree.baseSha, base.baseSha, "the recorded expected base stays");
		await assert.rejects(
			ref.reserveWorktree!({ worktree: { ...base, branch: "other", id: "wt-2" } }, ctx),
			/conflicts with worktree/,
		);
		await assert.rejects(
			ref.reserveWorktree!({ worktree: { ...base, by: "2" as never } }, ctx),
			/provisioned by another conversation/,
		);
		await assert.rejects(
			ref.bindWorktree!({ id: base.id, owner: "30" as never, by: base.by }, ctx),
			/not provisioned/,
		);
		await assert.rejects(
			ref.provisionedWorktree!({ id: base.id, by: "2" as never }, ctx),
			/provisioned by another conversation/,
		);
		const provisioned = await ref.provisionedWorktree!({ id: base.id, by: base.by }, ctx);
		assert.equal(provisioned.state, "provisioned");
		// The server enforces who is calling: a conversation with no part in the worktree cannot bind or release it.
		await assert.rejects(
			ref.bindWorktree!({ id: base.id, owner: "30" as never, by: "2" as never }, ctx),
			/provisioned by another conversation/,
		);
		await assert.rejects(
			ref.releasedWorktree!({ id: base.id, by: "2" as never }, ctx),
			/provisioned by another conversation/,
		);
		await assert.rejects(ref.releasedWorktree!({ id: base.id }, ctx), /needs the calling conversation/);
		assert.equal(ref.worktrees!.value[0]?.state, "provisioned", "the refused release left the record as it was");
		const bound = await ref.bindWorktree!({ id: base.id, owner: "30" as never, by: base.by }, ctx);
		assert.equal(bound.state, "bound");
		assert.equal(bound.owner, "30");
		const same = await ref.bindWorktree!({ id: base.id, owner: "30" as never, by: base.by }, ctx);
		assert.equal(same.owner, "30", "binding the same thread again is idempotent");
		await assert.rejects(
			ref.bindWorktree!({ id: base.id, owner: "31" as never, by: base.by }, ctx),
			/another thread/,
		);
		await until(ref.worktrees!, (all) => all.length === 1, within("the worktree", ctx));
		assert.equal(ref.worktrees!.value[0]?.owner, "30");
		// The thread that owns the worktree releases it; its provisioner without the orchestrator's key does not.
		await assert.rejects(ref.releasedWorktree!({ id: base.id, by: base.by }, ctx), /belongs to another thread/);
		await ref.releasedWorktree!({ id: base.id, by: "30" as never }, ctx);
		await until(ref.worktrees!, (all) => all[0]?.state === "released", within("released", ctx));
		const fresh = await ref.reserveWorktree!({ worktree: base }, ctx);
		assert.equal(fresh.existing, false, "a released record is replaced by a fresh reservation");
		assert.equal(fresh.worktree.state, "reserved");
		assert.equal(fresh.worktree.owner, undefined);
	});
});

it("claims a provisioned worktree atomically for one spawn at a time, and binds or releases under that claim", async () => {
	const session = "01999999-0000-7000-8000-000000000108";
	const { principal, where } = await agentOf(session);
	const project = await k.thingIn(where);
	const base: Worktree = {
		id: "wt-claim",
		repo: "/repos/films/.git",
		root: "/repos/films",
		branch: "claim-it",
		folder: "/home/p/.pi-projects/films-abc/claim-it",
		base: "origin/main",
		baseSha: "a".repeat(40),
		state: "reserved",
		by: "1" as never,
		at: 100 as EpochMs,
	};
	await k.holding(principal, where, project, async (ref, ctx) => {
		await ref.reserveWorktree!({ worktree: base }, ctx);
		await assert.rejects(
			ref.claimWorktree!({ id: base.id, claim: "spawn-a", by: base.by }, ctx),
			/still being provisioned/,
		);
		await ref.provisionedWorktree!({ id: base.id, by: base.by }, ctx);
		await assert.rejects(
			ref.claimWorktree!({ id: base.id, claim: "spawn-x", by: "2" as never }, ctx),
			/provisioned by another conversation/,
		);
		const claimed = await ref.claimWorktree!({ id: base.id, claim: "spawn-a", by: base.by }, ctx);
		assert.deepEqual(claimed.claim, { call: "spawn-a", by: base.by, at: claimed.claim?.at });
		assert.equal(claimed.state, "provisioned", "a claim does not bind the thread yet");
		const again = await ref.claimWorktree!({ id: base.id, claim: "spawn-a", by: base.by }, ctx);
		assert.equal(again.claim?.call, "spawn-a", "the same spawn claiming again is idempotent");
		// A second spawn into the same worktree is refused before it starts, and changes nothing.
		await assert.rejects(
			ref.claimWorktree!({ id: base.id, claim: "spawn-b", by: base.by }, ctx),
			/already being claimed by another spawn/,
		);
		// No bind may slip past a live claim: without the claim id, or with the wrong one, it is refused.
		await assert.rejects(
			ref.bindWorktree!({ id: base.id, owner: "30" as never, by: base.by }, ctx),
			/already being claimed by another spawn/,
		);
		await assert.rejects(
			ref.bindWorktree!({ id: base.id, owner: "30" as never, by: base.by, claim: "spawn-b" }, ctx),
			/already being claimed by another spawn/,
		);
		// The claim's spawn binds its new thread: the claim becomes the ownership.
		const bound = await ref.bindWorktree!({ id: base.id, owner: "30" as never, by: base.by, claim: "spawn-a" }, ctx);
		assert.equal(bound.state, "bound");
		assert.equal(bound.owner, "30");
		assert.equal(bound.claim, undefined, "the claim is consumed by the bind");
		await assert.rejects(
			ref.claimWorktree!({ id: base.id, claim: "spawn-b", by: base.by }, ctx),
			/already bound to another thread/,
		);
	});
});

it("releases a failed spawn's claim, expires stale claims, and refuses forged or unrelated callers", async () => {
	const session = "01999999-0000-7000-8000-000000000109";
	const { principal, where } = await agentOf(session);
	const project = await k.thingIn(where);
	const base: Worktree = {
		id: "wt-release",
		repo: "/repos/films/.git",
		root: "/repos/films",
		branch: "release-it",
		folder: "/home/p/.pi-projects/films-abc/release-it",
		base: "origin/main",
		baseSha: "a".repeat(40),
		state: "reserved",
		by: "30" as never,
		at: 100 as EpochMs,
	};
	await k.holding(principal, where, project, async (ref, ctx) => {
		await ref.reserveWorktree!({ worktree: base }, ctx);
		await ref.provisionedWorktree!({ id: base.id, by: base.by }, ctx);
		await ref.claimWorktree!({ id: base.id, claim: "spawn-a", by: base.by }, ctx);
		// A release or claim that is not the claim's own changes nothing.
		await ref.releaseWorktreeClaim!({ id: base.id, claim: "spawn-other", by: base.by }, ctx);
		await ref.releaseWorktreeClaim!({ id: base.id, claim: "spawn-a", by: "31" as never }, ctx);
		assert.equal(ref.worktrees!.value[0]?.claim?.call, "spawn-a", "only the claim's own caller drops it");
		await ref.releaseWorktreeClaim!({ id: base.id, claim: "spawn-a", by: base.by }, ctx);
		await until(ref.worktrees!, (all) => all[0]?.claim === undefined, within("the dropped claim", ctx));
		assert.equal(ref.worktrees!.value[0]?.state, "provisioned", "the record still knows its provisioner");
		// The next spawn may claim it now; a shorter TTL lets an abandoned claim expire for tests.
		const previous = process.env.PROJECT_ORCHESTRATOR_WORKTREE_CLAIM_MS;
		process.env.PROJECT_ORCHESTRATOR_WORKTREE_CLAIM_MS = "5";
		try {
			await ref.claimWorktree!({ id: base.id, claim: "spawn-b", by: base.by }, ctx);
			await new Promise((resolve) => setTimeout(resolve, 20));
			const taken = await ref.claimWorktree!({ id: base.id, claim: "spawn-c", by: base.by }, ctx);
			assert.equal(taken.claim?.call, "spawn-c", "an expired claim no longer holds the worktree");
			await assert.rejects(
				ref.bindWorktree!({ id: base.id, owner: "32" as never, by: base.by, claim: "spawn-b" }, ctx),
				/already being claimed by another spawn|not claimed by that spawn/,
			);
		} finally {
			if (previous === undefined) delete process.env.PROJECT_ORCHESTRATOR_WORKTREE_CLAIM_MS;
			else process.env.PROJECT_ORCHESTRATOR_WORKTREE_CLAIM_MS = previous;
		}
		// A conversation with no part in the worktree, and a forged `main` (the server checks it against the session's
		// agent thing; there is none here), are both refused.
		await assert.rejects(
			ref.bindWorktree!({ id: base.id, owner: "32" as never, by: "1" as never }, ctx),
			/provisioned by another conversation/,
		);
		await assert.rejects(
			ref.bindWorktree!({ id: base.id, owner: "32" as never, by: "1" as never, main: "1" as never }, ctx),
			/`main` is not this session's orchestrator conversation/,
		);
		await ref.releaseWorktreeClaim!({ id: base.id, claim: "spawn-c", by: base.by }, ctx);
		const bound = await ref.bindWorktree!({ id: base.id, owner: "32" as never, by: base.by }, ctx);
		assert.equal(bound.owner, "32");
		await assert.rejects(ref.releasedWorktree!({ id: base.id, by: "30" as never }, ctx), /belongs to another thread/);
		await assert.rejects(
			ref.releasedWorktree!({ id: base.id, by: "32" as never, main: "32" as never }, ctx),
			/`main` is not this session's orchestrator conversation/,
		);
		await ref.releasedWorktree!({ id: base.id, by: "32" as never }, ctx);
		await until(ref.worktrees!, (all) => all[0]?.state === "released", within("the owner's release", ctx));
	});
});

it("fences each removal attempt by its own token, refusing duplicate concurrent attempts and wrong-token cancels or finishes", async () => {
	const session = "01999999-0000-7000-8000-000000000110";
	const { principal, where } = await agentOf(session);
	const project = await k.thingIn(where);
	const base: Worktree = {
		id: "wt-removal",
		repo: "/repos/films/.git",
		root: "/repos/films",
		branch: "removal-it",
		folder: "/home/p/.pi-projects/films-abc/removal-it",
		base: "origin/main",
		baseSha: "a".repeat(40),
		state: "reserved",
		by: "30" as never,
		at: 100 as EpochMs,
	};
	const owned: Worktree = {
		...base,
		id: "wt-removal-owned",
		branch: "removal-owned",
		folder: "/home/p/.pi-projects/films-abc/removal-owned",
	};
	await k.holding(principal, where, project, async (ref, ctx) => {
		await ref.reserveWorktree!({ worktree: base }, ctx);
		await ref.provisionedWorktree!({ id: base.id, by: base.by }, ctx);
		await assert.rejects(
			ref.beginWorktreeRemoval!({ id: base.id, by: "1" as never, token: "forged", main: "1" as never }, ctx),
			/`main` is not this session's orchestrator conversation/,
		);
		const held = await ref.beginWorktreeRemoval!({ id: base.id, by: base.by, token: "attempt-a" }, ctx);
		assert.deepEqual(held.removal, { by: base.by, token: "attempt-a", at: held.removal?.at });
		// Only the same attempt (same conversation and token) resumes; a duplicate attempt from the same conversation
		// is refused rather than sharing the hold.
		assert.equal(
			(await ref.beginWorktreeRemoval!({ id: base.id, by: base.by, token: "attempt-a" }, ctx)).removal?.token,
			"attempt-a",
		);
		await assert.rejects(
			ref.beginWorktreeRemoval!({ id: base.id, by: base.by, token: "attempt-b" }, ctx),
			/already being removed by another attempt/,
		);
		// A live hold refuses any claim or bind.
		await assert.rejects(
			ref.claimWorktree!({ id: base.id, claim: "spawn-r", by: base.by }, ctx),
			/being removed by another conversation/,
		);
		await assert.rejects(
			ref.bindWorktree!({ id: base.id, owner: "31" as never, by: base.by }, ctx),
			/being removed by another conversation/,
		);
		// A wrong token neither cancels nor finishes the hold.
		await ref.cancelWorktreeRemoval!({ id: base.id, by: base.by, token: "attempt-b" }, ctx);
		await ref.cancelWorktreeRemoval!({ id: base.id, by: "31" as never, token: "attempt-a" }, ctx);
		assert.equal(ref.worktrees!.value.find((one) => one.id === base.id)?.removal?.token, "attempt-a");
		await assert.rejects(
			ref.releasedWorktree!({ id: base.id, by: base.by, removal: "attempt-b" }, ctx),
			/being removed by another attempt/,
		);
		await assert.rejects(
			ref.releasedWorktree!({ id: base.id, by: base.by }, ctx),
			/being removed by another attempt/,
		);
		assert.equal(ref.worktrees!.value.find((one) => one.id === base.id)?.state, "provisioned");
		await ref.cancelWorktreeRemoval!({ id: base.id, by: base.by, token: "attempt-a" }, ctx);
		await until(
			ref.worktrees!,
			(all) => all.find((one) => one.id === base.id)?.removal === undefined,
			within("the cancelled removal", ctx),
		);
		// Two duplicate attempts from one conversation starting together: exactly one takes the hold, the other is
		// refused, and only the winner's token drops it.
		const [first, second] = await Promise.allSettled([
			ref.beginWorktreeRemoval!({ id: base.id, by: base.by, token: "dup-1" }, ctx),
			ref.beginWorktreeRemoval!({ id: base.id, by: base.by, token: "dup-2" }, ctx),
		]);
		assert.notEqual(
			first.status === "fulfilled",
			second.status === "fulfilled",
			"only one duplicate removal attempt begins",
		);
		const winner = first.status === "fulfilled" ? "dup-1" : "dup-2";
		const loser = first.status === "fulfilled" ? second : first;
		assert.match(String((loser as PromiseRejectedResult).reason), /already being removed by another attempt/);
		assert.equal(ref.worktrees!.value.find((one) => one.id === base.id)?.removal?.token, winner);
		await ref.cancelWorktreeRemoval!({ id: base.id, by: base.by, token: winner }, ctx);
		await until(
			ref.worktrees!,
			(all) => all.find((one) => one.id === base.id)?.removal === undefined,
			within("the cancelled duplicate hold", ctx),
		);
		// A worktree whose thread owns it: only the owner's attempt may begin or finish its removal.
		await ref.reserveWorktree!({ worktree: owned }, ctx);
		await ref.provisionedWorktree!({ id: owned.id, by: owned.by }, ctx);
		await ref.bindWorktree!({ id: owned.id, owner: "31" as never, by: owned.by }, ctx);
		await ref.beginWorktreeRemoval!({ id: owned.id, by: "31" as never, token: "owner-a" }, ctx);
		await assert.rejects(
			ref.beginWorktreeRemoval!({ id: owned.id, by: owned.by, token: "owner-b" }, ctx),
			/already being removed by another attempt/,
		);
		await assert.rejects(
			ref.releasedWorktree!({ id: owned.id, by: owned.by, removal: "owner-b" }, ctx),
			/being removed by another attempt/,
		);
		await assert.rejects(
			ref.releasedWorktree!({ id: owned.id, by: "31" as never, removal: "owner-b" }, ctx),
			/being removed by another attempt/,
		);
		await ref.releasedWorktree!({ id: owned.id, by: "31" as never, removal: "owner-a" }, ctx);
		await until(
			ref.worktrees!,
			(all) => all.find((one) => one.id === owned.id)?.state === "released",
			within("the owner's release", ctx),
		);
		assert.equal(
			ref.worktrees!.value.find((one) => one.id === owned.id)?.removal,
			undefined,
			"a release clears the removal hold",
		);
	});
});

it("lets a spawn claim and a removal reservation race, renews a slow removal past the TTL, and frees an abandoned hold", async () => {
	// The hold's default TTL covers the worst case of the git removal it guards, and its renewal interval is shorter.
	assert.ok(WORKTREE_REMOVAL_TTL_MS > GIT_TIMEOUT_SECONDS * 1000, "the hold outlives any git run");
	assert.ok(worktreeRemovalRenewMs() < WORKTREE_REMOVAL_TTL_MS, "the hold is renewed before it expires");
	const session = "01999999-0000-7000-8000-000000000111";
	const { principal, where } = await agentOf(session);
	const project = await k.thingIn(where);
	const base: Worktree = {
		id: "wt-race-removal",
		repo: "/repos/films/.git",
		root: "/repos/films",
		branch: "race-removal",
		folder: "/home/p/.pi-projects/films-abc/race-removal",
		base: "origin/main",
		baseSha: "a".repeat(40),
		state: "reserved",
		by: "30" as never,
		at: 100 as EpochMs,
	};
	await k.holding(principal, where, project, async (ref, ctx) => {
		await ref.reserveWorktree!({ worktree: base }, ctx);
		await ref.provisionedWorktree!({ id: base.id, by: base.by }, ctx);
		for (let round = 0; round < 6; round++) {
			const token = `removal-${round}`;
			const [claimed, began] = await Promise.allSettled([
				ref.claimWorktree!({ id: base.id, claim: `spawn-${round}`, by: base.by }, ctx),
				ref.beginWorktreeRemoval!({ id: base.id, by: base.by, token }, ctx),
			]);
			assert.notEqual(
				claimed.status === "fulfilled",
				began.status === "fulfilled",
				`round ${round}: exactly one of the claim and the removal wins`,
			);
			const record = ref.worktrees!.value.find((one) => one.id === base.id)!;
			if (claimed.status === "fulfilled") {
				assert.equal(record.claim?.call, `spawn-${round}`);
				assert.equal(record.removal, undefined);
				assert.match(String((began as PromiseRejectedResult).reason), /being claimed by a starting thread/);
				await ref.releaseWorktreeClaim!({ id: base.id, claim: `spawn-${round}`, by: base.by }, ctx);
				await until(
					ref.worktrees!,
					(all) => all.find((one) => one.id === base.id)?.claim === undefined,
					within("the released claim", ctx),
				);
			} else {
				assert.equal(record.removal?.by, base.by);
				assert.equal(record.removal?.token, token);
				assert.equal(record.claim, undefined);
				assert.match(String((claimed as PromiseRejectedResult).reason), /being removed by another conversation/);
				await ref.cancelWorktreeRemoval!({ id: base.id, by: base.by, token }, ctx);
				await until(
					ref.worktrees!,
					(all) => all.find((one) => one.id === base.id)?.removal === undefined,
					within("the cancelled removal", ctx),
				);
			}
		}
		// A slow removal renews its own hold past the TTL: after the hold would have expired, the attempt's renewal
		// makes it live again and a spawn is still refused; only once the attempt stops renewing does the hold expire.
		const previous = process.env.PROJECT_ORCHESTRATOR_WORKTREE_REMOVAL_MS;
		process.env.PROJECT_ORCHESTRATOR_WORKTREE_REMOVAL_MS = "30";
		try {
			await ref.beginWorktreeRemoval!({ id: base.id, by: base.by, token: "slow-attempt" }, ctx);
			await new Promise((resolve) => setTimeout(resolve, 60));
			await ref.renewWorktreeRemoval!({ id: base.id, by: base.by, token: "slow-attempt" }, ctx);
			assert.equal(ref.worktrees!.value.find((one) => one.id === base.id)?.removal?.token, "slow-attempt");
			await assert.rejects(
				ref.claimWorktree!({ id: base.id, claim: "spawn-during-slow", by: base.by }, ctx),
				/being removed by another conversation/,
				"a renewed hold still refuses a spawn claim after the plain TTL passed",
			);
			// A wrong token renews nothing and the hold expires on its own when its attempt stops renewing.
			const before = ref.worktrees!.value.find((one) => one.id === base.id)?.removal?.at;
			await ref.renewWorktreeRemoval!({ id: base.id, by: base.by, token: "someone-else" }, ctx);
			assert.equal(ref.worktrees!.value.find((one) => one.id === base.id)?.removal?.at, before);
			await new Promise((resolve) => setTimeout(resolve, 60));
			const claimed = await ref.claimWorktree!({ id: base.id, claim: "spawn-late", by: base.by }, ctx);
			assert.equal(claimed.claim?.call, "spawn-late");
			assert.equal(claimed.removal, undefined, "an expired removal hold is cleared by the claim");
		} finally {
			if (previous === undefined) delete process.env.PROJECT_ORCHESTRATOR_WORKTREE_REMOVAL_MS;
			else process.env.PROJECT_ORCHESTRATOR_WORKTREE_REMOVAL_MS = previous;
		}
	});
});

it("migrates stored worktrees of version 1 to version 2 without a spawn claim and drops junk", () => {
	const record = {
		id: "wt-1",
		repo: "/repos/films/.git",
		root: "/repos/films",
		branch: "team/foo-bar",
		folder: "/home/p/.pi-projects/films-abc/team~foo-bar",
		base: "origin/main",
		baseSha: "a".repeat(40),
		state: "provisioned",
		by: "1",
		at: 100,
	};
	assert.deepEqual(migrateWorktrees([record], 1), [record]);
	assert.equal(migrateWorktrees([record], 1)[0]?.claim, undefined, "a version 1 record has no claim");
	assert.deepEqual(migrateWorktrees(["junk", { id: "" }, { id: "wt", folder: "" }, null], 1), []);
	assert.deepEqual(migrateWorktrees([], 2), []);
	assert.deepEqual(migrateWorktrees([record], 3), []);
});

it("migrates version 1 notices to version 2 unchanged and drops junk", () => {
	const notice = { id: "report:1:2", kind: "report", conversation: "1", text: "Half done", at: 5 };
	assert.deepEqual(migrateNotices([notice], 1), [notice]);
	assert.deepEqual(migrateNotices([], 2), []);
	assert.deepEqual(migrateNotices("junk", 1), []);
	assert.deepEqual(migrateNotices([notice], 3), []);
});

it("migrates version 1 verification verdicts as legacy unbound records", () => {
	const old = { "19": { verdict: "passed", evidence: "Green.", by: "Orchestrator", at: 5 } };
	assert.deepEqual(migrateVerified(old, 1), {
		"19": { verdict: "passed", evidence: "Green.", by: "Orchestrator", at: 5, legacy: true },
	});
	assert.deepEqual(migrateVerified({ "19": { verdict: "bogus" } }, 1), {});
	assert.deepEqual(migrateVerified(old, 3), {});
	const bound = {
		"19": { verdict: "passed", evidence: "Green.", by: "Verifier", verifier: "20", fingerprint: "v1:abc", at: 5 },
	};
	assert.deepEqual(migrateVerified(bound, 2), bound);
});

it("migrates verification verdicts to version 8 keeping the work fingerprint and rejecting junk", () => {
	const bound = {
		"19": { verdict: "passed", evidence: "Green.", by: "Verifier", verifier: "20", fingerprint: "v1:abc", at: 5 },
	};
	assert.deepEqual(migrateVerifiedV8(bound, 2), bound, "version 2 binds without a work fingerprint");
	assert.deepEqual(migrateVerifiedV8({ "19": { verdict: "passed", evidence: "Green.", by: "O", at: 5 } }, 1), {
		"19": { verdict: "passed", evidence: "Green.", by: "O", at: 5, legacy: true },
	});
	const v3 = {
		"19": {
			verdict: "failed",
			evidence: "Missing.",
			by: "Orchestrator",
			verifier: "1",
			fingerprint: "v1:full",
			workFingerprint: "w1:work",
			at: 5,
		},
	};
	assert.deepEqual(migrateVerifiedV8(v3, 3), v3, "version 3 keeps the work fingerprint");
	assert.deepEqual(migrateVerifiedV8({ "19": { verdict: "bogus" }, "20": null }, 3), {});
	assert.deepEqual(migrateVerifiedV8(v3, 4), {});
});

it("migrates version 1 refusals and asked questions with stable ids and rejects junk", () => {
	assert.deepEqual(migrateRefusals([{ name: "Cut it", at: 5, by: "1" }], 1), [
		{ id: "legacy:Cut it:5", name: "Cut it", at: 5, by: "1" },
	]);
	assert.deepEqual(migrateRefusals([{ name: "" }, "junk"], 1), []);
	assert.deepEqual(migrateRefusals([], 3), []);
	assert.deepEqual(migrateAsked({ 19: { question: "Which cut?", at: 5, request: "r1" } }, 1), {
		"legacy:19:5": { conversation: "19", question: "Which cut?", at: 5, request: "r1" },
	});
	const asked = {
		"req:r1": { conversation: "19", question: "Which cut?", at: 5, request: "r1" },
	};
	assert.deepEqual(migrateAsked(asked, 2), asked);
	assert.deepEqual(migrateAsked({ 19: { question: 5 } }, 1), {});
	assert.deepEqual(migrateAsked("junk", 1), {});
	assert.deepEqual(migrateAsked(asked, 3), {});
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

it("curates the project's skills by exact name, sorted, idempotent, with atomic caps and validation", async () => {
	const ann = await k.person("Ann");
	const project = await k.thingIn(k.pi);
	await k.role(k.pi, project, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		assert.deepEqual(ref.skills!.value, [], "an existing project starts with no curated skills");
		await ref.setProjectSkill!({ name: "  requesting-code-review  ", delivery: "worker-start" }, ctx);
		await ref.setProjectSkill!({ name: "architecture-diagram", delivery: "suggested" }, ctx);
		await until(ref.skills!, (all) => all.length === 2, within("the skills", ctx));
		assert.deepEqual(
			ref.skills!.value,
			[
				{ name: "architecture-diagram", delivery: "suggested" },
				{ name: "requesting-code-review", delivery: "worker-start" },
			],
			"trimmed and in deterministic name order",
		);
		// Identical add and mode change are idempotent; changing mode keeps the same entry.
		await ref.setProjectSkill!({ name: "architecture-diagram", delivery: "suggested" }, ctx);
		await ref.setProjectSkill!({ name: "architecture-diagram", delivery: "worker-start" }, ctx);
		await ref.setProjectSkill!({ name: "architecture-diagram", delivery: "suggested" }, ctx);
		await until(
			ref.skills!,
			(all) => all.find((skill) => skill.name === "architecture-diagram")?.delivery === "suggested",
			within("the mode", ctx),
		);
		// Removal matches the exact name only (another case neither removes nor adds) and is idempotent.
		await ref.setProjectSkill!({ name: "Architecture-Diagram", delivery: null }, ctx);
		assert.deepEqual(
			(ref.skills!.value as readonly { readonly name: string }[]).map((skill) => skill.name),
			["architecture-diagram", "requesting-code-review"],
			"a removal with another case changes nothing",
		);
		await ref.setProjectSkill!({ name: "requesting-code-review", delivery: null }, ctx);
		await ref.setProjectSkill!({ name: "requesting-code-review", delivery: null }, ctx);
		await until(
			ref.skills!,
			(all) => all.length === 1 && all[0]?.name === "architecture-diagram",
			within("removed", ctx),
		);
		// Validation refusals leave the list as it was.
		for (const bad of ["   ", "a/b", "a\\b", ".", "..", "C:skill", "line\nbreak", "bidi\u202e", "x".repeat(101)]) {
			await assert.rejects(ref.setProjectSkill!({ name: bad, delivery: "suggested" }, ctx));
		}
		assert.deepEqual(
			(ref.skills!.value as readonly { readonly name: string }[]).map((skill) => skill.name),
			["architecture-diagram"],
			"nothing invalid was stored",
		);
		// At most 6 read-first names; a 7th is refused atomically.
		for (let at = 0; at < 6; at++) await ref.setProjectSkill!({ name: `first-${at}`, delivery: "worker-start" }, ctx);
		await until(
			ref.skills!,
			(all) => all.filter((skill) => skill.delivery === "worker-start").length === 6,
			within("six read-first", ctx),
		);
		const before = [...ref.skills!.value];
		await assert.rejects(ref.setProjectSkill!({ name: "seventh", delivery: "worker-start" }, ctx), /at most 6/);
		assert.deepEqual(ref.skills!.value, before, "the refused 7th left the list untouched");
		// A 7th suggested is fine; at most 32 names, a 33rd refused atomically.
		await ref.setProjectSkill!({ name: "seventh", delivery: "suggested" }, ctx);
		await until(ref.skills!, (all) => all.some((skill) => skill.name === "seventh"), within("seventh", ctx));
		const already = ref.skills!.value.length;
		for (let at = already; at < 32; at++)
			await ref.setProjectSkill!({ name: `extra-${at}`, delivery: "suggested" }, ctx);
		await until(ref.skills!, (all) => all.length === 32, within("32 names", ctx));
		const full = [...ref.skills!.value];
		await assert.rejects(ref.setProjectSkill!({ name: "one-more", delivery: "suggested" }, ctx), /at most 32/);
		assert.deepEqual(ref.skills!.value, full);
	});
	// A fresh hold reads the persisted skills back.
	await k.holding(ann, k.pi, project, async (ref) => {
		assert.equal(ref.skills!.value.length, 32);
		assert.ok(ref.skills!.value.some((skill) => skill.name === "seventh"));
	});
});

it("evolves the project kind to version 9 so versions 1 through 8 holders keep working after reload", async () => {
	// Version 1 is the contract shipped at base 1e8bd6f (its exact fingerprint), version 2 the skills release
	// (51a61601724133f4), version 3 the admission queue (d0cdb195810306f6), version 4 the general settings release
	// (4f1b7d9f1f4fc7d0), version 5 the worktree hardening (2d6f5ce4f296ec53), version 6 the live review receipts
	// (12fc65097cbad246), version 7 the metadata-only trace ledger (2fc6536b19a8c35e), version 8 role complexity levels,
	// the project's own Pulse clock and ledger, and metadata-only review holds (`reviews`, `setReviewState`,
	// `commitVerdict`) with the work-fingerprint verdict schema (e060b851db56edd8); version 9 turns Pulse into pulse
	// cards (the `pulse` value version 2), and never rewrites any earlier shape. Roles, receipts and trace events are
	// mapped without the level fields for older holders with `accepts` and verified verdicts without the work
	// fingerprint, so old members keep their exact shapes; versions 1 to 7 simply do not see the added reviews or
	// pulse members, and a version 8 holder reads its single pulse from the first card and keeps its `setPulse`.
	assert.equal(ProjectKindV1.contract.version, 1);
	assert.equal(ProjectKindV1.contract.fingerprint, "d5185cb727958890");
	assert.equal(ProjectKindV2.contract.version, 2);
	assert.equal(ProjectKindV2.contract.fingerprint, "51a61601724133f4");
	assert.equal(ProjectKindV3.contract.version, 3);
	assert.equal(ProjectKindV3.contract.fingerprint, "d0cdb195810306f6");
	assert.equal(ProjectKindV4.contract.version, 4);
	assert.equal(ProjectKindV4.contract.fingerprint, "4f1b7d9f1f4fc7d0");
	assert.equal(ProjectKindV5.contract.version, 5);
	assert.equal(ProjectKindV5.contract.fingerprint, "2d6f5ce4f296ec53");
	assert.equal(ProjectKindV6.contract.version, 6);
	assert.equal(ProjectKindV6.contract.fingerprint, "12fc65097cbad246");
	assert.equal(ProjectKindV7.contract.version, 7);
	assert.equal(ProjectKindV7.contract.fingerprint, "2fc6536b19a8c35e");
	assert.equal(ProjectKindV8.contract.version, 8);
	assert.equal(ProjectKindV8.contract.fingerprint, "e060b851db56edd8");
	assert.equal(ProjectKind.contract.version, 9);
	assert.equal(ProjectKind.contract.fingerprint, "720cbfb2b5353bfb");
	assert.equal(ProjectKind.info.versions.length, 9);
	assert.equal(ProjectKind.info.versions[0]?.contract.fingerprint, "d5185cb727958890");
	assert.equal(ProjectKind.info.versions[1]?.contract.fingerprint, "51a61601724133f4");
	assert.equal(ProjectKind.info.versions[2]?.contract.fingerprint, "d0cdb195810306f6");
	assert.equal(ProjectKind.info.versions[3]?.contract.fingerprint, "4f1b7d9f1f4fc7d0");
	assert.equal(ProjectKind.info.versions[4]?.contract.fingerprint, "2d6f5ce4f296ec53");
	assert.equal(ProjectKind.info.versions[5]?.contract.fingerprint, "12fc65097cbad246");
	assert.equal(ProjectKind.info.versions[6]?.contract.fingerprint, "2fc6536b19a8c35e");
	assert.equal(ProjectKind.info.versions[7]?.contract.fingerprint, "e060b851db56edd8");
	assert.equal(ProjectKind.info.versions[8]?.contract.fingerprint, ProjectKind.contract.fingerprint);

	const ann = await k.person("Ann");
	const project = await k.thingIn(k.pi);
	await k.role(k.pi, project, { kind: "person", person: ann.person }, "editor");
	// A holder built against version 1 writes as before (no contract_mismatch) and a current holder sees the old goal
	// with empty skills.
	await k.host.root(
		async (ctx) => {
			const old = await ctx.get(ProjectKindV1.contract, { workspace: k.pi, thing: project as never });
			try {
				await old.setGoal!({ goal: "Old holder goal" }, ctx);
			} finally {
				old.release();
			}
		},
		context,
		{ principal: ann },
	);
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		await until(ref.goal!, (goal) => goal === "Old holder goal", within("the old holder's goal", ctx));
		assert.deepEqual(ref.skills!.value, [], "a project with no skills value reads empty");
		assert.equal(ref.maxExecuting!.value, 0, "a project with no executing limit reads unlimited");
		assert.deepEqual(ref.admissions!.value, { reservations: [], queue: [] });
		await ref.setProjectSkill!({ name: "review-checklist", delivery: "worker-start" }, ctx);
	});
	// A holder built against version 7 keeps its exact shape: no pulse state or methods, and its writes still work.
	await k.host.root(
		async (ctx) => {
			const v7 = await ctx.get(ProjectKindV7.contract, { workspace: k.pi, thing: project as never });
			try {
				const loose = v7 as unknown as { readonly pulse?: unknown; readonly setPulse?: unknown };
				assert.equal(loose.pulse, undefined, "a version 7 holder does not see pulse");
				assert.equal(loose.setPulse, undefined);
				await v7.setGoal!({ goal: "v7 goal" }, ctx);
			} finally {
				v7.release();
			}
		},
		context,
		{ principal: ann },
	);
	await k.holding(ann, k.pi, project, async (ref) => {
		assert.ok(ref.pulse, "the current holder reads pulse");
		assert.equal(ref.pulse!.value.enabled, false, "Pulse is off by default");
		assert.deepEqual(ref.pulse!.value.cards, [], "a project starts with no pulses");
		assert.equal(ref.goal!.value, "v7 goal");
	});
	// A holder built against version 8 reads its single-pulse shape (off, no history) and its setPulse writes still work:
	// the config becomes the card `pulse` and the current holder sees a pulse card.
	await k.host.root(
		async (ctx) => {
			const v8 = await ctx.get(ProjectKindV8.contract, { workspace: k.pi, thing: project as never });
			try {
				assert.equal(v8.pulse!.value.enabled, false);
				assert.deepEqual(v8.pulse!.value.history, []);
				assert.equal(
					(v8 as unknown as { readonly addPulseCard?: unknown }).addPulseCard,
					undefined,
					"a version 8 holder has no card methods",
				);
				await v8.setPulse!(
					{
						enabled: true,
						config: {
							mode: "daily",
							time: "09:30",
							everyMinutes: 30,
							activeFrom: "",
							activeTo: "",
							zone: "Europe/Sofia",
							payload: "From the v8 holder",
						},
					},
					ctx,
				);
				const asV8 = await until(
					v8.pulse!,
					(value) => value.enabled && value.runtime.nextAt !== undefined,
					within("the v8 holder's pulse", ctx),
				);
				assert.equal(asV8.config.time, "09:30");
				assert.equal(asV8.config.zone, "Europe/Sofia");
				assert.equal(asV8.config.payload, "From the v8 holder");
				assert.match(asV8.runtime.nextSlot ?? "", /^daily:\d{4}-\d{2}-\d{2}T09:30@Europe\/Sofia$/);
			} finally {
				v8.release();
			}
		},
		context,
		{ principal: ann },
	);
	const pulses = await k.holding(ann, k.pi, project, async (ref) => ref.pulse!.value);
	assert.equal(pulses.enabled, true);
	assert.equal(pulses.cards.length, 1, "the v8 holder's single pulse became one card");
	assert.equal(pulses.cards[0]?.name, "Pulse");
	assert.equal(pulses.cards[0]?.schedule.time, "09:30");
	assert.equal(pulses.cards[0]?.instruction, "From the v8 holder");
	assert.match(pulses.cards[0]?.runtime.nextSlot ?? "", /^daily:\d{4}-\d{2}-\d{2}T09:30@Europe\/Sofia$/);
	// The v8 holder still reads its single-pulse shape after the upgrade, as the card `pulse`.
	await k.host.root(
		async (ctx) => {
			const v8 = await ctx.get(ProjectKindV8.contract, { workspace: k.pi, thing: project as never });
			try {
				const seen = await until(
					v8.pulse!,
					(value) => value.enabled && value.config.payload === "From the v8 holder",
					within("the v8 pulse read", ctx),
				);
				assert.equal(seen.config.time, "09:30");
				assert.equal(seen.config.mode, "daily");
				// Turning Pulse off through the old method still works and keeps the card.
				await v8.setPulse!({ enabled: false, config: seen.config }, ctx);
			} finally {
				v8.release();
			}
		},
		context,
		{ principal: ann },
	);
	const offAgain = await k.holding(ann, k.pi, project, async (ref) => ref.pulse!.value);
	assert.equal(offAgain.enabled, false);
	assert.equal(offAgain.cards.length, 1);
	assert.equal(offAgain.cards[0]?.runtime.nextAt, undefined);
	// Version 4 gives each role skills and adds the roles source and effective roles. A holder built against version 3
	// keeps reading `roles` without skills and writes roles without them; it has none of the version 4 members.
	const model = { provider: "prov", model: "deepseek-v4.1-flash", thinking: "high" } as unknown as ModelChoice;
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		await ref.setRoles!(
			{ roles: [{ name: "coding", description: "Write code", model, skills: ["requesting-code-review"] }] },
			ctx,
		);
		await until(
			ref.roles!,
			(roles) => roles[0]?.skills?.[0] === "requesting-code-review",
			within("the role's skills", ctx),
		);
		assert.equal(ref.rolesSource!.value, "project");
		assert.deepEqual(ref.effectiveRoles!.value, ref.roles!.value);
		assert.equal(ref.piRolesState!.value, "ready");
	});
	await k.host.root(
		async (ctx) => {
			const v3 = await ctx.get(ProjectKindV3.contract, { workspace: k.pi, thing: project as never });
			try {
				const seen = v3.roles!.value;
				assert.equal(seen.length, 1);
				assert.equal("skills" in (seen[0] ?? {}), false, "a version 3 holder reads roles without skills");
				assert.equal("level" in (seen[0] ?? {}), false, "a version 3 holder reads roles without level");
				const loose = v3 as unknown as { readonly effectiveRoles?: unknown; readonly usePiRoles?: unknown };
				assert.equal(loose.effectiveRoles, undefined, "the version 4 members are not given to an older holder");
				assert.equal(loose.usePiRoles, undefined);
				await v3.setRoles!({ roles: [{ name: "writing", description: "Docs", model }] }, ctx);
			} finally {
				v3.release();
			}
		},
		context,
		{ principal: ann },
	);
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		await until(ref.roles!, (roles) => roles[0]?.name === "writing", within("the version 3 holder's roles", ctx));
		assert.equal(ref.roles!.value[0]?.skills, undefined);
		assert.equal(ref.roles!.value[0]?.level, "standard", "a role written without a level reads back standard");
		assert.equal(ref.rolesSource!.value, "project");
	});
	// A holder built against version 2 (skills) reads and writes as before; the version 3 members are live for it too.
	await k.host.root(
		async (ctx) => {
			const v2 = await ctx.get(ProjectKindV2.contract, { workspace: k.pi, thing: project as never });
			try {
				await v2.setProjectSkill!({ name: "v2-check", delivery: "suggested" }, ctx);
			} finally {
				v2.release();
			}
		},
		context,
		{ principal: ann },
	);
	await k.holding(ann, k.pi, project, async (ref) => {
		await until(
			ref.skills!,
			(all) => all.some((skill) => skill.name === "v2-check"),
			within("the v2 holder's skill", context),
		);
	});
	// A holder built against version 3 (admission) keeps its worktree methods and shape: what it writes has no claim,
	// and a claim the server holds is mapped out of what it reads.
	const agent = await agentOf("01999999-0000-7000-8000-000000000111");
	const agentProject = await k.thingIn(agent.where);
	const v3Record = {
		id: "wt-v3",
		repo: "/repos/films/.git",
		root: "/repos/films",
		branch: "v3-branch",
		folder: "/home/p/.pi-projects/films-abc/v3-branch",
		base: "origin/main",
		baseSha: "a".repeat(40),
		state: "reserved" as const,
		by: "1",
		at: 100 as EpochMs,
	};
	await k.host.root(
		async (ctx) => {
			const v3 = await ctx.get(ProjectKindV3.contract, { workspace: agent.where, thing: agentProject as never });
			try {
				await v3.reserveWorktree!({ worktree: v3Record as never }, ctx);
				const provisioned = await v3.provisionedWorktree!({ id: "wt-v3", by: "1" as never }, ctx);
				assert.equal(provisioned.state, "provisioned");
				assert.equal(
					(provisioned as { claim?: unknown }).claim,
					undefined,
					"a version 3 holder's results carry no claim",
				);
			} finally {
				v3.release();
			}
		},
		context,
		{ principal: agent.principal },
	);
	await k.holding(agent.principal, agent.where, agentProject, async (ref, ctx) => {
		const claimed = await ref.claimWorktree!({ id: "wt-v3", claim: "spawn-v3", by: "1" as never }, ctx);
		assert.equal(claimed.claim?.call, "spawn-v3");
	});
	await k.host.root(
		async (ctx) => {
			const v3 = await ctx.get(ProjectKindV3.contract, { workspace: agent.where, thing: agentProject as never });
			try {
				const list = await until(
					v3.worktrees!,
					(all) => all.some((one) => one.id === "wt-v3"),
					within("the v3 record", ctx),
				);
				const seen = list.find((one) => one.id === "wt-v3") as { readonly claim?: unknown } | undefined;
				assert.equal(seen?.claim, undefined, "the version 3 holder's mapped state holds no claim");
			} finally {
				v3.release();
			}
		},
		context,
		{ principal: agent.principal },
	);
	// A holder built against version 4 (general settings, live on main before this branch) keeps its exact shape: it
	// reads roles with their skills and the roles source, writes roles with skills, has none of version 5's worktree
	// methods, and maps worktree records and results without the claim and removal hold.
	await k.host.root(
		async (ctx) => {
			const v4 = await ctx.get(ProjectKindV4.contract, { workspace: k.pi, thing: project as never });
			try {
				assert.equal(v4.rolesSource!.value, "project");
				await v4.setRoles!(
					{
						roles: [
							{
								name: "coding",
								description: "Write code",
								model,
								skills: ["requesting-code-review"],
							},
						],
					},
					ctx,
				);
				const loose = v4 as unknown as {
					readonly claimWorktree?: unknown;
					readonly beginWorktreeRemoval?: unknown;
					readonly renewWorktreeRemoval?: unknown;
				};
				assert.equal(loose.claimWorktree, undefined, "the version 5 claim method is not given to a v4 holder");
				assert.equal(loose.beginWorktreeRemoval, undefined);
				assert.equal(loose.renewWorktreeRemoval, undefined);
			} finally {
				v4.release();
			}
		},
		context,
		{ principal: ann },
	);
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		await until(
			ref.roles!,
			(roles) => roles[0]?.name === "coding" && roles[0]?.skills?.[0] === "requesting-code-review",
			within("the version 4 holder's role", ctx),
		);
		assert.equal(ref.roles!.value[0]?.level, "standard");
	});
	const v4Record = {
		id: "wt-v4",
		repo: "/repos/films/.git",
		root: "/repos/films",
		branch: "v4-branch",
		folder: "/home/p/.pi-projects/films-abc/v4-branch",
		base: "origin/main",
		baseSha: "a".repeat(40),
		state: "reserved" as const,
		by: "1",
		at: 100 as EpochMs,
	};
	await k.host.root(
		async (ctx) => {
			const v4 = await ctx.get(ProjectKindV4.contract, { workspace: agent.where, thing: agentProject as never });
			try {
				await v4.reserveWorktree!({ worktree: v4Record as never }, ctx);
				const provisioned = await v4.provisionedWorktree!({ id: "wt-v4", by: "1" as never }, ctx);
				assert.equal(provisioned.state, "provisioned");
				assert.equal(
					(provisioned as { claim?: unknown }).claim,
					undefined,
					"a version 4 holder's results carry no claim",
				);
				const list = await until(
					v4.worktrees!,
					(all) => all.some((one) => one.id === "wt-v3"),
					within("the v4 worktrees", ctx),
				);
				const seen = list.find((one) => one.id === "wt-v3") as
					| { readonly claim?: unknown; readonly removal?: unknown }
					| undefined;
				assert.equal(seen?.claim, undefined, "the version 4 holder's mapped state strips the claim");
				assert.equal(seen?.removal, undefined, "the version 4 holder's mapped state strips the removal hold");
			} finally {
				v4.release();
			}
		},
		context,
		{ principal: agent.principal },
	);
	// A holder built against version 5 (worktree hardening) keeps its exact contract: it has none of the version 6
	// receipts members nor version 7's trace members, reads an empty receipt map as absent, and still writes its own state.
	await k.host.root(
		async (ctx) => {
			const v5 = await ctx.get(ProjectKindV5.contract, { workspace: k.pi, thing: project as never });
			try {
				const loose = v5 as unknown as {
					readonly receipts?: unknown;
					readonly recordReceipt?: unknown;
					readonly trace?: unknown;
					readonly recordTrace?: unknown;
				};
				assert.equal(loose.receipts, undefined, "the version 6 receipts member is not given to a v5 holder");
				assert.equal(loose.recordReceipt, undefined);
				assert.equal(loose.trace, undefined, "version 7's trace state is not given to a v5 holder");
				assert.equal(loose.recordTrace, undefined, "version 7's recordTrace method is not given to a v5 holder");
				await v5.setGoal!({ goal: "v5 holder goal" }, ctx);
			} finally {
				v5.release();
			}
		},
		context,
		{ principal: ann },
	);
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		await until(ref.goal!, (goal) => goal === "v5 holder goal", within("the v5 holder's goal", ctx));
		assert.deepEqual(ref.receipts!.value, {}, "a project with no receipts value reads empty");
		assert.deepEqual(ref.trace!.value.events, [], "the current holder reads an empty trace ledger");
	});
	// A holder built against live version 6 (review receipts) keeps its exact shape: a person editor writes roles and
	// reads receipts through it, the session's agent writes receipts through it, and neither sees version 7's trace
	// state or recordTrace method.
	await k.host.root(
		async (ctx) => {
			const v6 = await ctx.get(ProjectKindV6.contract, { workspace: k.pi, thing: project as never });
			try {
				const loose = v6 as unknown as {
					readonly trace?: unknown;
					readonly recordTrace?: unknown;
					readonly recordReceipt?: unknown;
				};
				assert.equal(loose.trace, undefined, "version 7's trace state is not given to a v6 holder");
				assert.equal(loose.recordTrace, undefined, "version 7's recordTrace method is not given to a v6 holder");
				assert.equal(loose.recordReceipt, undefined, "a person editor does not get the agent receipt writer");
				await v6.setRoles!(
					{
						roles: [
							{
								name: "coding",
								description: "Write code",
								model,
								skills: ["requesting-code-review"],
							},
						],
					},
					ctx,
				);
			} finally {
				v6.release();
			}
		},
		context,
		{ principal: ann },
	);
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		await until(
			ref.roles!,
			(roles) => roles[0]?.skills?.[0] === "requesting-code-review",
			within("the v6 holder's roles", ctx),
		);
		assert.equal(ref.roles!.value[0]?.level, "standard");
		assert.equal(ref.receipts!.value["9"], undefined, "a person reads the receipts map");
	});
	// A holder built against version 7 (trace ledger) reads roles without the complexity level and sees its own
	// receipts and trace shapes; level fields are mapped out for it.
	await k.host.root(
		async (ctx) => {
			const v7 = await ctx.get(ProjectKindV7.contract, { workspace: k.pi, thing: project as never });
			try {
				const seen = v7.roles!.value;
				assert.equal(seen[0]?.name, "coding");
				assert.equal("level" in (seen[0] ?? {}), false, "a version 7 holder reads roles without level");
				assert.notEqual(v7.trace, undefined, "a version 7 holder reads its trace state");
				assert.deepEqual(v7.trace!.value.events, []);
				await v7.setRoles!(
					{ roles: [{ name: "writing", description: "Docs", model, skills: ["requesting-code-review"] }] },
					ctx,
				);
			} finally {
				v7.release();
			}
		},
		context,
		{ principal: ann },
	);
	await k.holding(ann, k.pi, project, async (ref) => {
		await until(ref.roles!, (roles) => roles[0]?.name === "writing", within("the v7 holder's roles", context));
		assert.equal(ref.roles!.value[0]?.level, "standard");
	});
	await k.host.root(
		async (ctx) => {
			const v6 = await ctx.get(ProjectKindV6.contract, { workspace: agent.where, thing: agentProject as never });
			try {
				const loose = v6 as unknown as { readonly trace?: unknown; readonly recordTrace?: unknown };
				assert.equal(loose.trace, undefined, "version 7's trace state is not given to a v6 holder");
				assert.equal(loose.recordTrace, undefined, "version 7's recordTrace method is not given to a v6 holder");
				assert.notEqual(v6.recordReceipt, undefined, "a version 6 holder keeps its receipt writer");
				await v6.recordReceipt!(
					{
						conversation: "9" as ConversationKey,
						dispatch: {
							dispatch: "spawn",
							requester: { conversation: "1" as ConversationKey, kind: "orchestrator" },
							route: { via: "follow-model", inventory: "unknown" },
						},
					},
					ctx,
				);
			} finally {
				v6.release();
			}
		},
		context,
		{ principal: agent.principal },
	);
	await k.holding(agent.principal, agent.where, agentProject, async (ref) => {
		await until(ref.receipts!, (all) => all["9"]?.route?.via === "follow-model", within("the v6 receipt", context));
		assert.deepEqual(ref.trace!.value.events, [], "the v6 holder's project has an empty trace ledger");
	});
	// Populate the agent project's trace with a routed event carrying the new complexity fields, then read it through a
	// version 7 holder: the mapping strips the level fields while keeping the event itself.
	await k.host.root(
		async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: agent.where, thing: agentProject as never });
			try {
				const write = withTicks(ref, "write");
				assert.ok(write !== undefined, "the session's agent writes its project");
				const recorded = await write.recordTrace!(
					{
						event: {
							v: 1,
							id: "1",
							at: Date.now() as EpochMs,
							kind: "spawn_routed",
							conversation: "9" as ConversationKey,
							task: "2",
							outcome: "routed",
							route: "explicit",
							fallback: "none",
							requestedLevel: "minimal",
							resolvedLevel: "high",
							levelFallback: true,
						},
					},
					ctx,
				);
				assert.equal(recorded.recorded, true);
				await until(
					ref.trace!,
					(ledger) => ledger.events.some((event) => event.resolvedLevel === "high"),
					within("the level-aware trace event", ctx),
				);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: agent.principal },
	);
	// A holder built against live version 7 (trace ledger) keeps its exact shape: it reads and writes the trace and
	// receipts, writes roles, and sees none of version 8's review-hold state or methods.
	await k.host.root(
		async (ctx) => {
			const v7 = await ctx.get(ProjectKindV7.contract, { workspace: k.pi, thing: project as never });
			try {
				const loose = v7 as unknown as {
					readonly reviews?: unknown;
					readonly setReviewState?: unknown;
					readonly commitVerdict?: unknown;
					readonly recordTrace?: unknown;
				};
				assert.equal(loose.reviews, undefined, "version 8's reviews is not given to a person holder");
				assert.equal(loose.setReviewState, undefined, "version 8's setReviewState is not given to a person holder");
				assert.equal(loose.commitVerdict, undefined, "version 8's commitVerdict is not given to a person holder");
				await v7.setGoal!({ goal: "v7 holder goal" }, ctx);
			} finally {
				v7.release();
			}
		},
		context,
		{ principal: ann },
	);
	await k.host.root(
		async (ctx) => {
			const v7 = await ctx.get(ProjectKindV7.contract, { workspace: agent.where, thing: agentProject as never });
			try {
				const ledger = await until(
					v7.trace!,
					(now) => now.events.some((event) => event.kind === "spawn_routed"),
					within("the v7 trace ledger", ctx),
				);
				const event = ledger.events.find((one) => one.kind === "spawn_routed");
				assert.equal(event?.route, "explicit");
				assert.equal(
					"requestedLevel" in (event ?? {}),
					false,
					"a version 7 holder reads events without requestedLevel",
				);
				assert.equal(
					"resolvedLevel" in (event ?? {}),
					false,
					"a version 7 holder reads events without resolvedLevel",
				);
				assert.equal(
					"levelFallback" in (event ?? {}),
					false,
					"a version 7 holder reads events without levelFallback",
				);
				const loose = v7 as unknown as {
					readonly reviews?: unknown;
					readonly setReviewState?: unknown;
					readonly commitVerdict?: unknown;
					readonly recordTrace?: unknown;
				};
				assert.equal(loose.reviews, undefined, "version 8's reviews is not given to a v7 holder");
				assert.equal(loose.setReviewState, undefined, "version 8's setReviewState is not given to a v7 holder");
				assert.equal(loose.commitVerdict, undefined, "version 8's commitVerdict is not given to a v7 holder");
				assert.notEqual(v7.recordTrace, undefined, "a version 7 holder keeps its trace writer");
				assert.notEqual(v7.recordReceipt, undefined, "a version 7 holder keeps its receipt writer");
				await v7.recordReceipt!(
					{
						conversation: "11" as ConversationKey,
						dispatch: {
							dispatch: "spawn",
							requester: { conversation: "1" as ConversationKey, kind: "orchestrator" },
							route: { via: "follow-model", inventory: "unknown" },
						},
					},
					ctx,
				);
			} finally {
				v7.release();
			}
		},
		context,
		{ principal: agent.principal },
	);
	await k.holding(agent.principal, agent.where, agentProject, async (ref, ctx) => {
		await until(ref.receipts!, (all) => all["11"]?.route?.via === "follow-model", within("the v7 receipt", context));
		assert.deepEqual(ref.reviews!.value, {}, "the current holder reads an empty reviews map");
		const committed = await ref.commitVerdict!(
			{
				conversation: "12" as ConversationKey,
				expected: { verified: null, review: null },
				verdict: {
					verdict: "failed",
					evidence: "Needs rework.",
					by: "Orchestrator",
					verifier: "1" as ConversationKey,
					fingerprint: "v1:full",
					workFingerprint: "w1:work",
				},
			},
			ctx,
		);
		assert.equal(committed.committed, true);
		assert.equal(ref.verified!.value["12"]?.workFingerprint, "w1:work");
	});
	// A version 7 holder keeps its exact verdict shape: the version 8 work fingerprint is mapped out.
	await k.host.root(
		async (ctx) => {
			const v7 = await ctx.get(ProjectKindV7.contract, { workspace: agent.where, thing: agentProject as never });
			try {
				const seen = await until(v7.verified!, (all) => all["12"] !== undefined, within("the v7 verdict", ctx));
				const record = seen["12"] as
					| { readonly fingerprint?: string; readonly workFingerprint?: unknown }
					| undefined;
				assert.equal(record?.fingerprint, "v1:full");
				assert.equal(record?.workFingerprint, undefined, "a v7 holder reads no version 8 work fingerprint");
			} finally {
				v7.release();
			}
		},
		context,
		{ principal: agent.principal },
	);
	// After a reload (the server facet's objects restart), a version 1 holder still reads, writes, and the current
	// holder keeps the evolved state.
	await k.reload();
	await k.host.root(
		async (ctx) => {
			const old = await ctx.get(ProjectKindV1.contract, { workspace: k.pi, thing: project as never });
			try {
				await old.setGoal!({ goal: "Old holder after reload" }, ctx);
			} finally {
				old.release();
			}
		},
		context,
		{ principal: ann },
	);
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		await until(ref.goal!, (goal) => goal === "Old holder after reload", within("the reloaded goal", ctx));
		assert.deepEqual(ref.skills!.value, [
			{ name: "review-checklist", delivery: "worker-start" },
			{ name: "v2-check", delivery: "suggested" },
		]);
		assert.equal(ref.setProjectSkill === undefined, false, "the current holder still has the new edit");
		assert.equal(ref.maxExecuting!.value, 0);
		assert.deepEqual(ref.admissions!.value, { reservations: [], queue: [] });
		assert.deepEqual(
			ref.trace!.value.events,
			[],
			"the current holder reads the trace ledger, empty until an event is recorded",
		);
	});
	// The worktree claim written before the reload is still the current holder's to see.
	await k.holding(agent.principal, agent.where, agentProject, async (ref) => {
		assert.equal(ref.worktrees!.value.find((one) => one.id === "wt-v3")?.claim?.call, "spawn-v3");
	});
});

it("upgrades a persisted version 2 server to version 8 while a version 2 holder stays alive, migrating v1 worktrees and roles", async () => {
	// The things layer re-reads grants when the kind's contract changes (a reload to another version): retry its
	// transient catch-up refusal until the read finishes.
	const settled = async <T>(work: () => Promise<T>): Promise<T> => {
		const deadline = Date.now() + 5_000;
		for (;;) {
			try {
				return await work();
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				if (!message.includes("being read again") || Date.now() > deadline) throw error;
				await new Promise((resolve) => setTimeout(resolve, 20));
			}
		}
	};
	// A host of its own starts on the version 2 server facet (ProjectKindV2, its own goal, skills, roles and worktrees
	// values: the worktrees value at version 1 with the record shape of that time), writes its state and a worktree
	// record through that code, then hot-swaps in the current server while a version 2 holder stays alive: the stored
	// version 1 worktrees and roles values are migrated for real, not through a fixture that already declares the new
	// versions. (The role defaults settings kind and its stored values are the current server's, not the version 2
	// code's.)
	const oldK = await kindServer(
		{ name: projectsPlugin.name, root: ROOT, server: oldV2Server },
		ProjectKindV2,
		context,
	);
	try {
		const ann = await settled(() => oldK.person("Ann"));
		const project = await settled(() => oldK.thingIn(oldK.pi));
		const blank = await settled(() => oldK.thingIn(oldK.pi));
		await settled(() => oldK.role(oldK.pi, project, { kind: "person", person: ann.person }, "editor"));
		await settled(() => oldK.role(oldK.pi, blank, { kind: "person", person: ann.person }, "editor"));
		const model = { provider: "prov", model: "deepseek-v4.1-flash", thinking: "high" } as unknown as ModelChoice;
		// A session workspace's agent writes a worktree through the version 2 code: the store holds it at version 1.
		const session = "01999999-0000-7000-8000-0000000000aa";
		const where = await settled(() => oldK.workspace(session as SessionId));
		const worker = { kind: "worker", session: session as SessionId } as const;
		const agentProject = await settled(() => oldK.thingIn(where));
		const v1Record = {
			id: "wt-v1",
			repo: "/repos/films/.git",
			root: "/repos/films",
			branch: "v1-branch",
			folder: "/home/p/.pi-projects/films-abc/v1-branch",
			base: "origin/main",
			baseSha: "a".repeat(40),
			state: "reserved" as const,
			by: "1",
			at: 100 as EpochMs,
		};
		await settled(() =>
			oldK.holding(worker, where, agentProject, async (ref, ctx) => {
				await ref.reserveWorktree!({ worktree: v1Record as never }, ctx);
				const provisioned = await ref.provisionedWorktree!({ id: v1Record.id, by: v1Record.by as never }, ctx);
				assert.equal(provisioned.state, "provisioned");
				assert.equal((provisioned as { claim?: unknown }).claim, undefined, "version 1 has no claim");
			}),
		);
		// The v2 code writes its own state: a goal, a skill, and its roles (a nonempty project list); `blank` keeps none.
		await settled(() =>
			oldK.host.root(
				async (ctx) => {
					const holder = await ctx.get(ProjectKindV2.contract, { workspace: oldK.pi, thing: project as never });
					try {
						await holder.setGoal!({ goal: "Set by v2 code" }, ctx);
						await holder.setProjectSkill!({ name: "v2-skill", delivery: "worker-start" }, ctx);
						await holder.setRoles!({ roles: [{ name: "coding", description: "Write code", model }] }, ctx);
						const loose = holder as unknown as {
							readonly setExecutingLimit?: unknown;
							readonly maxExecuting?: unknown;
							readonly claimWorktree?: unknown;
						};
						assert.equal(loose.setExecutingLimit, undefined, "the v2 code has no v3 method");
						assert.equal(loose.maxExecuting, undefined, "the v2 code has no v3 member");
						assert.equal(loose.claimWorktree, undefined, "the v2 code has no claim method");
					} finally {
						holder.release();
					}
				},
				context,
				{ principal: ann },
			),
		);
		// A holder built against version 2 stays open across the v2 server swap; after the swap the same holder keeps
		// writing with its version 2 contract.
		const reached = Promise.withResolvers<void>();
		const proceed = Promise.withResolvers<void>();
		let held: Promise<void> = Promise.resolve();
		for (;;) {
			held = oldK.host.root(
				async (ctx) => {
					const holder = await ctx.get(ProjectKindV2.contract, { workspace: oldK.pi, thing: project as never });
					try {
						reached.resolve();
						await proceed.promise;
						await settled(() => holder.setGoal!({ goal: "Set by the held v2 holder after the upgrade" }, ctx));
						await settled(() =>
							holder.setProjectSkill!({ name: "v2-after-upgrade", delivery: "suggested" }, ctx),
						);
					} finally {
						holder.release();
					}
				},
				context,
				{ principal: ann },
			);
			try {
				await Promise.race([reached.promise, held]);
				break;
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				if (!message.includes("being read again")) throw error;
			}
		}
		try {
			await settled(() => oldK.world.reload(projectsPlugin.name, context, server));
			proceed.resolve();
			await held;
		} finally {
			proceed.resolve();
		}
		// The current holder reads what the v2 code and the alive v2 holder wrote, the current members, and the migrated
		// stored roles: the nonempty v2 project list became the project's own roles; a project with none follows Pi.
		await settled(() =>
			oldK.host.root(
				async (ctx) => {
					const ref = await ctx.get(ProjectKind.contract, { workspace: oldK.pi, thing: project as never });
					try {
						await until(
							ref.goal!,
							(goal) => goal === "Set by the held v2 holder after the upgrade",
							within("the v2 holder's goal after the upgrade", ctx),
						);
						assert.deepEqual(ref.skills!.value, [
							{ name: "v2-after-upgrade", delivery: "suggested" },
							{ name: "v2-skill", delivery: "worker-start" },
						]);
						assert.deepEqual(ref.roles!.value, [
							{ name: "coding", description: "Write code", model, level: "standard" },
						]);
						assert.equal(ref.rolesSource!.value, "project");
						assert.deepEqual(ref.effectiveRoles!.value, ref.roles!.value);
						await until(ref.piRolesState!, (state) => state === "ready", within("Pi's defaults", ctx));
						assert.equal(ref.maxExecuting!.value, 0);
						assert.deepEqual(ref.admissions!.value, { reservations: [], queue: [] });
						await ref.setExecutingLimit!({ limit: 2 }, ctx);
						await until(ref.maxExecuting!, (limit) => limit === 2, within("the v3 executing limit", ctx));
					} finally {
						ref.release();
					}
				},
				context,
				{ principal: ann },
			),
		);
		await settled(() =>
			oldK.host.root(
				async (ctx) => {
					const ref = await ctx.get(ProjectKind.contract, { workspace: oldK.pi, thing: blank as never });
					try {
						assert.deepEqual(ref.roles!.value, []);
						assert.equal(ref.rolesSource!.value, "pi", "a project with no stored roles follows Pi");
						assert.deepEqual(ref.effectiveRoles!.value, []);
					} finally {
						ref.release();
					}
				},
				context,
				{ principal: ann },
			),
		);
		// The persisted version 1 worktrees value was migrated when the current server opened the store: the record
		// is there at version 2 (no claim, no removal hold), and the new claim method works on it.
		await settled(() =>
			oldK.host.root(
				async (ctx) => {
					const ref = await ctx.get(ProjectKind.contract, { workspace: where, thing: agentProject as never });
					try {
						const write = withTicks(ref, "write");
						assert.ok(write !== undefined, "the session's agent writes its project");
						const list = await until(
							ref.worktrees!,
							(all) => all.some((one) => one.id === v1Record.id),
							within("the migrated worktree", ctx),
						);
						const migrated = list.find((one) => one.id === v1Record.id)!;
						assert.equal(migrated.state, "provisioned");
						assert.equal(migrated.branch, "v1-branch");
						assert.equal(migrated.folder, v1Record.folder);
						assert.equal(migrated.claim, undefined);
						assert.equal(migrated.removal, undefined);
						const claimed = await write.claimWorktree!(
							{ id: v1Record.id, claim: "spawn-after-upgrade", by: "1" as never },
							ctx,
						);
						assert.equal(claimed.claim?.call, "spawn-after-upgrade");
					} finally {
						ref.release();
					}
				},
				context,
				{ principal: worker },
			),
		);
		// A version 4 (general settings) holder keeps its contract on the upgraded host: roles with skills are its own
		// shape, and the migrated worktree record is mapped without the claim version 5 added.
		await settled(() =>
			oldK.host.root(
				async (ctx) => {
					const v4 = await ctx.get(ProjectKindV4.contract, { workspace: oldK.pi, thing: project as never });
					try {
						assert.deepEqual(v4.effectiveRoles!.value, [{ name: "coding", description: "Write code", model }]);
						assert.equal(v4.rolesSource!.value, "project");
					} finally {
						v4.release();
					}
					const w4 = await ctx.get(ProjectKindV4.contract, { workspace: where, thing: agentProject as never });
					try {
						const list = await until(
							w4.worktrees!,
							(all) => all.some((one) => one.id === v1Record.id),
							within("the v4 holder's worktree", ctx),
						);
						const seen = list.find((one) => one.id === v1Record.id) as
							| { readonly claim?: unknown; readonly removal?: unknown }
							| undefined;
						assert.equal(seen?.claim, undefined, "the version 4 holder's mapped record holds no claim");
						assert.equal(seen?.removal, undefined, "the version 4 holder's mapped record holds no removal hold");
					} finally {
						w4.release();
					}
				},
				context,
				{ principal: ann },
			),
		);
		// A version 2 holder still reads the migrated record with its own contract: the claim is mapped out of it.
		await settled(() =>
			oldK.holding(worker, where, agentProject, async (ref, ctx) => {
				const many = await until(
					ref.worktrees!,
					(all) => all.some((one) => one.id === v1Record.id),
					within("the v2 holder's worktree", ctx),
				);
				const seen = many.find((one) => one.id === v1Record.id) as { readonly claim?: unknown } | undefined;
				assert.equal(seen?.claim, undefined, "the version 2 holder's mapped record holds no claim");
			}),
		);
		// The sessions plugin is not part of this host, so its SessionRemoved registry is reported undeclared; nothing
		// else failed during the upgrade.
		assert.deepEqual(
			oldK.world.errors.filter((error) => error.kind !== "registry_undeclared"),
			[],
		);
	} finally {
		oldK.close();
	}
});

it("admits, attaches, reconciles, promotes and cancels through the server's admission methods, with people-only limits", async () => {
	const previousRest = process.env.PROJECT_ORCHESTRATOR_ADMISSION_REST_MS;
	process.env.PROJECT_ORCHESTRATOR_ADMISSION_REST_MS = "1";
	try {
		const ann = await k.person("Ann");
		const vic = await k.person("Vic");
		const { principal, where } = await agentOf("01999999-0000-7000-8000-000000000107");
		const project = await k.thingIn(where);
		await k.role(where, project, { kind: "person", person: ann.person }, "editor");
		await k.role(where, project, { kind: "person", person: vic.person }, "viewer");
		// Only a person edits the executing limit; viewers read it and agents admit (never edit) it.
		await k.holding(ann, where, project, async (ref, ctx) => {
			await ref.setExecutingLimit!({ limit: 1 }, ctx);
			assert.equal(ref.admitSpawn, undefined, "people do not admit spawns");
		});
		await k.holding(vic, where, project, async (ref) => {
			assert.equal(ref.setExecutingLimit, undefined, "viewers cannot change the executing limit");
			assert.equal(ref.maxExecuting!.value, 1);
			assert.deepEqual(ref.admissions!.value, { reservations: [], queue: [] });
		});
		await k.holding(principal, where, project, async (ref, ctx) => {
			assert.equal(ref.setExecutingLimit, undefined, "agents do not set limits");
			assert.equal(ref.maxExecuting!.value, 1);
			const base = {
				caller: "1" as ConversationKey,
				task: "Cut it.",
				context: "fresh" as const,
				dependsOn: [],
				priority: 0,
				observedOpen: 0,
				observedNames: [],
				observedBusy: [],
			};
			const first = await ref.admitSpawn!({ ...base, id: "op-1", name: "Cut it" }, ctx);
			assert.equal(first.admitted, true);
			assert.equal(first.state, "reserved");
			assert.equal(first.replay, false);
			assert.deepEqual(first.counts, { reserved: 1, attached: 0, executing: 1, waiting: 0, failed: 0 });
			// The admitted attempt is already claimed (by the direct spawn): the same operation id again is a loser that
			// dispatches nothing and leaves the claimed attempt untouched.
			const replay = await ref.admitSpawn!({ ...base, id: "op-1", name: "Cut it" }, ctx);
			assert.equal(replay.admitted, false);
			assert.equal(replay.replay, true);
			assert.equal(replay.state, "reserved");
			assert.match(replay.reason, /already being started \(dispatch start:op-1:1\)/);
			await until(
				ref.admissions!,
				(state) => state.reservations.length === 1 && state.queue.length === 1,
				within("one reservation and intent", ctx),
			);
			// Executing capacity 1: the next spawn queues with its task, options and priority preserved.
			const second = await ref.admitSpawn!(
				{ ...base, id: "op-2", name: "Trim it", task: "Trim the cut.", priority: 2, dependsOn: [] },
				ctx,
			);
			assert.equal(second.queued, true);
			assert.equal(second.admitted, false);
			assert.equal(second.id, "op-2");
			assert.equal(second.state, "waiting");
			assert.match(second.reason, /all 1 executing slot is in use \(1 executing\)/);
			await until(
				ref.admissions!,
				(state) =>
					state.queue.some(
						(one) =>
							one.id === "op-2" && one.task === "Trim the cut." && one.priority === 2 && one.state === "waiting",
					),
				within("the queued intent", ctx),
			);
			// Attach the reservation to its thread: the slot is still held (the thread is busy).
			assert.deepEqual(
				await ref.attachAdmission!(
					{ id: "op-1", dispatchId: first.dispatchId, conversation: "10" as ConversationKey },
					ctx,
				),
				{ attached: true },
			);
			await until(
				ref.admissions!,
				(state) =>
					state.reservations[0]?.state === "attached" &&
					state.reservations[0]?.conversation === "10" &&
					state.queue.find((one) => one.id === "op-1")?.state === "attached",
				within("the attached reservation", ctx),
			);
			// Reconcile: the attached thread rested past the grace (env rest 1 ms), so its slot is released.
			const rested = await ref.reconcileAdmission!(
				{
					snapshot: {
						known: true,
						open: [{ conversation: "10", name: "Cut it", busy: false, lastActivityAt: 0 as EpochMs }],
						archived: [],
						busy: [],
					},
				},
				ctx,
			);
			assert.ok(rested.events.some((one) => one.kind === "released" && one.id === "op-1"));
			await until(
				ref.admissions!,
				(state) => state.reservations[0]?.state === "released",
				within("the released reservation", ctx),
			);
			// Promote: the queued intent takes the free slot.
			const promoted = await ref.promoteQueued!(
				{ snapshot: { known: true, open: [], archived: [], busy: [] } },
				ctx,
			);
			assert.deepEqual(
				promoted.promoted.map((one) => one.id),
				["op-2"],
			);
			await until(
				ref.admissions!,
				(state) =>
					state.queue.find((one) => one.id === "op-2")?.state === "reserved" &&
					state.reservations.some((one) => one.id === "op-2" && one.state === "reserved"),
				within("the promoted reservation", ctx),
			);
			// Cancel the reserved intent: it and its reservation end, freeing the slot.
			const op2Fence = ref.admissions!.value.queue.find((one) => one.id === "op-2")!.dispatchId;
			const cancelled = await ref.cancelIntent!({ id: "op-2", dispatchId: op2Fence, reason: "not needed" }, ctx);
			assert.equal(cancelled.cancelled, true);
			assert.equal(cancelled.state, "cancelled");
			await until(
				ref.admissions!,
				(state) =>
					state.queue.find((one) => one.id === "op-2")?.state === "cancelled" &&
					state.reservations.find((one) => one.id === "op-2")?.state === "cancelled",
				within("the cancelled intent", ctx),
			);
			// A spawn whose prerequisite named nothing fails at once, and a failed admission frees its slot.
			const bad = await ref.admitSpawn!({ ...base, id: "op-3", name: "Test", dependsOn: ["Build"] }, ctx);
			assert.equal(bad.state, "failed");
			assert.match(bad.reason, /no thread or queued work is named "Build"/);
			const third = await ref.admitSpawn!({ ...base, id: "op-4", name: "Colour" }, ctx);
			assert.equal(third.admitted, true);
			assert.deepEqual(
				await ref.failAdmission!({ id: "op-4", dispatchId: third.dispatchId, reason: "the spawn failed" }, ctx),
				{ failed: true },
			);
			await until(
				ref.admissions!,
				(state) => state.queue.find((one) => one.id === "op-4")?.state === "failed",
				within("the failed intent", ctx),
			);
			await until(ref.admissions!, (state) => countsOf(state).executing === 0, within("no executing slot", ctx));
		});
		// After a reload the executing limit and admission state remain.
		await k.reload();
		await k.holding(ann, where, project, async (ref) => {
			assert.equal(ref.maxExecuting!.value, 1);
			assert.ok(ref.admissions!.value.queue.some((one) => one.id === "op-4" && one.state === "failed"));
		});
	} finally {
		if (previousRest === undefined) delete process.env.PROJECT_ORCHESTRATOR_ADMISSION_REST_MS;
		else process.env.PROJECT_ORCHESTRATOR_ADMISSION_REST_MS = previousRest;
	}
});

it("re-checks open-thread capacity against attached reservations when the observation is stale", async () => {
	const ann = await k.person("Ann");
	const { principal, where } = await agentOf("01999999-0000-7000-8000-000000000108");
	const project = await k.thingIn(where);
	await k.role(where, project, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, where, project, async (ref, ctx) => {
		await ref.setThreadLimit!({ limit: 1 }, ctx);
	});
	await k.holding(principal, where, project, async (ref, ctx) => {
		const base = {
			caller: "1" as ConversationKey,
			task: "Cut it.",
			context: "fresh" as const,
			dependsOn: [] as string[],
			priority: 0,
			observedOpen: 0,
			observedNames: [] as string[],
			observedBusy: [] as string[],
		};
		const first = await ref.admitSpawn!({ ...base, id: "op-1", name: "Cut it" }, ctx);
		assert.equal(first.admitted, true);
		assert.deepEqual(
			await ref.attachAdmission!(
				{ id: "op-1", dispatchId: first.dispatchId, conversation: "10" as ConversationKey },
				ctx,
			),
			{ attached: true },
		);
		// A stale observation that dropped the attached thread (empty conversation list and count): the attached
		// reservation is authoritative, so the next spawn queues instead of overshooting the open-thread limit of 1.
		const stale = await ref.admitSpawn!({ ...base, id: "op-2", name: "Trim it", observedConversations: [] }, ctx);
		assert.equal(stale.admitted, false);
		assert.equal(stale.queued, true);
		assert.match(stale.reason, /all 1 open thread slot is in use \(1 open\)/);
		// A count-only stale observation (no conversation keys) is just as safe.
		const countOnly = await ref.admitSpawn!({ ...base, id: "op-3", name: "Colour" }, ctx);
		assert.equal(countOnly.queued, true);
		assert.match(countOnly.reason, /all 1 open thread slot is in use \(1 open\)/);
		// Promotion against a stale snapshot that dropped the attached thread cannot overshoot either.
		const stalePromote = await ref.promoteQueued!(
			{ snapshot: { known: true, open: [], archived: [], busy: [] } },
			ctx,
		);
		assert.deepEqual(stalePromote.promoted, []);
		await until(
			ref.admissions!,
			(state) =>
				state.queue.find((one) => one.id === "op-2")?.state === "waiting" &&
				state.reservations.some((one) => one.id === "op-2") === false,
			within("still waiting", ctx),
		);
		// Once the attached reservation is released, a promotion can take the slot again.
		assert.deepEqual(
			await ref.releaseAdmission!({ id: "op-1", dispatchId: first.dispatchId, reason: "test release" }, ctx),
			{ released: true },
		);
		const promoted = await ref.promoteQueued!({ snapshot: { known: true, open: [], archived: [], busy: [] } }, ctx);
		assert.deepEqual(
			promoted.promoted.map((one) => one.id),
			["op-2"],
		);
	});
});

it("claims start_intent atomically: one concurrent claim wins, repeats are idempotent and never release the winner", async () => {
	const ann = await k.person("Ann");
	const { principal, where } = await agentOf("01999999-0000-7000-8000-000000000109");
	const project = await k.thingIn(where);
	await k.role(where, project, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, where, project, async (ref, ctx) => {
		assert.equal(ref.claimStart, undefined, "people do not claim starts");
		await ref.setThreadLimit!({ limit: 1 }, ctx);
	});
	await k.holding(principal, where, project, async (ref, ctx) => {
		const base = {
			caller: "1" as ConversationKey,
			task: "Start.",
			context: "fresh" as const,
			dependsOn: [] as string[],
			priority: 0,
			observedOpen: 0,
			observedNames: [] as string[],
			observedBusy: [] as string[],
			observedConversations: [] as string[],
		};
		// A queued intent promoted by the sweep holds an unclaimed reserved attempt: start_intent claims it.
		const queued = await ref.admitSpawn!({ ...base, id: "op-1", name: "Cut it", observedOpen: 1 }, ctx);
		assert.equal(queued.queued, true);
		assert.equal(queued.state, "waiting");
		const promoted = await ref.promoteQueued!({ snapshot: { known: true, open: [], archived: [], busy: [] } }, ctx);
		assert.deepEqual(
			promoted.promoted.map((one) => one.id),
			["op-1"],
		);
		const admitted = { dispatchId: "start:op-1:1" };
		// Two concurrent claims for the same intent: exactly one wins; the loser never touches the winner's reservation.
		const [first, second] = await Promise.all([
			ref.claimStart!({ id: "op-1" }, ctx),
			ref.claimStart!({ id: "op-1" }, ctx),
		]);
		assert.equal([first, second].filter((one) => one.claimed).length, 1, "exactly one claim wins");
		const winner = first.claimed ? first : second;
		const loser = first.claimed ? second : first;
		assert.equal(winner.dispatchId, "start:op-1:1");
		assert.equal(loser.claimed, false);
		assert.equal(loser.dispatchId, "start:op-1:1");
		assert.match(loser.reason, /already being started/);
		await until(
			ref.admissions!,
			(state) => state.reservations.find((one) => one.id === "op-1")?.dispatchId === "start:op-1:1",
			within("the claimed reservation", ctx),
		);
		// The winner's spawn attaches; a repeated start then reports the existing conversation (idempotent).
		assert.deepEqual(
			await ref.attachAdmission!(
				{ id: "op-1", dispatchId: admitted.dispatchId, conversation: "10" as ConversationKey },
				ctx,
			),
			{ attached: true },
		);
		const repeat = await ref.claimStart!({ id: "op-1" }, ctx);
		assert.equal(repeat.claimed, false);
		assert.equal(repeat.state, "attached");
		assert.equal(repeat.conversation, "10");
		assert.match(repeat.reason, /already started/);
		// The reservation is still attached: the loser and the repeat changed nothing.
		await until(
			ref.admissions!,
			(state) => state.reservations.find((one) => one.id === "op-1")?.state === "attached",
			within("the attached reservation", ctx),
		);
	});
});

it("claims on direct admission: a direct retry and start_intent cannot both dispatch, and the loser changes nothing", async () => {
	const ann = await k.person("Ann");
	const { principal, where } = await agentOf("01999999-0000-7000-8000-000000000112");
	const project = await k.thingIn(where);
	await k.role(where, project, { kind: "person", person: ann.person }, "editor");
	await k.holding(ann, where, project, async (ref, ctx) => {
		await ref.setThreadLimit!({ limit: 1 }, ctx);
	});
	await k.holding(principal, where, project, async (ref, ctx) => {
		const base = {
			caller: "1" as ConversationKey,
			task: "Start.",
			context: "fresh" as const,
			dependsOn: [] as string[],
			priority: 0,
			observedOpen: 0,
			observedNames: [] as string[],
			observedBusy: [] as string[],
			observedConversations: [] as string[],
		};
		// A direct admission claims its attempt at once: start_intent finds the claim and dispatches nothing.
		const direct = await ref.admitSpawn!({ ...base, id: "op-1", name: "Cut it" }, ctx);
		assert.equal(direct.admitted, true);
		await until(
			ref.admissions!,
			(state) =>
				state.reservations.find((one) => one.id === "op-1")?.claimedBy === "spawn" &&
				state.reservations.find((one) => one.id === "op-1")?.claimedAt !== undefined,
			within("the direct claim", ctx),
		);
		const lostStart = await ref.claimStart!({ id: "op-1" }, ctx);
		assert.equal(lostStart.claimed, false);
		assert.match(lostStart.reason, /already being started/);
		assert.equal(ref.admissions!.value.reservations.find((one) => one.id === "op-1")?.claimedBy, "spawn");
		assert.deepEqual(
			await ref.attachAdmission!(
				{ id: "op-1", dispatchId: direct.dispatchId, conversation: "10" as ConversationKey },
				ctx,
			),
			{ attached: true },
		);
		assert.deepEqual(
			await ref.releaseAdmission!({ id: "op-1", dispatchId: direct.dispatchId, reason: "done" }, ctx),
			{ released: true },
		);
		// A queued intent promoted by the sweep is unclaimed: a direct retry claims it atomically.
		const queued2 = await ref.admitSpawn!({ ...base, id: "op-2", name: "Trim it", observedOpen: 1 }, ctx);
		assert.equal(queued2.queued, true);
		const promoted2 = await ref.promoteQueued!({ snapshot: { known: true, open: [], archived: [], busy: [] } }, ctx);
		assert.deepEqual(
			promoted2.promoted.map((one) => one.id),
			["op-2"],
		);
		const fence2 = "start:op-2:1";
		const retried = await ref.admitSpawn!({ ...base, id: "op-2", name: "Trim it", claim: "spawn" }, ctx);
		assert.equal(retried.admitted, true);
		assert.equal(retried.replay, true);
		assert.equal(retried.dispatchId, fence2);
		const lostStart2 = await ref.claimStart!({ id: "op-2" }, ctx);
		assert.equal(lostStart2.claimed, false);
		assert.match(lostStart2.reason, /already being started \(dispatch start:op-2:1\)/);
		await until(
			ref.admissions!,
			(state) => state.reservations.find((one) => one.id === "op-2")?.claimedBy === "spawn",
			within("the retried claim", ctx),
		);
		assert.deepEqual(
			await ref.attachAdmission!({ id: "op-2", dispatchId: fence2, conversation: "20" as ConversationKey }, ctx),
			{ attached: true },
		);
		assert.deepEqual(await ref.releaseAdmission!({ id: "op-2", dispatchId: fence2, reason: "done" }, ctx), {
			released: true,
		});
		// The other order: start_intent claims the promoted attempt first; the direct retry loses and changes nothing.
		const queued3 = await ref.admitSpawn!({ ...base, id: "op-3", name: "Colour", observedOpen: 1 }, ctx);
		assert.equal(queued3.queued, true);
		const promoted3 = await ref.promoteQueued!({ snapshot: { known: true, open: [], archived: [], busy: [] } }, ctx);
		assert.deepEqual(
			promoted3.promoted.map((one) => one.id),
			["op-3"],
		);
		const fence3 = "start:op-3:1";
		const wonStart = await ref.claimStart!({ id: "op-3" }, ctx);
		assert.equal(wonStart.claimed, true);
		assert.equal(wonStart.dispatchId, fence3);
		const lostDirect = await ref.admitSpawn!({ ...base, id: "op-3", name: "Colour", claim: "spawn" }, ctx);
		assert.equal(lostDirect.admitted, false);
		assert.equal(lostDirect.state, "reserved");
		assert.match(lostDirect.reason, /already being started \(dispatch start:op-3:1\)/);
		const afterLoss = ref.admissions!.value.reservations.find((one) => one.id === "op-3")!;
		assert.equal(afterLoss.state, "reserved");
		assert.equal(afterLoss.claimedBy, "start");
		assert.equal(afterLoss.conversation, undefined);
		assert.deepEqual(
			await ref.attachAdmission!({ id: "op-3", dispatchId: fence3, conversation: "30" as ConversationKey }, ctx),
			{ attached: true },
		);
		// An attached attempt answers its conversation to a direct retry without dispatching anything again.
		const attachedAgain = await ref.admitSpawn!({ ...base, id: "op-3", name: "Colour", claim: "spawn" }, ctx);
		assert.equal(attachedAgain.admitted, false);
		assert.equal(attachedAgain.state, "attached");
		assert.equal(attachedAgain.conversation, "30");
	});
});

it("fences attempts after lease expiry and re-promotion: stale attach, fail, release and cancel change nothing", async () => {
	const previousLease = process.env.PROJECT_ORCHESTRATOR_ADMISSION_LEASE_MS;
	process.env.PROJECT_ORCHESTRATOR_ADMISSION_LEASE_MS = "20";
	try {
		const { principal, where } = await agentOf("01999999-0000-7000-8000-000000000111");
		const project = await k.thingIn(where);
		await k.holding(principal, where, project, async (ref, ctx) => {
			const base = {
				caller: "1" as ConversationKey,
				task: "Start.",
				context: "fresh" as const,
				dependsOn: [] as string[],
				priority: 0,
				observedOpen: 0,
				observedNames: [] as string[],
				observedBusy: [] as string[],
				observedConversations: [] as string[],
			};
			const admitted = await ref.admitSpawn!({ ...base, id: "op-1", name: "Cut it" }, ctx);
			assert.equal(admitted.admitted, true);
			const oldFence = admitted.dispatchId;
			assert.equal(oldFence, "start:op-1:1");
			await until(
				ref.admissions!,
				(state) =>
					state.reservations.find((one) => one.id === "op-1")?.claimedBy === "spawn" &&
					state.reservations.find((one) => one.id === "op-1")?.claimedAt !== undefined,
				within("the direct admission's claim", ctx),
			);
			await new Promise((resolve) => setTimeout(resolve, 40));
			// The lease expired: reconciliation requeues the intent and promotion gives a fresh attempt with a new fence.
			const expired = await ref.reconcileAdmission!(
				{ snapshot: { known: true, open: [], archived: [], busy: [] } },
				ctx,
			);
			assert.ok(expired.events.some((one) => one.kind === "requeued" && one.id === "op-1"));
			const promoted = await ref.promoteQueued!(
				{ snapshot: { known: true, open: [], archived: [], busy: [] } },
				ctx,
			);
			assert.deepEqual(
				promoted.promoted.map((one) => one.id),
				["op-1"],
			);
			const newFence = "start:op-1:2";
			await until(
				ref.admissions!,
				(state) =>
					state.queue.find((one) => one.id === "op-1")?.dispatchId === newFence &&
					state.reservations.find((one) => one.id === "op-1")?.dispatchId === newFence,
				within("the new attempt", ctx),
			);
			// Every fenced call of the old attempt is refused and leaves the new attempt untouched.
			assert.deepEqual(
				await ref.attachAdmission!(
					{ id: "op-1", dispatchId: oldFence, conversation: "99" as ConversationKey },
					ctx,
				),
				{ attached: false },
			);
			assert.deepEqual(
				await ref.failAdmission!({ id: "op-1", dispatchId: oldFence, reason: "old attempt failed" }, ctx),
				{ failed: false },
			);
			assert.deepEqual(
				await ref.releaseAdmission!({ id: "op-1", dispatchId: oldFence, reason: "old release" }, ctx),
				{ released: false },
			);
			const staleCancel = await ref.cancelIntent!({ id: "op-1", dispatchId: oldFence, reason: "old cancel" }, ctx);
			assert.equal(staleCancel.cancelled, false);
			const state = ref.admissions!.value;
			const intent = state.queue.find((one) => one.id === "op-1")!;
			assert.equal(intent.state, "reserved");
			assert.equal(intent.dispatchId, newFence);
			assert.equal(intent.generation, 2);
			assert.equal(intent.attempts, 1);
			const reservation = state.reservations.find((one) => one.id === "op-1")!;
			assert.equal(reservation.state, "reserved");
			assert.equal(reservation.dispatchId, newFence);
			assert.equal(reservation.conversation, undefined);
			assert.equal(reservation.claimedAt, undefined);
			// The new attempt's own attach works with its fence.
			assert.deepEqual(
				await ref.attachAdmission!(
					{ id: "op-1", dispatchId: newFence, conversation: "10" as ConversationKey },
					ctx,
				),
				{ attached: true },
			);
			await until(
				ref.admissions!,
				(now) => now.reservations.find((one) => one.id === "op-1")?.conversation === "10",
				within("the new attempt attached", ctx),
			);
		});
	} finally {
		if (previousLease === undefined) delete process.env.PROJECT_ORCHESTRATOR_ADMISSION_LEASE_MS;
		else process.env.PROJECT_ORCHESTRATOR_ADMISSION_LEASE_MS = previousLease;
	}
});

it("clamps long prerequisite failure reasons within the stored and RPC 300-character bound", async () => {
	const { principal, where } = await agentOf("01999999-0000-7000-8000-000000000110");
	const project = await k.thingIn(where);
	await k.holding(principal, where, project, async (ref, ctx) => {
		const longName = "P".repeat(200);
		const longReason = "Q".repeat(300);
		const base = {
			caller: "1" as ConversationKey,
			task: "T.",
			context: "fresh" as const,
			dependsOn: [] as string[],
			priority: 0,
			observedOpen: 0,
			observedNames: [] as string[],
			observedBusy: [] as string[],
			observedConversations: [] as string[],
		};
		const prerequisite = await ref.admitSpawn!({ ...base, id: "prereq", name: longName }, ctx);
		assert.equal(prerequisite.admitted, true);
		assert.deepEqual(
			await ref.failAdmission!({ id: "prereq", dispatchId: prerequisite.dispatchId, reason: longReason }, ctx),
			{ failed: true },
		);
		const dependent = await ref.admitSpawn!({ ...base, id: "dep", name: "Test", dependsOn: [longName] }, ctx);
		assert.equal(dependent.state, "failed");
		assert.ok(dependent.reason.length <= 300, `the result reason is ${dependent.reason.length} characters`);
		assert.match(dependent.reason, /^its prerequisite "PPP/);
		await until(
			ref.admissions!,
			(state) => {
				const reason = state.queue.find((one) => one.id === "dep")?.reason ?? "";
				return reason.length > 0 && reason.length <= 300;
			},
			within("the clamped stored reason", ctx),
		);
	});
});

it("keeps the skills role matrix: viewers read, editors curate, agents cannot write", async () => {
	const ann = await k.person("Ann");
	const vic = await k.person("Vic");
	const project = await k.thingIn(k.pi);
	await k.role(k.pi, project, { kind: "person", person: ann.person }, "editor");
	await k.role(k.pi, project, { kind: "person", person: vic.person }, "viewer");
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		await ref.setProjectSkill!({ name: "requesting-code-review", delivery: "worker-start" }, ctx);
	});
	await k.holding(vic, k.pi, project, async (ref) => {
		assert.equal(ref.setProjectSkill, undefined, "viewers cannot change skills");
		assert.deepEqual(ref.skills!.value, [{ name: "requesting-code-review", delivery: "worker-start" }]);
	});
	const { principal, where } = await agentOf("01999999-0000-7000-8000-000000000106");
	const agentProject = await k.thingIn(where);
	await k.holding(principal, where, agentProject, async (ref) => {
		assert.equal(ref.setProjectSkill, undefined, "agents cannot change skills");
		assert.deepEqual(ref.skills!.value, [], "agents read the skills with the rest of the project");
	});
});

/** Pi's seeded Project Orchestrator settings thing: its id, waiting until the things layer seeded it. */
async function piSettingsThing(): Promise<ThingId> {
	return k.host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: ProjectSettingsKind.name });
		try {
			return (await until(
				one.thing,
				(id) => id !== "",
				within("the seeded Project Orchestrator settings", ctx),
			)) as ThingId;
		} finally {
			one.release();
		}
	}, context);
}

/** Runs `work` holding Pi's Project Orchestrator settings thing as `principal` (kindServer's own helpers hold the project kind). */
async function withPiSettings<T>(
	principal: PiRoamPrincipal,
	work: (ref: Reference<typeof ProjectSettingsKind.contract>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	const thing = await piSettingsThing();
	return k.host.root(
		async (ctx) => {
			const ref = await ctx.get(ProjectSettingsKind.contract, { workspace: k.pi, thing });
			try {
				return await work(ref, ctx);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal },
	);
}

const roleModel = (id: string): ModelChoice =>
	({ provider: "prov", model: id, thinking: "high" }) as unknown as ModelChoice;

it("migrates stored roles of versions 1 through 3 to version 4: a nonempty list stays the project's, an empty one follows Pi, levels become explicit", () => {
	const model = roleModel("deepseek-v4.1-flash");
	const coding = { name: "coding", description: "Write code", model, default: true };
	const review = {
		name: "review",
		description: "Check work",
		model,
		prompt: "Read the change.",
		tools: ["read"],
		fallbacks: [model],
	};
	assert.deepEqual(migrateStoredRoles([coding, review], 2), {
		source: "project",
		roles: [
			{ ...coding, level: "standard" },
			{ ...review, level: "standard" },
		],
	});
	assert.deepEqual(migrateStoredRoles([coding], 1), {
		source: "project",
		roles: [{ ...coding, level: "standard" }],
	});
	assert.deepEqual(migrateStoredRoles([], 2), { source: "pi", roles: [] });
	assert.deepEqual(migrateStoredRoles("junk", 1), { source: "pi", roles: [] });
	assert.deepEqual(migrateStoredRoles([{ name: "", description: "not a role" }, "junk"], 1), {
		source: "pi",
		roles: [],
	});
	assert.deepEqual(migrateStoredRoles([coding], 4), { source: "pi", roles: [] }, "newer than this code's version");
	// Version 3 wraps the list with its source and may carry skills; an explicit empty project list stays project mode.
	const withSkills = { name: "review", description: "Check work", model, skills: ["requesting-code-review", " "] };
	assert.deepEqual(migrateStoredRoles({ source: "project", roles: [withSkills] }, 3), {
		source: "project",
		roles: [
			{ name: "review", description: "Check work", model, level: "standard", skills: ["requesting-code-review"] },
		],
	});
	assert.deepEqual(migrateStoredRoles({ source: "project", roles: [] }, 3), { source: "project", roles: [] });
	assert.deepEqual(migrateStoredRoles({ source: "pi", roles: [withSkills] }, 3), {
		source: "pi",
		roles: [
			{ name: "review", description: "Check work", model, level: "standard", skills: ["requesting-code-review"] },
		],
	});
	// Skills and levels already present survive the role migration; the wrapped v3 shape is read too.
	assert.deepEqual(migrateRoles([withSkills], 2), [
		{ name: "review", description: "Check work", model, level: "standard", skills: ["requesting-code-review"] },
	]);
	assert.deepEqual(migrateRoles({ source: "project", roles: [{ ...coding, level: "high" }] }, 3), [
		{ ...coding, level: "high" },
	]);
});

it("migrates stored settings roles, receipts and trace ledgers to their level-aware versions", () => {
	const model = roleModel("deepseek-v4.1-flash");
	const oldRole = {
		name: "coding",
		description: "Write code",
		model,
		default: true,
		skills: ["requesting-code-review"],
	};
	assert.deepEqual(migrateSettingsRoles([oldRole], 1), [{ ...oldRole, level: "standard" }]);
	assert.deepEqual(migrateSettingsRoles([oldRole], 2), [], "newer than this code's version");
	const route = {
		via: "explicit-role",
		role: "coding",
		requested: model,
		chosen: model,
		inventory: "known",
	};
	const oldReceipts = {
		"19": {
			dispatch: "spawn",
			requester: { conversation: "1", kind: "orchestrator" },
			route,
			at: 100,
		},
	};
	assert.deepEqual(migrateReceipts(oldReceipts, 1), oldReceipts, "version 1 receipts keep their shape");
	assert.deepEqual(migrateReceipts("junk", 1), {});
	const event = {
		v: 1,
		id: "1",
		at: 100,
		kind: "spawn_routed",
		outcome: "routed",
		route: "explicit",
		fallback: "none",
	};
	const oldTrace = { v: 1, events: [event], drops: { expired: 0, capped: 0, rejected: 0 } };
	assert.deepEqual(migrateTrace(oldTrace, 1), oldTrace, "version 1 trace events keep their shape");
	assert.deepEqual(migrateTrace("junk", 1), { v: 1, events: [], drops: { expired: 0, capped: 0, rejected: 0 } });
	// Thread-role snapshots of version 1 gain an empty levels map (each existing role reads as standard).
	assert.deepEqual(migrateThreadRolesDoc({ roles: { "19": "coding" } }, 1), {
		roles: { "19": "coding" },
		levels: {},
	});
	assert.deepEqual(
		migrateThreadRolesDoc({ roles: { "19": "coding" }, levels: { "19": "minimal", "20": "high" } }, 1),
		{ roles: { "19": "coding" }, levels: { "19": "minimal" } },
	);
	assert.deepEqual(migrateThreadRolesDoc("junk", 1), { roles: {}, levels: {} });
});

it("seeds Pi's Project Orchestrator default roles empty, editable by people only and validated like project roles", async () => {
	const thing = await piSettingsThing();
	const ann = await k.person("Ann");
	const vic = await k.person("Vic");
	await k.role(k.pi, thing, { kind: "person", person: ann.person }, "editor");
	await k.role(k.pi, thing, { kind: "person", person: vic.person }, "viewer");
	const coding: ModelRole = {
		name: "coding",
		description: "Write, change and fix code",
		model: roleModel("deepseek-v4.1-flash"),
		default: true,
		prompt: "  Run the tests first.  ",
		tools: [" read ", "bash"],
		skills: [" requesting-code-review ", "systematic-debugging"],
	};
	// The seed starts empty, read by people, and an editor writes roles validated and normalised.
	await withPiSettings(ann, async (ref, ctx) => {
		assert.equal(ref.roles!.value.length, 0, "Pi's default roles start empty");
		await ref.setRoles!({ roles: [coding] }, ctx);
		await until(ref.roles!, (roles) => roles.length === 1, within("Pi's default roles", ctx));
		assert.deepEqual(ref.roles!.value, [
			{
				name: "coding",
				description: "Write, change and fix code",
				model: roleModel("deepseek-v4.1-flash"),
				level: "standard",
				default: true,
				prompt: "Run the tests first.",
				tools: ["read", "bash"],
				skills: ["requesting-code-review", "systematic-debugging"],
			},
		]);
		// Invalid roles are refused with the shared rules, leaving the stored list as it was.
		for (const bad of [
			[{ ...coding, skills: ["review", "review"] }],
			[{ ...coding, skills: ["review/check"] }],
			[{ ...coding, skills: ["line\nbreak"] }],
			[{ ...coding, skills: ["  "] }],
			[{ ...coding, skills: Array.from({ length: 13 }, (_, at) => `skill-${at}`) }],
			[{ ...coding, description: "  " }],
		]) {
			await assert.rejects(ref.setRoles!({ roles: bad as ModelRole[] }, ctx));
		}
		assert.equal(ref.roles!.value.length, 1);
		assert.deepEqual(ref.roles!.value[0]?.skills, ["requesting-code-review", "systematic-debugging"]);
	});
	// A viewer reads them and cannot write; an agent has no access to Pi's settings thing at all.
	await withPiSettings(vic, async (ref) => {
		assert.equal(ref.roles!.value.length, 1);
		assert.equal(ref.setRoles, undefined, "viewers cannot change Pi's default roles");
	});
	const session = "01999999-0000-7000-8000-000000000131";
	const { principal } = await agentOf(session);
	const agent = { ...principal, kind: "worker" } as unknown as PiRoamPrincipal;
	// Both ticks are people-only: even a worker granted Viewer or Editor on the seed itself is refused read and edit.
	await assert.rejects(
		withPiSettings(agent, async () => "read"),
		/nothing given here|no access/,
	);
	await k.role(k.pi, thing, { kind: "agent", session: session as SessionId }, "viewer");
	await assert.rejects(
		withPiSettings(agent, async (ref) => {
			assert.equal(ref.setRoles, undefined, "a viewer agent has no edit member");
			return ref.roles!.value;
		}),
		/nothing given here|no access/,
	);
	await k.role(k.pi, thing, { kind: "agent", session: session as SessionId }, "editor");
	await assert.rejects(
		withPiSettings(agent, async (ref, ctx) => {
			await ref.setRoles!({ roles: [] }, ctx);
		}),
		/nothing given here|no access/,
	);
	// A person with Edit on the seed still reads and edits it.
	await k.role(k.pi, thing, { kind: "person", person: ann.person }, "editor");
	await withPiSettings(ann, async (ref, ctx) => {
		assert.equal(ref.roles!.value.length, 1);
		await ref.setRoles!({ roles: [] }, ctx);
		await until(ref.roles!, (roles) => roles.length === 0, within("the reset roles", ctx));
	});
});

it("gives a project Pi's default roles live while it follows them, saves its own list (even empty) and resets to Pi", async () => {
	const ann = await k.person("Ann");
	const project = await k.thingIn(k.pi);
	await k.role(k.pi, project, { kind: "person", person: ann.person }, "editor");
	await k.role(k.pi, await piSettingsThing(), { kind: "person", person: ann.person }, "editor");
	const coding: ModelRole = {
		name: "coding",
		description: "Write code",
		model: roleModel("deepseek-v4.1-flash"),
		level: "standard",
		default: true,
		skills: ["requesting-code-review"],
	};
	const review: ModelRole = {
		name: "review",
		description: "Check work",
		model: roleModel("deepseek-v4.1-pro"),
		level: "standard",
	};
	const writing: ModelRole = {
		name: "writing",
		description: "Docs",
		model: roleModel("hy4-flash"),
		level: "standard",
	};
	await withPiSettings(ann, async (ref, ctx) => {
		await ref.setRoles!({ roles: [coding, review] }, ctx);
		await until(ref.roles!, (roles) => roles.length === 2, within("Pi's default roles", ctx));
	});
	// A project with no roles of its own follows Pi's defaults live, without being touched.
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		assert.equal(ref.roles!.value.length, 0, "the project stores no own roles");
		assert.equal(ref.rolesSource!.value, "pi");
		await until(ref.piRolesState!, (state) => state === "ready", within("Pi's defaults ready", ctx));
		const effective = await until(
			ref.effectiveRoles!,
			(roles) => roles.length === 2,
			within("the effective defaults", ctx),
		);
		assert.deepEqual(effective, [coding, review]);
		// Editing Pi's defaults changes the inherited list at once.
		await withPiSettings(ann, async (piRef, piCtx) => {
			await piRef.setRoles!({ roles: [review] }, piCtx);
			await until(piRef.roles!, (roles) => roles.length === 1, within("Pi's updated roles", piCtx));
		});
		await until(
			ref.effectiveRoles!,
			(roles) => roles.length === 1 && roles[0]?.name === "review",
			within("the changed effective roles", ctx),
		);
		assert.equal(ref.rolesSource!.value, "pi");
		// Saving the project's own list selects project mode, even when it is deliberately empty.
		await ref.setRoles!({ roles: [writing] }, ctx);
		await until(
			ref.effectiveRoles!,
			(roles) => roles.length === 1 && roles[0]?.name === "writing",
			within("the project's own roles", ctx),
		);
		assert.equal(ref.rolesSource!.value, "project");
		assert.deepEqual(ref.roles!.value, [writing]);
		await ref.setRoles!({ roles: [] }, ctx);
		await until(ref.roles!, (roles) => roles.length === 0, within("the deliberately empty project list", ctx));
		assert.equal(ref.rolesSource!.value, "project", "an empty saved list stays project mode");
		assert.equal(ref.effectiveRoles!.value.length, 0, "an empty project list disables roles, it does not follow Pi");
		// Reset discards the project's list and follows Pi's defaults again.
		await ref.usePiRoles!({}, ctx);
		await until(ref.rolesSource!, (source) => source === "pi", within("the reset source", ctx));
		await until(
			ref.effectiveRoles!,
			(roles) => roles.length === 1 && roles[0]?.name === "review",
			within("Pi's roles again", ctx),
		);
		assert.equal(ref.roles!.value.length, 0);
	});
});

it("stores Pi's classifier routing default in settings version 3, preserves saved roles and keeps both people-only", async () => {
	const thing = await piSettingsThing();
	const ann = await k.person("Ann");
	const vic = await k.person("Vic");
	await k.role(k.pi, thing, { kind: "person", person: ann.person }, "editor");
	await k.role(k.pi, thing, { kind: "person", person: vic.person }, "viewer");
	// The kind evolved from its version 1 shape, keeping that version's contract and version 2's fingerprint.
	assert.equal(ProjectSettingsKindV1.info.versions.length, 1);
	assert.equal(ProjectSettingsKindV2.contract.version, 2);
	assert.equal(ProjectSettingsKindV2.contract.fingerprint, "0b7e38cb3c485b62");
	assert.equal(ProjectSettingsKind.contract.version, 3);
	assert.equal(ProjectSettingsKind.contract.fingerprint, "3913c7735f1e1fba");
	assert.equal(ProjectSettingsKind.info.versions.length, 3);
	assert.equal(ProjectSettingsKind.info.versions[0]?.contract.fingerprint, ProjectSettingsKindV1.contract.fingerprint);
	assert.equal(ProjectSettingsKind.info.versions[1]?.contract.fingerprint, ProjectSettingsKindV2.contract.fingerprint);
	assert.equal(ProjectSettingsKind.info.versions[2]?.contract.fingerprint, ProjectSettingsKind.contract.fingerprint);
	const coding: ModelRole = {
		name: "coding",
		description: "Write code",
		model: roleModel("deepseek-v4.1-flash"),
		level: "standard",
		default: true,
	};
	await withPiSettings(ann, async (ref, ctx) => {
		assert.equal(ref.classifierRouting!.value, false, "the classifier default starts off");
		assert.equal(ref.roles!.value.length, 0, "the roles start empty");
		await ref.setRoles!({ roles: [coding] }, ctx);
		await until(ref.roles!, (roles) => roles.length === 1, within("the saved roles", ctx));
		await ref.setClassifierRouting!({ classifierRouting: true }, ctx);
		await until(ref.classifierRouting!, (on) => on === true, within("the classifier default", ctx));
		// Saving the roles again does not change the classifier default, and vice versa.
		await ref.setClassifierRouting!({ classifierRouting: false }, ctx);
		await until(ref.classifierRouting!, (on) => on === false, within("the classifier default off", ctx));
		assert.deepEqual(ref.roles!.value, [coding]);
		await ref.setClassifierRouting!({ classifierRouting: true }, ctx);
		await until(ref.classifierRouting!, (on) => on === true, within("the classifier default on", ctx));
	});
	// A viewer reads both values and cannot write either; an agent has no access to the seed at all.
	await withPiSettings(vic, async (ref) => {
		assert.equal(ref.classifierRouting!.value, true);
		assert.equal(ref.roles!.value.length, 1);
		assert.equal(ref.setRoles, undefined);
		assert.equal(ref.setClassifierRouting, undefined);
	});
	const session = "01999999-0000-7000-8000-000000000132";
	const { principal } = await agentOf(session);
	const agent = { ...principal, kind: "worker" } as unknown as PiRoamPrincipal;
	await assert.rejects(
		withPiSettings(agent, async () => "read"),
		/nothing given here|no access/,
	);
	await k.role(k.pi, thing, { kind: "agent", session: session as SessionId }, "editor");
	await assert.rejects(
		withPiSettings(agent, async (ref, ctx) => {
			await ref.setClassifierRouting!({ classifierRouting: false }, ctx);
		}),
		/nothing given here|no access/,
	);
	// Both values survive a server reload (the saved roles keep their stored value's shape).
	await k.reload();
	await withPiSettings(ann, async (ref) => {
		assert.deepEqual(ref.roles!.value, [coding]);
		assert.equal(ref.classifierRouting!.value, true);
	});
	// A version 2 settings holder stays alive against version 3: it reads roles without the level and writes roles
	// without one, which the current holder reads back with standard.
	const review: ModelRole = { name: "review", description: "Check work", model: roleModel("hy4-flash") };
	await k.host.root(
		async (ctx) => {
			const v2 = await ctx.get(ProjectSettingsKindV2.contract, { workspace: k.pi, thing });
			try {
				const seen = v2.roles!.value;
				assert.equal(seen.length, 1);
				assert.equal("level" in (seen[0] ?? {}), false, "a version 2 holder reads roles without level");
				assert.equal(v2.classifierRouting!.value, true);
				await v2.setRoles!({ roles: [review] }, ctx);
				await until(
					v2.roles!,
					(roles) => roles.length === 1 && roles[0]?.name === "review",
					within("the v2 settings holder write", ctx),
				);
			} finally {
				v2.release();
			}
		},
		context,
		{ principal: ann },
	);
	await withPiSettings(ann, async (ref) => {
		assert.deepEqual(ref.roles!.value, [{ ...review, level: "standard" }]);
		assert.equal(ref.classifierRouting!.value, true, "the v2 holder's write keeps the classifier default");
	});
});

it("starts new projects with Pi's classifier routing default as it is at creation, never flipping existing projects", async () => {
	const ann = await k.person("Ann");
	const settings = await piSettingsThing();
	await k.role(k.pi, settings, { kind: "person", person: ann.person }, "editor");
	const classifyOf = async (project: ThingId): Promise<boolean> => {
		await k.role(k.pi, project, { kind: "person", person: ann.person }, "editor");
		return await k.holding(ann, k.pi, project, async (ref) => ref.classifierRouting!.value);
	};
	// Created while Pi's default is off: starts off, and turning Pi's default on later does not flip it.
	const first = await k.thingIn(k.pi);
	assert.equal(await classifyOf(first), false);
	await withPiSettings(ann, async (ref, ctx) => {
		await ref.setClassifierRouting!({ classifierRouting: true }, ctx);
		await until(ref.classifierRouting!, (on) => on === true, within("Pi's classifier default on", ctx));
	});
	assert.equal(await classifyOf(first), false, "an existing project keeps its stored setting");
	// A new project created while Pi's default is on starts on without any project write.
	const second = await k.thingIn(k.pi);
	assert.equal(await classifyOf(second), true);
	// Turning Pi's default off later does not flip the project created while it was on.
	await withPiSettings(ann, async (ref, ctx) => {
		await ref.setClassifierRouting!({ classifierRouting: false }, ctx);
		await until(ref.classifierRouting!, (on) => on === false, within("Pi's classifier default off", ctx));
	});
	assert.equal(await classifyOf(second), true);
	// A new project created after turning it off starts off.
	const third = await k.thingIn(k.pi);
	assert.equal(await classifyOf(third), false);
	// A person can still toggle any project's own switch both ways.
	await k.holding(ann, k.pi, second, async (ref, ctx) => {
		await ref.setClassifierRouting!({ classifierRouting: false }, ctx);
		await until(ref.classifierRouting!, (on) => on === false, within("the project's classifier routing off", ctx));
		await ref.setClassifierRouting!({ classifierRouting: true }, ctx);
		await until(ref.classifierRouting!, (on) => on === true, within("the project's classifier routing on", ctx));
	});
	// A server reload keeps both the Pi default and the existing projects' stored choices, and new projects follow it.
	await withPiSettings(ann, async (ref, ctx) => {
		await ref.setClassifierRouting!({ classifierRouting: true }, ctx);
		await until(ref.classifierRouting!, (on) => on === true, within("Pi's classifier default on again", ctx));
	});
	await k.reload();
	await withPiSettings(ann, async (ref) => {
		assert.equal(ref.classifierRouting!.value, true);
	});
	assert.equal(await classifyOf(second), true);
	const fourth = await k.thingIn(k.pi);
	assert.equal(await classifyOf(fourth), true);
});

it("reloads a persisted version 1 settings seed into version 2 while an open version 1 holder stays alive", async () => {
	const settled = async <T>(work: () => Promise<T>): Promise<T> => {
		const deadline = Date.now() + 5_000;
		for (;;) {
			try {
				return await work();
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				if (!message.includes("being read again") || Date.now() > deadline) throw error;
				await new Promise((resolve) => setTimeout(resolve, 20));
			}
		}
	};
	const oldK = await kindServer(
		{ name: projectsPlugin.name, root: ROOT, server: oldSettingsV1Server },
		ProjectSettingsKindV1,
		context,
	);
	try {
		const ann = await settled(() => oldK.person("Ann"));
		const seed = await settled(() =>
			oldK.host.root(async (ctx) => {
				const one = await ctx.get(OneThing, { kind: ProjectSettingsKind.name });
				try {
					return (await until(one.thing, (id) => id !== "", within("the v1 settings seed", ctx))) as ThingId;
				} finally {
					one.release();
				}
			}, context),
		);
		await settled(() => oldK.role(oldK.pi, seed, { kind: "person", person: ann.person }, "editor"));
		const coding: ModelRole = {
			name: "coding",
			description: "Write code",
			model: roleModel("deepseek-v4.1-flash"),
			default: true,
		};
		const review: ModelRole = { name: "review", description: "Check work", model: roleModel("hy4-flash") };
		// The v1 code writes its roles before the swap; the persisted seed holds the v1 roles value.
		await settled(() =>
			oldK.host.root(
				async (ctx) => {
					const holder = await ctx.get(ProjectSettingsKindV1.contract, {
						workspace: oldK.pi,
						thing: seed as never,
					});
					try {
						assert.equal(holder.roles!.value.length, 0);
						await holder.setRoles!({ roles: [coding] }, ctx);
						await until(holder.roles!, (roles) => roles.length === 1, within("the v1 roles", ctx));
						assert.equal(
							(holder as unknown as { readonly classifierRouting?: unknown }).classifierRouting,
							undefined,
							"the v1 contract has no classifier default",
						);
					} finally {
						holder.release();
					}
				},
				context,
				{ principal: ann },
			),
		);
		// Keep a v1 holder open across the server reload, as a page holding the v1 seed would.
		const reached = Promise.withResolvers<void>();
		const proceed = Promise.withResolvers<void>();
		let held: Promise<void> = Promise.resolve();
		for (;;) {
			held = oldK.host.root(
				async (ctx) => {
					const holder = await ctx.get(ProjectSettingsKindV1.contract, {
						workspace: oldK.pi,
						thing: seed as never,
					});
					try {
						reached.resolve();
						await proceed.promise;
						await settled(() => holder.setRoles!({ roles: [review] }, ctx));
					} finally {
						holder.release();
					}
				},
				context,
				{ principal: ann },
			);
			try {
				await Promise.race([reached.promise, held]);
				break;
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				if (!message.includes("being read again")) throw error;
			}
		}
		try {
			await settled(() => oldK.world.reload(projectsPlugin.name, context, server));
			proceed.resolve();
			await held;
		} finally {
			proceed.resolve();
		}
		// The current v2 holder reads the roles the open v1 holder wrote after the upgrade and the new classifier
		// default starts off (no stored value was invented from the v1 seed).
		await settled(() =>
			oldK.host.root(
				async (ctx) => {
					const ref = await ctx.get(ProjectSettingsKind.contract, {
						workspace: oldK.pi,
						thing: seed as never,
					});
					try {
						await until(ref.roles!, (roles) => roles.length === 1, within("the migrated settings roles", ctx));
						assert.deepEqual(ref.roles!.value, [{ ...review, level: "standard" }]);
						assert.equal(ref.classifierRouting!.value, false);
						await ref.setRoles!({ roles: [coding, review] }, ctx);
						await ref.setClassifierRouting!({ classifierRouting: true }, ctx);
						await until(ref.roles!, (roles) => roles.length === 2, within("the v2 holder's roles", ctx));
						await until(ref.classifierRouting!, (on) => on === true, within("the v2 classifier default", ctx));
					} finally {
						ref.release();
					}
				},
				context,
				{ principal: ann },
			),
		);
		// A v1 holder opened after the reload still reads and writes its exact v1 shape: roles without classifier
		// default, and its write keeps the current v2 holder's classifier setting.
		await settled(() =>
			oldK.host.root(
				async (ctx) => {
					const old = await ctx.get(ProjectSettingsKindV1.contract, {
						workspace: oldK.pi,
						thing: seed as never,
					});
					try {
						assert.equal(
							(old as unknown as { readonly classifierRouting?: unknown }).classifierRouting,
							undefined,
						);
						assert.deepEqual(old.roles!.value, [coding, review]);
						await old.setRoles!({ roles: [coding] }, ctx);
						await until(old.roles!, (roles) => roles.length === 1, within("the v1 holder's roles", ctx));
					} finally {
						old.release();
					}
				},
				context,
				{ principal: ann },
			),
		);
		await settled(() =>
			oldK.host.root(
				async (ctx) => {
					const ref = await ctx.get(ProjectSettingsKind.contract, {
						workspace: oldK.pi,
						thing: seed as never,
					});
					try {
						assert.deepEqual(ref.roles!.value, [{ ...coding, level: "standard" }]);
						assert.equal(ref.classifierRouting!.value, true, "the v2 classifier default stays");
					} finally {
						ref.release();
					}
				},
				context,
				{ principal: ann },
			),
		);
	} finally {
		await oldK.close();
	}
});

it("keeps Pi's defaults live across a server reload and refuses removing the fixed seed", async () => {
	const thing = await piSettingsThing();
	const ann = await k.person("Ann");
	const project = await k.thingIn(k.pi);
	await k.role(k.pi, project, { kind: "person", person: ann.person }, "editor");
	await k.role(k.pi, thing, { kind: "person", person: ann.person }, "editor");
	const coding: ModelRole = {
		name: "coding",
		description: "Write code",
		model: roleModel("deepseek-v4.1-flash"),
		level: "standard",
		default: true,
		skills: ["requesting-code-review"],
	};
	const review: ModelRole = {
		name: "review",
		description: "Check work",
		model: roleModel("deepseek-v4.1-pro"),
		level: "standard",
	};
	await withPiSettings(ann, async (ref, ctx) => {
		await ref.setRoles!({ roles: [coding] }, ctx);
		await until(ref.roles!, (roles) => roles.length === 1, within("Pi's default roles", ctx));
	});
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		await until(ref.piRolesState!, (state) => state === "ready", within("Pi's defaults", ctx));
		assert.deepEqual(await until(ref.effectiveRoles!, (roles) => roles.length === 1, within("one default", ctx)), [
			coding,
		]);
	});
	// The seed is fixed in Pi: a removal is refused, so it cannot be deleted out from under the live projection.
	await assert.rejects(k.things.remove({ workspace: k.pi, thing } as never, context), /fixed in its workspace/);
	// The live projection still sees edits after the refused removal.
	await withPiSettings(ann, async (ref, ctx) => {
		await ref.setRoles!({ roles: [coding, review] }, ctx);
		await until(ref.roles!, (roles) => roles.length === 2, within("Pi's updated defaults", ctx));
	});
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		await until(ref.effectiveRoles!, (roles) => roles.length === 2, within("two defaults", ctx));
	});
	// A server facet restart reattaches the live read to the same seed: the project reads its saved defaults again.
	await k.reload();
	await k.holding(ann, k.pi, project, async (ref, ctx) => {
		await until(ref.piRolesState!, (state) => state === "ready", within("Pi's defaults after reload", ctx));
		const effective = await until(
			ref.effectiveRoles!,
			(roles) => roles.length === 2,
			within("the effective defaults after reload", ctx),
		);
		assert.deepEqual(effective, [coding, review]);
		assert.equal(ref.rolesSource!.value, "pi");
	});
	await withPiSettings(ann, async (ref) => {
		assert.deepEqual(ref.roles!.value, [coding, review], "the seeded roles survived the reload");
	});
});
