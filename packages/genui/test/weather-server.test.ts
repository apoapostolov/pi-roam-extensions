import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { GenuiToolsKind } from "../contract.ts";
import { GENUI_ASSISTANT, GENUI_BOARDS, GENUI_DASHBOARD } from "../names.ts";
import { WeatherForecastKind, WeatherGeocodingKind } from "../weather-connection.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const original = globalThis.fetch;
const asked: string[] = [];
let t: TestServer;
let h: TestHarness;
let admin: string;
let pi: WorkspaceId;

beforeEach(async () => {
	asked.length = 0;
	admin = await mkdtemp(join(tmpdir(), "genui-weather-"));
	await writeFile(join(admin, "pi.json"), JSON.stringify({ kinds: {} }));
	globalThis.fetch = async (input, init) => {
		const url = String(input);
		asked.push(url);
		assert.equal(init?.redirect, "error");
		if (url.startsWith("https://geocoding-api.open-meteo.com/v1/search?"))
			return new Response(JSON.stringify({ results: [{ latitude: 38.7, longitude: -9.1, name: "Lisbon" }] }));
		if (url.startsWith("https://api.open-meteo.com/v1/forecast?"))
			return new Response(
				JSON.stringify({
					current: { temperature_2m: 21, weather_code: 2 },
					daily: { temperature_2m_max: [24], temperature_2m_min: [13] },
				}),
			);
		throw new Error(`unexpected request ${url}`);
	};
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER], admin: { folder: admin } }, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
	const store = await thingsStore(t.host, context);
	pi = store.pi;
	const tools = (await store.placesIn(pi, context)).find((row) => row.kind === GenuiToolsKind.name)!;
	const principal = await owner(t, context);
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(GenuiToolsKind.contract, { workspace: pi, thing: tools.thing });
			try {
				await ref.setPreset!({ preset: "full" }, ctx);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal },
	);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		globalThis.fetch = original;
		await rm(admin, { recursive: true, force: true });
	}
});

async function make(endpoint: "geocoding" | "forecast", workspace: WorkspaceId): Promise<ThingId> {
	const me = await owner(t, context);
	const made = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person" as const, person: me.person };
		return endpoint === "geocoding"
			? makeThing(things, WeatherGeocodingKind, { workspace, name: "Geocoding", input: { endpoint }, by }, ctx)
			: makeThing(things, WeatherForecastKind, { workspace, name: "Forecast", input: { endpoint }, by }, ctx);
	}, context);
	return made.thing as unknown as ThingId;
}
async function dashboard(place = "Lisbon") {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code: `await tools.${GENUI_ASSISTANT}({ action: "add", title: "Pay invoice", pile: "bills" }); await tools.${GENUI_BOARDS}({ action: "save", title: "Project plan", blocks: [{ type: "text", text: "Plan" }], live: true }); const d = await tools.${GENUI_DASHBOARD}({ today: true, place: ${JSON.stringify(place)}, symbols: "AAPL" }); return await tools.${GENUI_BOARDS}({ action: "get", id: d.id });`,
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Done")]),
	]);
	assert.equal((await h.ask("Today", context)).status, "done");
	return h.results().at(-1)!;
}

it("runs both inherited Open-Meteo requests on the server", async () => {
	await make("geocoding", pi);
	await make("forecast", pi);
	const result = await dashboard();
	assert.equal(result.isError, false, result.text);
	assert.match(result.text, /Lisbon 21/);
	assert.equal(asked.length, 2);
	assert.equal(new URL(asked[0]!).searchParams.get("name"), "Lisbon");
	assert.equal(new URL(asked[1]!).searchParams.get("latitude"), "38.7");
});
function assertUnavailable(result: { isError: boolean; text: string }) {
	assert.equal(result.isError, false, result.text);
	assert.match(result.text, /Weather unavailable: check the weather connections and device policy/);
	assert.match(result.text, /Pay invoice/);
	assert.match(result.text, /Project plan/);
	assert.match(result.text, /Machine/);
	assert.match(result.text, /Market prices for AAPL are unavailable/);
}

it("missing connections show unavailable weather and preserve other sections without requests", async () => {
	await make("geocoding", pi);
	assertUnavailable(await dashboard());
	assert.deepEqual(asked, []);
});
it("refuses ambiguous nearest connections before either request", async () => {
	await make("geocoding", pi);
	await make("forecast", pi);
	await make("geocoding", h.workspace);
	await make("geocoding", h.workspace);
	assertUnavailable(await dashboard());
	assert.deepEqual(asked, []);
});
it("a blocked nearer endpoint shadows the allowed ancestor without blocking the dashboard", async () => {
	await make("geocoding", pi);
	await make("forecast", pi);
	const near = await make("forecast", h.workspace);
	await t.host.root(async (ctx) => (await ctx.get(Things, {})).markRuns({ thing: near }, ctx), context);
	assertUnavailable(await dashboard());
	assert.deepEqual(asked, []);
});
it("a valid nearer endpoint wins over a blocked ancestor", async () => {
	await make("geocoding", pi);
	const far = await make("forecast", pi);
	await make("forecast", h.workspace);
	await t.host.root(async (ctx) => (await ctx.get(Things, {})).markRuns({ thing: far }, ctx), context);
	assert.equal((await dashboard()).isError, false);
	assert.equal(asked.length, 2);
});
it("a denied forecast shows unavailable weather before geocoding", async () => {
	await make("geocoding", pi);
	await make("forecast", pi);
	await writeFile(
		join(admin, "pi.json"),
		JSON.stringify({
			kinds: { "apo.genui.weather-forecast": { deny: [{ url: "https://api.open-meteo.com/v1/forecast" }] } },
		}),
	);
	await t.apply(context);
	assertUnavailable(await dashboard());
	assert.deepEqual(asked, []);
});

it("does not require connections for Today without weather", async () => {
	const result = await dashboard("");
	assert.equal(result.isError, false, result.text);
	assert.deepEqual(asked, []);
});

it("does not start the forecast if its connection becomes blocked during geocoding", async () => {
	await make("geocoding", pi);
	const forecast = await make("forecast", pi);
	const fake = globalThis.fetch;
	globalThis.fetch = async (input, init) => {
		const answer = await fake(input, init);
		if (String(input).startsWith("https://geocoding-api.open-meteo.com/"))
			await t.host.root(async (ctx) => (await ctx.get(Things, {})).markRuns({ thing: forecast }, ctx), context);
		return answer;
	};
	assertUnavailable(await dashboard());
	assert.equal(asked.length, 1);
});
