// The caretaker settings thing on the server: one seeded configuration thing in Pi with automatic cleanup off, a
// 30-day age and Pi Roam's own send keys, written through its Edit tick, refusing values outside the offered ones.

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
import { CaretakerSettingsKind } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The stored values, as the thing's reference answers them. */
type Shown = {
	readonly enabled: { readonly value: boolean };
	readonly days: { readonly value: number };
	readonly sendKeys: { readonly value: string };
};

/** The seeded settings thing's id in Pi, once its seed ran. */
async function seededThing(ctx: Ctx<PiRoamPrincipal>): Promise<ThingId> {
	const one = await ctx.get(OneThing, { kind: CaretakerSettingsKind.name });
	try {
		return await until(one.thing, (value) => value !== "", ctx);
	} finally {
		one.release();
	}
}

/** The seeded settings thing's reference in Pi. */
async function settingsRef(ctx: Ctx<PiRoamPrincipal>) {
	return ctx.get(CaretakerSettingsKind.contract, { workspace: PI_WORKSPACE, thing: await seededThing(ctx) });
}

/** Runs `fn` as `principal` against the seeded settings thing. */
function as<T>(server: TestServer, principal: PiRoamPrincipal, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) {
	return server.host.root(fn, context, { principal });
}

it("seeds the caretaker settings in Pi with the defaults and writes them", async () => {
	const server = await testServer({ plugins: [ROOT] }, context);
	try {
		const principal = await owner(server, context);
		const read = () =>
			as(server, principal, async (ctx) => {
				const shown = (await settingsRef(ctx)) as unknown as Shown;
				return { enabled: shown.enabled.value, days: shown.days.value, sendKeys: shown.sendKeys.value };
			});
		assert.deepEqual(await read(), { enabled: false, days: 30, sendKeys: "default" });
		await as(server, principal, async (ctx) => {
			const edit = withTicks(await settingsRef(ctx), "edit");
			assert.ok(edit !== undefined);
			await edit.setEnabled({ enabled: true }, ctx);
			await edit.setDays({ days: 90 }, ctx);
			await edit.setSendKeys({ sendKeys: "swapped" }, ctx);
		});
		assert.deepEqual(await read(), { enabled: true, days: 90, sendKeys: "swapped" });
		// Values outside the offered ones are refused before they are stored.
		await assert.rejects(
			as(server, principal, async (ctx) => {
				const edit = withTicks(await settingsRef(ctx), "edit");
				assert.ok(edit !== undefined);
				await edit.setDays({ days: 5 as never }, ctx);
			}),
		);
		await assert.rejects(
			as(server, principal, async (ctx) => {
				const edit = withTicks(await settingsRef(ctx), "edit");
				assert.ok(edit !== undefined);
				await edit.setSendKeys({ sendKeys: "else" as never }, ctx);
			}),
		);
		assert.deepEqual(await read(), { enabled: true, days: 90, sendKeys: "swapped" });
	} finally {
		await server.close(context);
	}
});
