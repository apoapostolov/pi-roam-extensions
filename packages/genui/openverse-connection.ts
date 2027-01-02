// Search and OAuth token exchange are distinct fixed endpoints with independent policy facts.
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
import {
	OPENVERSE_SEARCH_URL,
	OPENVERSE_TOKEN_URL,
	OpenverseSearchInput,
	OpenverseSearchKind,
	OpenverseTokenInput,
	OpenverseTokenKind,
} from "./connection-contract.ts";
import { SOURCE_TIMEOUT_MS, USER_AGENT } from "./photos-net.ts";

const searchRuns = () => ({ kind: "url" as const, url: OPENVERSE_SEARCH_URL });
const tokenRuns = () => ({ kind: "url" as const, url: OPENVERSE_TOKEN_URL });
export function serveOpenverseConnections(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, OpenverseSearchKind, {
		policy: {
			restrict: {
				runs: {
					prepared: OpenverseSearchInput,
					prepare: async (input) => input,
					runsOf: searchRuns,
					recover: async (thing, ctx) => {
						const things = await ctx.get(Things, {});
						if ((await things.judgedRow({ thing }, ctx)) === null) return;
						const { token } = await things.markRuns({ thing }, ctx);
						await things.settleRuns({ thing, token, current: { kind: "known", runs: searchRuns() } }, ctx);
					},
				},
			},
		},
		implement: () => ({ endpoint: () => constant(OPENVERSE_SEARCH_URL) }),
	});
	thingServer(host, OpenverseTokenKind, {
		policy: {
			restrict: {
				runs: {
					prepared: OpenverseTokenInput,
					prepare: async (input) => input,
					runsOf: tokenRuns,
					recover: async (thing, ctx) => {
						const things = await ctx.get(Things, {});
						if ((await things.judgedRow({ thing }, ctx)) === null) return;
						const { token } = await things.markRuns({ thing }, ctx);
						await things.settleRuns({ thing, token, current: { kind: "known", runs: tokenRuns() } }, ctx);
					},
				},
			},
		},
		implement: () => ({ endpoint: () => constant(OPENVERSE_TOKEN_URL) }),
	});
}

type Connection = { thing: ThingId; endpoint: "search" | "token" };
async function judgment(connection: Connection, ctx: Ctx<PiRoamPrincipal>) {
	const kind = connection.endpoint === "search" ? OpenverseSearchKind.name : OpenverseTokenKind.name;
	const runs = connection.endpoint === "search" ? searchRuns() : tokenRuns();
	const blocks = await ctx.get(ThingBlocks, { thing: connection.thing, kind });
	return { kind, runs, blocks };
}
export async function checkOpenverseConnections(
	search: ThingId,
	token: ThingId | undefined,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	for (const connection of [
		{ thing: search, endpoint: "search" as const },
		...(token === undefined ? [] : [{ thing: token, endpoint: "token" as const }]),
	]) {
		const { kind, runs, blocks } = await judgment(connection, ctx);
		const block = runBlock(blocks.judged.value, runs);
		if (block !== undefined) throw policyRefusal(kind, block);
	}
}
/** Watches all relevant judgements until the body is read; callers cannot select an endpoint. */
async function request(
	connection: Connection,
	also: Connection | undefined,
	init: RequestInit,
	query: Readonly<Record<string, string>>,
	ctx: Ctx<PiRoamPrincipal>,
	signal?: AbortSignal,
): Promise<unknown> {
	const checks = await Promise.all([connection, ...(also === undefined ? [] : [also])].map((c) => judgment(c, ctx)));
	const check = () => {
		for (const { kind, runs, blocks } of checks) {
			const block = runBlock(blocks.judged.value, runs);
			if (block !== undefined) throw policyRefusal(kind, block);
		}
	};
	check();
	const watch = withCancel(ctx);
	const abort = new AbortController();
	const timeout = setTimeout(() => abort.abort(), SOURCE_TIMEOUT_MS);
	const cancel = () => abort.abort();
	ctx.abortSignal?.addEventListener("abort", cancel, { once: true });
	signal?.addEventListener("abort", cancel, { once: true });
	if (ctx.abortSignal?.aborted || signal?.aborted) abort.abort();
	const watchers = checks.map(({ runs, blocks }) =>
		until(blocks.judged, (judged) => runBlock(judged, runs) !== undefined, watch.context)
			.then(cancel)
			.catch(cancel),
	);
	try {
		const url = new URL(connection.endpoint === "search" ? OPENVERSE_SEARCH_URL : OPENVERSE_TOKEN_URL);
		for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
		signal?.throwIfAborted();
		const response = await fetch(url.href, { ...init, signal: abort.signal, redirect: "error" });
		if (!response.ok) throw invalid("args", `genui: Openverse ${connection.endpoint} returned ${response.status}`);
		const body = await response.text();
		signal?.throwIfAborted();
		check();
		return JSON.parse(body) as unknown;
	} catch (error) {
		check();
		throw error;
	} finally {
		watch.cancel();
		clearTimeout(timeout);
		ctx.abortSignal?.removeEventListener("abort", cancel);
		signal?.removeEventListener("abort", cancel);
		await Promise.all(watchers);
	}
}
export async function openverseToken(
	tokenThing: ThingId,
	searchThing: ThingId,
	credentials: { id: string; secret: string },
	ctx: Ctx<PiRoamPrincipal>,
	signal?: AbortSignal,
): Promise<string> {
	const body = new URLSearchParams({
		grant_type: "client_credentials",
		client_id: credentials.id,
		client_secret: credentials.secret,
	});
	const result = await request(
		{ thing: tokenThing, endpoint: "token" },
		{ thing: searchThing, endpoint: "search" },
		{
			method: "POST",
			headers: {
				"User-Agent": USER_AGENT,
				Accept: "application/json",
				"Content-Type": "application/x-www-form-urlencoded",
			},
			body: body.toString(),
		},
		{},
		ctx,
		signal,
	);
	const value =
		typeof result === "object" && result !== null && "access_token" in result ? result.access_token : undefined;
	if (typeof value !== "string" || value === "") throw invalid("args", "genui: Openverse returned no token");
	return value;
}
export async function openverseSearch(
	searchThing: ThingId,
	tokenThing: ThingId | undefined,
	query: string,
	bearer: string,
	ctx: Ctx<PiRoamPrincipal>,
	signal?: AbortSignal,
): Promise<unknown> {
	if ((bearer === "") !== (tokenThing === undefined))
		throw invalid("args", "genui: Openverse token connection mismatch");
	return request(
		{ thing: searchThing, endpoint: "search" },
		tokenThing === undefined ? undefined : { thing: tokenThing, endpoint: "token" },
		{
			headers: {
				"User-Agent": USER_AGENT,
				Accept: "application/json",
				...(bearer === "" ? {} : { Authorization: `Bearer ${bearer}` }),
			},
		},
		{ q: query, page_size: "20", mature: "false" },
		ctx,
		signal,
	);
}
