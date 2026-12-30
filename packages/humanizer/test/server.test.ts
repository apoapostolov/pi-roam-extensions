// The server side: the seeded writing settings thing starts at the defaults, Edit's setters change one field at a time
// and keep the others, the owner switches a tool off, and a viewer of Pi reads the settings with no setters.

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
import { HumanizerSettingsKind, HumanizerToolsKind } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
});
afterEach(async () => {
	await t?.close(context);
});

type Seeded = { readonly pi: WorkspaceId; readonly thing: ThingId };

type SettingsShown = {
	context: string;
	proseEmDash: boolean;
	bannedWords: readonly string[];
	off: readonly string[];
	exceptions: { rule: string; globs: readonly string[] }[];
};

/** The seeded settings thing's state as `principal` reads it. */
async function shownAs(principal: PiRoamPrincipal): Promise<SettingsShown> {
	return t.host.root(
		async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const one = await ctx.get(OneThing, { kind: HumanizerSettingsKind.name });
			const ref = await ctx.get(HumanizerSettingsKind.contract, { workspace: pi, thing: one.thing.value });
			const shown = ref as unknown as Record<keyof SettingsShown, { readonly value: unknown }>;
			return {
				context: String(shown.context.value),
				proseEmDash: Boolean(shown.proseEmDash.value),
				bannedWords: [...(shown.bannedWords.value as readonly string[])],
				off: [...(shown.off.value as readonly string[])],
				exceptions: (shown.exceptions.value as { rule: string; globs: readonly string[] }[]).map((row) => ({
					rule: row.rule,
					globs: [...row.globs],
				})),
			};
		},
		context,
		{ principal },
	);
}

const DEFAULTS: SettingsShown = {
	context: "auto",
	proseEmDash: false,
	bannedWords: [],
	off: [],
	exceptions: [],
};

/** Pi's id and the seeded settings thing's id, read as the owner. */
async function seeded(): Promise<Seeded> {
	const own = await owner(t, context);
	return t.host.root(
		async (ctx) => {
			const pi = await (await ctx.get(Things, {})).pi({}, ctx);
			const one = await ctx.get(OneThing, { kind: HumanizerSettingsKind.name });
			return { pi, thing: one.thing.value };
		},
		context,
		{ principal: own },
	);
}

it("seeds one settings thing with the defaults: auto register, prose em dashes left alone, nothing off, no exceptions", async () => {
	const own = await owner(t, context);
	assert.deepEqual(await shownAs(own), DEFAULTS);
});

it("changes one field at a time with Edit, keeping the rest, and switches a tool off", async () => {
	const own = await owner(t, context);
	const place = await seeded();
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(HumanizerSettingsKind.contract, { workspace: place.pi, thing: place.thing });
			const edit = withTicks(ref, "edit");
			assert.ok(edit !== undefined, "the owner may edit in Pi");
			assert.equal(await edit.setContext({ context: "docs" }, ctx), "docs");
			assert.equal(await edit.setProseEmDash({ on: true }, ctx), true);
			assert.deepEqual(await edit.setBannedWords({ words: [" leverage ", "", "seamless"] }, ctx), [
				"leverage",
				"seamless",
			]);
			assert.deepEqual(await edit.setOff({ rules: [" Tier1a ", "hedges", "tier1a"] }, ctx), ["tier1a", "hedges"]);
			assert.deepEqual(
				await edit.setExceptions(
					{
						rows: [
							{ rule: "bold_lead_bullets", globs: [" CHANGELOG.md "] },
							{ rule: "all", globs: [] },
						],
					},
					ctx,
				),
				[{ rule: "bold_lead_bullets", globs: ["changelog.md"] }],
				"a row without a glob, or with no globs, is dropped and globs are trimmed and lower-cased",
			);
			return null;
		},
		context,
		{ principal: own },
	);
	assert.deepEqual(await shownAs(own), {
		context: "docs",
		proseEmDash: true,
		bannedWords: ["leverage", "seamless"],
		off: ["tier1a", "hedges"],
		exceptions: [{ rule: "bold_lead_bullets", globs: ["changelog.md"] }],
	});

	const off = await t.host.root(
		async (ctx) => {
			const one = await ctx.get(OneThing, { kind: HumanizerToolsKind.name });
			const ref = await ctx.get(HumanizerToolsKind.contract, { workspace: place.pi, thing: one.thing.value });
			assert.ok(ref.switchTool !== undefined, "the owner may switch Humanizer");
			return ref.switchTool({ tool: "plan", on: false }, ctx);
		},
		context,
		{ principal: own },
	);
	assert.deepEqual(off, ["plan"], "the switches kind starts with both tools on");
});

it("shows the settings to a viewer of Pi, who has no setters", async () => {
	const place = await seeded();
	const vic = await person(t, { name: "Vic", in: [place.pi], role: "viewer" }, context);
	assert.deepEqual(await shownAs(vic), DEFAULTS);
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(HumanizerSettingsKind.contract, { workspace: place.pi, thing: place.thing });
			assert.ok(withTicks(ref, "read") !== undefined, "the viewer reads the settings");
			assert.equal(withTicks(ref, "edit"), undefined, "the viewer has no Edit");
			const plain = ref as unknown as { setContext?: unknown; setBannedWords?: unknown };
			assert.equal(plain.setContext, undefined);
			assert.equal(plain.setBannedWords, undefined);
			return null;
		},
		context,
		{ principal: vic },
	);
});
