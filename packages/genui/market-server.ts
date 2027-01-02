import {
	allow,
	constant,
	deny,
	type FacetHost,
	invalid,
	ManagedThingsList,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { MarketConnectionKind } from "./connection-contract.ts";
import { parseChart, periodFor } from "./market.ts";
import {
	checkMarketConnection,
	fetchMarketConnection,
	MarketConnectionStore,
	marketTarget,
} from "./market-connection.ts";
import { MarketSearch } from "./market-contract.ts";

export function serveMarketSearch(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		MarketSearch,
		(_params, principal, _admitted, self) => {
			if (principal.kind !== "worker") throw invalid("args", "genui: worker required");
			const connections = self.get(ManagedThingsList, {
				workspace: principal.session,
				kind: MarketConnectionKind.name,
				from: "",
			});
			return {
				find: async ({ symbol, range }, ctx) => {
					marketTarget(symbol);
					const watch = await connections.list.watch(ctx);
					let rows: typeof watch.value.rows;
					try {
						rows = watch.value.rows.filter((row) => !row.hidden);
					} finally {
						await watch.stop();
					}
					const matching: (typeof rows)[number][] = [];
					for (const row of rows) {
						const stored = await (await ctx.get(MarketConnectionStore, {})).get({ thing: row.thing }, ctx);
						// An incomplete identity cannot be skipped: it might shadow a matching ancestor.
						if (stored === "") throw invalid("args", "genui: a market connection has no ticker");
						if (stored === symbol) matching.push(row);
					}
					const nearest = matching.at(-1);
					if (nearest === undefined) throw invalid("args", `genui: no market connection for ${symbol}`);
					if (matching.filter((row) => row.level === nearest.level).length !== 1)
						throw invalid("args", `genui: ambiguous market connections for ${symbol}`);
					try {
						const response = await fetchMarketConnection(nearest.thing, symbol, periodFor(range), ctx);
						if (!response.ok) return `Couldn't get prices for ${symbol} just now (HTTP ${response.status}).`;
						return parseChart(await response.json(), symbol);
					} catch (error) {
						if (ctx.abortSignal?.aborted) throw error;
						await checkMarketConnection(nearest.thing, symbol, ctx);
						return `Couldn't get prices for ${symbol} just now (the market service did not answer).`;
					}
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "worker" ? allow({}) : deny("genui: market search is for a session's agents")),
		},
	);
}
