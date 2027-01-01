// The drag-to-move settings thing on the server: one seeded configuration thing in Pi with Move without confirmation
// off, written through its Edit tick.

import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type ThingId,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { owner, type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { DragToMoveSettingsKind } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The seeded settings thing's id in Pi, once its seed ran. */
async function seededThing(ctx: Ctx<PiRoamPrincipal>): Promise<ThingId> {
	const one = await ctx.get(OneThing, { kind: DragToMoveSettingsKind.name });
	try {
		return await until(one.thing, (value) => value !== "", ctx);
	} finally {
		one.release();
	}
}

/** The seeded settings thing's reference in Pi. */
async function settingsRef(ctx: Ctx<PiRoamPrincipal>) {
	return ctx.get(DragToMoveSettingsKind.contract, { workspace: PI_WORKSPACE, thing: await seededThing(ctx) });
}

/** Runs fn as principal against the seeded settings thing. */
function as<T>(server: TestServer, principal: PiRoamPrincipal, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) {
	return server.host.root(fn, context, { principal });
}

it("seeds the drag-to-move settings in Pi with Move without confirmation off, and writes it", async () => {
	const server = await testServer({ plugins: [ROOT] }, context);
	try {
		const principal = await owner(server, context);
		const read = () =>
			as(server, principal, async (ctx) => {
				const shown = (await settingsRef(ctx)) as unknown as { skipConfirm: { readonly value: boolean } };
				return shown.skipConfirm.value;
			});
		assert.equal(await read(), false);
		await as(server, principal, async (ctx) => {
			const edit = withTicks(await settingsRef(ctx), "edit");
			assert.ok(edit !== undefined);
			await edit.setSkipConfirm({ skipConfirm: true }, ctx);
		});
		assert.equal(await read(), true);
		await as(server, principal, async (ctx) => {
			const edit = withTicks(await settingsRef(ctx), "edit");
			assert.ok(edit !== undefined);
			await edit.setSkipConfirm({ skipConfirm: false }, ctx);
		});
		assert.equal(await read(), false);
	} finally {
		await server.close(context);
	}
});
