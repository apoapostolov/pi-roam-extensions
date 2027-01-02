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
import { MarketConnectionKind } from "../connection-contract.ts";
import { GenuiToolsKind } from "../contract.ts";
import { fetchMarketConnection } from "../market-connection.ts";
import { GENUI_BOARDS, GENUI_DASHBOARD, GENUI_MARKET_HISTORY } from "../names.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const original = globalThis.fetch;
const asked: string[] = [];
let t: TestServer;
let h: TestHarness;
let admin: string;
let pi: WorkspaceId;
beforeEach(async () => {
	asked.length = 0;
	admin = await mkdtemp(join(tmpdir(), "genui-market-"));
	await writeFile(join(admin, "pi.json"), JSON.stringify({ kinds: {} }));
	globalThis.fetch = async (input, init) => {
		const url = String(input);
		asked.push(url);
		assert.equal(init?.redirect, "error");
		const target = new URL(url);
		assert.equal(target.origin, "https://query1.finance.yahoo.com");
		const symbol = decodeURIComponent(target.pathname.split("/").at(-1)!);
		return new Response(
			JSON.stringify({
				chart: {
					result: [
						{
							meta: { symbol, shortName: `${symbol} company`, currency: "USD", regularMarketPrice: 190 },
							timestamp: [1704153600, 1704326400],
							indicators: { quote: [{ close: [180, 190] }] },
						},
					],
				},
			}),
		);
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
async function make(symbol: string, workspace: WorkspaceId = pi): Promise<ThingId> {
	const me = await owner(t, context);
	const made = await t.host.root(
		async (ctx) =>
			makeThing(
				await ctx.get(Things, {}),
				MarketConnectionKind,
				{ workspace, name: `Market ${symbol}`, input: { symbol }, by: { kind: "person", person: me.person } },
				ctx,
			),
		context,
	);
	return made.thing as unknown as ThingId;
}
async function call(code: string): Promise<string> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done")]),
	]);
	assert.equal((await h.ask("Market prices", context)).status, "done");
	const result = h.results().at(-1)!;
	assert.equal(result.isError, false, result.text);
	return result.text;
}
const history = (symbols: string) =>
	`return await tools.${GENUI_MARKET_HISTORY}({ symbols: ${JSON.stringify(symbols)}, range: "1mo" });`;
it("missing ticker refuses without a request", async () => {
	assert.match(await call(history("AAPL")), /AAPL are unavailable/);
	assert.deepEqual(asked, []);
});
it("configured ticker produces market history and Today stock sections", async () => {
	await make("aapl");
	assert.match(await call(history("AAPL")), /AAPL company/);
	const result = await call(
		`const d = await tools.${GENUI_DASHBOARD}({ today: true, symbols: "AAPL" }); return await tools.${GENUI_BOARDS}({ action: "get", id: d.id });`,
	);
	assert.match(result, /AAPL company 190/);
	assert.equal(asked.length, 2);
	for (const url of asked) {
		assert.equal(new URL(url).pathname, "/v8/finance/chart/AAPL");
		assert.equal(new URL(url).searchParams.get("range"), "1mo");
	}
});
it("actual ticker policy denial blocks AAPL but admits a different target", async () => {
	await make("AAPL");
	await make("MSFT");
	await writeFile(
		join(admin, "pi.json"),
		JSON.stringify({
			kinds: {
				"apo.genui.market-connection": {
					deny: [{ url: "https://query1.finance.yahoo.com/v8/finance/chart/AAPL" }],
				},
			},
		}),
	);
	await t.apply(context);
	const result = await call(history("AAPL MSFT"));
	assert.match(result, /AAPL are unavailable/);
	assert.match(result, /MSFT company/);
	assert.deepEqual(
		asked.map((url) => new URL(url).pathname),
		["/v8/finance/chart/MSFT"],
	);
});
it("a nearer blocked ticker shadows the allowed ancestor; other tickers remain usable", async () => {
	await make("AAPL");
	const near = await make("AAPL", h.workspace);
	await make("MSFT");
	await t.host.root(async (ctx) => (await ctx.get(Things, {})).markRuns({ thing: near }, ctx), context);
	const result = await call(history("AAPL MSFT"));
	assert.match(result, /AAPL are unavailable/);
	assert.match(result, /MSFT company/);
	assert.deepEqual(
		asked.map((url) => new URL(url).pathname),
		["/v8/finance/chart/MSFT"],
	);
});
it("ambiguous nearest ticker refuses; a different ticker is not ambiguous", async () => {
	await make("AAPL", h.workspace);
	await make("AAPL", h.workspace);
	await make("MSFT", h.workspace);
	const result = await call(history("AAPL MSFT"));
	assert.match(result, /AAPL are unavailable/);
	assert.match(result, /MSFT company/);
	assert.equal(asked.length, 1);
});
it("a connection cannot be reused for a different actual target", async () => {
	const aapl = await make("AAPL");
	await assert.rejects(() => t.host.root((ctx) => fetchMarketConnection(aapl, "MSFT", "1mo", ctx), context));
	assert.deepEqual(asked, []);
});
it("rejects unsafe symbols at provisioning", async () => {
	await assert.rejects(() => make("../MSFT"));
	await assert.rejects(() => make("AAPL/anything"));
	assert.deepEqual(asked, []);
});

it("policy revocation cancels the active ticker request", async () => {
	const thing = await make("AAPL");
	let started!: () => void;
	const running = new Promise<void>((resolve) => {
		started = resolve;
	});
	globalThis.fetch = async (input, init) => {
		asked.push(String(input));
		started();
		return await new Promise<Response>((_resolve, reject) =>
			init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true }),
		);
	};
	const stopped = assert.rejects(
		t.host.root((ctx) => fetchMarketConnection(thing, "AAPL", "1mo", ctx), context),
		/aborted/,
	);
	await running;
	await writeFile(
		join(admin, "pi.json"),
		JSON.stringify({
			kinds: {
				"apo.genui.market-connection": {
					deny: [{ url: "https://query1.finance.yahoo.com/v8/finance/chart/AAPL" }],
				},
			},
		}),
	);
	await t.apply(context);
	await stopped;
	await assert.rejects(() => t.host.root((ctx) => fetchMarketConnection(thing, "AAPL", "1mo", ctx), context));
	assert.equal(asked.length, 1);
});

it("uses the canonical encoded target for an index ticker", async () => {
	await make("^gspc");
	const result = await call(history("^GSPC"));
	assert.match(result, /GSPC company/);
	assert.equal(new URL(asked[0]!).pathname, "/v8/finance/chart/%5EGSPC");
});

it("reports a provider failure without disabling the other requested ticker", async () => {
	await make("AAPL");
	await make("MSFT");
	const fake = globalThis.fetch;
	globalThis.fetch = async (input, init) => {
		if (String(input).includes("/AAPL?")) {
			asked.push(String(input));
			throw new Error("offline");
		}
		return fake(input, init);
	};
	const result = await call(history("AAPL MSFT"));
	assert.match(result, /AAPL.*market service did not answer/);
	assert.match(result, /MSFT company/);
	assert.equal(asked.length, 2);
});

it("Today shows an unavailable ticker when its actual target is denied, without a request", async () => {
	await make("AAPL");
	await writeFile(
		join(admin, "pi.json"),
		JSON.stringify({
			kinds: {
				"apo.genui.market-connection": {
					deny: [{ url: "https://query1.finance.yahoo.com/v8/finance/chart/AAPL" }],
				},
			},
		}),
	);
	await t.apply(context);
	const result = await call(
		`const d = await tools.${GENUI_DASHBOARD}({ today: true, symbols: "AAPL" }); return await tools.${GENUI_BOARDS}({ action: "get", id: d.id });`,
	);
	assert.match(result, /AAPL are unavailable/);
	assert.match(result, /Machine/);
	assert.deepEqual(asked, []);
});
