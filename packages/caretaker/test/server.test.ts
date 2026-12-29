// The caretaker settings thing on the server: one seeded configuration thing in Pi with automatic cleanup off and a
// 30-day age, written through its Edit tick, refusing an age that is not one of the offered days.

import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, until, withTicks } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { owner, testServer } from "@earendil-works/pi-roam/v1/testing";
import { CaretakerSettingsKind } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The stored values, as the thing's reference answers them. */
type Shown = {
	readonly enabled: { readonly value: boolean };
	readonly days: { readonly value: number };
};

it("seeds the caretaker settings in Pi off with a 30-day age and writes them", async () => {
	const server = await testServer({ plugins: [ROOT] }, context);
	try {
		const principal = await owner(server, context);
		const read = () =>
			server.host.root(
				async (ctx) => {
					const one = await ctx.get(OneThing, { kind: CaretakerSettingsKind.name });
					const thing = await until(one.thing, (value) => value !== "", ctx);
					one.release();
					const ref = await ctx.get(CaretakerSettingsKind.contract, { workspace: PI_WORKSPACE, thing });
					const shown = ref as unknown as Shown;
					return { enabled: shown.enabled.value, days: shown.days.value };
				},
				context,
				{ principal },
			);
		assert.deepEqual(await read(), { enabled: false, days: 30 });
		await server.host.root(
			async (ctx) => {
				const one = await ctx.get(OneThing, { kind: CaretakerSettingsKind.name });
				const thing = await until(one.thing, (value) => value !== "", ctx);
				one.release();
				const ref = await ctx.get(CaretakerSettingsKind.contract, { workspace: PI_WORKSPACE, thing });
				const edit = withTicks(ref, "edit");
				assert.ok(edit !== undefined);
				await edit.setEnabled({ enabled: true }, ctx);
				await edit.setDays({ days: 90 }, ctx);
			},
			context,
			{ principal },
		);
		assert.deepEqual(await read(), { enabled: true, days: 90 });
		// An age outside the offered days is refused before it is stored.
		await assert.rejects(
			server.host.root(
				async (ctx) => {
					const one = await ctx.get(OneThing, { kind: CaretakerSettingsKind.name });
					const thing = await until(one.thing, (value) => value !== "", ctx);
					one.release();
					const ref = await ctx.get(CaretakerSettingsKind.contract, { workspace: PI_WORKSPACE, thing });
					const edit = withTicks(ref, "edit");
					assert.ok(edit !== undefined);
					await edit.setDays({ days: 5 as never }, ctx);
				},
				context,
				{ principal },
			),
		);
		assert.deepEqual(await read(), { enabled: true, days: 90 });
	} finally {
		await server.close(context);
	}
});
