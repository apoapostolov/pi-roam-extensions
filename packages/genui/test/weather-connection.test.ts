import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type ThingId } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { owner, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { fetchWeatherConnection, WeatherForecastKind, WeatherGeocodingKind } from "../weather-connection.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
for (const endpoint of ["geocoding", "forecast"] as const) {
	it(`${endpoint} declares its fixed endpoint and cancels an active denied run`, async () => {
		const admin = await mkdtemp(join(tmpdir(), "genui-weather-policy-"));
		const file = join(admin, "pi.json");
		await writeFile(file, JSON.stringify({ kinds: {} }));
		const server = await testServer({ plugins: [ROOT], admin: { folder: admin } }, context);
		const original = globalThis.fetch;
		const url =
			endpoint === "geocoding"
				? "https://geocoding-api.open-meteo.com/v1/search"
				: "https://api.open-meteo.com/v1/forecast";
		const kind = endpoint === "geocoding" ? WeatherGeocodingKind.name : WeatherForecastKind.name;
		let calls = 0;
		try {
			const me = await owner(server, context);
			const workspace = (await thingsStore(server.host, context)).pi;
			const by = { kind: "person" as const, person: me.person };
			const made = await server.host.root(async (ctx) => {
				const things = await ctx.get(Things, {});
				return endpoint === "geocoding"
					? makeThing(things, WeatherGeocodingKind, { workspace, name: "Geocoding", input: { endpoint }, by }, ctx)
					: makeThing(things, WeatherForecastKind, { workspace, name: "Forecast", input: { endpoint }, by }, ctx);
			}, context);
			const thing = made.thing as unknown as ThingId;
			globalThis.fetch = async (input, init) => {
				calls++;
				assert.equal(String(input), `${url}?name=Lisbon`);
				assert.equal(init?.redirect, "error");
				return new Response("ok");
			};
			await assert.rejects(() =>
				server.host.root((ctx) => fetchWeatherConnection(thing, endpoint, "https://example.com/", ctx), context),
			);
			const other = endpoint === "geocoding" ? "forecast" : "geocoding";
			const otherUrl =
				other === "geocoding"
					? "https://geocoding-api.open-meteo.com/v1/search"
					: "https://api.open-meteo.com/v1/forecast";
			await assert.rejects(() =>
				server.host.root((ctx) => fetchWeatherConnection(thing, other, otherUrl, ctx), context),
			);
			assert.equal(
				await (
					await server.host.root(
						(ctx) => fetchWeatherConnection(thing, endpoint, `${url}?name=Lisbon`, ctx),
						context,
					)
				).text(),
				"ok",
			);
			let started!: () => void;
			const running = new Promise<void>((resolve) => {
				started = resolve;
			});
			globalThis.fetch = async (_input, init) => {
				calls++;
				started();
				return await new Promise<Response>((_resolve, reject) =>
					init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true }),
				);
			};
			const refused = assert.rejects(
				server.host.root((ctx) => fetchWeatherConnection(thing, endpoint, url, ctx), context),
				/aborted/,
			);
			await running;
			await writeFile(file, JSON.stringify({ kinds: { [kind]: { deny: [{ url }] } } }));
			await server.apply(context);
			await refused;
			await assert.rejects(() =>
				server.host.root((ctx) => fetchWeatherConnection(thing, endpoint, url, ctx), context),
			);
			assert.equal(calls, 2);
		} finally {
			globalThis.fetch = original;
			await server.close(context);
			await rm(admin, { recursive: true, force: true });
		}
	});
}
