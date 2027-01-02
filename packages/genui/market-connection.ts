// An unseeded connection per ticker. The committed runs fact is the exact ticker path, not the Yahoo prefix.
import {
	type Ctx,
	eq,
	type FacetHost,
	invalid,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	str,
	type ThingId,
	until,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { policyRefusal, runBlock, ThingBlocks, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { MARKET_CHART_URL, MarketConnectionInput, MarketConnectionKind } from "./connection-contract.ts";
import { isSymbol, type MarketPeriod, PERIODS } from "./market.ts";
import { USER_AGENT } from "./photos-net.ts";
import { genuiPlugin } from "./plugin.ts";

const Rows = genuiPlugin.table("market-connections", {
	version: 1,
	columns: { thing: str(), symbol: str() },
	key: ["thing"],
});
const MarketRow = obj({ thing: str(), symbol: str() });
export const MarketConnectionStore = genuiPlugin.local("market-connection-store", {
	version: 1,
	params: {},
	members: {
		rows: queries(MarketRow, { one: obj({ thing: str() }) }),
		get: method(obj({ thing: str() }), str()),
		set: method(MarketRow, nul()),
		remove: method(obj({ thing: str() }), nul()),
	},
});
export function marketTarget(symbol: string): string {
	if (!isSymbol(symbol) || symbol !== symbol.toUpperCase()) throw invalid("args", "genui: invalid market ticker");
	return MARKET_CHART_URL + encodeURIComponent(symbol);
}
const runsOf = ({ symbol }: { symbol: string }) => ({ kind: "url" as const, url: marketTarget(symbol) });

export function serveMarketConnections(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(MarketConnectionStore, (_params, self) => {
		const rows = self.table(Rows);
		return {
			rows: self.queries(
				rows,
				{ map: ({ thing, symbol }) => ({ thing, symbol }), reads: ["thing", "symbol"] },
				{ one: ({ thing }: { thing: string }) => query(Rows).where((row) => eq(row.thing, thing)) },
			),
			get: async ({ thing }, ctx) => (await self.tx((tx) => tx.get(rows, { thing }), ctx))?.symbol ?? "",
			set: async ({ thing, symbol }, ctx) => {
				await self.tx((tx) => {
					tx.put(rows, { thing, symbol });
				}, ctx);
				return null;
			},
			remove: async ({ thing }, ctx) => {
				await self.tx((tx) => {
					tx.delete(rows, { thing });
				}, ctx);
				return null;
			},
		};
	});
	thingServer(host, MarketConnectionKind, {
		policy: {
			restrict: {
				runs: {
					prepared: MarketConnectionInput,
					prepare: async ({ symbol }) => {
						const clean = symbol.trim().toUpperCase();
						marketTarget(clean);
						return { symbol: clean };
					},
					runsOf,
					recover: async (thing, ctx) => {
						const things = await ctx.get(Things, {});
						if ((await things.judgedRow({ thing }, ctx)) === null) return;
						const symbol = await (await ctx.get(MarketConnectionStore, {})).get({ thing }, ctx);
						if (symbol === "") return;
						const { token } = await things.markRuns({ thing }, ctx);
						await things.settleRuns({ thing, token, current: { kind: "known", runs: runsOf({ symbol }) } }, ctx);
					},
				},
			},
		},
		making: async ({ thing, prepared }, ctx) => {
			if (prepared === undefined) throw invalid("args", "genui: market ticker is not prepared");
			marketTarget(prepared.symbol);
			await (await ctx.get(MarketConnectionStore, {})).set({ thing, ...prepared }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(MarketConnectionStore, {})).remove({ thing }, ctx);
		},
		implement: ({ thing, self }) => {
			const store = self.get(MarketConnectionStore, {});
			const row = self.liveQuery(store.rows.one, { thing }, { first: 1 });
			const symbol = self.derive([row], ([{ rows }]) => rows[0]?.symbol ?? "");
			return {
				symbol: () => symbol,
				endpoint: () => self.derive([symbol], ([value]) => (value === "" ? "" : marketTarget(value))),
			};
		},
	});
}

export async function checkMarketConnection(thing: ThingId, symbol: string, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const runs = runsOf({ symbol });
	const blocks = await ctx.get(ThingBlocks, { thing, kind: MarketConnectionKind.name });
	const block = runBlock(blocks.judged.value, runs);
	if (block !== undefined) throw policyRefusal(MarketConnectionKind.name, block);
}

/** Checks the exact target before and during the request, and rejects redirects. */
export async function fetchMarketConnection(
	thing: ThingId,
	symbol: string,
	range: MarketPeriod,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Response> {
	const runs = runsOf({ symbol });
	const blocks = await ctx.get(ThingBlocks, { thing, kind: MarketConnectionKind.name });
	const check = () => {
		const block = runBlock(blocks.judged.value, runs);
		if (block !== undefined) throw policyRefusal(MarketConnectionKind.name, block);
	};
	check();
	const watch = withCancel(ctx);
	const abort = new AbortController();
	const timeout = setTimeout(() => abort.abort(), 8000);
	const cancel = () => abort.abort();
	ctx.abortSignal?.addEventListener("abort", cancel, { once: true });
	if (ctx.abortSignal?.aborted) abort.abort();
	const changed = until(blocks.judged, (judged) => runBlock(judged, runs) !== undefined, watch.context)
		.then(() => abort.abort())
		.catch(() => abort.abort());
	try {
		const target = new URL(runs.url);
		target.searchParams.set("range", PERIODS[range].range);
		target.searchParams.set("interval", PERIODS[range].interval);
		const response = await fetch(target.href, {
			signal: abort.signal,
			redirect: "error",
			headers: { Accept: "application/json", "User-Agent": USER_AGENT },
		});
		const body = await response.text();
		check();
		return new Response(body, {
			status: response.status,
			statusText: response.statusText,
			headers: response.headers,
		});
	} finally {
		watch.cancel();
		clearTimeout(timeout);
		ctx.abortSignal?.removeEventListener("abort", cancel);
		await changed;
	}
}
