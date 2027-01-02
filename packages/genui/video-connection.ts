// Two facts are needed: the fixed oEmbed endpoint and the exact video target carried in its query.
import {
	type Ctx,
	constant,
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
import {
	VIDEO_VIMEO_URL,
	VIDEO_YOUTUBE_URL,
	VideoTargetInput,
	VideoTargetKind,
	VideoVimeoKind,
	VideoYoutubeKind,
} from "./connection-contract.ts";
import { USER_AGENT } from "./photos-net.ts";
import { genuiPlugin } from "./plugin.ts";
import { oembedUrl, videoTarget } from "./videos.ts";

const Rows = genuiPlugin.table("video-targets", {
	version: 1,
	columns: { thing: str(), target: str() },
	key: ["thing"],
});
const VideoRow = obj({ thing: str(), target: str() });
export const VideoTargetStore = genuiPlugin.local("video-target-store", {
	version: 1,
	params: {},
	members: {
		rows: queries(VideoRow, { one: obj({ thing: str() }) }),
		get: method(obj({ thing: str() }), str()),
		set: method(VideoRow, nul()),
		remove: method(obj({ thing: str() }), nul()),
	},
});
const targetRuns = ({ target }: { target: string }) => {
	const video = videoTarget(target);
	if (video === null || video.target !== target) throw invalid("args", "genui: invalid canonical video target");
	return { kind: "url" as const, url: target };
};
const youtubeRuns = () => ({ kind: "url" as const, url: VIDEO_YOUTUBE_URL });
const vimeoRuns = () => ({ kind: "url" as const, url: VIDEO_VIMEO_URL });

export function serveVideoConnections(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(VideoTargetStore, (_params, self) => {
		const rows = self.table(Rows);
		return {
			rows: self.queries(
				rows,
				{ map: ({ thing, target }) => ({ thing, target }), reads: ["thing", "target"] },
				{ one: ({ thing }: { thing: string }) => query(Rows).where((row) => eq(row.thing, thing)) },
			),
			get: async ({ thing }, ctx) => (await self.tx((tx) => tx.get(rows, { thing }), ctx))?.target ?? "",
			set: async ({ thing, target }, ctx) => {
				await self.tx((tx) => {
					tx.put(rows, { thing, target });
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
	thingServer(host, VideoYoutubeKind, {
		policy: {
			restrict: {
				runs: {
					prepared: obj({ endpoint: str() }),
					prepare: async () => ({ endpoint: "youtube" }),
					runsOf: youtubeRuns,
					recover: async (thing, ctx) => {
						const things = await ctx.get(Things, {});
						if ((await things.judgedRow({ thing }, ctx)) === null) return;
						const { token } = await things.markRuns({ thing }, ctx);
						await things.settleRuns({ thing, token, current: { kind: "known", runs: youtubeRuns() } }, ctx);
					},
				},
			},
		},
		implement: () => ({ endpoint: () => constant(VIDEO_YOUTUBE_URL) }),
	});
	thingServer(host, VideoVimeoKind, {
		policy: {
			restrict: {
				runs: {
					prepared: obj({ endpoint: str() }),
					prepare: async () => ({ endpoint: "vimeo" }),
					runsOf: vimeoRuns,
					recover: async (thing, ctx) => {
						const things = await ctx.get(Things, {});
						if ((await things.judgedRow({ thing }, ctx)) === null) return;
						const { token } = await things.markRuns({ thing }, ctx);
						await things.settleRuns({ thing, token, current: { kind: "known", runs: vimeoRuns() } }, ctx);
					},
				},
			},
		},
		implement: () => ({ endpoint: () => constant(VIDEO_VIMEO_URL) }),
	});
	thingServer(host, VideoTargetKind, {
		policy: {
			restrict: {
				runs: {
					prepared: VideoTargetInput,
					prepare: async ({ target }) => {
						const video = videoTarget(target);
						if (video === null) throw invalid("args", "genui: invalid or private video target");
						return { target: video.target };
					},
					runsOf: targetRuns,
					recover: async (thing, ctx) => {
						const things = await ctx.get(Things, {});
						if ((await things.judgedRow({ thing }, ctx)) === null) return;
						const target = await (await ctx.get(VideoTargetStore, {})).get({ thing }, ctx);
						if (target === "") return;
						const { token } = await things.markRuns({ thing }, ctx);
						await things.settleRuns(
							{ thing, token, current: { kind: "known", runs: targetRuns({ target }) } },
							ctx,
						);
					},
				},
			},
		},
		making: async ({ thing, prepared }, ctx) => {
			if (prepared === undefined) throw invalid("args", "genui: video target not prepared");
			targetRuns(prepared);
			await (await ctx.get(VideoTargetStore, {})).set({ thing, ...prepared }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(VideoTargetStore, {})).remove({ thing }, ctx);
		},
		implement: ({ thing, self }) => {
			const store = self.get(VideoTargetStore, {});
			const row = self.liveQuery(store.rows.one, { thing }, { first: 1 });
			const target = self.derive([row], ([{ rows }]) => rows[0]?.target ?? "");
			return { endpoint: () => target };
		},
	});
}

export class VideoProviderError extends Error {
	readonly status: number;
	constructor(status: number) {
		super(`Video provider returned HTTP ${status}`);
		this.status = status;
	}
}

/** Checks both committed facts and cancels if either live judgement changes. */
export async function fetchVideo(
	endpointThing: ThingId,
	targetThing: ThingId,
	target: string,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<unknown> {
	const video = videoTarget(target);
	if (video === null || video.target !== target) throw invalid("args", "genui: invalid video target");
	const stored = await (await ctx.get(VideoTargetStore, {})).get({ thing: targetThing }, ctx);
	if (stored !== target) throw invalid("args", "genui: video target mismatch");
	const kind = video.site === "youtube" ? VideoYoutubeKind.name : VideoVimeoKind.name;
	const endpointRuns = video.site === "youtube" ? youtubeRuns() : vimeoRuns();
	const runs = targetRuns({ target });
	const endpoint = await ctx.get(ThingBlocks, { thing: endpointThing, kind });
	const destination = await ctx.get(ThingBlocks, { thing: targetThing, kind: VideoTargetKind.name });
	const check = () => {
		const a = runBlock(endpoint.judged.value, endpointRuns);
		if (a !== undefined) throw policyRefusal(kind, a);
		const b = runBlock(destination.judged.value, runs);
		if (b !== undefined) throw policyRefusal(VideoTargetKind.name, b);
	};
	check();
	const watch = withCancel(ctx);
	const abort = new AbortController();
	const timeout = setTimeout(() => abort.abort(), 8000);
	const cancel = () => abort.abort();
	ctx.abortSignal?.addEventListener("abort", cancel, { once: true });
	if (ctx.abortSignal?.aborted) abort.abort();
	const watchers = [
		until(endpoint.judged, (judged) => runBlock(judged, endpointRuns) !== undefined, watch.context),
		until(destination.judged, (judged) => runBlock(judged, runs) !== undefined, watch.context),
	].map((p) => p.then(cancel).catch(cancel));
	try {
		const url = oembedUrl(target);
		if (url === null) throw invalid("args", "genui: invalid video target");
		const response = await fetch(url, {
			signal: abort.signal,
			redirect: "error",
			headers: { Accept: "application/json", "User-Agent": USER_AGENT },
		});
		if (!response.ok) throw new VideoProviderError(response.status);
		const text = await response.text();
		check();
		return JSON.parse(text) as unknown;
	} catch (error) {
		check();
		throw error;
	} finally {
		watch.cancel();
		clearTimeout(timeout);
		ctx.abortSignal?.removeEventListener("abort", cancel);
		await Promise.all(watchers);
	}
}
