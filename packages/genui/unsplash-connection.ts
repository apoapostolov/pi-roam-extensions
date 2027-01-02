// An unseeded connection to Unsplash's fixed photo-search endpoint.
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
import { UNSPLASH_URL, UnsplashConnectionKind, UnsplashInput } from "./connection-contract.ts";

export { UnsplashConnectionKind } from "./connection-contract.ts";

import { SOURCE_TIMEOUT_MS, USER_AGENT } from "./photos-net.ts";

const ENDPOINT = UNSPLASH_URL;
const runsOf = () => ({ kind: "url" as const, url: ENDPOINT });

export function serveUnsplashConnections(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, UnsplashConnectionKind, {
		policy: {
			restrict: {
				runs: {
					prepared: UnsplashInput,
					prepare: async (input) => input,
					runsOf,
					recover: async (thing, ctx) => {
						const things = await ctx.get(Things, {});
						if ((await things.judgedRow({ thing }, ctx)) === null) return;
						const { token } = await things.markRuns({ thing }, ctx);
						await things.settleRuns({ thing, token, current: { kind: "known", runs: runsOf() } }, ctx);
					},
				},
			},
		},
		implement: () => ({ endpoint: () => constant(ENDPOINT) }),
	});
}

/** Refuses a blocked connection before any provider is contacted. */
export async function checkUnsplashConnection(thing: ThingId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const blocks = await ctx.get(ThingBlocks, { thing, kind: UnsplashConnectionKind.name });
	const block = runBlock(blocks.judged.value, runsOf());
	if (block !== undefined) throw policyRefusal(UnsplashConnectionKind.name, block);
}

/** Makes a search only while its connection's live policy permits the fixed endpoint. */
export async function fetchUnsplashConnection(
	thing: ThingId,
	query: string,
	key: string,
	ctx: Ctx<PiRoamPrincipal>,
	signal?: AbortSignal,
): Promise<string> {
	const blocks = await ctx.get(ThingBlocks, { thing, kind: UnsplashConnectionKind.name });
	const check = () => {
		const block = runBlock(blocks.judged.value, runsOf());
		if (block !== undefined) throw policyRefusal(UnsplashConnectionKind.name, block);
	};
	check();
	const watch = withCancel(ctx);
	const abort = new AbortController();
	const timeout = setTimeout(() => abort.abort(), SOURCE_TIMEOUT_MS);
	const cancel = () => abort.abort();
	ctx.abortSignal?.addEventListener("abort", cancel, { once: true });
	signal?.addEventListener("abort", cancel, { once: true });
	if (ctx.abortSignal?.aborted || signal?.aborted) abort.abort();
	const changed = until(blocks.judged, (judged) => runBlock(judged, runsOf()) !== undefined, watch.context)
		.then(() => abort.abort())
		.catch(() => abort.abort());
	try {
		const target = new URL(ENDPOINT);
		target.searchParams.set("query", query);
		target.searchParams.set("per_page", "10");
		signal?.throwIfAborted();
		const response = await fetch(target.href, {
			signal: abort.signal,
			redirect: "error",
			headers: {
				"User-Agent": USER_AGENT,
				Accept: "application/json",
				Authorization: `Client-ID ${key}`,
				"Accept-Version": "v1",
			},
		});
		if (!response.ok) throw invalid("args", `genui: Unsplash connection returned ${response.status}`);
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
