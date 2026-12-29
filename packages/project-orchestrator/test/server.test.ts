// The project kind on the server: a person sets the goal; one thread's note leaves the others as they are.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type ThingId, until } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { ProjectKind, VIEWS_KEPT } from "../contract.ts";
import { projectsPlugin } from "../plugin.ts";
import server from "../server.ts";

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
