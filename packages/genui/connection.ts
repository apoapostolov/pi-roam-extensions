// An unseeded, server-only connection to one plugin-owned endpoint.
import {
	type Ctx,
	constant,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	type ThingId,
	until,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { policyRefusal, runBlock, ThingBlocks, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { GenuiConnectionKind, WIKIMEDIA_URL, WikimediaInput } from "./connection-contract.ts";

export { GenuiConnectionKind } from "./connection-contract.ts";

import { SOURCE_TIMEOUT_MS, USER_AGENT } from "./photos-net.ts";

// A selector, not a URL supplied by a caller. The selected endpoint cannot change after make.
const endpoints = { wikimedia: WIKIMEDIA_URL } as const;
const runsOf = (prepared: { endpoint: keyof typeof endpoints }) => ({
	kind: "url" as const,
	url: endpoints[prepared.endpoint],
});

export function serveConnections(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, GenuiConnectionKind, {
		policy: {
			restrict: {
				runs: {
					prepared: WikimediaInput,
					prepare: async (input) => input,
					runsOf,
					recover: async (thing, ctx) => {
						const things = await ctx.get(Things, {});
						const row = await things.judgedRow({ thing }, ctx);
						if (row === null) return;
						const { token } = await things.markRuns({ thing }, ctx);
						await things.settleRuns(
							{ thing, token, current: { kind: "known", runs: runsOf({ endpoint: "wikimedia" }) } },
							ctx,
						);
					},
				},
			},
		},
		implement: () => ({ endpoint: () => constant(endpoints.wikimedia) }),
	});
}

/** Refuses a blocked connection before another provider is contacted. */
export async function checkConnection(thing: ThingId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const blocks = await ctx.get(ThingBlocks, { thing, kind: GenuiConnectionKind.name });
	const block = runBlock(blocks.judged.value, runsOf({ endpoint: "wikimedia" }));
	if (block !== undefined) throw policyRefusal(GenuiConnectionKind.name, block);
}

/** Fetches the fixed endpoint under its live judgement, cancelling if policy changes. */
export async function fetchConnection(
	thing: ThingId,
	ctx: Ctx<PiRoamPrincipal>,
	query?: string,
	signal?: AbortSignal,
): Promise<string> {
	const blocks = await ctx.get(ThingBlocks, { thing, kind: GenuiConnectionKind.name });
	const captured = runsOf({ endpoint: "wikimedia" });
	const check = () => {
		const block = runBlock(blocks.judged.value, captured);
		if (block !== undefined) throw policyRefusal(GenuiConnectionKind.name, block);
	};
	check();
	const watch = withCancel(ctx);
	const abort = new AbortController();
	const timeout = setTimeout(() => abort.abort(), SOURCE_TIMEOUT_MS);
	const cancel = () => abort.abort();
	ctx.abortSignal?.addEventListener("abort", cancel, { once: true });
	signal?.addEventListener("abort", cancel, { once: true });
	if (ctx.abortSignal?.aborted || signal?.aborted) abort.abort();
	const changed = until(blocks.judged, (judged) => runBlock(judged, captured) !== undefined, watch.context)
		.then(() => abort.abort())
		.catch(() => abort.abort());
	try {
		const target = new URL(captured.url);
		if (query !== undefined) {
			for (const [key, value] of Object.entries({
				action: "query",
				format: "json",
				formatversion: "2",
				generator: "search",
				gsrsearch: query,
				gsrnamespace: "6",
				gsrlimit: "12",
				prop: "imageinfo",
				iiprop: "url|extmetadata|mime",
				iiurlwidth: "1280",
			}))
				target.searchParams.set(key, value);
		}
		signal?.throwIfAborted();
		const response = await fetch(target.href, {
			signal: abort.signal,
			redirect: "error",
			headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
		});
		if (!response.ok) throw invalid("args", `genui: connection returned ${response.status}`);
		const text = await response.text();
		signal?.throwIfAborted();
		check();
		return text;
	} finally {
		watch.cancel();
		clearTimeout(timeout);
		ctx.abortSignal?.removeEventListener("abort", cancel);
		signal?.removeEventListener("abort", cancel);
		await changed;
	}
}
