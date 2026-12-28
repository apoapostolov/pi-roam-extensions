// The tools kind's server side (version 2): the seeded thing starts with every switch on and the built-in Balanced
// policy; Edit's `setPolicy` deep-merges a patch, validates it and keeps the other values, `resetPolicy` restores the
// defaults, `switchTool` still flips one switch at a time; Read gives policy and switches to a viewer, who has no Edit.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type ThingId,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { owner, person, TEST_MODEL_PROVIDER, type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { DEFAULT_POLICY } from "../config.ts";
import { ConductorToolsKind } from "../contract.ts";
import type { PolicyShape } from "../types.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
});
afterEach(async () => {
	await t?.close(context);
});

type Seeded = { readonly pi: WorkspaceId; readonly thing: ThingId };

/** Pi's id and the seeded Conductor thing's id, read as the owner. */
async function seeded(): Promise<Seeded> {
	const own = await owner(t, context);
	return t.host.root(
		async (ctx) => {
			const pi = await (await ctx.get(Things, {})).pi({}, ctx);
			const one = await ctx.get(OneThing, { kind: ConductorToolsKind.name });
			return { pi, thing: one.thing.value };
		},
		context,
		{ principal: own },
	);
}

/** The seeded thing's state as `principal` reads it. */
async function shownAs(principal: PiRoamPrincipal): Promise<{ disabled: readonly string[]; policy: PolicyShape }> {
	return t.host.root(
		async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const one = await ctx.get(OneThing, { kind: ConductorToolsKind.name });
			const ref = await ctx.get(ConductorToolsKind.contract, { workspace: pi, thing: one.thing.value });
			const shown = ref as unknown as Record<"disabled" | "policy", { readonly value: unknown }>;
			return {
				disabled: [...(shown.disabled.value as readonly string[])],
				policy: shown.policy.value as PolicyShape,
			};
		},
		context,
		{ principal },
	);
}

it("seeds one thing with every switch on and the built-in Balanced policy", async () => {
	const own = await owner(t, context);
	assert.deepEqual(await shownAs(own), { disabled: [], policy: DEFAULT_POLICY });
});

it("changes the policy with deep-merged patches, keeps the other values, resets and still flips switches", async () => {
	const own = await owner(t, context);
	const place = await seeded();
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(ConductorToolsKind.contract, { workspace: place.pi, thing: place.thing });
			const edit = withTicks(ref, "edit");
			assert.ok(edit !== undefined, "the owner may edit in Pi");
			const after = await edit.setPolicy(
				{
					patch: {
						defaults: { maxConcurrentAgents: 2, preserveTopics: ["objective", "active agents"] },
						caps: { verificationCap: "critical", forbiddenSubagentTools: ["bash", "write"] },
					},
				} as never,
				ctx,
			);
			assert.equal(after.defaults.maxConcurrentAgents, 2);
			assert.deepEqual(after.defaults.preserveTopics, ["objective", "active agents"]);
			assert.equal(after.caps.verificationCap, "critical");
			assert.deepEqual(after.caps.forbiddenSubagentTools, ["bash", "write"]);
			assert.equal(after.defaults.maxAttempts, 3, "untouched fields keep their values");
			assert.equal(after.caps.allowValidationCommands, false);
			// A second patch merges over the first, one field changed and the rest kept.
			const again = await edit.setPolicy({ patch: { caps: { allowValidationCommands: true } } } as never, ctx);
			assert.equal(again.caps.allowValidationCommands, true);
			assert.equal(again.caps.verificationCap, "critical");
			assert.equal(again.defaults.maxConcurrentAgents, 2);
			// Switches still flip one at a time, in the kind's order.
			const off = await edit.switchTool({ tool: "delegate", on: false }, ctx);
			assert.deepEqual(off, ["delegate"]);
			const also = await edit.switchTool({ tool: "init", on: false }, ctx);
			assert.deepEqual(also, ["init", "delegate"]);
		},
		context,
		{ principal: own },
	);
	const shown = await shownAs(own);
	assert.deepEqual(shown.disabled, ["init", "delegate"]);
	assert.equal(shown.policy.defaults.preserveTopics[0], "objective");
	assert.equal(shown.policy.caps.forbiddenSubagentTools.length, 2);
	assert.equal(shown.policy.caps.allowValidationCommands, true);

	// resetPolicy restores the built-in policy, leaving the switches alone.
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(ConductorToolsKind.contract, { workspace: place.pi, thing: place.thing });
			const edit = withTicks(ref, "edit");
			assert.ok(edit !== undefined);
			const reset = await edit.resetPolicy({}, ctx);
			assert.deepEqual(reset, DEFAULT_POLICY);
		},
		context,
		{ principal: own },
	);
	const afterReset = await shownAs(own);
	assert.deepEqual(afterReset.policy, DEFAULT_POLICY);
	assert.deepEqual(afterReset.disabled, ["init", "delegate"], "resetting the policy does not reset switches");
});

it("refuses an invalid policy patch and leaves the stored policy untouched", async () => {
	const own = await owner(t, context);
	const place = await seeded();
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(ConductorToolsKind.contract, { workspace: place.pi, thing: place.thing });
			const edit = withTicks(ref, "edit");
			assert.ok(edit !== undefined);
			await assert.rejects(
				edit.setPolicy({ patch: { caps: { maxConcurrentAgents: 0 } } } as never, ctx),
				/maxConcurrentAgents/,
			);
			await assert.rejects(edit.setPolicy({ patch: { defaults: { profile: "extreme" } } } as never, ctx), /profile/);
			await assert.rejects(
				edit.setPolicy({ patch: { caps: { allowedProfiles: [] } } } as never, ctx),
				/allowedProfiles/,
			);
			await assert.rejects(
				edit.setPolicy({ patch: { caps: { verifierCap: "critical" } } } as never, ctx),
				/unknown field "verifierCap"/,
			);
		},
		context,
		{ principal: own },
	);
	assert.deepEqual((await shownAs(own)).policy, DEFAULT_POLICY);
});

it("shows the policy and switches to a viewer of Pi, who has no edit methods", async () => {
	const place = await seeded();
	const vic = await person(t, { name: "Vic", in: [place.pi], role: "viewer" }, context);
	assert.deepEqual(await shownAs(vic), { disabled: [], policy: DEFAULT_POLICY });
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(ConductorToolsKind.contract, { workspace: place.pi, thing: place.thing });
			assert.ok(withTicks(ref, "read") !== undefined, "the viewer reads the policy");
			assert.equal(withTicks(ref, "edit"), undefined, "the viewer has no Edit");
			assert.equal((ref as { setPolicy?: unknown }).setPolicy, undefined);
		},
		context,
		{ principal: vic },
	);
});
