// The updates from 0.1.0 and 0.1.1 on the same data: what the owner had set stays, and the plugin's own reminder of 0.1.0
// hands off by itself. And back: the earlier version reads what this one wrote.

import assert from "node:assert/strict";
import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, idOf, type SessionId, until, withTicks } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { owner, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { ReminderKind, type Settings } from "../contract.ts";
import { thisPlugin } from "../plugin.ts";
import { OldKind } from "./old-0.1.0.ts";
import { OldKind as OldKind011 } from "./old-0.1.1.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const manifest = { name: thisPlugin.name, title: "Reminder", description: "As it was." };
const SET = { on: false, largeFirst: 300_000, smallStep: 20_000 };

type Kind = typeof ReminderKind | typeof OldKind | typeof OldKind011;

/** Another reminder in a project, made by an agent: no owner chose anything in it. */
const nearer = (t: TestServer, Kind: Kind, folder: string) =>
	t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "agent", session: "s1" as SessionId } as const;
		const pi = await things.pi({}, ctx);
		const { workspace } = await makeWorkspace(
			things,
			Project,
			{ workspace: pi, name: "Away", input: { folder: folder as never }, by: { kind: "manual" } },
			ctx,
		);
		const made = await makeThing(
			things,
			Kind as typeof ReminderKind,
			{ workspace, name: "Nearer", input: {}, by },
			ctx,
		);
		return { workspace, thing: made.thing };
	}, context);

/** The settings of a reminder of `t`, the seeded one or `which`, after `change`; its owner makes it. */
async function changed(t: TestServer, Kind: Kind, change: object, which?: { workspace: string; thing: string }) {
	return t.host.root(
		async (ctx) => {
			const one = await ctx.get(OneThing, { kind: Kind.name });
			const thing = which?.thing ?? (await until(one.thing, (id) => id !== "", within("the reminder", ctx)));
			const workspace = (which?.workspace as never) ?? (await (await ctx.get(Things, {})).pi({}, ctx));
			const ref = await ctx.get(Kind.contract as typeof ReminderKind.contract, {
				workspace,
				thing: idOf(Kind as typeof ReminderKind, { thing: thing as never, kind: Kind.name })!,
			});
			const edit = withTicks(ref, "edit")!;
			if (Object.keys(change).length > 0) await edit.set(change, ctx);
			const now = await until(edit.settings, (now) => now.on === (which !== undefined), within("its settings", ctx));
			return [thing, now] as const;
		},
		context,
		{ principal: await owner(t, context) },
	);
}

for (const [version, Old, set] of [
	["0.1.0", OldKind, SET],
	["0.1.1", OldKind011, { ...SET, handoff: "self" }],
] as const)
	it(`keeps what was set in ${version}, and goes back to it`, async () => {
		const old = await mkdtemp(join(tmpdir(), "old-"));
		let t: TestServer | undefined;
		try {
			await copyFile(join(ROOT, `test/old-${version}.ts`), join(old, "server.ts"));
			// 0.1.1 stands on it.
			if (version === "0.1.1") await copyFile(join(ROOT, "test/old-0.1.0.ts"), join(old, "old-0.1.0.ts"));
			await writeFile(join(old, "plugin.json"), JSON.stringify({ ...manifest, version }));
			const first = await testServer({ plugins: [old] }, context);
			t = first;
			const start = async (root: string) => {
				await t!.stop(context);
				t = await testServer({ plugins: [root], dataDir: first.dataDir }, context);
				return t;
			};
			/** As the version before keeps them. */
			const as = (settings: Settings) => {
				const { handoff: _, ...marks } = settings;
				return version === "0.1.0" ? marks : settings;
			};
			const kept: Settings = {
				on: false,
				largeFirst: 300_000,
				largeStep: 50_000,
				smallFirst: 190_000,
				smallStep: 20_000,
				handoff: "self",
			};
			const [thing, was] = await changed(first, Old, set);
			assert.deepEqual(was, as(kept));
			const other = await nearer(first, Old, old);
			const now = await start(ROOT);
			assert.deepEqual(await changed(now, ReminderKind, {}), [thing, kept]);
			assert.equal((await changed(now, ReminderKind, {}, other))[1].handoff, "ask");
			// A change of every kind, back, one there, and here again.
			const changes = { ...kept, handoff: "ask", smallFirst: 170_000 } as const;
			await changed(now, ReminderKind, { handoff: "ask", smallFirst: 170_000 });
			const back = await start(old);
			assert.deepEqual((await changed(back, Old, {}))[1], as(changes));
			await changed(back, Old, { largeStep: 100_000 });
			assert.deepEqual(back.errors, []);
			const again = await start(ROOT);
			assert.deepEqual((await changed(again, ReminderKind, {}))[1], { ...changes, largeStep: 100_000 });
			assert.deepEqual(again.errors, []);
		} finally {
			await t?.close(context);
			await rm(old, { recursive: true, force: true });
		}
	});
