// The tools kind's server side: the seeded thing starts with both switches on and the default settings; Edit's
// `setSetting` changes one setting at a time and keeps the others and the switches (`switchTool`); Read gives the
// settings to a viewer, who has no `setSetting`.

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
import {
	ASK_NEXT_SETTINGS_DEFAULTS,
	type AskNextSettingName,
	type AskNextSettings,
	AskNextToolsKind,
} from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
});
afterEach(async () => {
	await t?.close(context);
});

/** Where the seeded thing lives and its id. */
type Seeded = { readonly pi: WorkspaceId; readonly thing: ThingId };

/** The seeded thing's state as `principal` reads it. */
async function shownAs(principal: PiRoamPrincipal): Promise<AskNextSettings & { disabled: readonly string[] }> {
	return t.host.root(
		async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const one = await ctx.get(OneThing, { kind: AskNextToolsKind.name });
			const ref = await ctx.get(AskNextToolsKind.contract, { workspace: pi, thing: one.thing.value });
			const shown = ref as unknown as Record<"disabled" | AskNextSettingName, { readonly value: unknown }>;
			return {
				disabled: [...(shown.disabled.value as readonly string[])],
				recommended: shown.recommended.value as boolean,
				risky: shown.risky.value as boolean,
				askOther: shown.askOther.value as boolean,
				askComments: shown.askComments.value as boolean,
				askRephrase: shown.askRephrase.value as boolean,
				proceed: shown.proceed.value as boolean,
			};
		},
		context,
		{ principal },
	);
}

/** Pi's id and the seeded thing's id, read as the owner. */
async function seeded(): Promise<Seeded> {
	const own = await owner(t, context);
	return t.host.root(
		async (ctx) => {
			const pi = await (await ctx.get(Things, {})).pi({}, ctx);
			const one = await ctx.get(OneThing, { kind: AskNextToolsKind.name });
			return { pi, thing: one.thing.value };
		},
		context,
		{ principal: own },
	);
}

it("seeds one thing with both switches on and the default settings", async () => {
	const own = await owner(t, context);
	assert.deepEqual(await shownAs(own), { disabled: [], ...ASK_NEXT_SETTINGS_DEFAULTS });
});

it("changes one setting at a time with Edit, keeping the others and the switches", async () => {
	const own = await owner(t, context);
	const place = await seeded();
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(AskNextToolsKind.contract, { workspace: place.pi, thing: place.thing });
			const edit = withTicks(ref, "edit");
			assert.ok(edit !== undefined, "the owner may edit in Pi");
			const { proceed: _proceed, ...fiveDefaults } = ASK_NEXT_SETTINGS_DEFAULTS;
			const after = await edit.setSetting({ name: "risky", on: true }, ctx);
			assert.deepEqual(after, { ...fiveDefaults, risky: true });
			await edit.setSetting({ name: "askComments", on: false }, ctx);
			assert.equal(await edit.setProceed({ on: false }, ctx), false);
			const off = await edit.switchTool({ tool: "artifacts", on: false }, ctx);
			assert.deepEqual(off, ["artifacts"]);
			const alsoAsk = await edit.switchTool({ tool: "ask", on: false }, ctx);
			assert.deepEqual(alsoAsk, ["ask", "artifacts"]);
		},
		context,
		{ principal: own },
	);
	assert.deepEqual(await shownAs(own), {
		disabled: ["ask", "artifacts"],
		...ASK_NEXT_SETTINGS_DEFAULTS,
		risky: true,
		askComments: false,
		proceed: false,
	});
});

it("shows the settings to a viewer of Pi, who has no setSetting", async () => {
	const place = await seeded();
	const vic = await person(t, { name: "Vic", in: [place.pi], role: "viewer" }, context);
	assert.deepEqual(await shownAs(vic), { disabled: [], ...ASK_NEXT_SETTINGS_DEFAULTS });
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(AskNextToolsKind.contract, { workspace: place.pi, thing: place.thing });
			assert.ok(withTicks(ref, "read") !== undefined, "the viewer reads the settings");
			assert.equal(withTicks(ref, "edit"), undefined, "the viewer has no Edit");
			assert.equal((ref as { setSetting?: unknown }).setSetting, undefined);
		},
		context,
		{ principal: vic },
	);
});
